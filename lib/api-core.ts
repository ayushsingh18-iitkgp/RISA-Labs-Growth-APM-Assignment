/**
 * Application API, written once and run anywhere.
 * In the deployed static site it runs IN THE BROWSER against the embedded Postgres (PGlite + IndexedDB);
 * in tests it runs in Node against an in-memory PGlite. Same SQL, same engine, same answers.
 *
 *   callApi(env, "GET",  "/api/overview?asOf=2025-03-01")
 *   callApi(env, "POST", "/api/copilot", { question, history, state })
 */
import type { DB } from "./db";
import { nowIso } from "./time";
import { getContext, type Ctx } from "./engine/context";
import { betStates, bottleneck, campaignMetrics, diagnosis, funnel, pacing, totals } from "./engine/analytics";
import { budgetAllocation, recommendAllocation, scenario } from "./engine/model";
import { alerts, dataQuality, evaluateExperiment, targetStatus } from "./engine/insights";
import { DATA_AVAILABILITY, DICTIONARY } from "./engine/dictionary";
import { handleCopilot } from "./copilot";
import { campaignBreakdown, kpis, metricsAt, overallStatus, parseSelection, trends } from "./engine/views";
import { sponsorIntel } from "./engine/sponsor";
import { budgetView, campaignPerformance } from "./engine/performance";
import { forecasts } from "./engine/model";

export interface ApiEnv {
  db: DB;
  loadSql: (name: "schema.sql" | "seed.sql") => Promise<string> | string;
  geminiKey?: string | null;
  geminiModel?: string | null;
}

export class ApiError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}
const bad = (m: string, s = 400): never => {
  throw new ApiError(s, m);
};

/* Snapshot cache: reads are cached per as-of date until any write happens. */
const cache = new Map<string, Promise<Ctx>>();
export function invalidate() {
  cache.clear();
}
function ctxFor(db: DB, asOf: string | null) {
  const k = asOf ?? "latest";
  if (!cache.has(k)) {
    const p = getContext(db, asOf);
    p.catch(() => cache.delete(k));
    cache.set(k, p);
  }
  return cache.get(k)!;
}

async function log(db: DB, entity: string, entityId: string | null, action: string, detail: unknown, actor = "user") {
  await db.query("INSERT INTO decision_log (created_at, actor, entity, entity_id, action, detail) VALUES ($1,$2,$3,$4,$5,$6)", [nowIso(), actor, entity, entityId, action, typeof detail === "string" ? detail : JSON.stringify(detail)]);
}

const num = (v: any) => (v === "" || v === null || v === undefined ? null : Number(v));
const txt = (v: any) => (v === "" || v === undefined ? null : v);
const CAMPAIGN_FIELDS = ["name", "channel", "bet_id", "owner", "status", "start_date", "end_date", "budget_inr", "target_registrations", "kpi", "kpi_threshold", "experiment_id", "notes"];
const CAMPAIGN_STATUSES = ["planned", "active", "paused", "stopped", "completed"];
const EXP_FIELDS = ["name", "bet_id", "campaign_id", "hypothesis", "audience", "control", "treatment", "budget_inr", "start_date", "end_date", "primary_kpi", "success_threshold", "stop_threshold", "status", "result", "decision"];
const TASK_FIELDS = ["title", "owner", "deadline", "priority", "campaign_id", "bet_id", "reason", "source", "source_signal", "status", "progress", "depends_on", "notes"];
const REG_STATUSES = ["interested", "confirmed", "cancelled", "waitlisted"];
const isTs = (v: unknown) => typeof v === "string" && /^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2}(:\d{2})?)?$/.test(v);
const toTs = (v: string) => (v.length === 10 ? v + "T12:00:00" : v.length === 16 ? v + ":00" : v);

async function update(db: DB, table: string, keyCol: string, key: unknown, fields: string[], b: any, numeric: string[] = []) {
  const sets: string[] = [], vals: unknown[] = [];
  for (const f of fields) if (f in b) { vals.push(numeric.includes(f) ? num(b[f]) : txt(b[f])); sets.push(`${f} = $${vals.length}`); }
  if (!sets.length) bad("nothing to update");
  vals.push(nowIso()); sets.push(`updated_at = $${vals.length}`);
  vals.push(key);
  await db.query(`UPDATE ${table} SET ${sets.join(", ")} WHERE ${keyCol} = $${vals.length}`, vals);
}

