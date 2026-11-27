/**
 * Target status, alert engine, experiment evaluation, data quality.
 */
import type { DB } from "../db";
import type { Snapshot } from "./snapshot";
import { base, betStates, bottleneck, campaignMetrics, funnel, pacing, totals, diagnosis } from "./analytics";
import { forecasts } from "./model";

const div = (a: number, b: number) => (b > 0 ? a / b : null);

/* ------------------------------------------------------------------ */
export function targetStatus(s: Snapshot, planS: Snapshot = s) {
  const b = base(s);
  const f = forecasts(planS);
  const t = s.target;
  const goal = t ? Number(t.unique_external_visitors_goal) : null;
  const actual = b.attendanceObservable ? b.visitors.size : null;
  const prior = s.assumptions.showup_alert_rate ?? 0.72;
  const projected = actual !== null ? actual : b.confirmedPersons.size * prior;
  const value = actual ?? projected;
  const baseline = s.planTargets.baseline_2025_visitors ?? null;
  const baseT = s.planTargets.base_target_visitors ?? null;
  const stretchT = s.planTargets.stretch_target_visitors ?? null;
  const fn = funnel(s);
  return {
    asOf: s.asOf,
    phase: b.phase,
    northStar: {
      label: "Unique verified external visitors",
      actual,
      actualTag: "CALCULATED",
      projectedIfPreEvent: actual === null ? projected : null,
      projectionMethod: actual === null ? `Confirmed registrants (${b.confirmedPersons.size}) x external free-event show-up benchmark ${(prior * 100).toFixed(0)}% (assumption). Walk-ins excluded.` : null,
      target: goal,
      targetVersion: t?.target_version ?? null,
      targetEffectiveAt: t?.effective_at ?? null,
      gap: goal !== null ? goal - value : null,
      pctOfTarget: goal ? value / goal : null,
    },
    dataset2025Targets: t
      ? {
          identifiedGoal: Number(t.identified_external_people_goal),
          registrationGoal: Number(t.registration_goal),
          visitorGoal: Number(t.unique_external_visitors_goal),
          budget: Number(t.marketing_budget_inr),
          identifiedActual: b.allExternal,
          registrationActual: b.regPersons.size,
          spendActual: totals(s).spend,
        }
      : null,
    plan: {
      baseline2025: baseline,
      currentActual: actual,
      baseTarget: baseT,
      stretchTarget: stretchT,
      baseForecast: f.base.visitors,
      stretchForecast: f.stretch.visitors,
      baseGapVsForecast: baseT !== null ? baseT - f.base.visitors : null,
      requiredIncrementalBase: baseT !== null && baseline !== null ? baseT - baseline : null,
      requiredIncrementalStretch: stretchT !== null && baseline !== null ? stretchT - baseline : null,
      currentVsBase: baseT !== null && actual !== null ? baseT - actual : null,
      currentVsBasePct: baseT && actual !== null ? (baseT - actual) / baseT : null,
      currentVsStretch: stretchT !== null && actual !== null ? stretchT - actual : null,
      currentVsStretchPct: stretchT && actual !== null ? (stretchT - actual) / stretchT : null,
    },
    trend: fn.trend,
    perDay: perDayVisitors(s),
  };
}

export function perDayVisitors(s: Snapshot) {
  const ext = s.externalIds;
  const days = new Map<string, Set<string>>();
  const hours = new Map<string, number>();
  for (const c of s.checkins) {
    if (c.result !== "admitted" || c.verification !== "verified" || !ext.has(String(c.person_id))) continue;
    const d = String(c.occurred_at).slice(0, 10);
    if (!days.has(d)) days.set(d, new Set());
    days.get(d)!.add(String(c.person_id));
    const h = String(c.occurred_at).slice(0, 13);
    hours.set(h, (hours.get(h) ?? 0) + 1);
  }
  const perDay = [...days].sort().map(([d, set]) => ({ date: d, uniqueVisitors: set.size }));
  const peakHour = [...hours].sort((a, b) => b[1] - a[1])[0] ?? null;
  return { perDay, peakHour: peakHour ? { hour: peakHour[0].replace("T", " ") + ":00", admissions: peakHour[1] } : null };
}

/* ------------------------------------------------------------------ */
/* Alert engine                                                         */
/* ------------------------------------------------------------------ */
export interface Alert {
  id: string;
  severity: "critical" | "high" | "medium" | "info";
  type: "pacing" | "cost" | "show_up" | "budget" | "capacity" | "data_quality";
  metric: string;
  current: string;
  threshold: string;
  diagnosis: string;
  action: string;
  campaignId?: string | null;
  betId?: string | null;
}

