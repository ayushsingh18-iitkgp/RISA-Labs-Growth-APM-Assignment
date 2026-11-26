/**
 * Forecast / scenario model (MODELLED, never observed).
 *
 * Same structure as the strategy deck (stage 4-6 model), but every input is read live:
 *  - per-campaign history (spend, registrants, confirmed, visitors) from the snapshot
 *  - planned budgets from campaigns_plan
 *  - assumptions (m, caps, show-up lift, overlap...) from the assumptions table
 *
 * For campaign c:
 *   extra spend   -> extra registrants = delta / (cost_per_registrant_c x m)
 *   cut spend     -> lost registrants  = delta / cost_per_registrant_c x cut_mult
 *   visitors_c    = registrants_c x show-up rate_c   (2025 observed, per channel)
 * Total = sum visitors_c + (show-up lift x registrants + lead recovery x avg show-up + waitlist) x (1 - overlap) + walk-ins
 */
import type { Snapshot } from "./snapshot";
import { base, campaignMetrics, betStates, campaignName, diagnosis } from "./analytics";

export interface ModelRowInput {
  id: string;
  name: string;
  betId: string | null;
  histSpend: number;
  histRegs: number;
  histConfirmed: number;
  histVisitors: number;
  histReach: number;
  newSpend: number;
}

export interface ModelParams {
  m: number;
  cutMult: number;
  capMult: number;
  showLift: number;
  leadRecovery: number;
  waitlistRecovery: number;
  overlap: number;
  walkins: number;
  regMultiplier?: number; // conversion-rate scenario (1 = observed)
  showDelta?: number; // absolute change to every channel's show-up rate
  audienceCap?: number | null; // max identified people reachable
  identifiedPerReg?: number;
}

export interface ModelResult {
  rows: (ModelRowInput & { capped: boolean; cappedAt: number; registrations: number; confirmed: number; visitors: number; reach: number; costPerReg: number; showUp: number })[];
  registrations: number;
  confirmed: number;
  identified: number;
  reach: number;
  visitorsFromRegistrations: number;
  levers: { showLift: number; leadRecovery: number; waitlist: number; overlapHaircut: number };
  walkins: number;
  visitors: number;
  spend: number;
  audienceLimited: boolean;
  warnings: string[];
}

export function runModel(inputs: ModelRowInput[], p: ModelParams): ModelResult {
  const warnings: string[] = [];
  const regMult = p.regMultiplier ?? 1;
  const showDelta = p.showDelta ?? 0;
  const rows = inputs.map((r) => {
    const cpr = r.histRegs > 0 ? r.histSpend / r.histRegs : Infinity;
    const sr = r.histRegs > 0 ? Math.min(1, Math.max(0, r.histVisitors / r.histRegs + showDelta)) : 0;
    const cr = r.histRegs > 0 ? r.histConfirmed / r.histRegs : 0;
    const cap = Math.max(0, r.histSpend) * p.capMult;
    let spend = r.newSpend;
    let capped = false;
    if (spend > cap + 0.5 && r.histSpend > 0) {
      warnings.push(`${r.name}: Rs ${Math.round(spend)} exceeds the ${p.capMult}x capacity cap (Rs ${Math.round(cap)}); the excess is modelled as producing nothing.`);
      spend = cap;
      capped = true;
    }
    if (r.histRegs === 0 && r.newSpend > 0) warnings.push(`${r.name}: no observed history, so the model cannot estimate its return (counted as 0).`);
    const d = spend - r.histSpend;
    let dr = 0;
    if (Number.isFinite(cpr) && r.histRegs > 0) dr = d <= 0 ? (d / cpr) * p.cutMult : d / (cpr * p.m);
    const registrations = Math.max(0, (r.histRegs + dr) * regMult);
    return {
      ...r,
      capped,
      cappedAt: cap,
      registrations,
      confirmed: registrations * cr,
      visitors: registrations * sr,
      reach: r.histSpend > 0 ? (r.histReach * spend) / r.histSpend : 0,
      costPerReg: cpr,
      showUp: sr,
    };
  });
  let regs = rows.reduce((t, r) => t + r.registrations, 0);
  let visReg = rows.reduce((t, r) => t + r.visitors, 0);
  let confirmed = rows.reduce((t, r) => t + r.confirmed, 0);
  const avgShow = regs > 0 ? visReg / regs : 0;
  const avgConf = regs > 0 ? confirmed / regs : 0;
  const idPerReg = p.identifiedPerReg ?? 1.25;
  let audienceLimited = false;
  if (p.audienceCap && p.audienceCap > 0) {
    const identified = (regs + p.leadRecovery) * idPerReg;
    if (identified > p.audienceCap) {
      const f = p.audienceCap / identified;
      regs *= f;
      visReg *= f;
      confirmed *= f;
      rows.forEach((r) => { r.registrations *= f; r.visitors *= f; r.confirmed *= f; });
      audienceLimited = true;
      warnings.push(`Audience cap binds: the plan needs ${Math.round(identified)} identified people but the reachable audience is ${Math.round(p.audienceCap)}; all channels scaled by ${f.toFixed(2)}.`);
    }
  }
  const showLift = regs * p.showLift;
  const lead = p.leadRecovery * avgShow;
  const raw = showLift + lead + p.waitlistRecovery;
  const levers = { showLift: showLift * (1 - p.overlap), leadRecovery: lead * (1 - p.overlap), waitlist: p.waitlistRecovery * (1 - p.overlap), overlapHaircut: raw * p.overlap };
  const visitors = visReg + raw * (1 - p.overlap) + p.walkins;
  return {
    rows,
    registrations: regs + p.leadRecovery,
    confirmed: confirmed + p.leadRecovery * avgConf,
    identified: (regs + p.leadRecovery) * idPerReg,
    reach: rows.reduce((t, r) => t + r.reach, 0),
    visitorsFromRegistrations: visReg + raw * (1 - p.overlap),
    levers,
    walkins: p.walkins,
    visitors,
    spend: rows.reduce((t, r) => t + r.newSpend, 0),
    audienceLimited,
    warnings,
  };
}

