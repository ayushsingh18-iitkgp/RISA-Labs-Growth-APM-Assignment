/**
 * Core analytics. Every number here is computed from the Snapshot at request time.
 * Nothing is hardcoded except labels; thresholds and assumptions come from DB tables.
 * Tags: OBSERVED (read from source), CALCULATED (derived from source), MODELLED, ASSUMED.
 */
import type { Snapshot } from "./snapshot";

export type Tag = "OBSERVED" | "CALCULATED" | "MODELLED" | "ASSUMED" | "EXTERNAL" | "DECISION";
type Row = Record<string, any>;

const div = (a: number, b: number): number | null => (b > 0 ? a / b : null);
const addDays = (iso: string, days: number) => {
  const d = new Date(iso.slice(0, 19) + "Z");
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 19);
};

export const CAMPAIGN_NAMES: Record<string, string> = {};

/* ------------------------------------------------------------------ */
/* Base sets (memoised per snapshot)                                   */
/* ------------------------------------------------------------------ */
export interface Base {
  phase: "pre_event" | "during_event" | "post_event";
  attendanceObservable: boolean;
  regPersons: Set<string>;
  personRegCampaign: Map<string, string>;
  personFirstReg: Map<string, string>; // person -> earliest registered_at
  personRegIds: Map<string, string[]>;
  confirmedPersons: Set<string>;
  statusCounts: Record<string, number>;
  visitors: Set<string>;
  cameFromReg: Set<string>;
  walkins: Set<string>;
  identified: Set<string>; // campaign-sourced external people
  allExternal: number;
  personFirstCampaign: Map<string, string>;
  brochure: Set<string>;
  question: Set<string>;
  nurtureSent: Set<string>;
  optedOut: Set<string>;
  campaignIds: string[];
}

const memo = new WeakMap<Snapshot, Base>();

export function base(s: Snapshot): Base {
  const hit = memo.get(s);
  if (hit) return hit;
  const ext = s.externalIds;
  const phase = s.asOf < s.event.startsAt ? "pre_event" : s.asOf < s.event.endsAt ? "during_event" : "post_event";

  const personFirstReg = new Map<string, string>();
  const personRegCampaign = new Map<string, string>();
  const personRegIds = new Map<string, string[]>();
  const sortedRegs = [...s.registrations].sort((a, b) => (a.registered_at < b.registered_at ? -1 : a.registered_at > b.registered_at ? 1 : 0));
  for (const r of sortedRegs) {
    const p = String(r.person_id);
    if (!ext.has(p)) continue;
    if (!personFirstReg.has(p)) {
      personFirstReg.set(p, String(r.registered_at));
      personRegCampaign.set(p, String(r.campaign_id ?? "UNATTRIBUTED"));
    }
    const ids = personRegIds.get(p) ?? [];
    ids.push(String(r.registration_id));
    personRegIds.set(p, ids);
  }
  const regPersons = new Set(personFirstReg.keys());

  const confirmedPersons = new Set<string>();
  const statusCounts: Record<string, number> = {};
  for (const [p, ids] of personRegIds) {
    // a person counts once; status = best status across their registrations (confirmed wins)
    const statuses = ids.map((id) => s.statusAsOf.get(id) ?? "no_status");
    const st = statuses.includes("confirmed") ? "confirmed" : statuses[statuses.length - 1];
    statusCounts[st] = (statusCounts[st] ?? 0) + 1;
    if (st === "confirmed") confirmedPersons.add(p);
  }

  const visitors = new Set<string>();
  for (const c of s.checkins) {
    if (c.result === "admitted" && c.verification === "verified" && ext.has(String(c.person_id))) visitors.add(String(c.person_id));
  }
  const cameFromReg = new Set([...visitors].filter((p) => regPersons.has(p)));
  const walkins = new Set([...visitors].filter((p) => !regPersons.has(p)));

  const personFirstCampaign = new Map<string, string>();
  const identified = new Set<string>();
  for (const p of s.people) {
    if (p.person_type !== "external") continue;
    if (p.first_campaign_id) {
      identified.add(String(p.person_id));
      personFirstCampaign.set(String(p.person_id), String(p.first_campaign_id));
    }
  }

  const brochure = new Set<string>(), question = new Set<string>(), nurtureSent = new Set<string>(), optedOut = new Set<string>();
  for (const i of s.interactions) {
    const p = String(i.person_id);
    if (i.event_type === "brochure_download") brochure.add(p);
    else if (i.event_type === "event_question_submitted") question.add(p);
    else if (i.event_type === "nurture_email_sent") nurtureSent.add(p);
    else if (i.event_type === "opted_out") optedOut.add(p);
  }

  const ids = new Set<string>();
  for (const c of s.campaigns) ids.add(String(c.campaign_id));
  for (const c of s.plan) ids.add(String(c.campaign_id));
  for (const c of s.campaigns) CAMPAIGN_NAMES[String(c.campaign_id)] = String(c.campaign_name);
  for (const c of s.plan) if (!CAMPAIGN_NAMES[String(c.campaign_id)]) CAMPAIGN_NAMES[String(c.campaign_id)] = String(c.name);

  const b: Base = {
    phase,
    attendanceObservable: phase !== "pre_event",
    regPersons,
    personRegCampaign,
    personFirstReg,
    personRegIds,
    confirmedPersons,
    statusCounts,
    visitors,
    cameFromReg,
    walkins,
    identified,
    allExternal: s.externalIds.size,
    personFirstCampaign,
    brochure,
    question,
    nurtureSent,
    optedOut,
    campaignIds: [...ids].sort(),
  };
  memo.set(s, b);
  return b;
}