export function alerts(s: Snapshot, planS: Snapshot = s): Alert[] {
  const out: Alert[] = [];
  const b = base(s);
  const a = s.assumptions;
  const pct = (v: number | null) => (v === null ? "n/a" : `${(v * 100).toFixed(1)}%`);

  // Pacing
  const p = pacing(s);
  if (p.alert && p.latest) {
    out.push({
      id: "pacing",
      severity: "high",
      type: "pacing",
      metric: "Pacing index (actual / expected cumulative sign-ups)",
      current: `${p.latest.index!.toFixed(2)} at ${p.latest.label} (${p.latest.actual} vs ${Math.round(p.latest.expected!)} expected)`,
      threshold: `< ${p.threshold} for ${p.weeksRequired} consecutive weekly checks`,
      diagnosis: `Sign-ups have been below ${Math.round(p.threshold * 100)}% of the expected pace for ${p.weeksRequired} checks. At the current pace the projection is ~${Math.round(p.projectedFinalSignups ?? 0)} final sign-ups vs a goal of ${p.latest.goal}.`,
      action: "Move next week's budget to the channel with the lowest cost per registrant that is not capped, and check registration-form completion.",
    });
  }
  // Cost + bet status
  for (const st of betStates(s)) {
    if (st.status === "STOP") {
      out.push({ id: `bet-${st.betId}-stop`, severity: "high", type: st.metricKey === "cost_per_registrant" ? "cost" : "data_quality", metric: `${st.name}: ${st.metricLabel}`, current: st.value === null ? "n/a" : st.unit === "INR" ? `Rs ${Math.round(st.value)}` : st.unit === "share" ? pct(st.value) : st.value.toFixed(1), threshold: st.stopRule, diagnosis: st.reason, action: st.action, betId: st.betId });
    } else if (st.status === "OPTIMIZE" && st.metricKey === "cost_per_registrant") {
      out.push({ id: `bet-${st.betId}-change`, severity: "medium", type: "cost", metric: `${st.name}: ${st.metricLabel}`, current: st.value === null ? "n/a" : `Rs ${Math.round(st.value)}`, threshold: `scale ${st.scaleRule}; stop ${st.stopRule}`, diagnosis: st.reason, action: st.action, betId: st.betId });
    } else if (st.status === "INSUFFICIENT_DATA") {
      out.push({ id: `bet-${st.betId}-nodata`, severity: "info", type: "data_quality", metric: `${st.name}: ${st.metricLabel}`, current: "cannot be calculated", threshold: st.scaleRule, diagnosis: st.reason, action: st.action, betId: st.betId });
    }
  }
  // Show-up
  if (b.attendanceObservable && s.asOf >= s.event.endsAt) {
    const thr = a.showup_alert_rate ?? 0.72;
    const overall = div([...b.confirmedPersons].filter((x) => b.cameFromReg.has(x)).length, b.confirmedPersons.size);
    if (overall !== null && overall < thr) {
      out.push({ id: "showup-overall", severity: "high", type: "show_up", metric: "Confirmed -> came (all channels)", current: pct(overall), threshold: `< ${pct(thr)}`, diagnosis: "Overall show-up is below the free-event benchmark.", action: "Prioritise the show-up defense bet (reconfirm-or-release)." });
    }
    for (const c of campaignMetrics(s)) {
      if (c.confirmedToCame !== null && c.confirmed >= (a.min_n_medium ?? 100) && c.confirmedToCame < thr) {
        out.push({ id: `showup-${c.campaignId}`, severity: "medium", type: "show_up", metric: `${c.name}: confirmed -> came`, current: pct(c.confirmedToCame), threshold: `< ${pct(thr)}`, diagnosis: `${c.name} converts ${pct(c.confirmedToCame)} of confirmed registrants into visitors (${c.confirmed} confirmed). Observational, not causal.`, action: "Shift budget toward channels whose registrants show up; test reconfirmation on this channel's registrants.", campaignId: c.campaignId, betId: c.betId });
      }
    }
  }
  // Budget burn vs elapsed time (dataset budget in force)
  if (s.target) {
    const budget = Number(s.target.marketing_budget_inr);
    const spend = totals(s).spend;
    const starts = s.campaigns.map((c) => String(c.planned_start_at)).sort()[0] ?? s.dataStart;
    const ends = s.campaigns.map((c) => String(c.planned_end_at)).sort().slice(-1)[0] ?? s.event.endsAt;
    const t0 = new Date(starts + "Z").getTime(), t1 = new Date(ends + "Z").getTime(), now = new Date(s.asOf + "Z").getTime();
    const elapsed = Math.min(1, Math.max(0, (now - t0) / (t1 - t0)));
    const burn = budget > 0 ? spend / budget : 0;
    const tol = a.budget_burn_tolerance ?? 0.15;
    if (burn > 1) out.push({ id: "budget-over", severity: "critical", type: "budget", metric: "Spend vs budget", current: `Rs ${Math.round(spend)} (${pct(burn)})`, threshold: `> 100% of Rs ${budget}`, diagnosis: "Marketing spend exceeds the budget in force.", action: "Freeze discretionary spend; re-approve budget." });
    else if (burn > elapsed + tol) out.push({ id: "budget-burn", severity: "medium", type: "budget", metric: "Budget burn vs time elapsed", current: `${pct(burn)} spent, ${pct(elapsed)} of window elapsed`, threshold: `spend share > time share + ${pct(tol)}`, diagnosis: "Spend is running ahead of the calendar.", action: "Check which campaigns front-loaded spend; slow paid channels first." });
  }
  // Campaign plan budgets (next edition) for active campaigns with dates
  for (const pl of s.plan) {
    if (pl.status !== "active" || !pl.start_date || !pl.end_date) continue;
    const spent = s.daily.filter((d) => d.campaign_id === pl.campaign_id && String(d.activity_date) >= pl.start_date).reduce((t, d) => t + Number(d.marketing_spend_inr ?? 0), 0);
    const t0 = new Date(pl.start_date + "T00:00:00Z").getTime(), t1 = new Date(pl.end_date + "T23:59:59Z").getTime(), now = new Date(s.asOf + "Z").getTime();
    const elapsed = Math.min(1, Math.max(0, (now - t0) / (t1 - t0)));
    const burn = Number(pl.budget_inr) > 0 ? spent / Number(pl.budget_inr) : 0;
    if (burn > elapsed + (a.budget_burn_tolerance ?? 0.15)) out.push({ id: `budget-${pl.campaign_id}`, severity: "medium", type: "budget", metric: `${pl.name}: budget burn`, current: `${pct(burn)} spent, ${pct(elapsed)} elapsed`, threshold: "spend share > time share + tolerance", diagnosis: "Campaign is consuming budget faster than planned.", action: "Review pacing of spend with the owner.", campaignId: pl.campaign_id, betId: pl.bet_id });
  }
  // Capacity: projected peak day vs venue capacity
  const f = forecasts(planS);
  const pd = perDayVisitors(s);
  const day1Share = b.attendanceObservable && b.visitors.size > 0 && pd.perDay.length ? Math.max(...pd.perDay.map((d) => d.uniqueVisitors)) / b.visitors.size : 0.7;
  const cap = a.venue_capacity_per_day ?? 2500;
  const shareThr = a.capacity_alert_share ?? 0.9;
  for (const [label, v] of [["stretch forecast", f.stretch.visitors], ["base forecast", f.base.visitors]] as const) {
    const peak = v * day1Share;
    if (peak >= shareThr * cap) {
      out.push({ id: `capacity-${label}`, severity: peak >= cap ? "critical" : "high", type: "capacity", metric: `Projected peak-day visitors (${label})`, current: `${Math.round(peak)} (${pct(peak / cap)} of capacity)`, threshold: `>= ${pct(shareThr)} of ${cap}/day`, diagnosis: `Peak day = ${label} x busiest-day share ${pct(day1Share)}.`, action: "Stop waitlist releases, stagger entry slots, push Day-2 programming before buying more acquisition." });
      break;
    }
  }
  // Data quality
  const dupTotal = Object.values(s.dq.duplicates).reduce((t, d) => t + d.duplicateRows, 0);
  if (dupTotal > 0) out.push({ id: "dq-dups", severity: "info", type: "data_quality", metric: "Repeated source IDs (import retries)", current: `${dupTotal} duplicate rows ignored`, threshold: "> 0", diagnosis: Object.entries(s.dq.duplicates).filter(([, d]) => d.duplicateRows > 0).map(([k, d]) => `${k}: ${d.duplicateRows}`).join(", "), action: "No action needed: metrics use one row per stable ID." });
  const neg = totals(s).negativeSpendRows;
  if (neg > 0) out.push({ id: "dq-negative-spend", severity: "info", type: "data_quality", metric: "Negative spend rows (credits/refunds)", current: `${neg} rows`, threshold: "> 0", diagnosis: "Spend includes credits; totals are net of them.", action: "Confirm credits with finance if spend totals look low." });
  if (!b.attendanceObservable) out.push({ id: "dq-preevent", severity: "info", type: "data_quality", metric: "Attendance metrics", current: "not observable before the event", threshold: "event start", diagnosis: "Show-up, cost per visitor and the north star cannot be calculated before check-ins exist.", action: "Use leading indicators: confirmed registrants, brochure share, pacing." });
  const order = { critical: 0, high: 1, medium: 2, info: 3 };
  return out.sort((x, y) => order[x.severity] - order[y.severity]);
}