/** Build model inputs from the live snapshot (history) + campaigns_plan (new spend). */
export function modelInputs(s: Snapshot, budgets?: Record<string, number>) {
  const b = base(s);
  const cms = campaignMetrics(s);
  const preEvent = !b.attendanceObservable;
  const prior = s.assumptions.showup_alert_rate ?? 0.72; // external benchmark used only before the event
  const rows: ModelRowInput[] = [];
  const nonModel: { id: string; name: string; betId: string | null; newSpend: number }[] = [];
  for (const p of s.plan) {
    const c = cms.find((x) => x.campaignId === p.campaign_id);
    const newSpend = budgets && p.campaign_id in budgets ? Number(budgets[p.campaign_id]) : Number(p.budget_inr);
    if (p.status === "stopped") {
      // a stopped campaign spends nothing in the plan
    }
    const effSpend = p.status === "stopped" ? 0 : newSpend;
    if (!c || c.registrations === 0) {
      nonModel.push({ id: p.campaign_id, name: p.name, betId: p.bet_id, newSpend: effSpend });
      continue;
    }
    rows.push({
      id: c.campaignId,
      name: c.name,
      betId: p.bet_id,
      histSpend: c.spend,
      histRegs: c.registrations,
      histConfirmed: c.confirmed,
      histVisitors: preEvent ? c.confirmed * prior : c.visitors ?? 0,
      histReach: c.reach,
      newSpend: effSpend,
    });
  }
  // campaigns with history that are not in the plan keep 0 spend in the plan
  for (const c of cms) {
    if (c.registrations > 0 && !s.plan.find((p) => p.campaign_id === c.campaignId)) {
      rows.push({ id: c.campaignId, name: c.name, betId: null, histSpend: c.spend, histRegs: c.registrations, histConfirmed: c.confirmed, histVisitors: preEvent ? c.confirmed * prior : c.visitors ?? 0, histReach: c.reach, newSpend: budgets?.[c.campaignId] ?? 0 });
    }
  }
  return { rows, nonModel, preEvent, walkinsObserved: b.attendanceObservable ? b.walkins.size : 0, identifiedPerReg: b.regPersons.size > 0 ? b.identified.size / b.regPersons.size : 1.25 };
}