export function campaignName(s: Snapshot, id: string): string {
  const c = s.campaigns.find((x) => x.campaign_id === id) ?? s.plan.find((x) => x.campaign_id === id);
  return c ? String(c.campaign_name ?? c.name) : id;
}

/* ------------------------------------------------------------------ */
/* Funnel                                                              */
/* ------------------------------------------------------------------ */
export interface FunnelStage {
  key: string;
  label: string;
  value: number | null;
  tag: Tag;
  conversion: number | null; // from previous comparable stage
  conversionLabel?: string;
  dropOff: number | null;
  note?: string;
}

export function funnel(s: Snapshot) {
  const b = base(s);
  const sum = (k: string) => s.daily.reduce((t, r) => t + Number(r[k] ?? 0), 0);
  const reach = sum("reported_reach");
  const identified = b.identified.size;
  const registered = b.regPersons.size;
  const confirmed = b.confirmedPersons.size;
  const came = b.attendanceObservable ? b.cameFromReg.size : null;
  const walk = b.attendanceObservable ? b.walkins.size : null;
  const visitors = b.attendanceObservable ? b.visitors.size : null;
  const stages: FunnelStage[] = [
    { key: "reach", label: "Platform reach (not unique people)", value: reach, tag: "OBSERVED", conversion: null, dropOff: null, note: "Sum of platform-reported reach. Not de-duplicated, so it is not a count of people." },
    { key: "identified", label: "Identified people (campaign-sourced)", value: identified, tag: "CALCULATED", conversion: div(identified, reach), conversionLabel: "per reach (indicative only)", dropOff: null, note: `Distinct external person_id with a first campaign. All identified external people incl. walk-ins: ${b.allExternal}.` },
    { key: "registered", label: "Registered", value: registered, tag: "CALCULATED", conversion: div(registered, identified), dropOff: identified - registered },
    { key: "confirmed", label: "Confirmed (status as of date)", value: confirmed, tag: "CALCULATED", conversion: div(confirmed, registered), dropOff: registered - confirmed },
    { key: "came", label: "Came, from registrations", value: came, tag: "CALCULATED", conversion: came === null ? null : div(came, confirmed), dropOff: came === null ? null : confirmed - came, note: came === null ? "Not observable before the event starts." : undefined },
    { key: "walkins", label: "Walk-ins (no registration)", value: walk, tag: "CALCULATED", conversion: null, dropOff: null },
    { key: "visitors", label: "Unique verified external visitors", value: visitors, tag: "CALCULATED", conversion: null, dropOff: null, note: "North star: distinct external person_id with >=1 admitted + verified check-in." },
  ];
  return {
    stages,
    statusCounts: b.statusCounts,
    rates: {
      identifiedToRegistered: div(registered, identified),
      registeredToConfirmed: div(confirmed, registered),
      confirmedToCame: came === null ? null : div(came, confirmed),
      registeredToCame: came === null ? null : div(came, registered),
    },
    other: {
      impressions: sum("impressions"),
      clicks: sum("clicks"),
      landingSessions: sum("landing_page_sessions"),
      anonymousRegistrationStarts: sum("registration_starts"),
    },
    phase: b.phase,
    trend: weeklyTrend(s),
  };
}