/* ------------------------------------------------------------------ */
/* Experiments                                                          */
/* ------------------------------------------------------------------ */
function normCdf(z: number) {
  // Abramowitz-Stegun approximation
  const t = 1 / (1 + 0.2316419 * Math.abs(z));
  const d = 0.3989423 * Math.exp((-z * z) / 2);
  const p = d * t * (0.3193815 + t * (-0.3565638 + t * (1.781478 + t * (-1.821256 + t * 1.330274))));
  return z > 0 ? 1 - p : p;
}

export function evaluateExperiment(s: Snapshot, expId: string) {
  const e = s.experiments.find((x) => x.experiment_id === expId);
  if (!e) return null;
  const rows = s.experimentResults.filter((r) => r.experiment_id === expId);
  if (!rows.length) {
    return { experimentId: expId, hasResults: false, verdict: "No results recorded yet: insufficient data. Do not scale or stop on this experiment.", metrics: [] as any[] };
  }
  const metrics = [...new Set(rows.map((r) => r.metric))].map((metric) => {
    const arms = [...new Set(rows.filter((r) => r.metric === metric).map((r) => r.arm))].map((arm) => {
      const rr = rows.filter((r) => r.metric === metric && r.arm === arm);
      const n = rr.reduce((t, r) => t + Number(r.n), 0), k = rr.reduce((t, r) => t + Number(r.successes), 0);
      return { arm, n, successes: k, rate: div(k, n) };
    });
    const tr = arms.find((a) => a.arm === "treatment"), ct = arms.find((a) => a.arm === "control");
    let test: any = null;
    if (tr && ct && tr.n > 0 && ct.n > 0 && tr.rate !== null && ct.rate !== null && tr.rate <= 1 && ct.rate <= 1) {
      const pPool = (tr.successes + ct.successes) / (tr.n + ct.n);
      const se = Math.sqrt(pPool * (1 - pPool) * (1 / tr.n + 1 / ct.n));
      const diff = tr.rate - ct.rate;
      const z = se > 0 ? diff / se : 0;
      const pValue = 2 * (1 - normCdf(Math.abs(z)));
      const mde = 2.8 * se; // 80% power, 5% two-sided
      test = {
        difference: diff,
        z,
        pValue,
        mde80: mde,
        verdict: pValue < 0.05 ? `Statistically significant at 5% (p = ${pValue.toFixed(3)}).` : `Directional only: difference ${(diff * 100).toFixed(1)} pts is within noise (p = ${pValue.toFixed(2)}; minimum detectable effect ~${(mde * 100).toFixed(1)} pts at this sample).`,
      };
    }
    const on = arms.find((a) => a.arm === "on_week"), off = arms.find((a) => a.arm === "off_week");
    if (on && off && on.n > 0 && off.n > 0) {
      const avgOn = on.successes / on.n, avgOff = off.successes / off.n;
      test = { difference: avgOff - avgOn, drop: avgOn > 0 ? 1 - avgOff / avgOn : null, verdict: `Directional only: ${on.n} on-weeks vs ${off.n} off-weeks is too few for a significance test.` };
    }
    return { metric, arms, test };
  });
  const main = metrics.find((m) => m.test) ?? null;
  return { experimentId: expId, hasResults: true, verdict: main?.test?.verdict ?? "Results recorded but no control/comparison arm: descriptive only.", metrics };
}

