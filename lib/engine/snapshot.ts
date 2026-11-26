/**
 * Snapshot loader: the ONLY place raw source rows enter the engine.
 *
 * Governance rules enforced here (and nowhere bypassed):
 *  1. Deduplicate by stable source ID (import retries repeat rows) - keep the first physical row.
 *  2. As-of logic: only rows timestamped <= asOf are visible (no future leakage).
 *  3. Status = latest Registration History version with effective_at <= asOf
 *     (ties broken by history_id), never a later outcome.
 *  4. Targets = latest target version with effective_at <= asOf.
 *  5. Only person_type = 'external' counts toward any growth metric.
 */
import type { DB } from "../db";

type Row = Record<string, any>;

export interface Snapshot {
  asOf: string; // ISO text, event-local time
  dataStart: string;
  dataEnd: string;
  event: { name: string; startsAt: string; endsAt: string; timezone: string; fictional: boolean };
  target: Row | null; // att_targets version in force at asOf
  targetHistory: Row[];
  campaigns: Row[]; // att_campaigns (2025 source)
  plan: Row[]; // campaigns_plan (next edition, editable)
  daily: Row[]; // deduped, activity_date <= asOf date
  people: Row[]; // deduped, first_seen_at <= asOf
  externalIds: Set<string>;
  registrations: Row[]; // deduped, registered_at <= asOf, all person types
  statusAsOf: Map<string, string>; // registration_id -> status as of asOf
  history: Row[]; // deduped registration history, effective_at <= asOf
  checkins: Row[]; // deduped, occurred_at <= asOf
  interactions: Row[]; // deduped, occurred_at <= asOf
  assumptions: Record<string, number>;
  assumptionRows: Row[];
  planTargets: Record<string, number>;
  planTargetRows: Row[];
  bets: Row[];
  thresholds: Row[];
  paceCurve: { weeks: number; share: number }[];
  experiments: Row[];
  experimentResults: Row[];
  tasks: Row[];
  dq: {
    duplicates: Record<string, { raw: number; unique: number; duplicateRows: number }>;
  };
}

function dedup(rows: Row[], key: string): { rows: Row[]; raw: number } {
  const seen = new Set<string>();
  const out: Row[] = [];
  for (const r of rows) {
    const k = String(r[key]);
    if (seen.has(k)) continue;
    seen.add(k);
    out.push(r);
  }
  return { rows: out, raw: rows.length };
}

const cmpTs = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

export async function loadSnapshot(db: DB, asOfInput?: string | null): Promise<Snapshot> {
  const q = (sql: string) => db.query<Row>(sql);
  const [ev] = await q("SELECT * FROM att_event");
  const dataStart = String(ev.history_start).slice(0, 10) + "T00:00:00";
  const dataEnd = String(ev.history_end).slice(0, 10) + "T23:59:59";
  let asOf = asOfInput && /^\d{4}-\d{2}-\d{2}/.test(asOfInput) ? asOfInput : dataEnd;
  if (asOf.length === 10) asOf = asOf + "T23:59:59";
  const asOfDate = asOf.slice(0, 10);

  const [targetsRaw, campaigns, plan, dailyRaw, peopleRaw, regsRaw, histRaw, ckRaw, ieRaw, assumptionRows, planTargetRows, bets, thresholds, pace, experiments, experimentResults, tasks] =
    await Promise.all([
      q("SELECT * FROM att_targets ORDER BY effective_at, _row_id"),
      q("SELECT * FROM att_campaigns ORDER BY campaign_id"),
      q("SELECT * FROM campaigns_plan ORDER BY bet_id, campaign_id"),
      q("SELECT * FROM att_daily_marketing ORDER BY _row_id"),
      q("SELECT * FROM att_people ORDER BY _row_id"),
      q("SELECT * FROM att_registrations ORDER BY _row_id"),
      q("SELECT * FROM att_registration_history ORDER BY _row_id"),
      q("SELECT * FROM att_checkins ORDER BY _row_id"),
      q("SELECT interaction_id, person_id, campaign_id, occurred_at, event_type FROM att_interactions ORDER BY _row_id"),
      q("SELECT * FROM assumptions ORDER BY key"),
      q("SELECT * FROM plan_targets ORDER BY key"),
      q("SELECT * FROM bets ORDER BY rank"),
      q("SELECT * FROM bet_thresholds ORDER BY bet_id"),
      q("SELECT * FROM pace_curve ORDER BY weeks_before_event DESC"),
      q("SELECT * FROM experiments ORDER BY experiment_id"),
      q("SELECT * FROM experiment_results ORDER BY id"),
      q("SELECT * FROM tasks ORDER BY task_id DESC"),
    ]);

  const dq: Snapshot["dq"] = { duplicates: {} };
  const track = (name: string, rows: Row[], key: string) => {
    const d = dedup(rows, key);
    dq.duplicates[name] = { raw: d.raw, unique: d.rows.length, duplicateRows: d.raw - d.rows.length };
    return d.rows;
  };

  const daily = track("att_daily_marketing", dailyRaw, "activity_id").filter((r) => String(r.activity_date).slice(0, 10) <= asOfDate);
  const people = track("att_people", peopleRaw, "person_id").filter((r) => cmpTs(String(r.first_seen_at), asOf) <= 0);
  const registrations = track("att_registrations", regsRaw, "registration_id").filter((r) => cmpTs(String(r.registered_at), asOf) <= 0);
  const hist = track("att_registration_history", histRaw, "history_id").filter((r) => cmpTs(String(r.effective_at), asOf) <= 0);
  const checkins = track("att_checkins", ckRaw, "event_id").filter((r) => cmpTs(String(r.occurred_at), asOf) <= 0);
  const interactions = track("att_interactions", ieRaw, "interaction_id").filter((r) => cmpTs(String(r.occurred_at), asOf) <= 0);

  // latest status version per registration as of asOf
  const statusAsOf = new Map<string, string>();
  const latestKey = new Map<string, string>();
  for (const h of hist) {
    const k = `${h.effective_at}|${h.history_id}`;
    const prev = latestKey.get(h.registration_id);
    if (!prev || k > prev) {
      latestKey.set(h.registration_id, k);
      statusAsOf.set(h.registration_id, String(h.status));
    }
  }

  const targetHistory = targetsRaw;
  const inForce = targetsRaw.filter((t) => cmpTs(String(t.effective_at), asOf) <= 0);
  const target = inForce.length ? inForce[inForce.length - 1] : null;

  const assumptions: Record<string, number> = {};
  for (const a of assumptionRows) assumptions[a.key] = Number(a.value);
  const planTargets: Record<string, number> = {};
  for (const t of planTargetRows) planTargets[t.key] = Number(t.value);

  return {
    asOf,
    dataStart,
    dataEnd,
    event: {
      name: ev.event_name,
      startsAt: String(ev.event_starts_at),
      endsAt: String(ev.event_ends_at),
      timezone: ev.timezone,
      fictional: !!ev.fictional,
    },
    target,
    targetHistory,
    campaigns,
    plan,
    daily,
    people,
    externalIds: new Set(people.filter((p) => p.person_type === "external").map((p) => String(p.person_id))),
    registrations,
    statusAsOf,
    history: hist,
    checkins,
    interactions,
    assumptions,
    assumptionRows,
    planTargets,
    planTargetRows,
    bets,
    thresholds,
    paceCurve: pace.map((p) => ({ weeks: Number(p.weeks_before_event), share: Number(p.cum_share) })),
    experiments,
    experimentResults,
    tasks,
    dq,
  };
}