/** Weekly checkpoints T-w (relative to event start); every value uses only data <= checkpoint. */
export function checkpoints(s: Snapshot): { weeks: number; at: string }[] {
  const start = s.event.startsAt.slice(0, 10) + "T00:00:00";
  const out: { weeks: number; at: string }[] = [];
  for (let w = 14; w >= 0; w--) {
    const at = addDays(start, -7 * w);
    if (at <= s.asOf) out.push({ weeks: w, at });
  }
  if (s.asOf >= s.event.endsAt) out.push({ weeks: -1, at: s.event.endsAt });
  return out;
}

function weeklyTrend(s: Snapshot) {
  const b = base(s);
  const histByReg = new Map<string, Row[]>();
  for (const h of s.history) {
    const arr = histByReg.get(h.registration_id) ?? [];
    arr.push(h);
    histByReg.set(h.registration_id, arr);
  }
  return checkpoints(s).map(({ weeks, at }) => {
    let registered = 0, confirmed = 0;
    for (const [p, first] of b.personFirstReg) {
      if (first > at) continue;
      registered++;
      const ids = b.personRegIds.get(p) ?? [];
      let isConf = false;
      for (const id of ids) {
        const hs = (histByReg.get(id) ?? []).filter((h) => h.effective_at <= at);
        if (!hs.length) continue;
        hs.sort((x, y) => (`${x.effective_at}|${x.history_id}` < `${y.effective_at}|${y.history_id}` ? -1 : 1));
        if (hs[hs.length - 1].status === "confirmed") isConf = true;
      }
      if (isConf) confirmed++;
    }
    const spend = s.daily.filter((d) => String(d.activity_date).slice(0, 10) <= at.slice(0, 10)).reduce((t, d) => t + Number(d.marketing_spend_inr ?? 0), 0);
    return { weeks, at, label: weeks >= 0 ? `T-${weeks}w` : "Event end", registered, confirmed, spend };
  });
}

/* ------------------------------------------------------------------ */
/* Campaign metrics                                                     */
/* ------------------------------------------------------------------ */
export interface CampaignMetrics {
  campaignId: string;
  name: string;
  channel: string | null;
  owner: string | null;
  betId: string | null;
  hasHistory: boolean;
  spend: number;
  impressions: number;
  reach: number;
  clicks: number;
  identified: number;
  registrations: number;
  confirmed: number;
  visitors: number | null;
  showUpRate: number | null; // visitors / registrations
  confirmedToCame: number | null;
  costPerRegistration: number | null;
  costPerVisitor: number | null;
  contribution: number | null; // share of all unique verified visitors
  brochureShare: number | null;
  sample: "High" | "Medium" | "Low" | "None";
  costDrift: number | null; // late-window cost per registrant / early-window
  planBudget: number | null;
  planStatus: string | null;
}

export function campaignMetrics(s: Snapshot): CampaignMetrics[] {
  const b = base(s);
  const nHigh = s.assumptions.min_n_high ?? 300;
  const nMed = s.assumptions.min_n_medium ?? 100;
  const totalVisitors = b.visitors.size;
  const mid = midpoint(s.dataStart, s.asOf < s.event.startsAt ? s.asOf : s.event.startsAt);
  return b.campaignIds.map((id) => {
    const src = s.campaigns.find((c) => c.campaign_id === id);
    const plan = s.plan.find((c) => c.campaign_id === id);
    const d = s.daily.filter((r) => r.campaign_id === id);
    const sum = (k: string) => d.reduce((t, r) => t + Number(r[k] ?? 0), 0);
    const spend = sum("marketing_spend_inr");
    const regs = [...b.personRegCampaign].filter(([, c]) => c === id).map(([p]) => p);
    const conf = regs.filter((p) => b.confirmedPersons.has(p)).length;
    const came = b.attendanceObservable ? regs.filter((p) => b.cameFromReg.has(p)).length : null;
    const brochure = regs.filter((p) => b.brochure.has(p)).length;
    const identified = [...b.personFirstCampaign].filter(([, c]) => c === id).length;
    const n = regs.length;
    // cost drift: early vs late half of the window (registrations by date, spend by date)
    const early = regs.filter((p) => (b.personFirstReg.get(p) ?? "") < mid).length;
    const late = n - early;
    const spendEarly = d.filter((r) => String(r.activity_date) < mid.slice(0, 10)).reduce((t, r) => t + Number(r.marketing_spend_inr ?? 0), 0);
    const cprE = div(spendEarly, early), cprL = div(spend - spendEarly, late);
    return {
      campaignId: id,
      name: String(src?.campaign_name ?? plan?.name ?? id),
      channel: (src?.channel ?? plan?.channel ?? null) as string | null,
      owner: (plan?.owner ?? src?.owner_name ?? null) as string | null,
      betId: (plan?.bet_id ?? null) as string | null,
      hasHistory: n > 0 || spend !== 0,
      spend,
      impressions: sum("impressions"),
      reach: sum("reported_reach"),
      clicks: sum("clicks"),
      identified,
      registrations: n,
      confirmed: conf,
      visitors: came,
      showUpRate: came === null ? null : div(came, n),
      confirmedToCame: came === null ? null : div(came, conf),
      costPerRegistration: div(spend, n),
      costPerVisitor: came === null ? null : div(spend, came),
      contribution: came === null ? null : div(came, totalVisitors),
      brochureShare: div(brochure, n),
      sample: n >= nHigh ? "High" : n >= nMed ? "Medium" : n > 0 ? "Low" : "None",
      costDrift: cprE && cprL ? cprL / cprE : null,
      planBudget: plan ? Number(plan.budget_inr) : null,
      planStatus: plan ? String(plan.status) : null,
    };
  });
}

