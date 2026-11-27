/**
 * Allowed analytical tools. The copilot (rule-based or LLM) can only obtain numbers through these.
 * Each returns an Evidence object: tagged facts + optional table + notes. No tool writes data;
 * create_task only returns a PROPOSAL that the user must confirm in the UI.
 */
import type { Ctx } from "../engine/context";
import { base, betStates, bottleneck, campaignMetrics, campaignName, diagnosis, funnel, pacing, totals } from "../engine/analytics";
import { budgetAllocation, forecasts, recommendAllocation, scenario, type ScenarioInput } from "../engine/model";
import { alerts, evaluateExperiment, targetStatus } from "../engine/insights";
import { DATA_AVAILABILITY, DICTIONARY } from "../engine/dictionary";
import { inr, num, pct } from "./format";
import { sponsorIntel } from "../engine/sponsor";
import { trends } from "../engine/views";
import { campaignPerformance } from "../engine/performance";

export type Tag = "OBSERVED" | "CALCULATED" | "MODELLED" | "ASSUMED" | "EXTERNAL" | "DECISION";
export interface Fact {
  label: string;
  value: number | string | null;
  display: string;
  tag: Tag;
  source?: string;
}
export interface Evidence {
  tool: string;
  args: Record<string, unknown>;
  title: string;
  available: boolean;
  facts: Fact[];
  table?: { columns: string[]; rows: (string | number | null)[][] };
  notes?: string[];
  raw?: unknown; // structured payload for the LLM / composer
}

const F = (label: string, value: number | string | null, display: string, tag: Tag, source?: string): Fact => ({ label, value, display, tag, source });

export interface ToolDef {
  name: string;
  description: string;
  parameters: Record<string, unknown>;
  run: (ctx: Ctx, args: any) => Promise<Evidence> | Evidence;
}

const obj = (props: Record<string, unknown> = {}, required: string[] = []) => ({ type: "object", properties: props, required });