export function paramsFor(s: Snapshot, kind: "base" | "stretch", walkins: number, idPerReg: number): ModelParams {
  const a = s.assumptions;
  const isBase = kind === "base";
  return {
    m: isBase ? a.m_base : a.m_stretch,
    cutMult: a.cut_mult ?? 1,
    capMult: a.cap_mult ?? 2,
    showLift: isBase ? a.show_lift_base : a.show_lift_stretch,
    leadRecovery: isBase ? 0 : a.lead_recovery_stretch,
    waitlistRecovery: isBase ? 0 : a.waitlist_recovery_stretch,
    overlap: isBase ? a.overlap_base : a.overlap_stretch,
    walkins,
    identifiedPerReg: idPerReg,
  };
}

export function forecasts(s: Snapshot) {
  const mi = modelInputs(s);
  const baseline = base(s).attendanceObservable ? base(s).visitors.size : null;
  const run = (k: "base" | "stretch") => runModel(mi.rows, paramsFor(s, k, mi.walkinsObserved, mi.identifiedPerReg));
  const b = run("base"), st = run("stretch");
  const totalBudget = mi.rows.reduce((t, r) => t + r.newSpend, 0) + mi.nonModel.reduce((t, r) => t + r.newSpend, 0);
  return {
    base: b,
    stretch: st,
    baselineVisitors: baseline,
    totalPlannedBudget: totalBudget,
    preEvent: mi.preEvent,
    nonModel: mi.nonModel,
    tag: "MODELLED" as const,
    note: mi.preEvent
      ? "Before the event, channel show-up is unobserved: the model uses the external free-event benchmark (assumption) instead of observed show-up."
      : "Channel economics are the observed values in the live tables; growth assumptions come from the assumptions table.",
  };
}

/** Per-bet budget allocation view: current (observed spend) vs recommended (plan) with modelled incremental visitors. */
export function budgetAllocation(s: Snapshot, kind: "base" | "stretch" = "base") {
  const f = forecasts(s);
  const r = kind === "base" ? f.base : f.stretch;
  const states = betStates(s);
  return s.bets.map((bet) => {
    const rows = r.rows.filter((x) => x.betId === bet.bet_id);
    const nm = f.nonModel.filter((x) => x.betId === bet.bet_id);
    const current = rows.reduce((t, x) => t + x.histSpend, 0);
    const recommended = rows.reduce((t, x) => t + x.newSpend, 0) + nm.reduce((t, x) => t + x.newSpend, 0);
    let inc = rows.reduce((t, x) => t + (x.visitors - x.histVisitors), 0);
    if (bet.bet_id === "B4") inc += r.levers.showLift + r.levers.waitlist;
    if (bet.bet_id === "B5") inc += r.levers.leadRecovery;
    const change = recommended - current;
    const costPerInc = inc > 0 && change > 0 ? change / inc : inc < 0 && change < 0 ? change / inc : null;
    const st = states.find((x) => x.betId === bet.bet_id);
    return {
      betId: bet.bet_id,
      name: bet.name,
      call: bet.call,
      campaigns: [...rows.map((x) => x.name), ...nm.map((x) => x.name)],
      currentBudget: current,
      recommendedBudget: recommended,
      change,
      expectedIncrementalVisitors: inc,
      costPerIncrementalVisitor: costPerInc,
      costLabel: inc < 0 ? "Rs per visitor forgone" : "Rs per extra visitor",
      confidence: Number(bet.confidence),
      status: st?.status ?? "INSUFFICIENT_DATA",
    };
  });
}

/* ------------------------------------------------------------------ */
/* Scenario simulator                                                   */
/* ------------------------------------------------------------------ */
export interface ScenarioInput {
  kind?: "base" | "stretch";
  totalBudget?: number | null; // scales plan budgets proportionally
  budgets?: Record<string, number>; // per-campaign overrides (absolute)
  moves?: { from: string; to: string; amount: number }[];
  conversionChangePct?: number; // e.g. -10 => registrations x 0.9
  showUpChangePts?: number; // e.g. -5 => every channel show-up - 5 pts
  showLiftPts?: number | null; // override behavioural lift
  m?: number | null;
  target?: number | null;
  audienceSize?: number | null;
}

