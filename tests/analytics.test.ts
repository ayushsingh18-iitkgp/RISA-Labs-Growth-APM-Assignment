import { describe, expect, it, beforeAll } from "vitest";
import { freshDb, ctx, record, flushRecords } from "./helpers";
import { funnel, campaignMetrics, pacing, betStates, bottleneck } from "../lib/engine/analytics";
import { targetStatus } from "../lib/engine/insights";
import { forecasts, scenario, recommendAllocation } from "../lib/engine/model";
import { runTool } from "../lib/copilot/tools";
import type { DB } from "../lib/db";

let db: DB;
flushRecords("analytics");
beforeAll(async () => { db = await freshDb(); });

describe("T1 target calculation", () => {
  it("north star vs the target version in force", async () => {
    const c = await ctx(db);
    const t = targetStatus(c.s, c.plan);
    const ok = t.northStar.actual === 2050 && t.northStar.target === 2200 && t.northStar.gap === 150 && Math.abs(t.northStar.pctOfTarget! - 2050 / 2200) < 1e-9;
    record({ id: "T1", test: "Target calculation", input: "As of 2025-04-20 (latest)", expected: "actual 2,050; target 2,200 (revised plan); gap 150; 93.2%", actual: `actual ${t.northStar.actual}; target ${t.northStar.target} (${t.northStar.targetVersion}); gap ${t.northStar.gap}; ${(t.northStar.pctOfTarget! * 100).toFixed(1)}%`, pass: ok });
    expect(ok).toBe(true);
  });
  it("uses the target version in force at the as-of date (no future leakage)", async () => {
    const c = await ctx(db, "2025-03-01");
    const t = targetStatus(c.s, c.plan);
    const ok = t.northStar.target === 1800 && t.northStar.actual === null && t.phase === "pre_event";
    record({ id: "T1b", test: "Target as of an earlier date", input: "As of 2025-03-01", expected: "launch-plan target 1,800; visitors not observable (pre-event)", actual: `target ${t.northStar.target} (${t.northStar.targetVersion}); actual ${t.northStar.actual}; phase ${t.phase}`, pass: ok });
    expect(ok).toBe(true);
  });
});

describe("T2 funnel calculation", () => {
  it("is internally consistent and matches the audit", async () => {
    const c = await ctx(db);
    const f = funnel(c.s);
    const v = Object.fromEntries(f.stages.map((s) => [s.key, s.value]));
    const ok = v.identified === 3500 && v.registered === 2800 && v.confirmed === 2500 && v.came === 1925 && v.walkins === 125 && v.visitors === (v.came as number) + (v.walkins as number) && (v.registered as number) <= (v.identified as number);
    record({ id: "T2", test: "Funnel calculation", input: "As of latest", expected: "3,500 → 2,800 → 2,500 → 1,925 + 125 = 2,050; came + walk-ins = visitors", actual: `${v.identified} → ${v.registered} → ${v.confirmed} → ${v.came} + ${v.walkins} = ${v.visitors}`, pass: ok });
    expect(ok).toBe(true);
  });
  it("ignores duplicate check-in rows (stable-ID dedup)", async () => {
    await db.exec(`INSERT INTO att_checkins (person_name, campaign_name, owner_name, occurred_at, result, verification, source, event_id, person_id, registration_id, campaign_id, owner_id)
      SELECT person_name, campaign_name, owner_name, occurred_at, result, verification, source, event_id, person_id, registration_id, campaign_id, owner_id FROM att_checkins ORDER BY _row_id LIMIT 200`);
    const c = await ctx(db);
    const visitors = funnel(c.s).stages.find((s) => s.key === "visitors")!.value;
    const ok = visitors === 2050;
    record({ id: "T2b", test: "Duplicate rows do not double-count", input: "Insert 200 duplicate check-in rows (same event_id)", expected: "visitors stay 2,050", actual: `visitors ${visitors}; duplicate check-in rows ignored: ${c.s.dq.duplicates.att_checkins.duplicateRows}`, pass: ok });
    expect(ok).toBe(true);
  });
});