function filterOptions(c: Ctx) {
  const ids = new Set(campaignMetrics(c.s).filter((m) => m.hasHistory).map((m) => m.campaignId));
  return {
    campaigns: c.s.campaigns.filter((x) => ids.has(x.campaign_id)).map((x) => ({ id: x.campaign_id, name: x.campaign_name, channel: x.channel })),
    segments: c.s.bets.map((b) => ({ id: b.bet_id, name: b.name })),
    channels: [...new Set(c.s.campaigns.filter((x) => ids.has(x.campaign_id)).map((x) => String(x.channel)))],
  };
}

export async function callApi(env: ApiEnv, method: string, pathWithQuery: string, body?: any): Promise<any> {
  const u = new URL(pathWithQuery, "http://app.local");
  const path = u.pathname.replace(/\/+$/, "");
  const q = u.searchParams;
  const asOf = q.get("asOf");
  const db = env.db;
  const b = body ?? {};
  const write = method !== "GET";
  if (write && path !== "/api/copilot" && path !== "/api/scenario" && path !== "/api/allocate") invalidate();
  const key = `${method} ${path}`;
  switch (key) {
    case "GET /api/meta": {
      const [ev] = await db.query<any>("SELECT * FROM att_event");
      const [lu] = await db.query<any>("SELECT max(created_at) AS t FROM decision_log WHERE actor <> 'system'");
      const [sd] = await db.query<any>("SELECT max(created_at) AS t FROM decision_log WHERE actor = 'system'");
      return { event: ev, city: "Bengaluru", llm: env.geminiKey ? env.geminiModel || "gemini-3.8-flash" : null, dbKind: db.kind, lastUpdate: lu?.t ?? sd?.t ?? null, lastUpdateKind: lu?.t ? "Last edit" : "Data loaded" };
    }
    case "GET /api/overview": {
      const c = await ctxFor(db, asOf);
      return { asOf: c.s.asOf, dataRange: { start: c.s.dataStart, end: c.s.dataEnd }, event: c.s.event, target: targetStatus(c.s, c.plan), funnel: funnel(c.s), totals: totals(c.s), bottleneck: bottleneck(c.s), pacing: pacing(c.s), alerts: alerts(c.s, c.plan) };
    }
    case "GET /api/status": {
      const c = await ctxFor(db, asOf);
      const t = targetStatus(c.s, c.plan);
      const pc = pacing(c.s);
      const eventDone = c.s.asOf >= c.s.event.endsAt;
      const pctT = t.northStar.pctOfTarget;
      return { asOf: c.s.asOf, campaignStart: c.s.dataStart, eventStart: c.s.event.startsAt, eventEnd: c.s.event.endsAt, phase: t.phase, ...overallStatus(eventDone ? pctT : pctT, pc.latest?.index ?? null, eventDone), basis: eventDone ? "% of visitor target achieved" : "sign-up pacing index vs expected curve" };
    }
    case "GET /api/analytics": {
      const c = await ctxFor(db, asOf);
      const sel = parseSelection(c.s, q);
      const f = forecasts(c.plan);
      const k = kpis(c.s, sel, { base: f.base.visitors, stretch: f.stretch.visitors });
      const pc = pacing(c.s);
      const eventDone = c.s.asOf >= c.s.event.endsAt;
      return {
        asOf: c.s.asOf,
        dataRange: { start: c.s.dataStart, end: c.s.dataEnd },
        event: c.s.event,
        selection: { campaigns: sel.campaigns, from: sel.from, label: sel.label, segment: sel.segment, channel: sel.channel },
        filters: filterOptions(c),
        status: overallStatus(k.cards.pct.value, pc.latest?.index ?? null, eventDone),
        kpis: k,
        trends: trends(c.s, sel),
        breakdown: campaignBreakdown(c.s, sel),
        pacing: pc,
      };
    }
    case "GET /api/funnel": {
      const c = await ctxFor(db, asOf);
      const sel = parseSelection(c.s, q);
      const m = metricsAt(c.s, c.s.asOf, sel);
      return { asOf: c.s.asOf, selection: { label: sel.label }, filters: filterOptions(c), overall: funnel(c.s), selected: m, bottleneck: bottleneck(c.s), campaigns: campaignBreakdown(c.s, sel).campaigns };
    }
    case "GET /api/sponsors":
      return sponsorIntel(db, asOf);
    case "GET /api/performance": {
      const c = await ctxFor(db, asOf);
      return { ...campaignPerformance(c.s), bets: betStates(c.s), thresholds: c.s.thresholds };
    }
    case "GET /api/budget": {
      const c = await ctxFor(db, asOf);
      return budgetView(c.s, c.plan);
    }
    case "GET /api/campaigns": {
      const c = await ctxFor(db, asOf);
      return { asOf: c.s.asOf, metrics: campaignMetrics(c.s), diagnosis: diagnosis(c.s), plan: c.s.plan, bets: betStates(c.s).map((x) => ({ betId: x.betId, name: x.name, status: x.status })) };
    }
    case "POST /api/campaigns": {
      if (!b.name) bad("name is required");
      if (b.status && !CAMPAIGN_STATUSES.includes(b.status)) bad("invalid status");
      const rows = await db.query<any>("SELECT campaign_id FROM campaigns_plan WHERE campaign_id LIKE 'N%'");
      const next = "N" + String(rows.reduce((m, r) => Math.max(m, Number(String(r.campaign_id).slice(1)) || 0), 0) + 1).padStart(2, "0");
      const id = b.campaign_id && /^[A-Z]\d{2,3}$/.test(b.campaign_id) ? b.campaign_id : next;
      await db.query(
        `INSERT INTO campaigns_plan (campaign_id, name, channel, bet_id, owner, status, start_date, end_date, budget_inr, target_registrations, kpi, kpi_threshold, experiment_id, notes, updated_at) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15)`,
        [id, b.name, txt(b.channel), txt(b.bet_id), txt(b.owner), b.status || "planned", txt(b.start_date), txt(b.end_date), Number(b.budget_inr || 0), num(b.target_registrations), txt(b.kpi), txt(b.kpi_threshold), txt(b.experiment_id), txt(b.notes), nowIso()]
      );
      await log(db, "campaign", id, "create", b);
      return { ok: true, campaign_id: id };
    }
    case "PATCH /api/campaigns": {
      if (!b.campaign_id) bad("campaign_id is required");
      if (b.status && !CAMPAIGN_STATUSES.includes(b.status)) bad("invalid status");
      await update(db, "campaigns_plan", "campaign_id", b.campaign_id, CAMPAIGN_FIELDS, b, ["budget_inr", "target_registrations"]);
      await log(db, "campaign", b.campaign_id, "update", b);
      return { ok: true };
    }
    case "GET /api/bets": {
      const c = await ctxFor(db, asOf);
      const states = betStates(c.s);
      const ws = (rows: any[]) => rows.map((r) => ({ ...r, status: states.find((s) => s.betId === r.betId)?.status ?? r.status }));
      return { asOf: c.s.asOf, states, thresholds: c.s.thresholds, allocation: { base: ws(budgetAllocation(c.plan, "base")), stretch: ws(budgetAllocation(c.plan, "stretch")) } };
    }
    case "PATCH /api/bets": {
      const f = ["scale_threshold", "stop_threshold", "secondary_scale", "secondary_stop", "persistence_weeks", "min_weeks_live"];
      if (!b.bet_id) bad("bet_id is required");
      await update(db, "bet_thresholds", "bet_id", b.bet_id, f, b, f);
      await log(db, "bet_threshold", b.bet_id, "update", b);
      return { ok: true };
    }
    case "POST /api/scenario":
      return scenario((await ctxFor(db, asOf)).plan, b);
    case "POST /api/allocate": {
      const amount = Number(b.amount ?? 0);
      if (!(amount > 0)) bad("amount must be > 0");
      return recommendAllocation((await ctxFor(db, asOf)).plan, amount, { kind: b.kind ?? "base", includeStopCampaigns: !!b.includeStopCampaigns });
    }
    case "GET /api/experiments": {
      const c = await ctxFor(db, asOf);
      return { experiments: c.s.experiments.map((e) => ({ ...e, evaluation: evaluateExperiment(c.s, e.experiment_id), results: c.s.experimentResults.filter((r) => r.experiment_id === e.experiment_id) })) };
    }
    case "POST /api/experiments": {
      if (!b.name || !b.hypothesis) bad("name and hypothesis are required");
      const rows = await db.query<any>("SELECT experiment_id FROM experiments");
      const id = "EXP-" + String(rows.reduce((m, r) => Math.max(m, Number(String(r.experiment_id).slice(4)) || 0), 0) + 1).padStart(2, "0");
      const vals = EXP_FIELDS.map((f) => (f === "budget_inr" ? Number(b[f] || 0) : f === "status" ? b[f] || "planned" : txt(b[f]) ?? null));
      await db.query(`INSERT INTO experiments (experiment_id, ${EXP_FIELDS.join(", ")}, updated_at) VALUES ($1, ${EXP_FIELDS.map((_, i) => `$${i + 2}`).join(", ")}, $${EXP_FIELDS.length + 2})`, [id, ...vals, nowIso()]);
      await log(db, "experiment", id, "create", b);
      return { ok: true, experiment_id: id };
    }
    case "PATCH /api/experiments": {
      if (!b.experiment_id) bad("experiment_id is required");
      await update(db, "experiments", "experiment_id", b.experiment_id, EXP_FIELDS, b, ["budget_inr"]);
      await log(db, "experiment", b.experiment_id, "update", b);
      return { ok: true };
    }
    case "POST /api/experiments/results": {
      if (!b.experiment_id || !["treatment", "control", "on_week", "off_week"].includes(b.arm) || !b.metric || !(Number(b.n) > 0) || !(Number(b.successes) >= 0)) bad("experiment_id, arm (treatment|control|on_week|off_week), metric, n > 0 and successes >= 0 are required");
      await db.query("INSERT INTO experiment_results (experiment_id, arm, metric, n, successes, recorded_at, notes) VALUES ($1,$2,$3,$4,$5,$6,$7)", [b.experiment_id, b.arm, b.metric, Number(b.n), Number(b.successes), nowIso(), txt(b.notes)]);
      await log(db, "experiment_result", b.experiment_id, "add", b);
      return { ok: true };
    }
    case "DELETE /api/experiments/results": {
      const id = q.get("id") ?? b.id;
      if (!id) bad("id required");
      await db.query("DELETE FROM experiment_results WHERE id = $1", [Number(id)]);
      await log(db, "experiment_result", String(id), "delete", {});
      return { ok: true };
    }
    case "GET /api/tasks":
      return {
        tasks: await db.query("SELECT * FROM tasks ORDER BY CASE status WHEN 'open' THEN 0 WHEN 'in_progress' THEN 1 ELSE 2 END, deadline NULLS LAST, task_id DESC"),
        log: await db.query("SELECT * FROM decision_log ORDER BY id DESC LIMIT 60"),
      };
    case "POST /api/tasks": {
      if (!b.title) bad("title is required");
      const now = nowIso();
      if (b.progress !== undefined && b.progress !== null && b.progress !== "" && !(Number(b.progress) >= 0 && Number(b.progress) <= 100)) bad("progress must be 0-100");
      const vals = TASK_FIELDS.map((f) => (f === "progress" ? (num(b.progress) ?? 0) : txt(b[f]) ?? (f === "status" ? "open" : f === "priority" ? "medium" : f === "source" ? "manual" : null)));
      const [row] = await db.query<any>(`INSERT INTO tasks (${TASK_FIELDS.join(", ")}, created_at, updated_at) VALUES (${TASK_FIELDS.map((_, i) => `$${i + 1}`).join(", ")}, $${TASK_FIELDS.length + 1}, $${TASK_FIELDS.length + 2}) RETURNING task_id`, [...vals, now, now]);
      await log(db, "task", String(row.task_id), "create", b, b.source === "copilot" ? "user (confirmed copilot proposal)" : "user");
      return { ok: true, task_id: row.task_id };
    }
    case "PATCH /api/tasks": {
      if (!b.task_id) bad("task_id is required");
      if ("progress" in b && b.progress !== null && b.progress !== "" && !(Number(b.progress) >= 0 && Number(b.progress) <= 100)) bad("progress must be 0-100");
      await update(db, "tasks", "task_id", Number(b.task_id), TASK_FIELDS, b, ["progress"]);
      await log(db, "task", String(b.task_id), "update", b);
      return { ok: true };
    }
    case "POST /api/copilot": {
      const question = String(b.question ?? "").slice(0, 1000);
      if (!question.trim()) bad("question is required");
      const c = await ctxFor(db, asOf);
      const r = await handleCopilot(c, question, Array.isArray(b.history) ? b.history.slice(-10) : [], b.state ?? {}, { geminiKey: env.geminiKey, geminiModel: env.geminiModel });
      return { ...r, llm: env.geminiKey ? env.geminiModel || "gemini-3.8-flash" : null };
    }
    case "GET /api/data": {
      const c = await ctxFor(db, asOf);
      return {
        quality: await dataQuality(db, c.s),
        dictionary: DICTIONARY.map(({ aliases, ...d }) => d),
        unavailable: DATA_AVAILABILITY.map((d) => ({ topic: d.topic, explanation: d.explanation, proxy: d.proxy ?? null })),
        assumptions: c.s.assumptionRows,
        planTargets: c.s.planTargetRows,
        targets2025: c.s.targetHistory,
        paceCurve: c.s.paceCurve,
        duplicatesIgnored: c.s.dq.duplicates,
        dbKind: db.kind,
      };
    }
    case "GET /api/admin": {
      const reg = q.get("registration"), camp = q.get("campaign");
      if (reg) {
        const r = await db.query<any>("SELECT DISTINCT ON (registration_id) registration_id, person_id, person_name, campaign_id, registered_at FROM att_registrations WHERE registration_id = $1 OR person_id = $1 OR person_name ILIKE $2 ORDER BY registration_id LIMIT 10", [reg, `%${reg}%`]);
        const ids = r.map((x) => x.registration_id);
        const h = ids.length ? await db.query("SELECT DISTINCT ON (history_id) history_id, registration_id, status, effective_at FROM att_registration_history WHERE registration_id = ANY($1) ORDER BY history_id", [ids]) : [];
        return { registrations: r, history: h };
      }
      if (camp) return { rows: await db.query("SELECT DISTINCT ON (activity_id) activity_id, campaign_id, activity_date, marketing_spend_inr FROM att_daily_marketing WHERE campaign_id = $1 AND marketing_spend_inr <> 0 ORDER BY activity_id", [camp]) };
      return { statuses: REG_STATUSES };
    }
    case "POST /api/admin":
      return admin(env, b);
  }
  return bad(`Unknown endpoint ${key}`, 404);
}