export function scenario(s: Snapshot, input: ScenarioInput) {
  const kind = input.kind ?? "base";
  const plan: Record<string, number> = {};
  for (const p of s.plan) plan[p.campaign_id] = p.status === "stopped" ? 0 : Number(p.budget_inr);
  const planTotal = Object.values(plan).reduce((a, b) => a + b, 0);
  let budgets = { ...plan };
  if (input.totalBudget && input.totalBudget > 0 && planTotal > 0) {
    const f = input.totalBudget / planTotal;
    for (const k of Object.keys(budgets)) budgets[k] = budgets[k] * f;
  }
  if (input.budgets) for (const [k, v] of Object.entries(input.budgets)) budgets[k] = Number(v);
  for (const mv of input.moves ?? []) {
    budgets[mv.from] = Math.max(0, (budgets[mv.from] ?? 0) - mv.amount);
    budgets[mv.to] = (budgets[mv.to] ?? 0) + mv.amount;
  }
  const mi = modelInputs(s, budgets);
  const p = paramsFor(s, kind, mi.walkinsObserved, mi.identifiedPerReg);
  if (input.m) p.m = input.m;
  if (input.showLiftPts !== undefined && input.showLiftPts !== null) p.showLift = input.showLiftPts / 100;
  p.regMultiplier = 1 + (input.conversionChangePct ?? 0) / 100;
  p.showDelta = (input.showUpChangePts ?? 0) / 100;
  p.audienceCap = input.audienceSize ?? null;
  const res = runModel(mi.rows, p);
  const ref = runModel(modelInputs(s).rows, paramsFor(s, kind, mi.walkinsObserved, mi.identifiedPerReg));
  const target = input.target ?? s.planTargets[kind === "base" ? "base_target_visitors" : "stretch_target_visitors"];
  const allocated = Object.values(budgets).reduce((a, b) => a + b, 0);
  const totalBudget = input.totalBudget ?? s.planTargets.next_edition_budget_inr ?? planTotal;
  const baseline = base(s).attendanceObservable ? base(s).visitors.size : null;
  return {
    label: "MODELLED SCENARIO - NOT OBSERVED DATA",
    kind,
    budgets,
    result: res,
    expected: {
      registrations: res.registrations,
      confirmed: res.confirmed,
      visitors: res.visitors,
      target,
      targetGap: target - res.visitors,
      incrementalVsBaseline2025: baseline === null ? null : res.visitors - baseline,
      incrementalVsPlan: res.visitors - ref.visitors,
      costPerVisitor: res.visitors > 0 ? allocated / res.visitors : null,
      budgetAllocated: allocated,
      budgetTotal: totalBudget,
      budgetRemaining: totalBudget - allocated,
    },
    planReference: { visitors: ref.visitors, registrations: ref.registrations },
    assumptionsUsed: { m: p.m, cutMult: p.cutMult, capMult: p.capMult, showLift: p.showLift, overlap: p.overlap, walkins: p.walkins, leadRecovery: p.leadRecovery, waitlistRecovery: p.waitlistRecovery, regMultiplier: p.regMultiplier, showDelta: p.showDelta, audienceCap: p.audienceCap },
    warnings: res.warnings,
  };
}