function midpoint(a: string, b: string): string {
  const t = (new Date(a.slice(0, 19) + "Z").getTime() + new Date(b.slice(0, 19) + "Z").getTime()) / 2;
  return new Date(t).toISOString().slice(0, 19);
}

/** Totals across campaigns (for blended metrics). */
export function totals(s: Snapshot) {
  const b = base(s);
  const spend = s.daily.reduce((t, r) => t + Number(r.marketing_spend_inr ?? 0), 0);
  const visitors = b.attendanceObservable ? b.visitors.size : null;
  return {
    spend,
    registrations: b.regPersons.size,
    confirmed: b.confirmedPersons.size,
    visitors,
    costPerRegistration: div(spend, b.regPersons.size),
    costPerVisitor: visitors === null ? null : div(spend, visitors),
    negativeSpendRows: s.daily.filter((r) => Number(r.marketing_spend_inr) < 0).length,
  };
}

/* ------------------------------------------------------------------ */
/* Pacing                                                               */
/* ------------------------------------------------------------------ */
export function pacing(s: Snapshot) {
  const b = base(s);
  const thr = s.assumptions.pacing_alert_index ?? 0.9;
  const need = s.assumptions.pacing_alert_weeks ?? 2;
  const shareAt = (w: number) => s.paceCurve.find((p) => p.weeks === w)?.share ?? null;
  const goalAt = (at: string) => {
    const v = s.targetHistory.filter((t) => String(t.effective_at) <= at);
    return v.length ? Number(v[v.length - 1].registration_goal) : null;
  };
  const points = checkpoints(s)
    .filter((c) => c.weeks >= 0)
    .map(({ weeks, at }) => {
      let actual = 0;
      for (const first of b.personFirstReg.values()) if (first <= at) actual++;
      const share = shareAt(weeks);
      const goal = goalAt(at);
      const expected = share !== null && goal !== null ? goal * share : null;
      const index = expected && expected > 0 ? actual / expected : null;
      return { weeks, at, label: `T-${weeks}w`, actual, expected, goal, share, index, below: index !== null && index < thr };
    });
  const judged = points.filter((p) => p.index !== null);
  const lastN = judged.slice(-need);
  const alert = lastN.length === need && lastN.every((p) => p.below);
  const last = judged[judged.length - 1] ?? null;
  const projectedFinal = last && last.share ? last.actual / last.share : null;
  return {
    threshold: thr,
    weeksRequired: need,
    points,
    latest: last,
    alert,
    projectedFinalSignups: projectedFinal,
    curveTag: "OBSERVED" as Tag,
    note: "Expected = registration goal in force at each checkpoint x 2025 cumulative sign-up curve. For the 2025 replay the curve comes from the same edition, so the replay pace is illustrative.",
  };
}