describe("T3 campaign ranking", () => {
  it("ranks by cost per verified visitor with a minimum sample", async () => {
    const c = await ctx(db);
    const e = await runTool(c, "compare_campaigns", { metric: "cost_per_visitor", order: "best" });
    const r = (e.raw as any).ranking;
    const ok = r[0].name === "Student Referrals" && r[r.length - 1].name === "Creator Partners" && r.every((x: any) => x.n >= 100);
    record({ id: "T3", test: "Campaign ranking", input: "compare_campaigns(cost_per_visitor, best)", expected: "#1 Student Referrals (₹69), last Creator Partners (₹337); only n ≥ 100", actual: r.map((x: any) => `${x.name} ₹${Math.round(x.value)}`).join(" > "), pass: ok });
    expect(ok).toBe(true);
  });
});

describe("T4 budget scenario", () => {
  it("reproduces the deck's base/stretch and handles caps", async () => {
    const c = await ctx(db);
    const f = forecasts(c.plan);
    const sc = scenario(c.plan, { moves: [{ from: "C02", to: "C04", amount: 20000 }] });
    const al = recommendAllocation(c.plan, 100000);
    const ok = Math.round(f.base.visitors) === 2445 && Math.round(f.stretch.visitors) === 2790 && sc.warnings.some((w) => w.includes("cap")) && sc.expected.incrementalVsPlan < 0 && al.unplaced > 0 && al.alternative !== null;
    record({ id: "T4", test: "Budget scenario", input: "Base/stretch forecast; move ₹20k Paid → College; next ₹1L", expected: "base 2,445, stretch 2,790; College already at its 2× cap so the move loses visitors; ₹1L partly unplaceable without restoring STOP channels", actual: `base ${f.base.visitors.toFixed(1)}, stretch ${f.stretch.visitors.toFixed(1)}; move Δ ${sc.expected.incrementalVsPlan.toFixed(1)} (${sc.warnings[0]}); ₹1L → +${al.expectedIncrementalVisitors.toFixed(0)} visitors, unplaced ₹${al.unplaced}; if restored +${al.alternative?.expectedIncrementalVisitors.toFixed(0)}`, pass: ok });
    expect(ok).toBe(true);
  });
});

describe("Bottleneck + pacing", () => {
  it("detects the bottleneck by recoverable people (calculated, not hardcoded)", async () => {
    const c = await ctx(db);
    const bn = bottleneck(c.s);
    const best = [...bn.stages].sort((a, b) => b.recoverable - a.recoverable)[0];
    const ok = bn.bottleneck!.key === best.key;
    record({ id: "X1", test: "Bottleneck detector", input: "As of latest", expected: "stage with max recoverable people", actual: bn.stages.map((s) => `${s.label}: ${(s.rate! * 100).toFixed(1)}% vs ${(s.benchmark! * 100).toFixed(1)}% → ${Math.round(s.recoverable)}`).join("; ") + ` ⇒ ${bn.bottleneck!.label}`, pass: ok });
    expect(ok).toBe(true);
  });
  it("pacing alert needs two consecutive weekly checks below 0.90", async () => {
    const a = pacing((await ctx(db, "2025-03-22")).s), b = pacing((await ctx(db, "2025-03-29")).s);
    const ok = a.alert === false && b.alert === true;
    record({ id: "X2", test: "Pacing alert (2 consecutive checks)", input: "As of 2025-03-22 vs 2025-03-29", expected: "no alert after 1 check below 0.90; alert after 2", actual: `Mar 22: index ${a.latest?.index?.toFixed(2)} alert ${a.alert}; Mar 29: index ${b.latest?.index?.toFixed(2)} alert ${b.alert}`, pass: ok });
    expect(ok).toBe(true);
  });
});
