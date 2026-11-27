/**
 * Campaign Performance (prioritisation score + SCALE / TEST / OPTIMIZE / STOP) and Budget & ROI views.
 * All inputs are observed campaign economics from the as-of snapshot; the score weights are a stated
 * product decision (shown in the UI), not something learned from the data.
 */
import type { Snapshot } from "./snapshot";
import { base, campaignMetrics, diagnosis, totals } from "./analytics";
import { budgetAllocation, forecasts } from "./model";

export const SCORE_WEIGHTS = { efficiency: 0.4, volume: 0.25, quality: 0.2, evidence: 0.15 };
const EVIDENCE = { High: 1, Medium: 0.6, Low: 0.3, None: 0 } as const;

export function campaignPerformance(s: Snapshot) {
  const cms = campaignMetrics(s).filter((c) => c.hasHistory);
  const diag = diagnosis(s);
  const t = totals(s);
  const observable = base(s).attendanceObservable;
  const blended = observable ? t.costPerVisitor : t.costPerRegistration;
  const vol = (c: (typeof cms)[number]) => (observable ? c.visitors ?? 0 : c.registrations);
  const qual = (c: (typeof cms)[number]) => (observable ? c.showUpRate : c.brochureShare);
  const maxVol = Math.max(1, ...cms.map(vol));
  const maxQual = Math.max(1e-9, ...cms.map((c) => qual(c) ?? 0));
  const rows = cms.map((c) => {
    const unit = observable ? c.costPerVisitor : c.costPerRegistration;
    const eff = unit && unit > 0 && blended ? Math.min(2, blended / unit) / 2 : unit !== null && unit <= 0 ? 1 : 0;
    const v = vol(c) / maxVol;
    const q = (qual(c) ?? 0) / maxQual;
    const e = EVIDENCE[c.sample];
    const score = Math.round(100 * (SCORE_WEIGHTS.efficiency * eff + SCORE_WEIGHTS.volume * v + SCORE_WEIGHTS.quality * q + SCORE_WEIGHTS.evidence * e));
    const d = diag.find((x) => x.campaignId === c.campaignId);
    return {
      ...c,
      unitCost: unit,
      unitLabel: observable ? "Cost per verified visitor" : "Cost per registrant",
      score,
      components: { efficiency: eff, volume: v, quality: q, evidence: e },
      decision: d?.decision ?? "OPTIMIZE",
      why: d?.why ?? "",
      efficient: d?.efficient ?? null,
      scalable: d?.scalable ?? null,
      downstream: d?.downstreamAttendance ?? null,
    };
  });
  rows.sort((a, b) => b.score - a.score);
  return {
    asOf: s.asOf,
    observable,
    blendedUnitCost: blended,
    rows,
    weights: SCORE_WEIGHTS,
    method: `Priority score (0-100) = ${SCORE_WEIGHTS.efficiency * 100}% efficiency (blended ÷ campaign ${observable ? "cost per verified visitor" : "cost per registrant"}, capped at 2×) + ${SCORE_WEIGHTS.volume * 100}% volume (${observable ? "verified visitors" : "registrants"} vs the largest campaign) + ${SCORE_WEIGHTS.quality * 100}% downstream quality (${observable ? "show-up rate" : "brochure-download share, a pre-event proxy"} vs the best campaign) + ${SCORE_WEIGHTS.evidence * 100}% evidence (sample size High / Medium / Low). Weights are a product decision, not learned from data.`,
    decisionRules: {
      expensiveMult: s.assumptions.campaign_expensive_mult ?? 1.5,
      driftMax: s.assumptions.campaign_drift_max ?? 1.5,
      brochureMin: s.assumptions.campaign_brochure_min ?? 0.55,
      text: [
        "SCALE: cost at or below blended, downstream quality at or above overall, and a High sample (≥ min_n_high registrants).",
        "TEST: efficient with good downstream quality, but the sample is not High yet.",
        "STOP: unit cost above campaign_expensive_mult × blended and below-average downstream quality.",
        "OPTIMIZE: everything else (fix creative, targeting or conversion before adding money).",
      ],
    },
    caveat: "Attribution is by registration source (observational). It is not causal incrementality: no control groups.",
  };
}

export function budgetView(s: Snapshot, planS: Snapshot) {
  const t = totals(s);
  const target = s.target;
  const budget = target ? Number(target.marketing_budget_inr) : null;
  const start = new Date(s.dataStart.slice(0, 19) + "Z").getTime();
  const end = new Date(s.event.startsAt.slice(0, 19) + "Z").getTime();
  const now = new Date(s.asOf.slice(0, 19) + "Z").getTime();
  const elapsed = Math.max(0, Math.min(1, (now - start) / (end - start)));
  const daysElapsed = Math.max(1, (Math.min(now, end) - start) / 864e5);
  const daysLeft = Math.max(0, (end - now) / 864e5);
  const runRate = t.spend / daysElapsed;
  const projectedSpend = now >= end ? t.spend : t.spend + runRate * daysLeft;
  const byCampaign = campaignMetrics(s)
    .filter((c) => c.hasHistory)
    .map((c) => ({ campaignId: c.campaignId, name: c.name, channel: c.channel, spend: c.spend, registrations: c.registrations, visitors: c.visitors, costPerRegistration: c.costPerRegistration, costPerVisitor: c.costPerVisitor, share: t.spend > 0 ? c.spend / t.spend : null }))
    .sort((a, b) => b.spend - a.spend);
  const f = forecasts(planS);
  const plan = planS.plan.map((p) => ({ campaignId: p.campaign_id, name: p.name, betId: p.bet_id, status: p.status, budget: Number(p.budget_inr), spent2025: byCampaign.find((c) => c.campaignId === p.campaign_id)?.spend ?? 0 }));
  const planTotal = plan.reduce((x, p) => x + (p.status === "stopped" ? 0 : p.budget), 0);
  return {
    asOf: s.asOf,
    current: {
      label: "2025 edition (dataset)",
      budget,
      spent: t.spend,
      remaining: budget !== null ? budget - t.spend : null,
      utilisation: budget ? t.spend / budget : null,
      elapsedShare: elapsed,
      burnGap: budget ? t.spend / budget - elapsed : null,
      runRatePerDay: runRate,
      projectedSpend,
      projectedMethod: now >= end ? "Campaign window closed: projected = actual." : `Run-rate projection: spend so far ÷ ${daysElapsed.toFixed(0)} days × ${daysLeft.toFixed(0)} remaining days (calculated; assumes the current pace continues).`,
      costPerRegistration: t.costPerRegistration,
      costPerVisitor: t.costPerVisitor,
      negativeSpendRows: t.negativeSpendRows,
      byCampaign,
    },
    next: {
      label: "Next edition plan (editable in Campaign Manager)",
      total: planTotal,
      lines: plan,
      allocation: budgetAllocation(planS, "base"),
      baseVisitors: f.base.visitors,
      stretchVisitors: f.stretch.visitors,
      costPerVisitorBase: f.base.visitors > 0 ? planTotal / f.base.visitors : null,
      tag: "MODELLED",
    },
    revenue: {
      ticketRevenue: null as number | null,
      ticketNote: "Not recorded: the dataset is a free-entry event with no ticket prices or sales.",
      sponsorCash: null as number | null,
      sponsorCashNote: "Not recorded: there are no payment or receipt fields. See Sponsor Intelligence for reported confirmed value.",
      roiNote: "Financial ROI cannot be calculated without revenue or cash data. The page shows cost efficiency (₹ per registrant / verified visitor) and modelled cost per extra visitor instead.",
    },
  };
}