/* ------------------------------------------------------------------ */
/* Bottleneck detector                                                  */
/* ------------------------------------------------------------------ */
export function bottleneck(s: Snapshot) {
  const b = base(s);
  const cms = campaignMetrics(s).filter((c) => c.hasHistory);
  const nMed = s.assumptions.min_n_medium ?? 100;
  type Stage = { key: string; label: string; input: number; output: number; rate: number | null; perCampaign: { id: string; name: string; input: number; output: number; rate: number | null }[] };
  const stages: Stage[] = [];
  // identified -> registered (by first campaign)
  stages.push({
    key: "identified_to_registered",
    label: "Identified -> Registered",
    input: b.identified.size,
    output: [...b.identified].filter((p) => b.regPersons.has(p)).length,
    rate: null,
    perCampaign: cms.map((c) => {
      const ids = [...b.personFirstCampaign].filter(([, x]) => x === c.campaignId).map(([p]) => p);
      const out = ids.filter((p) => b.regPersons.has(p)).length;
      return { id: c.campaignId, name: c.name, input: ids.length, output: out, rate: div(out, ids.length) };
    }),
  });
  stages.push({
    key: "registered_to_confirmed",
    label: "Registered -> Confirmed",
    input: b.regPersons.size,
    output: b.confirmedPersons.size,
    rate: null,
    perCampaign: cms.map((c) => ({ id: c.campaignId, name: c.name, input: c.registrations, output: c.confirmed, rate: div(c.confirmed, c.registrations) })),
  });
  if (b.attendanceObservable) {
    stages.push({
      key: "confirmed_to_came",
      label: "Confirmed -> Came (show-up)",
      input: b.confirmedPersons.size,
      output: [...b.confirmedPersons].filter((p) => b.cameFromReg.has(p)).length,
      rate: null,
      perCampaign: cms.map((c) => {
        const regs = [...b.personRegCampaign].filter(([, x]) => x === c.campaignId).map(([p]) => p).filter((p) => b.confirmedPersons.has(p));
        const out = regs.filter((p) => b.cameFromReg.has(p)).length;
        return { id: c.campaignId, name: c.name, input: regs.length, output: out, rate: div(out, regs.length) };
      }),
    });
  }
  const scored = stages.map((st) => {
    st.rate = div(st.output, st.input);
    const eligible = st.perCampaign.filter((p) => p.input >= nMed && p.rate !== null);
    const best = eligible.sort((x, y) => (y.rate ?? 0) - (x.rate ?? 0))[0] ?? null;
    const benchmark = best?.rate ?? null;
    const recoverable = benchmark !== null && st.rate !== null ? Math.max(0, (benchmark - st.rate) * st.input) : 0;
    const drivers = st.perCampaign
      .filter((p) => p.rate !== null && benchmark !== null)
      .map((p) => ({ ...p, lostVsBenchmark: Math.max(0, (benchmark! - (p.rate ?? 0)) * p.input) }))
      .sort((x, y) => y.lostVsBenchmark - x.lostVsBenchmark);
    return { key: st.key, label: st.label, input: st.input, output: st.output, rate: st.rate, lost: st.input - st.output, benchmark, benchmarkCampaign: best?.name ?? null, recoverable, drivers: drivers.slice(0, 3) };
  });
  const worst = [...scored].sort((x, y) => y.recoverable - x.recoverable)[0] ?? null;
  return {
    stages: scored,
    bottleneck: worst,
    method:
      "Recoverable people = (best campaign's stage rate among campaigns with >= " + nMed +
      " people - overall stage rate) x people entering the stage. The stage with the most recoverable people is the bottleneck. Benchmarks are internal best practice, not causal estimates.",
    attendanceObservable: b.attendanceObservable,
  };
}

/* ------------------------------------------------------------------ */
/* Bet metrics + Scale / Change / Stop status                           */
/* ------------------------------------------------------------------ */
export type BetStatus = "SCALE" | "OPTIMIZE" | "STOP" | "INSUFFICIENT_DATA";

function cprAt(s: Snapshot, campaignId: string, cutoff: string): number | null {
  const b = base(s);
  const spend = s.daily.filter((d) => d.campaign_id === campaignId && String(d.activity_date).slice(0, 10) <= cutoff.slice(0, 10)).reduce((t, d) => t + Number(d.marketing_spend_inr ?? 0), 0);
  const regs = [...b.personRegCampaign].filter(([p, c]) => c === campaignId && (b.personFirstReg.get(p) ?? "") <= cutoff).length;
  return div(spend, regs);
}

