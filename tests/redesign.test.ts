import { describe, expect, it, beforeAll } from "vitest";
import { freshDb, ask, record, flushRecords } from "./helpers";
import { callApi } from "../lib/api-core";
import { readSql, type DB } from "../lib/db";

let db: DB;
const env = () => ({ db, loadSql: readSql as any });
flushRecords("redesign");
beforeAll(async () => { db = await freshDb(); });

describe("R1 sponsor intelligence uses actual sponsor data", () => {
  it("counts, values and missing fields match the source workbook", async () => {
    const s = await callApi(env(), "GET", "/api/sponsors");
    const ok = s.counts.identified === 180 && s.counts.qualified === 60 && s.counts.opportunities === 58 && s.counts.won === 24 && s.values.confirmedReported === 2240000 && s.values.openPipeline === 1440000 && s.values.cashCollected === null && s.companies.every((c: any) => c.expectedClose === null);
    record({ id: "R1", test: "Sponsor pipeline from source data", input: "GET /api/sponsors (latest)", expected: "180 brands, 60 qualified, 58 opportunities, 24 won, ₹22,40,000 signed (reported), ₹14,40,000 open, cash = not recorded, expected close = not recorded", actual: `${s.counts.identified} brands, ${s.counts.qualified} qualified, ${s.counts.opportunities} opps, ${s.counts.won} won, signed ${s.values.confirmedReported}, open ${s.values.openPipeline}, cash ${s.values.cashCollected}`, pass: ok });
    expect(ok).toBe(true);
  });
  it("applies the as-of date (no future leakage)", async () => {
    const s = await callApi(env(), "GET", "/api/sponsors?asOf=2025-02-15");
    const ok = s.counts.identified === 88 && s.counts.won === 2 && s.target.version === "Sponsor launch plan";
    record({ id: "R1b", test: "Sponsor pipeline as of an earlier date", input: "asOf=2025-02-15", expected: "88 brands, 2 won, launch-plan goals", actual: `${s.counts.identified} brands, ${s.counts.won} won, ${s.target.version}`, pass: ok });
    expect(ok).toBe(true);
  });
});

describe("R2 global filters change the numbers", () => {
  it("segment filter B1 = Campus Ambassadors + College Partnerships", async () => {
    const all = await callApi(env(), "GET", "/api/analytics");
    const b1 = await callApi(env(), "GET", "/api/analytics?segment=B1");
    const ch = await callApi(env(), "GET", "/api/analytics?channel=referrals");
    const ok = all.kpis.now.registered === 2800 && b1.kpis.now.registered === 970 && b1.selection.campaigns.join(",") === "C01,C04" && ch.kpis.now.registered === 350 && b1.kpis.now.spend === 73000;
    record({ id: "R2", test: "Filters", input: "segment=B1; channel=referrals", expected: "B1 → 970 registrants (520 + 450), ₹73,000 spend; referrals → 350", actual: `all ${all.kpis.now.registered}; B1 ${b1.kpis.now.registered} (${b1.selection.campaigns}), spend ${b1.kpis.now.spend}; referrals ${ch.kpis.now.registered}`, pass: ok });
    expect(ok).toBe(true);
  });
});

describe("R3 analyst answers sponsor questions from data", () => {
  it("pipeline value keeps signed, open and cash separate", async () => {
    const r = await ask(db, "What is our sponsorship pipeline value?");
    const ok = r.intent === "sponsor_value" && r.answer.includes("₹22,40,000") && r.answer.includes("₹14,40,000") && /cash collected is not recorded/i.test(r.answer) && r.validation!.passed;
    record({ id: "R3", test: "Sponsor pipeline value question", input: "What is our sponsorship pipeline value?", expected: "Signed ₹22,40,000 (reported), open ₹14,40,000 (not signed), cash not recorded; all numbers verified", actual: r.answer, pass: ok });
    expect(ok).toBe(true);
  });
  it("interested companies and industries come from tool evidence", async () => {
    const a = await ask(db, "Which companies are interested in sponsoring?");
    const b = await ask(db, "Which industries show the highest sponsorship interest?");
    const ok = a.intent === "sponsor_interest" && a.validation!.passed && /Negotiation/.test(a.answer) && b.intent === "sponsor_industries" && b.answer.startsWith("Consumer products") && b.validation!.passed;
    record({ id: "R3b", test: "Sponsor interest questions", input: "Which companies are interested…? / Which industries…?", expected: "Company list led by negotiation-stage brands; Consumer products leads interest (20 of 36)", actual: `${a.answer.slice(0, 120)}… | ${b.answer.slice(0, 120)}…`, pass: ok });
    expect(ok).toBe(true);
  });
  it("registration trend question uses the week-on-week series", async () => {
    const r = await ask(db, "Why are registrations declining?");
    const ok = r.intent === "trend" && r.answer.includes("279") && r.answer.includes("331") && r.validation!.passed && /not recorded/i.test(r.sections.caveat ?? "");
    record({ id: "R3c", test: "Registration decline question", input: "Why are registrations declining?", expected: "279 vs 331 in the last two weeks before the event; says the cause is not recorded", actual: r.answer, pass: ok });
    expect(ok).toBe(true);
  });
});

describe("R4 tasks: progress, dependencies, notes", () => {
  it("stores progress/depends_on/notes and rejects invalid progress", async () => {
    const a = await callApi(env(), "POST", "/api/tasks", { title: "Book venue walkthrough", owner: "Arjun Verma" });
    const b = await callApi(env(), "POST", "/api/tasks", { title: "Brief gate volunteers", progress: 40, depends_on: String(a.task_id), notes: "after walkthrough" });
    let rejected = false;
    try { await callApi(env(), "PATCH", "/api/tasks", { task_id: b.task_id, progress: 150 }); } catch { rejected = true; }
    const t = (await callApi(env(), "GET", "/api/tasks")).tasks.find((x: any) => x.task_id === b.task_id);
    const ok = t.progress === 40 && t.depends_on === String(a.task_id) && t.notes === "after walkthrough" && rejected;
    record({ id: "R4", test: "Task progress and dependencies", input: "create 2 tasks (2nd depends on 1st, 40%); PATCH progress 150", expected: "fields saved; progress 150 rejected", actual: `progress ${t.progress}, depends_on ${t.depends_on}, notes "${t.notes}", invalid rejected ${rejected}`, pass: ok });
    expect(ok).toBe(true);
  });
});

describe("R5 configurable decision thresholds", () => {
  it("raising campaign_expensive_mult moves Paid Social from STOP to OPTIMIZE", async () => {
    const before = (await callApi(env(), "GET", "/api/performance")).rows.find((r: any) => r.campaignId === "C02").decision;
    await callApi(env(), "POST", "/api/admin", { action: "update_assumption", key: "campaign_expensive_mult", value: 3 });
    const after = (await callApi(env(), "GET", "/api/performance")).rows.find((r: any) => r.campaignId === "C02").decision;
    await callApi(env(), "POST", "/api/admin", { action: "update_assumption", key: "campaign_expensive_mult", value: 1.5 });
    const ok = before === "STOP" && after === "OPTIMIZE";
    record({ id: "R5", test: "Configurable SCALE/OPTIMIZE/STOP thresholds", input: "campaign_expensive_mult 1.5 → 3", expected: "Paid Social STOP → OPTIMIZE (₹274 is 2.0× blended ₹134)", actual: `${before} → ${after}`, pass: ok });
    expect(ok).toBe(true);
  });
});