/* ------------------------------------------------------------------ */
/* "Where should the next Rs X go?" - greedy marginal allocator          */
/* ------------------------------------------------------------------ */
export function recommendAllocation(s: Snapshot, amount: number, opts: { kind?: "base" | "stretch"; includeStopCampaigns?: boolean } = {}): any {
  const kind = opts.kind ?? "base";
  const states = betStates(s);
  const conf: Record<string, number> = {};
  for (const b of s.bets) conf[b.bet_id] = Number(b.confidence);
  const blocked = new Set(states.filter((x) => x.status === "STOP").map((x) => x.betId));
  const stopCampaigns = new Set(opts.includeStopCampaigns ? [] : diagnosis(s).filter((d) => d.decision === "STOP").map((d) => d.campaignId));
  const mi0 = modelInputs(s);
  const params = paramsFor(s, kind, mi0.walkinsObserved, mi0.identifiedPerReg);
  const budgets: Record<string, number> = {};
  for (const r of mi0.rows) budgets[r.id] = r.newSpend;
  const eligible = mi0.rows.filter((r) => {
    const plan = s.plan.find((p) => p.campaign_id === r.id);
    if (!plan || ["stopped", "paused"].includes(String(plan.status))) return false;
    if (r.betId && blocked.has(r.betId)) return false;
    if (stopCampaigns.has(r.id)) return false;
    return r.histRegs > 0;
  });
  const evalTotal = (b: Record<string, number>) => runModel(mi0.rows.map((r) => ({ ...r, newSpend: b[r.id] })), params).visitors;
  const start = evalTotal(budgets);
  const step = Math.max(500, Math.round(amount / 200));
  let left = amount;
  const added: Record<string, number> = {};
  while (left >= step / 2) {
    const inc = Math.min(step, left);
    let best: { id: string; gain: number; score: number } | null = null;
    const cur = evalTotal(budgets);
    for (const r of eligible) {
      const cap = Math.max(0, r.histSpend) * params.capMult;
      if (budgets[r.id] + inc > cap + 0.5) continue;
      const trial = { ...budgets, [r.id]: budgets[r.id] + inc };
      const gain = evalTotal(trial) - cur;
      const score = gain * (conf[r.betId ?? ""] ?? 0.5);
      if (gain > 0 && (!best || score > best.score)) best = { id: r.id, gain, score };
    }
    if (!best) break;
    budgets[best.id] += inc;
    added[best.id] = (added[best.id] ?? 0) + inc;
    left -= inc;
  }
  const end = evalTotal(budgets);
  const lines = Object.entries(added)
    .sort((a, b) => b[1] - a[1])
    .map(([id, amt]) => {
      const r = mi0.rows.find((x) => x.id === id)!;
      const single = evalTotal({ ...mi0.rows.reduce((o, x) => ({ ...o, [x.id]: x.newSpend }), {} as Record<string, number>), [id]: r.newSpend + amt }) - start;
      return {
        campaignId: id,
        name: campaignName(s, id),
        betId: r.betId,
        amount: amt,
        expectedVisitors: single,
        observedCostPerRegistrant: r.histRegs ? r.histSpend / r.histRegs : null,
        observedShowUp: r.histRegs ? r.histVisitors / r.histRegs : null,
        marginalCostPerVisitor: single > 0 ? amt / single : null,
        confidence: conf[r.betId ?? ""] ?? null,
        reason: r.newSpend + amt > r.histSpend ? `Adds spend above 2025 level, priced at ${params.m}x its observed cost per registrant` : `Restores spend toward its 2025 level at its observed average efficiency`,
      };
    });
  const placed = amount - left;
  const gain = end - start;
  const wConf = placed > 0 ? lines.reduce((t, l) => t + (l.confidence ?? 0.5) * l.amount, 0) / placed : null;
  return {
    label: "MODELLED RECOMMENDATION - NOT OBSERVED DATA",
    amount,
    placed,
    unplaced: left,
    lines,
    expectedIncrementalVisitors: gain,
    costPerIncrementalVisitor: gain > 0 ? placed / gain : null,
    confidence: wConf === null ? null : wConf >= 0.65 ? "High" : wConf >= 0.5 ? "Medium" : "Low",
    confidenceScore: wConf,
    excludedBets: [...blocked],
    excludedCampaigns: [...stopCampaigns].map((id) => campaignName(s, id)),
    alternative: !opts.includeStopCampaigns && left > 0 && stopCampaigns.size ? (() => {
      const alt = recommendAllocation(s, amount, { ...opts, includeStopCampaigns: true });
      return { expectedIncrementalVisitors: alt.expectedIncrementalVisitors, costPerIncrementalVisitor: alt.costPerIncrementalVisitor, lines: alt.lines.map((l: any) => ({ name: l.name, amount: l.amount })) };
    })() : null,
    method: `Greedy: each Rs ${step} goes where the model adds the most visitors x bet confidence, respecting the ${params.capMult}x channel cap and skipping bets in STOP status, campaigns the diagnosis marks STOP, and paused/stopped campaigns. Diminishing returns come from the same model as the forecast.`,
    caveat: "Historical campaign association does not prove causal incrementality. These are modelled estimates from observed channel economics plus assumptions.",
    notes: left > 0 ? [`Rs ${Math.round(left)} could not be placed without breaching channel caps or funding campaigns the data says to stop (${[...stopCampaigns].map((id) => campaignName(s, id)).join(", ") || "none"}).`] : [],
  };
}