function brochureShareAt(s: Snapshot, campaignId: string): number | null {
  const b = base(s);
  const regs = [...b.personRegCampaign].filter(([, c]) => c === campaignId).map(([p]) => p);
  return div(regs.filter((p) => b.brochure.has(p)).length, regs.length);
}

function expRate(s: Snapshot, expId: string, metric: string, arm = "treatment"): { rate: number | null; n: number } {
  const rows = s.experimentResults.filter((r) => r.experiment_id === expId && r.metric === metric && r.arm === arm);
  const n = rows.reduce((t, r) => t + Number(r.n), 0);
  const k = rows.reduce((t, r) => t + Number(r.successes), 0);
  return { rate: div(k, n), n };
}

function switchbackDrop(s: Snapshot, expId: string): { drop: number | null; weeksOn: number; weeksOff: number } {
  const on = s.experimentResults.filter((r) => r.experiment_id === expId && r.arm === "on_week" && r.metric === "registrations");
  const off = s.experimentResults.filter((r) => r.experiment_id === expId && r.arm === "off_week" && r.metric === "registrations");
  const wOn = on.reduce((t, r) => t + Number(r.n), 0), wOff = off.reduce((t, r) => t + Number(r.n), 0);
  const avgOn = div(on.reduce((t, r) => t + Number(r.successes), 0), wOn);
  const avgOff = div(off.reduce((t, r) => t + Number(r.successes), 0), wOff);
  return { drop: avgOn && avgOff !== null ? 1 - avgOff / avgOn : null, weeksOn: wOn, weeksOff: wOff };
}

export interface BetState {
  betId: string;
  rank: number;
  name: string;
  call: string;
  owner: string;
  confidence: number;
  criticalVariable: string;
  leadingIndicator: string;
  metricKey: string;
  metricLabel: string;
  value: number | null;
  valueTag: Tag;
  secondaryKey: string | null;
  secondaryValue: number | null;
  unit: string;
  scaleRule: string;
  changeRule: string;
  stopRule: string;
  status: BetStatus;
  reason: string;
  action: string;
  basis: string;
  evidenceNote: string;
}

const METRIC_LABEL: Record<string, string> = {
  cost_per_registrant: "Cost per registrant",
  referrals_per_100_confirmed: "Referral sign-ups per 100 confirmed",
  reconfirm_rate: "Reconfirm rate (treatment arm)",
  switchback_drop: "Off-week drop in total sign-ups",
  brochure_share: "Brochure-download share of registrants",
  opt_out_rate: "Opt-out rate (treatment arm)",
};