export const TOOLS: ToolDef[] = [
  {
    name: "get_target_status",
    description: "North-star (unique verified external visitors) actual vs target in force, gap, % of target, plan base/stretch targets and model forecasts.",
    parameters: obj(),
    run: (ctx) => {
      const t = targetStatus(ctx.s, ctx.plan);
      const n = t.northStar, p = t.plan;
      const facts: Fact[] = [
        F("As-of date", ctx.s.asOf, ctx.s.asOf.replace("T", " "), "OBSERVED"),
        F("Unique verified external visitors (actual)", n.actual, n.actual === null ? "not observable yet" : num(n.actual), "CALCULATED", "att_checkins"),
        ...(n.projectedIfPreEvent !== null ? [F("Projected visitors (pre-event)", n.projectedIfPreEvent, num(n.projectedIfPreEvent), "MODELLED" as Tag, n.projectionMethod ?? undefined)] : []),
        F(`Visitor target (${n.targetVersion ?? "none"})`, n.target, num(n.target), "OBSERVED", "att_targets"),
        F("Gap to target", n.gap, num(n.gap), "CALCULATED"),
        F("% of target achieved", n.pctOfTarget, pct(n.pctOfTarget), "CALCULATED"),
        F("2025 baseline visitors", p.baseline2025, num(p.baseline2025), "OBSERVED", "plan_targets"),
        F("Next-edition base target", p.baseTarget, num(p.baseTarget), "DECISION", "plan_targets"),
        F("Next-edition stretch target", p.stretchTarget, num(p.stretchTarget), "DECISION", "plan_targets"),
        F("Base forecast", p.baseForecast, num(p.baseForecast), "MODELLED"),
        F("Stretch forecast", p.stretchForecast, num(p.stretchForecast), "MODELLED"),
        F("Required incremental visitors (base vs 2025)", p.requiredIncrementalBase, num(p.requiredIncrementalBase), "CALCULATED"),
        F("Required incremental visitors (stretch vs 2025)", p.requiredIncrementalStretch, num(p.requiredIncrementalStretch), "CALCULATED"),
      ];
      return { tool: "get_target_status", args: {}, title: "Target status", available: true, facts, raw: t };
    },
  },
  {
    name: "get_funnel_metrics",
    description: "Funnel volumes and stage conversions as of the selected date: reach (not unique), identified, registered, confirmed, came, walk-ins, visitors; totals for spend, cost per registrant and cost per verified visitor.",
    parameters: obj(),
    run: (ctx) => {
      const f = funnel(ctx.s);
      const t = totals(ctx.s);
      const facts: Fact[] = f.stages.map((st) => F(st.label, st.value, st.value === null ? "not observable yet" : num(st.value), st.tag as Tag, st.note));
      facts.push(F("Registered → confirmed", f.rates.registeredToConfirmed, pct(f.rates.registeredToConfirmed), "CALCULATED"));
      facts.push(F("Confirmed → came", f.rates.confirmedToCame, pct(f.rates.confirmedToCame), "CALCULATED"));
      facts.push(F("Identified → registered", f.rates.identifiedToRegistered, pct(f.rates.identifiedToRegistered), "CALCULATED"));
      facts.push(F("Total spend (net of credits)", t.spend, inr(t.spend), "CALCULATED", "att_daily_marketing"));
      facts.push(F("Cost per registrant (blended)", t.costPerRegistration, inr(t.costPerRegistration), "CALCULATED"));
      facts.push(F("Cost per verified visitor (blended)", t.costPerVisitor, inr(t.costPerVisitor), "CALCULATED"));
      return { tool: "get_funnel_metrics", args: {}, title: "Funnel", available: true, facts, raw: { funnel: f, totals: t } };
    },
  },
  {
    name: "get_campaign_metrics",
    description: "Per-campaign KPIs: spend, registrants, confirmed, visitors, show-up, cost per registrant, cost per verified visitor, contribution, brochure share, sample size. Optional campaign_id (C01..C07, N01).",
    parameters: obj({ campaign_id: { type: "string", description: "Campaign ID, e.g. C04" } }),
    run: (ctx, a) => {
      const cms = campaignMetrics(ctx.s).filter((c) => c.hasHistory || c.campaignId === a?.campaign_id);
      const sel = a?.campaign_id ? cms.filter((c) => c.campaignId === a.campaign_id) : cms;
      const facts: Fact[] = [];
      for (const c of sel.slice(0, a?.campaign_id ? 1 : 0)) {
        facts.push(F(`${c.name}: spend`, c.spend, inr(c.spend), "CALCULATED"));
        facts.push(F(`${c.name}: registrants`, c.registrations, num(c.registrations), "CALCULATED"));
        facts.push(F(`${c.name}: confirmed`, c.confirmed, num(c.confirmed), "CALCULATED"));
        facts.push(F(`${c.name}: verified visitors`, c.visitors, num(c.visitors), "CALCULATED"));
        facts.push(F(`${c.name}: show-up (visitors / registrants)`, c.showUpRate, pct(c.showUpRate), "CALCULATED"));
        facts.push(F(`${c.name}: cost per registrant`, c.costPerRegistration, inr(c.costPerRegistration), "CALCULATED"));
        facts.push(F(`${c.name}: cost per verified visitor`, c.costPerVisitor, inr(c.costPerVisitor), "CALCULATED"));
        facts.push(F(`${c.name}: share of all visitors`, c.contribution, pct(c.contribution), "CALCULATED"));
        facts.push(F(`${c.name}: brochure share`, c.brochureShare, pct(c.brochureShare), "CALCULATED"));
        facts.push(F(`${c.name}: sample`, c.sample, `${c.sample} (n = ${c.registrations})`, "CALCULATED"));
      }
      return {
        tool: "get_campaign_metrics",
        args: a ?? {},
        title: a?.campaign_id ? `Campaign ${a.campaign_id}` : "Campaign metrics",
        available: sel.length > 0,
        facts,
        table: {
          columns: ["Campaign", "Spend", "Registrants", "Confirmed", "Visitors", "Show-up", "₹/registrant", "₹/visitor", "Share of visitors", "Sample"],
          rows: sel.map((c) => [c.name, inr(c.spend), c.registrations, c.confirmed, c.visitors, pct(c.showUpRate), inr(c.costPerRegistration), inr(c.costPerVisitor), pct(c.contribution), c.sample]),
        },
        notes: ["Attribution = registration campaign_id. Association only, not causal."],
        raw: sel,
      };
    },
  },
  {
    name: "compare_campaigns",
    description: "Rank campaigns with at least a medium sample by a metric. metric: cost_per_visitor | show_up | cost_per_registrant | contribution | brochure_share. order: best | worst.",
    parameters: obj({ metric: { type: "string", enum: ["cost_per_visitor", "show_up", "cost_per_registrant", "contribution", "brochure_share"] }, order: { type: "string", enum: ["best", "worst"] } }),
    run: (ctx, a) => {
      const metric = a?.metric ?? "cost_per_visitor";
      const order = a?.order ?? "best";
      const nMed = ctx.s.assumptions.min_n_medium ?? 100;
      const get: Record<string, (c: any) => number | null> = {
        cost_per_visitor: (c) => c.costPerVisitor,
        show_up: (c) => c.showUpRate,
        cost_per_registrant: (c) => c.costPerRegistration,
        contribution: (c) => c.contribution,
        brochure_share: (c) => c.brochureShare,
      };
      const lowerBetter = metric === "cost_per_visitor" || metric === "cost_per_registrant";
      const cms = campaignMetrics(ctx.s).filter((c) => c.registrations >= nMed && get[metric](c) !== null);
      const excluded = campaignMetrics(ctx.s).filter((c) => c.hasHistory && c.registrations < nMed).map((c) => c.name);
      const sorted = [...cms].sort((x, y) => (lowerBetter ? 1 : -1) * ((get[metric](x) ?? 0) - (get[metric](y) ?? 0)));
      if (order === "worst") sorted.reverse();
      const fmt = (v: number | null) => (metric.startsWith("cost") ? inr(v) : pct(v));
      const facts = sorted.map((c, i) => F(`#${i + 1} ${c.name}`, get[metric](c), `${fmt(get[metric](c))} (n = ${c.registrations}; show-up ${pct(c.showUpRate)}; ₹/visitor ${inr(c.costPerVisitor)})`, "CALCULATED"));
      return {
        tool: "compare_campaigns",
        args: { metric, order },
        title: `Campaigns ranked by ${metric.replace(/_/g, " ")} (${order} first)`,
        available: sorted.length > 0,
        facts,
        notes: [`Only campaigns with >= ${nMed} registrants are ranked.${excluded.length ? " Excluded: " + excluded.join(", ") + "." : ""}`, "Attribution is observational."],
        raw: { metric, order, ranking: sorted.map((c) => ({ id: c.campaignId, name: c.name, value: get[metric](c), n: c.registrations, showUp: c.showUpRate, cpv: c.costPerVisitor, cpr: c.costPerRegistration, sample: c.sample })) },
      };
    },
  },
  {
    name: "get_campaign_diagnosis",
    description: "Per campaign: efficient? scalable? downstream attendance? expensive? sample sufficient? evidence type and decision (SCALE/TEST/OPTIMIZE/STOP).",
    parameters: obj({ campaign_id: { type: "string" } }),
    run: (ctx, a) => {
      const d = diagnosis(ctx.s).filter((x) => !a?.campaign_id || x.campaignId === a.campaign_id);
      const yn = (v: boolean | null) => (v === null ? "unknown" : v ? "yes" : "no");
      return {
        tool: "get_campaign_diagnosis",
        args: a ?? {},
        title: "Campaign diagnosis",
        available: d.length > 0,
        facts: d.map((x) => F(x.name, x.decision, `${x.decision}: ${x.why}`, "CALCULATED")),
        table: { columns: ["Campaign", "Efficient", "Scalable", "Downstream attendance", "Expensive", "Sample sufficient", "Decision"], rows: d.map((x) => [x.name, yn(x.efficient), yn(x.scalable), yn(x.downstreamAttendance), yn(x.expensive), x.sampleSufficient, x.decision]) },
        notes: ["Evidence is observational (registration-source attribution); no campaign has a control group."],
        raw: d,
      };
    },
  },
  {
    name: "get_bet_status",
    description: "Five-bet control panel: computed SCALE / OPTIMIZE / STOP / INSUFFICIENT_DATA status per bet from threshold rules, current value, thresholds and recommended action. Optional bet_id B1..B5.",
    parameters: obj({ bet_id: { type: "string" } }),
    run: (ctx, a) => {
      const st = betStates(ctx.s).filter((b) => !a?.bet_id || b.betId === a.bet_id);
      const fmtV = (b: any) => (b.value === null ? "cannot be calculated" : b.unit === "INR" ? inr(b.value) : b.unit === "share" ? pct(b.value) : num(b.value, 1));
      return {
        tool: "get_bet_status",
        args: a ?? {},
        title: "Bet status",
        available: st.length > 0,
        facts: st.map((b) => F(`${b.betId} ${b.name}`, b.status, `${b.status}: ${b.metricLabel} = ${fmtV(b)}. Scale ${b.scaleRule}; stop ${b.stopRule}. Action: ${b.action}`, b.value === null ? "ASSUMED" : "CALCULATED")),
        raw: st,
      };
    },
  },
  {
    name: "get_budget_allocation",
    description: "Current (observed 2025 spend) vs recommended (plan) budget per bet, change, modelled incremental visitors, cost per incremental visitor, confidence and status.",
    parameters: obj(),
    run: (ctx) => {
      const ba = budgetAllocation(ctx.plan);
      const sts = betStates(ctx.s);
      ba.forEach((b) => (b.status = sts.find((x) => x.betId === b.betId)?.status ?? b.status));
      return {
        tool: "get_budget_allocation",
        args: {},
        title: "Budget allocation by bet (MODELLED)",
        available: true,
        facts: ba.map((b) => F(`${b.betId} ${b.name}`, b.recommendedBudget, `${inr(b.currentBudget)} → ${inr(b.recommendedBudget)}; ${num(b.expectedIncrementalVisitors)} visitors; ${b.costLabel} ${inr(b.costPerIncrementalVisitor)}; confidence ${b.confidence}`, "MODELLED")),
        raw: ba,
      };
    },
  },
  {
    name: "get_pacing",
    description: "Weekly sign-up pacing: actual vs expected cumulative sign-ups, pacing index, alert if below threshold for N consecutive checks, projected final sign-ups.",
    parameters: obj(),
    run: (ctx) => {
      const p = pacing(ctx.s);
      const l = p.latest;
      return {
        tool: "get_pacing",
        args: {},
        title: "Pacing",
        available: !!l,
        facts: l
          ? [
              F("Latest checkpoint", l.label, `${l.label} (${l.at.slice(0, 10)})`, "CALCULATED"),
              F("Actual cumulative sign-ups", l.actual, num(l.actual), "CALCULATED"),
              F("Expected cumulative sign-ups", l.expected, num(l.expected), "CALCULATED", `registration goal ${l.goal} x curve ${pct(l.share)}`),
              F("Pacing index", l.index, num(l.index, 2), "CALCULATED"),
              F("Alert threshold", p.threshold, `< ${p.threshold} for ${p.weeksRequired} checks`, "DECISION"),
              F("Pacing alert", p.alert ? "ON" : "OFF", p.alert ? "ON" : "OFF", "CALCULATED"),
              F("Projected final sign-ups at current pace", p.projectedFinalSignups, num(p.projectedFinalSignups), "MODELLED"),
            ]
          : [],
        table: { columns: ["Checkpoint", "Actual", "Expected", "Index"], rows: p.points.filter((x) => x.expected).map((x) => [x.label, x.actual, Math.round(x.expected!), x.index === null ? null : Number(x.index.toFixed(2))]) },
        notes: [p.note],
        raw: p,
      };
    },
  },
  {
    name: "identify_bottleneck",
    description: "Weakest funnel stage: recoverable people vs the best campaign's stage rate, with the campaigns driving the loss.",
    parameters: obj(),
    run: (ctx) => {
      const bn = bottleneck(ctx.s);
      return {
        tool: "identify_bottleneck",
        args: {},
        title: "Funnel bottleneck",
        available: !!bn.bottleneck,
        facts: bn.stages.map((st) => F(st.label, st.rate, `${pct(st.rate)} (${num(st.output)} of ${num(st.input)}); best campaign ${st.benchmarkCampaign ?? "n/a"} ${pct(st.benchmark)}; recoverable ${num(st.recoverable)} people`, "CALCULATED")),
        notes: [bn.method, ...(bn.attendanceObservable ? [] : ["Show-up stage excluded: attendance not observable before the event."])],
        raw: bn,
      };
    },
  },
  {
    name: "run_scenario",
    description: "MODELLED what-if on the next-edition plan. Args: moves [{from,to,amount}], budgets {campaign_id: rupees}, campaign_pct_change {campaign_id, pct}, total_budget, conversion_change_pct, show_up_change_pts, show_lift_pts, m, target, audience_size, kind base|stretch.",
    parameters: obj({
      moves: { type: "array", items: { type: "object", properties: { from: { type: "string" }, to: { type: "string" }, amount: { type: "number" } } } },
      budgets: { type: "object" },
      campaign_pct_change: { type: "object", properties: { campaign_id: { type: "string" }, pct: { type: "number" } } },
      total_budget: { type: "number" },
      conversion_change_pct: { type: "number" },
      show_up_change_pts: { type: "number" },
      show_lift_pts: { type: "number" },
      m: { type: "number" },
      target: { type: "number" },
      audience_size: { type: "number" },
      kind: { type: "string", enum: ["base", "stretch"] },
    }),
    run: (ctx, a) => {
      const input: ScenarioInput = {
        kind: a?.kind ?? "base",
        moves: a?.moves,
        budgets: a?.budgets ? { ...a.budgets } : undefined,
        totalBudget: a?.total_budget ?? null,
        conversionChangePct: a?.conversion_change_pct,
        showUpChangePts: a?.show_up_change_pts,
        showLiftPts: a?.show_lift_pts ?? null,
        m: a?.m ?? null,
        target: a?.target ?? null,
        audienceSize: a?.audience_size ?? null,
      };
      if (a?.campaign_pct_change?.campaign_id) {
        const p = ctx.plan.plan.find((x) => x.campaign_id === a.campaign_pct_change.campaign_id);
        if (p) input.budgets = { ...(input.budgets ?? {}), [p.campaign_id]: Number(p.budget_inr) * (1 + Number(a.campaign_pct_change.pct) / 100) };
      }
      const r = scenario(ctx.plan, input);
      const e = r.expected;
      const facts: Fact[] = [
        F("Label", r.label, r.label, "MODELLED"),
        F("Expected registrations", e.registrations, num(e.registrations), "MODELLED"),
        F("Expected confirmed", e.confirmed, num(e.confirmed), "MODELLED"),
        F("Expected visitors", e.visitors, num(e.visitors), "MODELLED"),
        F("Plan reference visitors", r.planReference.visitors, num(r.planReference.visitors), "MODELLED"),
        F("Change vs plan", e.incrementalVsPlan, num(e.incrementalVsPlan, 1), "MODELLED"),
        F("Incremental vs 2025 baseline", e.incrementalVsBaseline2025, num(e.incrementalVsBaseline2025), "MODELLED"),
        F("Target", e.target, num(e.target), "DECISION"),
        F("Target gap", e.targetGap, num(e.targetGap), "MODELLED"),
        F("Cost per visitor", e.costPerVisitor, inr(e.costPerVisitor), "MODELLED"),
        F("Budget allocated", e.budgetAllocated, inr(e.budgetAllocated), "CALCULATED"),
        F("Budget remaining", e.budgetRemaining, inr(e.budgetRemaining), "CALCULATED"),
        F("Diminishing-returns m", r.assumptionsUsed.m, `${r.assumptionsUsed.m}x`, "ASSUMED"),
      ];
      return { tool: "run_scenario", args: a ?? {}, title: "Scenario (MODELLED, not observed)", available: true, facts, notes: r.warnings, raw: r };
    },
  },
  {
    name: "recommend_allocation",
    description: "Where should the next ₹X go? Greedy marginal allocation over the model, respecting caps, bet status and confidence. Arg: amount (rupees).",
    parameters: obj({ amount: { type: "number" } }, ["amount"]),
    run: (ctx, a) => {
      const amount = Number(a?.amount ?? 0);
      const r = recommendAllocation(ctx.plan, amount);
      const facts: Fact[] = [
        ...r.lines.map((l) => F(`${l.name}`, l.amount, `${inr(l.amount)} → ~${num(l.expectedVisitors)} visitors (marginal ${inr(l.marginalCostPerVisitor)}/visitor; observed ₹/registrant ${inr(l.observedCostPerRegistrant)}, show-up ${pct(l.observedShowUp)})`, "MODELLED")),
        F("Expected incremental visitors", r.expectedIncrementalVisitors, num(r.expectedIncrementalVisitors), "MODELLED"),
        F("Cost per incremental visitor", r.costPerIncrementalVisitor, inr(r.costPerIncrementalVisitor), "MODELLED"),
        F("Confidence", r.confidence, r.confidence ?? "n/a", "ASSUMED"),
        F("Unplaced", r.unplaced, inr(r.unplaced), "CALCULATED"),
      ];
      return { tool: "recommend_allocation", args: { amount }, title: `Next ${inr(amount)} (MODELLED)`, available: r.placed > 0, facts, notes: [r.method, r.caveat, ...r.notes], raw: r };
    },
  },
  {
    name: "get_experiments",
    description: "Experiments with hypothesis, arms, thresholds, status and evaluation (significance, MDE, 'directional only' when sample is small).",
    parameters: obj({ experiment_id: { type: "string" } }),
    run: (ctx, a) => {
      const ex = ctx.s.experiments.filter((e) => !a?.experiment_id || e.experiment_id === a.experiment_id);
      const evals = ex.map((e) => ({ e, ev: evaluateExperiment(ctx.s, e.experiment_id) }));
      return {
        tool: "get_experiments",
        args: a ?? {},
        title: "Experiments",
        available: ex.length > 0,
        facts: evals.map(({ e, ev }) => F(`${e.experiment_id} ${e.name}`, e.status, `${e.status}; KPI: ${e.primary_kpi}; success: ${e.success_threshold}; stop: ${e.stop_threshold}. ${ev?.verdict}`, ev?.hasResults ? "CALCULATED" : "ASSUMED")),
        raw: evals,
      };
    },
  },
  {
    name: "get_alerts",
    description: "Active alerts (pacing, cost, show-up, budget, capacity, data quality) with severity, current value, threshold, diagnosis and action.",
    parameters: obj(),
    run: (ctx) => {
      const al = alerts(ctx.s, ctx.plan);
      return { tool: "get_alerts", args: {}, title: "Alerts", available: true, facts: al.map((x) => F(`[${x.severity}] ${x.metric}`, x.current, `${x.current} (threshold ${x.threshold}). ${x.diagnosis} Action: ${x.action}`, "CALCULATED")), raw: al };
    },
  },
  {
    name: "get_tasks",
    description: "Execution tasks with owner, deadline, priority, status, related campaign/bet and reason.",
    parameters: obj({ status: { type: "string" } }),
    run: (ctx, a) => {
      const t = ctx.s.tasks.filter((x) => !a?.status || x.status === a.status);
      return { tool: "get_tasks", args: a ?? {}, title: "Tasks", available: true, facts: t.slice(0, 20).map((x) => F(`#${x.task_id} ${x.title}`, x.status, `${x.status}; owner ${x.owner ?? "-"}; due ${x.deadline ?? "-"}; ${x.priority}`, "OBSERVED")), raw: t };
    },
  },
  {
    name: "propose_task",
    description: "Draft a task for the user to confirm (nothing is saved until they click Confirm). Fields: title, owner, deadline (YYYY-MM-DD), priority, campaign_id, bet_id, reason (cite the signal).",
    parameters: obj({ title: { type: "string" }, owner: { type: "string" }, deadline: { type: "string" }, priority: { type: "string" }, campaign_id: { type: "string" }, bet_id: { type: "string" }, reason: { type: "string" } }, ["title", "reason"]),
    run: (_ctx, a) => ({ tool: "propose_task", args: a, title: "Proposed task (awaiting confirmation)", available: true, facts: [F("Title", a.title, a.title, "DECISION"), F("Owner", a.owner ?? null, a.owner ?? "-", "DECISION"), F("Deadline", a.deadline ?? null, a.deadline ?? "-", "DECISION"), F("Reason", a.reason, a.reason, "CALCULATED")], raw: a }),
  },
  {
    name: "check_data_availability",
    description: "Check whether the dataset can answer a topic: cash_collected, causal_incrementality, sponsor_activation_uplift, unique_reach, demographics, ticket_revenue, actual_venue_capacity. Always call this before answering such questions.",
    parameters: obj({ topic: { type: "string" } }, ["topic"]),
    run: async (ctx, a) => {
      const d = DATA_AVAILABILITY.find((x) => x.topic === a?.topic);
      const facts: Fact[] = [];
      if (a?.topic === "cash_collected") {
        const v = await sponsorReported(ctx);
        facts.push(F("Reported confirmed sponsor value (NOT cash)", v.value, inr(v.value), "OBSERVED", "sp_opportunity_history latest stage = partner_confirmed"));
        facts.push(F("Confirmed partnerships", v.count, num(v.count), "CALCULATED"));
      }
      if (a?.topic === "causal_incrementality") {
        const cms = campaignMetrics(ctx.s).filter((c) => c.hasHistory && c.visitors !== null);
        for (const c of cms) facts.push(F(`${c.name}: attributed visitors (association)`, c.visitors, num(c.visitors), "CALCULATED"));
      }
      return { tool: "check_data_availability", args: a ?? {}, title: "Data availability", available: d ? d.available : true, facts, notes: d ? [d.explanation, ...(d.proxy ? [`Closest available proxy: ${d.proxy}.`] : [])] : ["Topic not in the availability registry."], raw: d };
    },
  },
  {
    name: "get_metric_definition",
    description: "Definition, formula, source, grain and caveat for a metric from the data dictionary.",
    parameters: obj({ metric: { type: "string" } }, ["metric"]),
    run: (_ctx, a) => {
      const q = String(a?.metric ?? "").toLowerCase();
      const d = DICTIONARY.find((m) => m.key === q || m.metric.toLowerCase().includes(q) || m.aliases.some((x) => q.includes(x)));
      return { tool: "get_metric_definition", args: a ?? {}, title: d ? d.metric : "Unknown metric", available: !!d, facts: d ? [F("Definition", d.definition, d.definition, "DECISION"), F("Formula", d.formula, d.formula, "DECISION"), F("Source", d.source, d.source, "OBSERVED"), F("Caveat", d.caveat, d.caveat, "DECISION")] : [], raw: d };
    },
  },
  {
    name: "get_assumptions",
    description: "All model assumptions with value, tag (ASSUMED/EXTERNAL/DECISION), source and sensitivity.",
    parameters: obj(),
    run: (ctx) => ({ tool: "get_assumptions", args: {}, title: "Assumptions", available: true, facts: ctx.s.assumptionRows.map((r) => F(r.label, Number(r.value), `${r.value} ${r.unit ?? ""}`.trim(), r.tag as Tag, r.source ?? undefined)), raw: ctx.s.assumptionRows }),
  },
  {
    name: "get_data_quality",
    description: "Duplicate IDs ignored, negative spend rows, non-external people, check-ins that do not count.",
    parameters: obj(),
    run: (ctx) => {
      const d = ctx.s.dq.duplicates;
      const b = base(ctx.s);
      const facts: Fact[] = Object.entries(d).map(([k, v]) => F(`${k}: duplicate rows ignored`, v.duplicateRows, `${v.duplicateRows} of ${v.raw}`, "CALCULATED"));
      facts.push(F("Negative spend rows (credits)", totals(ctx.s).negativeSpendRows, num(totals(ctx.s).negativeSpendRows), "CALCULATED"));
      facts.push(F("External people", b.allExternal, num(b.allExternal), "CALCULATED"));
      facts.push(F("Non-external people excluded", ctx.s.people.length - b.allExternal, num(ctx.s.people.length - b.allExternal), "CALCULATED"));
      return { tool: "get_data_quality", args: {}, title: "Data quality", available: true, facts, raw: d };
    },
  },
];