/* ------------------------------------------------------------------ */
/* Data quality / governance                                            */
/* ------------------------------------------------------------------ */
export async function dataQuality(db: DB, s: Snapshot) {
  const tables: [string, string, string | null][] = [
    ["att_event", "event_name", null],
    ["att_targets", "target_version", "effective_at"],
    ["att_campaigns", "campaign_id", "created_at"],
    ["att_daily_marketing", "activity_id", "activity_date"],
    ["att_people", "person_id", "first_seen_at"],
    ["att_interactions", "interaction_id", "occurred_at"],
    ["att_registrations", "registration_id", "registered_at"],
    ["att_registration_history", "history_id", "effective_at"],
    ["att_checkins", "event_id", "occurred_at"],
    ["sp_brands", "brand_id", "created_at"],
    ["sp_interactions", "interaction_id", "occurred_at"],
    ["sp_brand_qualification", "history_id", "effective_at"],
    ["sp_opportunities", "opportunity_id", "created_at"],
    ["sp_opportunity_history", "history_id", "effective_at"],
    ["sp_activations", "activation_id", "linked_at"],
  ];
  const out: any[] = [];
  for (const [t, id, ts] of tables) {
    const [r] = await db.query<any>(`SELECT count(*)::int AS raw, count(DISTINCT "${id}")::int AS uniq, sum(CASE WHEN "${id}" IS NULL THEN 1 ELSE 0 END)::int AS null_ids${ts ? `, min("${ts}") AS min_ts, max("${ts}") AS max_ts` : ""} FROM ${t}`);
    const cols = await db.query<any>(`SELECT column_name FROM information_schema.columns WHERE table_name = $1 AND column_name <> '_row_id' ORDER BY ordinal_position`, [t]);
    const nullParts = cols.map((c: any) => `sum(CASE WHEN "${c.column_name}" IS NULL THEN 1 ELSE 0 END)::int AS "${c.column_name}"`).join(", ");
    const [nulls] = await db.query<any>(`SELECT ${nullParts} FROM ${t}`);
    const missing = Object.entries(nulls).filter(([, v]) => Number(v) > 0).map(([k, v]) => ({ column: k, missing: Number(v) }));
    out.push({ table: t, idColumn: id, rows: Number(r.raw), uniqueIds: Number(r.uniq), duplicateRows: Number(r.raw) - Number(r.uniq), nullIds: Number(r.null_ids), dateFrom: r.min_ts ?? null, dateTo: r.max_ts ?? null, missing });
  }
  const [lastEdit] = await db.query<any>("SELECT max(created_at) AS t FROM decision_log");
  const b = base(s);
  const ck = s.checkins;
  const people = s.people;
  return {
    asOf: s.asOf,
    latestRefresh: lastEdit?.t ?? null,
    tables: out,
    entityDefinitions: [
      { entity: "Person", grain: "person_id", rule: "Only person_type = 'external' counts. Internal/staff/test people are excluded from every growth metric.", counts: countBy(people, "person_type") },
      { entity: "Registration", grain: "registration_id", rule: "One person may have several versions in Registration History; status = latest version with effective_at <= as-of date (ties by history_id)." },
      { entity: "Visitor (north star)", grain: "person_id", rule: "Distinct external person with >= 1 check-in where result = 'admitted' AND verification = 'verified'. Re-entries do not add visitors.", counts: { admissionEvents: ck.filter((c) => c.result === "admitted" && c.verification === "verified").length, uniqueExternalVisitors: b.visitors.size } },
      { entity: "Campaign attribution", grain: "registration campaign_id", rule: "A visitor is credited to the campaign on their (earliest) registration. Walk-ins are unattributed. Association only." },
      { entity: "Check-in results", grain: "event_id", rule: "Denied and pending/unverified check-ins do not count.", counts: countBy(ck.map((c) => ({ k: `${c.result}/${c.verification}` })), "k") },
    ],
    warnings: [
      { topic: "Future leakage", text: "Every metric is computed as of the selected date: rows after it are invisible, statuses use the latest version on or before it, and targets use the version in force." },
      { topic: "Repeated history records", text: "Import retries repeat rows with the same stable ID. The engine keeps one row per ID; the table above shows how many were ignored." },
      { topic: "Campaign attribution", text: "Credit follows the registration's campaign_id. It shows association, not what each campaign caused." },
      { topic: "Reach != unique people", text: "reported_reach is platform-reported and summed across days and campaigns. It double-counts people and must not be used as an audience size." },
      { topic: "Association != causality", text: "Without a control group the data cannot say how many visitors a campaign caused. Experiments (holdout, switchback) are the only route to causal claims." },
      { topic: "Sponsor value != cash", text: "The sponsor dataset has confirmed_value_inr (reported) but no payment or bank-receipt records. Cash collected cannot be determined." },
      { topic: "Fictional data", text: "The source event is fictional (CampusFest 2025). Bengaluru figures in the strategy come from external sources (AISHE 2021-22)." },
    ],
  };
}

function countBy(rows: any[], k: string) {
  const o: Record<string, number> = {};
  for (const r of rows) o[String(r[k])] = (o[String(r[k])] ?? 0) + 1;
  return o;
}

export { diagnosis, bottleneck };