export function betStates(s: Snapshot): BetState[] {
  const b = base(s);
  return s.bets.map((bet) => {
    const t = s.thresholds.find((x) => x.bet_id === bet.bet_id)!;
    const dir = t.direction as "lower_better" | "higher_better";
    const sc = Number(t.scale_threshold), st = Number(t.stop_threshold);
    let value: number | null = null, valueTag: Tag = "CALCULATED", secondary: number | null = null, evidenceNote = "";
    let priorValue: number | null = null;
    let weeksLive = Infinity;
    const cid = t.metric_campaign_id as string | null;
    let tooSmall: number | null = null;
    if (t.metric_key === "cost_per_registrant" && cid) {
      const nRegs = [...b.personRegCampaign].filter(([, c]) => c === cid).length;
      if (nRegs < (s.assumptions.min_n_status ?? 30)) tooSmall = nRegs;
      value = cprAt(s, cid, s.asOf);
      priorValue = cprAt(s, cid, addDays(s.asOf, -7));
      evidenceNote = `${campaignName(s, cid)}: cumulative spend / distinct registrants to date.`;
    } else if (t.metric_key === "referrals_per_100_confirmed" && cid) {
      const refRegs = [...b.personRegCampaign].filter(([, c]) => c === cid).length;
      value = b.confirmedPersons.size > 0 ? (refRegs / b.confirmedPersons.size) * 100 : null;
      const start = s.campaigns.find((c) => c.campaign_id === cid)?.planned_start_at;
      if (start) weeksLive = (new Date(s.asOf + "Z").getTime() - new Date(String(start).slice(0, 19) + "Z").getTime()) / (7 * 864e5);
      evidenceNote = `${refRegs} referral registrants / ${b.confirmedPersons.size} confirmed registrants x 100.`;
    } else if (t.metric_key === "reconfirm_rate" && cid) {
      const r = expRate(s, cid, "reconfirmed");
      value = r.rate;
      valueTag = "OBSERVED";
      evidenceNote = r.n ? `${cid}: ${r.n} messaged in treatment arm.` : `${cid} has no recorded results yet.`;
    } else if (t.metric_key === "switchback_drop" && cid) {
      const r = switchbackDrop(s, cid);
      value = r.drop;
      evidenceNote = r.drop === null ? `${cid} has no on/off-week results yet.` : `${r.weeksOn} on-weeks vs ${r.weeksOff} off-weeks.`;
    }
    if (t.secondary_metric_key === "brochure_share" && cid) secondary = brochureShareAt(s, cid);
    if (t.secondary_metric_key === "opt_out_rate" && cid) secondary = expRate(s, cid, "opted_out").rate;

    const fmt = (v: number) => (t.unit === "INR" ? `Rs ${Math.round(v)}` : t.unit === "share" ? `${Math.round(v * 1000) / 10}%` : `${Math.round(v * 10) / 10}`);
    const better = (v: number, thr: number) => (dir === "lower_better" ? v <= thr : v >= thr);
    const worse = (v: number, thr: number) => (dir === "lower_better" ? v > thr : v < thr);
    const secDir = t.secondary_direction as string | null;
    const secOkScale = secondary === null || t.secondary_scale === null ? true : secDir === "lower_better" ? secondary < Number(t.secondary_scale) : secondary >= Number(t.secondary_scale);
    const secStop = secondary !== null && t.secondary_stop !== null && (secDir === "lower_better" ? secondary >= Number(t.secondary_stop) : secondary < Number(t.secondary_stop));
    const persistence = Number(t.persistence_weeks ?? 1);
    const minLive = Number(t.min_weeks_live ?? 0);

    let status: BetStatus, reason: string, action: string;
    if (tooSmall !== null) {
      status = "INSUFFICIENT_DATA";
      reason = `Only ${tooSmall} registrants credited to ${campaignName(s, cid!)} so far (minimum ${s.assumptions.min_n_status ?? 30} to judge); current ${METRIC_LABEL[t.metric_key]} ${value === null ? "n/a" : fmt(value)} is too noisy.`;
      action = "Too early to judge: keep running and re-check next week.";
    } else if (value === null) {
      status = "INSUFFICIENT_DATA";
      reason = `Cannot calculate ${METRIC_LABEL[t.metric_key] ?? t.metric_key}: ${evidenceNote}`;
      action = "Do not judge yet. Run or record the experiment before scaling or stopping.";
    } else if (worse(value, st) && (persistence <= 1 || (priorValue !== null && worse(priorValue, st))) && weeksLive >= minLive) {
      status = "STOP";
      reason = `${METRIC_LABEL[t.metric_key]} ${fmt(value)} is past the stop line ${fmt(st)}${persistence > 1 ? ` for ${persistence} weekly checks` : ""}.`;
      action = String(t.stop_action);
    } else if (secStop && weeksLive >= minLive) {
      status = "STOP";
      reason = `${METRIC_LABEL[t.secondary_metric_key]} ${fmt2(secondary!)} breaches its stop line ${fmt2(Number(t.secondary_stop))}.`;
      action = String(t.stop_action);
    } else if (better(value, sc) && secOkScale) {
      status = "SCALE";
      reason = `${METRIC_LABEL[t.metric_key]} ${fmt(value)} meets the scale line ${fmt(sc)}${secondary !== null ? ` and ${METRIC_LABEL[t.secondary_metric_key]} is ${fmt2(secondary)}` : ""}.`;
      action = String(t.scale_action);
    } else {
      status = "OPTIMIZE";
      const why = !better(value, sc)
        ? `${METRIC_LABEL[t.metric_key]} ${fmt(value)} sits between scale ${fmt(sc)} and stop ${fmt(st)}`
        : `${METRIC_LABEL[t.secondary_metric_key]} ${fmt2(secondary!)} misses its scale line ${fmt2(Number(t.secondary_scale))}`;
      reason = why + (worse(value, st) ? ` (past stop line but not yet for ${persistence} checks or < ${minLive} weeks live)` : "") + ".";
      action = String(t.change_action);
    }
    const unitFmt = (v: number) => fmt(v);
    return {
      betId: bet.bet_id,
      rank: Number(bet.rank),
      name: bet.name,
      call: bet.call,
      owner: bet.owner,
      confidence: Number(bet.confidence),
      criticalVariable: bet.critical_variable,
      leadingIndicator: bet.leading_indicator,
      metricKey: t.metric_key,
      metricLabel: METRIC_LABEL[t.metric_key] ?? t.metric_key,
      value,
      valueTag,
      secondaryKey: t.secondary_metric_key,
      secondaryValue: secondary,
      unit: t.unit,
      scaleRule: `${dir === "lower_better" ? "<=" : ">="} ${unitFmt(sc)}${t.secondary_scale !== null ? ` and ${METRIC_LABEL[t.secondary_metric_key]} ${secDir === "lower_better" ? "<" : ">="} ${fmt2(Number(t.secondary_scale))}` : ""}`,
      changeRule: `between ${unitFmt(sc)} and ${unitFmt(st)}`,
      stopRule: `${dir === "lower_better" ? ">" : "<"} ${unitFmt(st)}${persistence > 1 ? ` for ${persistence} weekly checks` : ""}${minLive ? ` (after ${minLive} weeks live)` : ""}${t.secondary_stop !== null ? `, or ${METRIC_LABEL[t.secondary_metric_key]} ${secDir === "lower_better" ? ">=" : "<"} ${fmt2(Number(t.secondary_stop))}` : ""}`,
      status,
      reason,
      action,
      basis: t.basis,
      evidenceNote,
    };
  });
}