async function admin(env: ApiEnv, b: any) {
  const db = env.db;
  switch (b.action) {
    case "update_spend": {
      if (!b.activity_id || !Number.isFinite(Number(b.marketing_spend_inr))) bad("activity_id and marketing_spend_inr required");
      const before = await db.query<any>("SELECT marketing_spend_inr FROM att_daily_marketing WHERE activity_id = $1 LIMIT 1", [b.activity_id]);
      if (!before.length) bad("activity_id not found", 404);
      await db.query("UPDATE att_daily_marketing SET marketing_spend_inr = $1 WHERE activity_id = $2", [Math.round(Number(b.marketing_spend_inr)), b.activity_id]);
      await log(db, "att_daily_marketing", b.activity_id, "update_spend", { from: before[0].marketing_spend_inr, to: Number(b.marketing_spend_inr) });
      return { ok: true };
    }
    case "add_spend": {
      if (!b.campaign_id || !isTs(b.activity_date) || !Number.isFinite(Number(b.marketing_spend_inr))) bad("campaign_id, activity_date (YYYY-MM-DD) and marketing_spend_inr required");
      const [c] = await db.query<any>("SELECT campaign_name, owner_name, owner_id FROM att_campaigns WHERE campaign_id = $1", [b.campaign_id]);
      if (!c) bad("unknown campaign_id (spend can only be added to source campaigns C01–C07)", 404);
      const id = `ADJ-${b.campaign_id}-${Date.now().toString(36)}`;
      await db.query("INSERT INTO att_daily_marketing (campaign_name, owner_name, activity_date, impressions, clicks, reported_reach, landing_page_sessions, registration_starts, marketing_spend_inr, platform, activity_id, campaign_id, owner_id) VALUES ($1,$2,$3,0,0,0,0,0,$4,'manual adjustment',$5,$6,$7)", [c.campaign_name, c.owner_name, String(b.activity_date).slice(0, 10), Math.round(Number(b.marketing_spend_inr)), id, b.campaign_id, c.owner_id]);
      await log(db, "att_daily_marketing", id, "add_spend", b);
      return { ok: true, activity_id: id };
    }
    case "set_target": {
      const [cur] = await db.query<any>("SELECT * FROM att_targets ORDER BY effective_at DESC, _row_id DESC LIMIT 1");
      const eff = isTs(b.effective_at) ? toTs(b.effective_at) : cur.effective_at;
      const v = (k: string) => (b[k] !== undefined && b[k] !== "" && b[k] !== null ? Number(b[k]) : Number(cur[k]));
      await db.query("INSERT INTO att_targets (effective_at, identified_external_people_goal, registration_goal, unique_external_visitors_goal, marketing_budget_inr, target_version) VALUES ($1,$2,$3,$4,$5,$6)", [eff, v("identified_external_people_goal"), v("registration_goal"), v("unique_external_visitors_goal"), v("marketing_budget_inr"), b.target_version || `Edited ${nowIso().slice(0, 16)}`]);
      await log(db, "att_targets", null, "new_version", { ...b, effective_at: eff });
      return { ok: true, effective_at: eff };
    }
    case "add_status": {
      if (!b.registration_id || !REG_STATUSES.includes(b.status)) bad(`registration_id and status (${REG_STATUSES.join("|")}) required`);
      const [r] = await db.query<any>("SELECT * FROM att_registrations WHERE registration_id = $1 LIMIT 1", [b.registration_id]);
      if (!r) bad("registration not found", 404);
      const eff = isTs(b.effective_at) ? toTs(b.effective_at) : nowIso();
      const hid = `RHX${Date.now().toString(36).toUpperCase()}`;
      await db.query("INSERT INTO att_registration_history (person_name, campaign_name, owner_name, effective_at, status, history_id, registration_id, person_id, campaign_id, owner_id) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)", [r.person_name, r.campaign_name, r.owner_name, eff, b.status, hid, r.registration_id, r.person_id, r.campaign_id, r.owner_id]);
      await log(db, "att_registration_history", hid, "new_status_version", { registration_id: b.registration_id, status: b.status, effective_at: eff });
      return { ok: true, history_id: hid, effective_at: eff };
    }
    case "bulk_status": {
      if (!b.campaign_id || !REG_STATUSES.includes(b.status) || !(Number(b.count) > 0)) bad("campaign_id, status, count required");
      const eff = isTs(b.effective_at) ? toTs(b.effective_at) : nowIso();
      const regs = await db.query<any>("SELECT r.* FROM (SELECT DISTINCT ON (registration_id) * FROM att_registrations WHERE campaign_id = $1 ORDER BY registration_id, _row_id) r ORDER BY r.registration_id LIMIT $2", [b.campaign_id, Number(b.count)]);
      let i = 0;
      for (const r of regs) {
        const hid = `RHX${Date.now().toString(36).toUpperCase()}${i++}`;
        await db.query("INSERT INTO att_registration_history (person_name, campaign_name, owner_name, effective_at, status, history_id, registration_id, person_id, campaign_id, owner_id) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)", [r.person_name, r.campaign_name, r.owner_name, eff, b.status, hid, r.registration_id, r.person_id, r.campaign_id, r.owner_id]);
      }
      await log(db, "att_registration_history", b.campaign_id, "bulk_status", { status: b.status, count: regs.length, effective_at: eff });
      return { ok: true, changed: regs.length, effective_at: eff };
    }
    case "update_assumption": {
      if (!b.key || !Number.isFinite(Number(b.value))) bad("key and numeric value required");
      const r = await db.query("UPDATE assumptions SET value = $1, updated_at = $2 WHERE key = $3 RETURNING key", [Number(b.value), nowIso(), b.key]);
      if (!r.length) bad("unknown assumption", 404);
      await log(db, "assumption", b.key, "update", { value: Number(b.value) });
      return { ok: true };
    }
    case "update_plan_target": {
      if (!b.key || !Number.isFinite(Number(b.value))) bad("key and numeric value required");
      const r = await db.query("UPDATE plan_targets SET value = $1, updated_at = $2 WHERE key = $3 RETURNING key", [Number(b.value), nowIso(), b.key]);
      if (!r.length) bad("unknown plan target", 404);
      await log(db, "plan_target", b.key, "update", { value: Number(b.value) });
      return { ok: true };
    }
    case "reset": {
      if (b.confirm !== "RESET") bad("send confirm: 'RESET'");
      await db.exec(await env.loadSql("schema.sql"));
      await db.exec(await env.loadSql("seed.sql"));
      await log(db, "database", null, "reset", "Restored source data and seed decisions");
      return { ok: true };
    }
  }
  return bad("unknown action");
}