const SPONSOR_TOOLS: ToolDef[] = [
  {
    name: "get_sponsor_pipeline",
    description: "Sponsor funnel and pipeline as of the selected date: companies identified, contacted, responded, interested, meetings, qualified, proposals, negotiation, won, lost; open proposed value, weighted pipeline (historical stage win rate), reported confirmed value, targets. Cash collected is NOT recorded.",
    parameters: obj(),
    run: async (ctx) => {
      const x = await sponsorIntel(ctx.db, ctx.s.asOf);
      const c = x.counts, v = x.values;
      const facts: Fact[] = [
        ...x.funnel.map((f) => F(f.label, f.value, num(f.value), "CALCULATED" as Tag, "sp_* tables, deduplicated, as of date")),
        F("Open opportunities", c.open, num(c.open), "CALCULATED"),
        F("In negotiation", c.negotiation, num(c.negotiation), "CALCULATED"),
        F("Lost or withdrawn", c.lost, num(c.lost), "CALCULATED"),
        F("Open pipeline (proposed value, not confirmed)", v.openPipeline, inr(v.openPipeline), "OBSERVED", "sp_opportunity_history.proposed_value_inr"),
        F("Weighted pipeline", v.weightedPipeline, inr(v.weightedPipeline), "CALCULATED", v.weightedNote),
        F("Reported confirmed value (signed, NOT cash)", v.confirmedReported, inr(v.confirmedReported), "OBSERVED", "confirmed_value_inr at partner_confirmed"),
        F("Cash collected", null, "not recorded in the dataset", "OBSERVED"),
      ];
      if (x.target) {
        facts.push(F(`Qualified brands goal (${x.target.version})`, x.target.qualifiedGoal, num(x.target.qualifiedGoal), "OBSERVED", "sp_targets"));
        facts.push(F(`Confirmed partnerships goal (${x.target.version})`, x.target.confirmedGoal, num(x.target.confirmedGoal), "OBSERVED", "sp_targets"));
      }
      for (const st of x.stages) if (st.winRate !== null && st.key !== "partner_confirmed" && st.key !== "lost") facts.push(F(`Historical win rate from ${st.stage}`, st.winRate, pct(st.winRate), "CALCULATED", `${st.winRateN} closed opportunities`));
      return { tool: "get_sponsor_pipeline", args: {}, title: "Sponsor pipeline", available: true, facts, notes: [v.cashNote], table: { columns: ["Stage", "Opportunities", "Proposed value", "Confirmed value"], rows: x.stages.map((st) => [st.stage, st.count, inr(st.proposedValue), inr(st.confirmedValue)]) }, raw: x };
    },
  },
  {
    name: "get_sponsor_companies",
    description: "Company-level sponsor list with derived status (Interested, Meeting Scheduled, Proposal Sent, Negotiation, Won, Lost, Contacted), interest level, stage, value, owner, next action, follow-up flag. Optional filter: name, status, interest (High/Medium/Low), industry, follow_up (true).",
    parameters: obj({ name: { type: "string" }, status: { type: "string" }, interest: { type: "string" }, industry: { type: "string" }, follow_up: { type: "boolean" }, limit: { type: "number" } }),
    run: async (ctx, a) => {
      const x = await sponsorIntel(ctx.db, ctx.s.asOf);
      let rows = x.companies;
      if (a?.name) rows = rows.filter((c) => String(c.name).toLowerCase().includes(String(a.name).toLowerCase()));
      if (a?.status) rows = rows.filter((c) => String(a.status).toLowerCase().split(",").some((s0) => c.status.toLowerCase() === s0.trim()));
      if (a?.interest) rows = rows.filter((c) => c.interest.toLowerCase() === String(a.interest).toLowerCase());
      if (a?.industry) rows = rows.filter((c) => String(c.industry).toLowerCase().includes(String(a.industry).toLowerCase()));
      if (a?.follow_up) rows = rows.filter((c) => c.followUp);
      const order = ["Negotiation", "Proposal Sent", "Meeting Scheduled", "Interested", "Won", "Contacted", "Lost", "Opted out", "Not contacted"];
      rows = [...rows].sort((p, q) => order.indexOf(p.status) - order.indexOf(q.status) || (q.expectedValue ?? 0) - (p.expectedValue ?? 0));
      const lim = Math.min(Number(a?.limit ?? 12), 25);
      const facts: Fact[] = [F("Companies matching", rows.length, num(rows.length), "CALCULATED"), F("Follow-up threshold (days without activity)", 14, "14", "DECISION")];
      for (const c of rows.slice(0, lim)) facts.push(F(`${c.name} (${c.industry})`, c.expectedValue, `${c.status}${c.stage ? ` · ${c.stage}` : ""}${c.expectedValue !== null ? ` · ${inr(c.expectedValue)}` : ""} · owner ${c.owner}`, "CALCULATED"));
      return { tool: "get_sponsor_companies", args: a ?? {}, title: "Sponsor companies", available: true, facts, notes: [x.definitions.interested, "Status and interest level are derived from interaction, qualification and opportunity history (rules shown on the Sponsor Intelligence page)."], raw: rows.slice(0, 25) };
    },
  },
  {
    name: "get_sponsor_industries",
    description: "Sponsor interest by industry: companies, interested companies, opportunities, wins, open and confirmed value.",
    parameters: obj(),
    run: async (ctx) => {
      const x = await sponsorIntel(ctx.db, ctx.s.asOf);
      const facts: Fact[] = [];
      for (const i of x.industries) {
        facts.push(F(`${i.industry}: interested companies`, i.interested, `${num(i.interested)} of ${num(i.companies)}`, "CALCULATED"));
        facts.push(F(`${i.industry}: won`, i.won, num(i.won), "CALCULATED"));
        facts.push(F(`${i.industry}: confirmed value (reported)`, i.confirmedValue, inr(i.confirmedValue), "OBSERVED"));
      }
      return { tool: "get_sponsor_industries", args: {}, title: "Sponsor interest by industry", available: true, facts, raw: x.industries };
    },
  },
  {
    name: "get_sponsor_campaigns",
    description: "Sponsor outreach campaigns compared: brands touched, positive responses, meetings, opportunities, wins, reported confirmed value.",
    parameters: obj(),
    run: async (ctx) => {
      const x = await sponsorIntel(ctx.db, ctx.s.asOf);
      const rows = [...x.campaigns].sort((p, q) => q.won - p.won || q.confirmedValue - p.confirmedValue);
      const facts: Fact[] = rows.map((c) => F(c.name, c.won, `${num(c.won)} won of ${num(c.opportunities)} opportunities · ${inr(c.confirmedValue)} reported · ${num(c.positive)} positive responses`, "CALCULATED"));
      return { tool: "get_sponsor_campaigns", args: {}, title: "Sponsor outreach campaigns", available: true, facts, raw: rows };
    },
  },
  {
    name: "get_trend",
    description: "Registration trend for the selected date: weekly cumulative registrations and confirmed, last 7 days vs previous 7 days, and per-campaign registrations in the last 14 days.",
    parameters: obj({ campaign_id: { type: "string" } }),
    run: (ctx, a) => {
      const sel = { campaigns: a?.campaign_id ? [String(a.campaign_id)] : null, from: null };
      const tr = trends(ctx.s, sel);
      const m = tr.momentum;
      const facts: Fact[] = [
        F("Registrations, last 7 days", m.last7, num(m.last7), "CALCULATED", `window ending ${m.windowEnd}`),
        F("Registrations, previous 7 days", m.prev7, num(m.prev7), "CALCULATED"),
        F("Change, last 7 vs previous 7 days", m.change, m.change === null ? "n/a" : `${m.change >= 0 ? "+" : ""}${pct(m.change)}`, "CALCULATED"),
      ];
      const pts = tr.weekly.filter((w) => w.label.startsWith("T-"));
      for (let i = Math.max(1, pts.length - 4); i < pts.length; i++) facts.push(F(`New registrations in week to ${pts[i].label}`, pts[i].registered - pts[i - 1].registered, num(pts[i].registered - pts[i - 1].registered), "CALCULATED"));
      if (!a?.campaign_id) {
        const end = m.windowEnd;
        const cut = new Date(end + "T00:00:00Z"); cut.setUTCDate(cut.getUTCDate() - 14);
        const cutD = cut.toISOString().slice(0, 10);
        for (const c of campaignMetrics(ctx.s).filter((x) => x.hasHistory)) {
          const t2 = trends(ctx.s, { campaigns: [c.campaignId], from: cutD }).momentum;
          facts.push(F(`${c.name}: last 7 vs previous 7 days`, t2.last7 - t2.prev7, `${num(t2.last7)} vs ${num(t2.prev7)}`, "CALCULATED"));
        }
      }
      return { tool: "get_trend", args: a ?? {}, title: "Registration trend", available: true, facts, notes: [m.note], raw: tr };
    },
  },
  {
    name: "get_campaign_priority",
    description: "Campaign prioritisation: 0-100 priority score (efficiency, volume, downstream quality, evidence) with SCALE / TEST / OPTIMIZE / STOP decision and reasons.",
    parameters: obj(),
    run: (ctx) => {
      const p = campaignPerformance(ctx.s);
      const facts: Fact[] = p.rows.map((r) => F(`${r.name} priority score`, r.score, `${r.score}/100 · ${r.decision} · ${r.unitLabel.toLowerCase()} ${inr(r.unitCost)}`, "CALCULATED"));
      return { tool: "get_campaign_priority", args: {}, title: "Campaign priority", available: true, facts, notes: [p.method, p.caveat], raw: p };
    },
  },
];
TOOLS.push(...SPONSOR_TOOLS);

export async function sponsorReported(ctx: Ctx) {
  const rows = await ctx.db.query<any>("SELECT history_id, opportunity_id, stage, confirmed_value_inr, effective_at FROM sp_opportunity_history ORDER BY _row_id");
  const seen = new Set<string>();
  const latest = new Map<string, any>();
  for (const r of rows) {
    if (seen.has(r.history_id)) continue;
    seen.add(r.history_id);
    const prev = latest.get(r.opportunity_id);
    if (!prev || `${r.effective_at}|${r.history_id}` > `${prev.effective_at}|${prev.history_id}`) latest.set(r.opportunity_id, r);
  }
  const conf = [...latest.values()].filter((r) => r.stage === "partner_confirmed");
  return { value: conf.reduce((t, r) => t + Number(r.confirmed_value_inr ?? 0), 0), count: conf.length };
}

export function getTool(name: string) {
  return TOOLS.find((t) => t.name === name);
}

export async function runTool(ctx: Ctx, name: string, args: any): Promise<Evidence> {
  const t = getTool(name);
  if (!t) return { tool: name, args, title: "Unknown tool", available: false, facts: [], notes: [`Tool ${name} is not allowed.`] };
  return await t.run(ctx, args ?? {});
}

export { forecasts, campaignName };