function fmt2(v: number) {
  return `${Math.round(v * 1000) / 10}%`;
}

/* ------------------------------------------------------------------ */
/* Campaign diagnosis                                                   */
/* ------------------------------------------------------------------ */
export function diagnosis(s: Snapshot) {
  const cms = campaignMetrics(s).filter((c) => c.hasHistory);
  const t = totals(s);
  const blendedCpv = t.costPerVisitor;
  const blendedCpr = t.costPerRegistration;
  const overallShow = t.visitors !== null ? div(t.visitors - base(s).walkins.size, t.registrations) : null;
  const states = betStates(s);
  const capMult = s.assumptions.cap_mult ?? 2;
  return cms.map((c) => {
    const unit = c.costPerVisitor ?? c.costPerRegistration;
    const blended = c.costPerVisitor !== null ? blendedCpv : blendedCpr;
    const efficient = unit !== null && blended !== null ? unit <= blended : null;
    const expMult = s.assumptions.campaign_expensive_mult ?? 1.5;
    const driftMax = s.assumptions.campaign_drift_max ?? 1.5;
    const broMin = s.assumptions.campaign_brochure_min ?? 0.55;
    const expensive = unit !== null && blended !== null ? unit > expMult * blended : null;
    const downstream = c.showUpRate !== null && overallShow !== null ? c.showUpRate >= overallShow : c.brochureShare !== null ? c.brochureShare >= broMin : null;
    const scalable = c.planBudget !== null ? (c.costDrift === null || c.costDrift <= driftMax) && c.planBudget <= c.spend * capMult + 1 : c.costDrift === null || c.costDrift <= driftMax;
    const sampleOk = c.sample === "High" ? "Yes" : c.sample === "Medium" ? "Partly (directional)" : "No";
    const bet = states.find((b) => b.betId === c.betId);
    let decision: "SCALE" | "TEST" | "OPTIMIZE" | "STOP";
    if (efficient && downstream && c.sample === "High") decision = "SCALE";
    else if (efficient && downstream) decision = "TEST";
    else if (expensive && downstream === false) decision = "STOP";
    else decision = "OPTIMIZE";
    const why: string[] = [];
    if (unit !== null && blended !== null) why.push(`${c.costPerVisitor !== null ? "Cost per verified visitor" : "Cost per registrant"} Rs ${Math.round(unit)} vs blended Rs ${Math.round(blended)}`);
    if (c.showUpRate !== null && overallShow !== null) why.push(`show-up ${(c.showUpRate * 100).toFixed(1)}% vs overall ${(overallShow * 100).toFixed(1)}%`);
    if (c.costDrift !== null) why.push(`late/early cost per registrant ${c.costDrift.toFixed(2)}x`);
    why.push(`n = ${c.registrations} registrants (${c.sample})`);
    return {
      campaignId: c.campaignId,
      name: c.name,
      betId: c.betId,
      efficient,
      scalable,
      downstreamAttendance: downstream,
      expensive,
      sampleSufficient: sampleOk,
      evidence: "Observational (registration-source attribution). Not causal: no control group.",
      decision,
      betStatus: bet?.status ?? null,
      why: why.join("; "),
    };
  });
}
