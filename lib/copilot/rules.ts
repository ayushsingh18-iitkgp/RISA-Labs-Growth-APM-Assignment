/**
 * Grounded rule-based copilot: intent detection -> allowed tool(s) -> evidence -> composed answer.
 * Used on its own when no LLM key is configured, and always for policy checks (refusals) and as
 * the fallback when an LLM draft fails number validation.
 * Every number in a composed answer is read from an Evidence object returned by a tool.
 */
import type { Ctx } from "../engine/context";
import { DATA_AVAILABILITY } from "../engine/dictionary";
import { nowIso } from "../time";
import { runTool, type Evidence, type Fact } from "./tools";
import { inr, num, pct, signed } from "./format";
import { sponsorIntel } from "../engine/sponsor";

export interface ConvState {
  lastIntent?: string;
  campaignId?: string;
  betId?: string;
  lastScenario?: { args: any; desc: string; delta: number; visitors: number; reference: number; campaignId?: string };
  lastRanking?: { metric: string; ids: string[] };
  lastAmount?: number;
}

export interface CopilotAnswer {
  mode: "grounded-rules" | "gemini" | "gemini-fallback";
  intent: string;
  answer: string;
  sections: { calculation?: string; diagnosis?: string; recommendation?: string; confidence?: "High" | "Medium" | "Low"; caveat?: string };
  evidence: Evidence[];
  refusal?: { topic: string; reason: string };
  proposedAction?: { type: "create_task"; payload: Record<string, any> };
  state: ConvState;
  validation?: { passed: boolean; checked: number; unverified: string[]; note?: string };
}

/* ------------------------------------------------------------------ */
/* Entity extraction                                                    */
/* ------------------------------------------------------------------ */
const CAMPAIGN_ALIASES: [RegExp, string][] = [
  [/college|partnership|\bclubs?\b/i, "C04"],
  [/ambassador/i, "C01"],
  [/creator|influencer/i, "C03"],
  [/paid( social)?|social ads?|\bads\b|instagram|meta ads/i, "C02"],
  [/referr|friend/i, "C05"],
  [/organic|\bsearch\b|\bseo\b/i, "C06"],
  [/communit/i, "C07"],
  [/whatsapp|reconfirm/i, "N01"],
];

export function findCampaigns(text: string): string[] {
  const hits: { id: string; at: number }[] = [];
  for (const [re, id] of CAMPAIGN_ALIASES) {
    const m = text.match(re);
    if (m && m.index !== undefined && !hits.find((h) => h.id === id)) hits.push({ id, at: m.index });
  }
  const idm = text.match(/\b([CN]0\d)\b/gi);
  if (idm) for (const x of idm) if (!hits.find((h) => h.id === x.toUpperCase())) hits.push({ id: x.toUpperCase(), at: text.toUpperCase().indexOf(x.toUpperCase()) });
  return hits.sort((a, b) => a.at - b.at).map((h) => h.id);
}

export function findBet(text: string): string | undefined {
  const m = text.match(/\bbet\s*#?\s*([1-5])\b|\b(B[1-5])\b/i);
  if (m) return m[2] ? m[2].toUpperCase() : `B${m[1]}`;
  if (/show-?up defen[cs]e/i.test(text)) return "B4";
  if (/paid rebuild|retarget/i.test(text)) return "B5";
  if (/bring-?a-?friend/i.test(text)) return "B2";
  if (/community hubs?/i.test(text)) return "B3";
  return undefined;
}

export function parseAmount(text: string): number | null {
  const re = /(₹|rs\.?|inr)?\s*(\d+(?:,\d+)*(?:\.\d+)?)\s*(k|thousand|lakhs?|lacs?|l|cr|crore)?(?![\d%])/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text))) {
    const cur = m[1], suf = (m[3] || "").toLowerCase();
    const after = text.slice(m.index + m[0].length, m.index + m[0].length + 2);
    if (after.startsWith("%") || /^\s*(pts?|points?|percent|x\b|weeks?|days?)/i.test(text.slice(m.index + m[0].length))) continue;
    if (!cur && !suf) continue;
    let v = Number(m[2].replace(/,/g, ""));
    if (suf === "k" || suf === "thousand") v *= 1000;
    else if (suf.startsWith("l") || suf.startsWith("lac")) v *= 100000;
    else if (suf === "cr" || suf === "crore") v *= 1e7;
    return v;
  }
  return null;
}

function parsePct(text: string): number | null {
  const m = text.match(/(\d+(?:\.\d+)?)\s*(%|percent|per cent|pts?|points?)/i);
  return m ? Number(m[1]) : null;
}

/* ------------------------------------------------------------------ */
/* Intent detection                                                     */
/* ------------------------------------------------------------------ */
const HYPOTHETICAL = /what if|what happens|\bif (i|we)\b|scenario|would|expected|forecast|plan|next ₹|next rs/i;
const FACTUAL_CAUSAL = /\b(caus|actual|actually|really|historical|did|was|were)\b/i;

export function detectIntent(q: string, state: ConvState): string {
  const t = q.trim().toLowerCase();
  if (/^(why|why\?|how come|explain( that| this)?|why is that|and why|why so)\??$/.test(t)) return "followup_why";
  if (/^(should (i|we) (do|go ahead with|make) (it|that|this)|should (i|we)\??|is (it|that) (worth it|a good idea)|do it\??|go ahead\??)/.test(t)) return "should_i";
  const createTask = /\b(create|add|make|log|open|raise|assign|draft)\b.*\b(task|action item|to-?do|reminder|follow-?up)\b|^remind/.test(t);
  const SPONSOR = /sponsor|\bbrands?\b|compan(y|ies)|pipeline|\bdeals?\b|signed|partnership (value|pipeline|deals?)|\bprospects?\b/;
  const cashQ = DATA_AVAILABILITY.find((d) => d.topic === "cash_collected")!.patterns.some((p) => p.test(q));
  if (!createTask && !cashQ && SPONSOR.test(t) && !/activation|uplift/.test(t)) {
    if (/industr|sector|categor/.test(t)) return "sponsor_industries";
    if (/cash|revenue|value|worth|how much|money|₹|\brs\b|amount|collected|received/.test(t)) return "sponsor_value";
    if (/follow-?up|stale|chase|nudge|stuck/.test(t)) return "sponsor_followup";
    if (/interest|want to sponsor|keen|warm|likely|hot/.test(t)) return "sponsor_interest";
    if (/channel|outreach|campaign|source|approach/.test(t)) return "sponsor_campaigns";
    return "sponsor_pipeline";
  }
  if (/(registrations?|sign-?ups?).*(declin|dropping|drop|falling|fall|slow|down)|(declin|drop|fall|slow)\w*.*(registrations?|sign-?ups?)|\btrend\b|momentum/.test(t)) return "trend";
  if (/which (campaigns?|channels?) (should )?(gets?|deserves?|receives?) (more|the most|additional|extra)?\s*(budget|money|spend|funding)|(more|extra) budget\b(?!.*\d)|priorit(y|ise|ize) (the )?(campaigns?|channels?)|priority score/.test(t)) return "priority";
  for (const d of DATA_AVAILABILITY) {
    if (d.patterns.some((p) => p.test(q))) {
      if (d.topic === "causal_incrementality" && HYPOTHETICAL.test(q) && !FACTUAL_CAUSAL.test(q)) break;
      if (d.topic === "demographics" && /\bclubs?\b|college partnership/i.test(q)) break;
      return `refuse:${d.topic}`;
    }
  }
  if (/\b(create|add|make|log|open|raise|assign|draft)\b.*\b(task|action item|to-?do|reminder|follow-?up)\b|^remind/.test(t)) return "create_task";
  if (/(next|extra|additional|incremental|another|more)\s*(₹|rs\.?|inr)?\s*\d|where should .*(go|spend|put|invest)|how should (i|we) (spend|allocate|invest)/.test(t)) return "allocate";
  if (/what if|what happens if|\bmove\b|\bshift\b|realloc|\btransfer\b|\bcut\b|\breduce\b|\bincrease\b|\bdouble\b|\bhalve\b|\bsimulat|if (i|we) (spend|put|add|cut|reduce|increase|move|raise|lower)|(conversion|show-?up)\s+(rate\s+)?(falls?|drops?|rises?|improves?|declines?|goes)|target (increases|rises|goes up|changes|is raised)/.test(t)) return "scenario";
  if (/\bmean\b|\bdefine\b|definition|formula|how (is|are|do you) .*(calculat|measur|defin)/.test(t)) return "definition";
  if (/pac(e|ing)|behind schedule|on track (for|with) sign|sign-?ups? (on|behind) (track|pace)/.test(t)) return "pacing";
  if (/bottleneck|leak|drop-?off|weakest|where (are|do) we (lose|losing)|what('?s| is) wrong|why .*(below|short|falling|low|miss|behind|under|down)|underperform/.test(t)) return "bottleneck";
  if (/alert|warning|red flag|worr|\brisks?\b/.test(t)) return "alerts";
  if (/experiment|holdout|a\/b|test results?|switchback|pilot|significan/.test(t)) return "experiments";
  if (/\b(tasks|to-?dos?|action items|open actions)\b|who owns/.test(t)) return "tasks";
  if (/\bbets?\b|double down|scale or stop|control panel|which .*\b(scale|stop|kill|cut)\b|should (we|i) (scale|stop)|what should (we|i) scale/.test(t)) return "bets";
  if (/allocation|budget (split|plan|breakdown)|where (is|does) the (budget|money)|how is the budget|3(\.0)?\s*l\b/.test(t)) return "budget";
  if (/capacity|venue|peak (day|hour)|\bgates?\b/.test(t)) return "capacity";
  if (/data quality|duplicate|missing (data|values)|limitation|can i trust|reliab/.test(t)) return "data_quality";
  if (/assumption/.test(t)) return "assumptions";
  if (/\b(best|worst|top|bottom|rank|ranking|compare|comparison|most|least|cheapest|efficient|expensive|strongest|weakest)\b/.test(t)) return "compare";
  if (/diagnos|is .* (efficient|scalable|working)|should we keep/.test(t)) return "diagnosis";
  if (/what should (we|i) do|recommend|priorit|next steps?|focus on/.test(t)) return "recommend";
  if (/funnel|conversion|how many|show-?up|confirmed|registr|identified|walk-?ins?|cost per|\bcpv\b|\bcpr\b|\bspend\b|\bspent\b|\breach\b|visitors|attend/.test(t)) {
    return findCampaigns(q).length ? "campaign_metric" : "funnel";
  }
  if (/target|goal|how are we doing|how .*(doing|performing)|how far|\bgap\b|on track|progress|status|summary|overview/.test(t)) return "target";
  if (/^(and|what about|how about)\b/.test(t) && state.lastIntent) return state.lastIntent.startsWith("refuse") ? "unknown" : state.lastIntent;
  return "unknown";
}

/* ------------------------------------------------------------------ */
/* Helpers                                                              */
/* ------------------------------------------------------------------ */
const factVal = (e: Evidence, label: string) => e.facts.find((f) => f.label === label)?.value as any;
const factDisp = (e: Evidence, label: string) => e.facts.find((f) => f.label === label)?.display ?? "n/a";
const conf = (c: number | null | undefined): "High" | "Medium" | "Low" => (c === null || c === undefined ? "Low" : c >= 0.65 ? "High" : c >= 0.5 ? "Medium" : "Low");

function nextWeekday(name: string): string {
  const days = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];
  const target = days.indexOf(name.toLowerCase());
  const d = new Date(nowIso() + "Z");
  let add = (target - d.getUTCDay() + 7) % 7;
  if (add === 0) add = 7;
  d.setUTCDate(d.getUTCDate() + add);
  return d.toISOString().slice(0, 10);
}

/* ------------------------------------------------------------------ */
/* Main                                                                 */
/* ------------------------------------------------------------------ */
export async function answerWithRules(ctx: Ctx, question: string, state: ConvState = {}): Promise<CopilotAnswer> {
  let intent = detectIntent(question, state);
  const camps = findCampaigns(question);
  const bet = findBet(question);
  const st: ConvState = { ...state };
  if (camps.length && intent !== "scenario") st.campaignId = camps[0];
  if (bet) st.betId = bet;
  const ev: Evidence[] = [];
  const use = async (name: string, args: any = {}) => {
    const e = await runTool(ctx, name, args);
    ev.push(e);
    return e;
  };
  const out = (answer: string, sections: CopilotAnswer["sections"] = {}, extra: Partial<CopilotAnswer> = {}): CopilotAnswer => {
    st.lastIntent = intent.startsWith("followup") || intent === "should_i" ? st.lastIntent : intent;
    return { mode: "grounded-rules", intent, answer, sections, evidence: ev, state: st, ...extra };
  };

  /* ---------- refusals ---------- */
  if (intent.startsWith("refuse:")) {
    const topic = intent.slice(7);
    const e = await use("check_data_availability", { topic });
    const reason = e.notes?.[0] ?? "The data cannot answer this.";
    let extraTxt = "";
    if (topic === "cash_collected") {
      extraTxt = ` What the data does contain: reported confirmed partnership value of ${factDisp(e, "Reported confirmed sponsor value (NOT cash)")} across ${factDisp(e, "Confirmed partnerships")} confirmed partnerships. That is a reported amount, not a bank receipt.`;
    }
    if (topic === "causal_incrementality") {
      const c = camps[0] ?? st.campaignId;
      const f = c ? e.facts.find((x) => x.label.startsWith((ctx.s.campaigns.find((k) => k.campaign_id === c)?.campaign_name ?? "@@") + ":")) : null;
      extraTxt = f ? ` What I can show: ${f.label.replace(": attributed visitors (association)", "")} is associated with ${f.display} verified visitors (registration-source attribution). Some of them might have come anyway.` : " I can show attributed (associated) visitors per campaign instead.";
    }
    return out(reason + extraTxt, {
      recommendation: topic === "causal_incrementality" ? "To measure causal lift, run a holdout or switchback test (see experiments EXP-01 / EXP-02)." : topic === "cash_collected" ? "Track invoice and payment-receipt dates in the sponsor tables to make cash measurable." : undefined,
      confidence: "High",
      caveat: "Declined because the required data does not exist in the current tables.",
    }, { refusal: { topic, reason } });
  }

  /* ---------- follow-ups ---------- */
  if (intent === "followup_why") {
    const li = state.lastIntent;
    if (li === "compare" && state.lastRanking) {
      const e = await use("compare_campaigns", { metric: state.lastRanking.metric, order: "best" });
      const r = (e.raw as any).ranking as any[];
      const top = r[0], f = await use("get_funnel_metrics");
      const blendedCpv = factVal(f, "Cost per verified visitor (blended)");
      const show = factVal(f, "Confirmed → came");
      const median = r[Math.floor(r.length / 2)];
      return out(
        `${top.name} leads because it turns spend into people who actually show up: ${pct(top.showUp)} of its registrants became verified visitors at ${inr(top.cpv)} per visitor, against a blended ${inr(blendedCpv)} per visitor and a ${pct(show)} confirmed-to-came rate across all channels. Its sample (${top.n} registrants, ${top.sample}) is large enough to trust the direction.`,
        {
          calculation: `Cost per visitor = spend / verified visitors credited to the campaign. Median-ranked campaign: ${median.name} at ${inr(median.cpv)} per visitor.`,
          diagnosis: `The gap is driven by downstream attendance, not just cheap sign-ups: compare show-up ${pct(top.showUp)} vs the lowest-ranked ${r[r.length - 1].name} at ${pct(r[r.length - 1].showUp)}.`,
          confidence: top.sample === "High" ? "High" : "Medium",
          caveat: "Attribution is observational: this shows association, not how many visitors the campaign caused.",
        }
      );
    }
    if (li === "target" || li === "funnel") {
      intent = "bottleneck";
    } else if (li === "scenario" && state.lastScenario) {
      const e = await use("run_scenario", state.lastScenario.args);
      const r = (e.raw as any).result;
      const changed = (r.rows as any[]).filter((x) => Math.abs(x.newSpend - x.histSpend) > 0.5).map((x) => `${x.name}: ${inr(x.histSpend)} → ${inr(x.newSpend)} gives ${num(x.visitors)} visitors (2025: ${num(x.histVisitors)})${x.capped ? " [capped]" : ""}`);
      return out(`The scenario result comes from each channel's observed cost per registrant and show-up rate, with extra spend priced at ${factDisp(e, "Diminishing-returns m")} the 2025 cost. ${e.notes?.length ? e.notes.join(" ") : ""}`, { calculation: changed.join("; "), confidence: "Medium", caveat: "MODELLED scenario, not observed data." });
    } else if (li === "bets" || li === "recommend") {
      const e = await use("get_bet_status", st.betId ? { bet_id: st.betId } : {});
      return out((e.raw as any[]).map((b) => `${b.betId} ${b.name}: ${b.status} because ${b.reason}`).join(" "), { confidence: "Medium", caveat: "Statuses are computed from the threshold table; INSUFFICIENT_DATA means the metric cannot be calculated yet." });
    } else if (li === "bottleneck") {
      const e = await use("identify_bottleneck");
      const bn = (e.raw as any).bottleneck;
      return out(`The ${bn.label} stage is the bottleneck because ${num(bn.recoverable)} more people would pass it if every channel matched ${bn.benchmarkCampaign} (${pct(bn.benchmark)} vs ${pct(bn.rate)} overall). The loss concentrates in ${bn.drivers.map((d: any) => `${d.name} (${pct(d.rate)}, ~${num(d.lostVsBenchmark)} people)`).join(", ")}.`, { calculation: (e.raw as any).method, confidence: "Medium", caveat: "Internal benchmark, not a causal estimate." });
    } else if (li === "allocate" && state.lastAmount) {
      const e = await use("recommend_allocation", { amount: state.lastAmount });
      return out(`Each slice of the budget went to the campaign that adds the most modelled visitors per rupee, weighted by bet confidence, until it hits its capacity cap. ${(e.raw as any).method}`, { calculation: e.facts.filter((f) => f.tag === "MODELLED").map((f) => `${f.label}: ${f.display}`).join("; "), confidence: conf((e.raw as any).confidenceScore), caveat: (e.raw as any).caveat });
    } else {
      return out("Ask a specific question first (for example 'Which campaign is best?') and I can explain the reasoning behind it.", {});
    }
  }

  if (intent === "should_i") {
    const sc = state.lastScenario;
    if (!sc) return out("I don't have a scenario to judge yet. Ask a what-if first (for example 'What if I cut referrals by 20%?').", {});
    const e = await use("run_scenario", sc.args);
    const delta = Number(factVal(e, "Change vs plan"));
    const gap = Number(factVal(e, "Target gap"));
    const betE = sc.campaignId ? await use("get_bet_status", {}) : null;
    const campBet = sc.campaignId ? ctx.plan.plan.find((p) => p.campaign_id === sc.campaignId)?.bet_id : undefined;
    const bstate = betE ? (betE.raw as any[]).find((b) => b.betId === campBet) : null;
    let answer: string;
    if (delta < -0.5) {
      answer = bstate?.status === "STOP"
        ? `Yes, cautiously: the model says it costs ${num(-delta)} visitors, but ${bstate.name} is in STOP status (${bstate.reason}), so the stop rule supports cutting.`
        : `Not yet. The model says ${sc.desc} loses about ${num(-delta)} visitors (target gap becomes ${num(gap)}), and ${bstate ? `${bstate.name} is in ${bstate.status} status (${bstate.reason})` : "nothing in the live signals argues for it"}.`;
    } else if (delta > 0.5) {
      answer = `It is worth testing, not committing: the model adds about ${num(delta)} visitors (target gap ${num(gap)}). Run it as a staged change with the bet's thresholds as guardrails before moving the full amount.`;
    } else {
      answer = `It makes no material difference under the model (${num(delta, 1)} visitors). ${e.notes?.length ? e.notes.join(" ") : ""} Keep the plan unless a live signal changes.`;
    }
    st.lastIntent = "scenario";
    return out(answer, { calculation: `${sc.desc}: ${num(factVal(e, "Plan reference visitors"))} → ${num(factVal(e, "Expected visitors"))} visitors (MODELLED).`, confidence: "Medium", caveat: "Scenario estimates use observed channel economics plus assumptions; they are not observed causal effects." });
  }

  /* ---------- analytical intents ---------- */
  switch (intent) {
    case "target": {
      const e = await use("get_target_status");
      const raw = e.raw as any;
      const n = raw.northStar, p = raw.plan;
      const bnE = await use("identify_bottleneck");
      const bn = (bnE.raw as any).bottleneck;
      const head = n.actual !== null
        ? `As of ${ctx.s.asOf.slice(0, 10)} we have ${num(n.actual)} unique verified external visitors against the ${n.targetVersion} target of ${num(n.target)}: ${pct(n.pctOfTarget)} of target, a gap of ${num(n.gap)}.`
        : `The event has not started as of ${ctx.s.asOf.slice(0, 10)}, so visitors are not observable. Projected visitors are about ${num(n.projectedIfPreEvent)} against a target of ${num(n.target)} (gap ${num(n.gap)}).`;
      return out(`${head} For the next edition, the base target is ${num(p.baseTarget)} (forecast ${num(p.baseForecast)}) and the stretch target is ${num(p.stretchTarget)} (forecast ${num(p.stretchForecast)}), i.e. ${num(p.requiredIncrementalBase)} / ${num(p.requiredIncrementalStretch)} more visitors than 2025.`, {
        calculation: "% of target = actual / target; gap = target − actual. Forecasts come from the planning model (MODELLED).",
        diagnosis: bn ? `Biggest leak: ${bn.label} at ${pct(bn.rate)} vs ${pct(bn.benchmark)} for ${bn.benchmarkCampaign}; about ${num(bn.recoverable)} people recoverable.` : undefined,
        recommendation: bn ? "Fix the weakest stage first; see the bottleneck and bet panels." : undefined,
        confidence: n.actual !== null ? "High" : "Low",
        caveat: n.actual === null ? "Pre-event projection uses an external show-up benchmark (assumption)." : "Actual is calculated from verified check-ins; forecasts are modelled.",
      });
    }
    case "funnel": {
      const e = await use("get_funnel_metrics");
      const t = question.toLowerCase();
      let head: string;
      if (/confirmed/.test(t)) head = `${factDisp(e, "Confirmed (status as of date)")} external people hold a confirmed registration as of ${ctx.s.asOf.slice(0, 10)} (${factDisp(e, "Registered → confirmed")} of ${factDisp(e, "Registered")} registered).`;
      else if (/cost per (verified )?visitor|\bcpv\b|cost per attendee/.test(t)) {
        const ce = await use("compare_campaigns", { metric: "cost_per_visitor", order: "best" });
        head = `Blended cost per verified visitor is ${factDisp(e, "Cost per verified visitor (blended)")} (${factDisp(e, "Total spend (net of credits)")} ÷ ${factDisp(e, "Unique verified external visitors")} visitors). By campaign it ranges from ${ce.facts[0]?.display.split(" (")[0]} (${ce.facts[0]?.label.replace(/^#\d+ /, "")}) to ${ce.facts[ce.facts.length - 1]?.display.split(" (")[0]} (${ce.facts[ce.facts.length - 1]?.label.replace(/^#\d+ /, "")}).`;
      } else if (/cost per regist|\bcpr\b/.test(t)) head = `Blended cost per registrant is ${factDisp(e, "Cost per registrant (blended)")}.`;
      else if (/spend|spent/.test(t)) head = `Total marketing spend to date is ${factDisp(e, "Total spend (net of credits)")} (net of credits).`;
      else if (/walk/.test(t)) head = `${factDisp(e, "Walk-ins (no registration)")} visitors were walk-ins with no registration.`;
      else if (/show-?up|attend/.test(t)) head = `Confirmed → came is ${factDisp(e, "Confirmed → came")}; ${factDisp(e, "Came, from registrations")} registrants came plus ${factDisp(e, "Walk-ins (no registration)")} walk-ins = ${factDisp(e, "Unique verified external visitors")} unique verified visitors.`;
      else if (/regist/.test(t)) head = `${factDisp(e, "Registered")} external people have registered as of ${ctx.s.asOf.slice(0, 10)}.`;
      else head = `Funnel as of ${ctx.s.asOf.slice(0, 10)}: ${factDisp(e, "Identified people (campaign-sourced)")} identified → ${factDisp(e, "Registered")} registered (${factDisp(e, "Identified → registered")}) → ${factDisp(e, "Confirmed (status as of date)")} confirmed (${factDisp(e, "Registered → confirmed")}) → ${factDisp(e, "Came, from registrations")} came (${factDisp(e, "Confirmed → came")}) + ${factDisp(e, "Walk-ins (no registration)")} walk-ins = ${factDisp(e, "Unique verified external visitors")} unique verified visitors.`;
      return out(head, { calculation: "Counts are distinct external person_id; status is the latest version on or before the as-of date.", caveat: "Platform reach is not unique people and is not used as a denominator.", confidence: "High" });
    }
    case "campaign_metric": {
      const id = camps[0] ?? st.campaignId!;
      const e = await use("get_campaign_metrics", { campaign_id: id });
      const c = (e.raw as any[])[0];
      if (!c) return out(`I can't find campaign ${id} in the data.`, {});
      const d = await use("get_campaign_diagnosis", { campaign_id: id });
      const dd = (d.raw as any[])[0];
      return out(`${c.name}: ${inr(c.spend)} spend, ${num(c.registrations)} registrants, ${num(c.confirmed)} confirmed, ${num(c.visitors)} verified visitors (show-up ${pct(c.showUpRate)}). Cost per registrant ${inr(c.costPerRegistration)}, cost per verified visitor ${inr(c.costPerVisitor)}, ${pct(c.contribution)} of all visitors.`, {
        diagnosis: dd ? `${dd.decision}: ${dd.why}` : undefined,
        confidence: c.sample === "High" ? "High" : c.sample === "Medium" ? "Medium" : "Low",
        caveat: "Attribution is observational (registration campaign).",
      });
    }
    case "compare": {
      const t = question.toLowerCase();
      const metric = /show-?up|attend|conver/.test(t) ? "show_up" : /regist|sign-?up/.test(t) ? "cost_per_registrant" : /contribut|share|volume|most visitors/.test(t) ? "contribution" : /brochure/.test(t) ? "brochure_share" : "cost_per_visitor";
      const order = /worst|bottom|least|weakest|most expensive|expensive|poor/.test(t) ? "worst" : "best";
      const e = await use("compare_campaigns", { metric, order });
      const r = (e.raw as any).ranking as any[];
      if (!r.length) return out("No campaign has enough data to rank yet.", { confidence: "Low" });
      st.lastRanking = { metric, ids: r.map((x) => x.id) };
      st.campaignId = r[0].id;
      const second = metric === "cost_per_visitor" ? await use("compare_campaigns", { metric: "show_up", order: "best" }) : null;
      const s0 = second ? ((second.raw as any).ranking as any[])[0] : null;
      const label = metric.replace(/_/g, " ");
      return out(
        `${order === "best" ? "Best" : "Weakest"} on ${label}: ${r[0].name} at ${metric.startsWith("cost") ? inr(r[0].value) : pct(r[0].value)} (n = ${r[0].n}).${s0 && s0.id !== r[0].id ? ` On show-up the leader is ${s0.name} (${pct(s0.value)}).` : ""} ${order === "best" ? "Weakest" : "Best"} ranked: ${r[r.length - 1].name} at ${metric.startsWith("cost") ? inr(r[r.length - 1].value) : pct(r[r.length - 1].value)}.`,
        { calculation: e.facts.map((f) => `${f.label}: ${f.display}`).join(" | "), confidence: r[0].sample === "High" ? "High" : "Medium", caveat: (e.notes ?? []).join(" ") }
      );
    }
    case "bottleneck": {
      const e = await use("identify_bottleneck");
      const bn = (e.raw as any).bottleneck;
      if (!bn) return out("Not enough data to identify a bottleneck.", { confidence: "Low" });
      const ts = await use("get_target_status");
      const n = (ts.raw as any).northStar;
      return out(
        `The weakest stage is ${bn.label}: ${pct(bn.rate)} overall vs ${pct(bn.benchmark)} for ${bn.benchmarkCampaign}. Matching that benchmark would recover about ${num(bn.recoverable)} people${n.gap !== null ? `, against a gap to target of ${num(n.gap)}` : ""}.`,
        {
          diagnosis: `Loss is concentrated in ${bn.drivers.map((d: any) => `${d.name} (${pct(d.rate)}, ~${num(d.lostVsBenchmark)} people)`).join(", ")}. Other stages: ${e.facts.filter((f) => !f.label.startsWith(bn.label)).map((f) => `${f.label} ${f.display.split(";")[0]}`).join("; ")}.`,
          recommendation: bn.key === "confirmed_to_came" ? "Shift budget from low show-up channels to high show-up ones and run the reconfirm-or-release test (EXP-01)." : bn.key === "identified_to_registered" ? "Retarget identified-but-unregistered leads and fix registration-form drop-off." : "Follow up unconfirmed registrations before the event.",
          confidence: "Medium",
          caveat: (e.raw as any).method,
        }
      );
    }
    case "pacing": {
      const e = await use("get_pacing");
      if (!e.available) return out("No pacing checkpoint has been reached yet.", { confidence: "Low" });
      return out(`At ${factDisp(e, "Latest checkpoint")} we have ${factDisp(e, "Actual cumulative sign-ups")} sign-ups vs ${factDisp(e, "Expected cumulative sign-ups")} expected: pacing index ${factDisp(e, "Pacing index")}. Pacing alert is ${factDisp(e, "Pacing alert")} (${factDisp(e, "Alert threshold")}).`, {
        calculation: "Expected = registration goal in force × 2025 cumulative sign-up share at that week.",
        recommendation: factVal(e, "Pacing alert") === "ON" ? `At this pace we would finish near ${factDisp(e, "Projected final sign-ups at current pace")} sign-ups. Move next week's budget to the cheapest uncapped channel per registrant.` : "On pace: keep the plan.",
        confidence: "Medium",
        caveat: e.notes?.[0],
      });
    }
    case "bets": {
      const e = await use("get_bet_status", st.betId ? { bet_id: st.betId } : {});
      const bs = e.raw as any[];
      const scale = bs.filter((b) => b.status === "SCALE"), stop = bs.filter((b) => b.status === "STOP"), nd = bs.filter((b) => b.status === "INSUFFICIENT_DATA"), ch = bs.filter((b) => b.status === "OPTIMIZE");
      return out(
        `${scale.length ? `Scale: ${scale.map((b) => `${b.name} (${b.reason})`).join("; ")}.` : "No bet currently meets its scale line."}${ch.length ? ` Optimize: ${ch.map((b) => b.name).join(", ")}.` : ""}${stop.length ? ` Stop: ${stop.map((b) => b.name).join(", ")}.` : ""}${nd.length ? ` Not enough data to judge: ${nd.map((b) => b.name).join(", ")}.` : ""}`,
        { recommendation: bs.map((b) => `${b.betId} → ${b.action}`).join(" "), confidence: "Medium", caveat: "Statuses are recomputed from live data against the threshold table. Insufficient data is never shown as a pass or fail." }
      );
    }
    case "budget": {
      const e = await use("get_budget_allocation");
      const rows = e.raw as any[];
      const tot = rows.reduce((t, r) => t + r.recommendedBudget, 0);
      return out(`The plan allocates ${inr(tot)} across the five bets: ${rows.map((r) => `${r.name} ${inr(r.recommendedBudget)} (${signed(r.change)}; ${num(r.expectedIncrementalVisitors)} visitors)`).join("; ")}.`, { calculation: rows.map((r) => `${r.betId}: ${r.costLabel} ${inr(r.costPerIncrementalVisitor)}`).join("; "), confidence: "Medium", caveat: "Current = observed 2025 spend; incremental visitors are modelled." });
    }
    case "scenario": {
      const args = buildScenarioArgs(question, st, ctx);
      if (!args) return out("I need a concrete change to model, for example 'move ₹20k from paid to referrals', 'cut community by 20%', 'conversion falls 10%', or 'total budget ₹4L'.", { confidence: "Low" });
      const e = await use("run_scenario", args.args);
      const delta = Number(factVal(e, "Change vs plan"));
      st.lastScenario = { args: args.args, desc: args.desc, delta, visitors: Number(factVal(e, "Expected visitors")), reference: Number(factVal(e, "Plan reference visitors")), campaignId: args.campaignId };
      if (args.campaignId) st.campaignId = args.campaignId;
      return out(
        `MODELLED SCENARIO: ${args.desc} → about ${factDisp(e, "Expected visitors")} visitors vs ${factDisp(e, "Plan reference visitors")} in the current plan (${signed(delta, 0)}). Target gap: ${factDisp(e, "Target gap")}; cost per visitor ${factDisp(e, "Cost per visitor")}; budget remaining ${factDisp(e, "Budget remaining")}.`,
        {
          calculation: `Expected registrations ${factDisp(e, "Expected registrations")}, confirmed ${factDisp(e, "Expected confirmed")}. Extra spend priced at ${factDisp(e, "Diminishing-returns m")} the observed cost per registrant; cuts lose registrants at the observed average.`,
          diagnosis: e.notes?.length ? e.notes.join(" ") : undefined,
          confidence: "Medium",
          caveat: "This is a scenario estimate from observed channel economics and assumptions, not observed causal evidence.",
        }
      );
    }
    case "allocate": {
      const amount = parseAmount(question) ?? state.lastAmount ?? null;
      if (!amount) return out("How much? For example 'Where should the next ₹50k go?'", {});
      st.lastAmount = amount;
      const e = await use("recommend_allocation", { amount });
      const r = e.raw as any;
      return out(
        `Recommended split of the next ${inr(amount)}: ${r.lines.map((l: any) => `${l.name} ${inr(l.amount)}`).join(", ") || "nothing placeable"}. Expected about ${num(r.expectedIncrementalVisitors)} more visitors at ${inr(r.costPerIncrementalVisitor)} each (confidence ${r.confidence ?? "n/a"}).${r.unplaced > 0 ? ` ${inr(r.unplaced)} has no productive home: every good channel is at its capacity cap and the rest would go back into ${r.excludedCampaigns.join(" and ")}, which the diagnosis says to stop.${r.alternative ? ` If you did restore them, the whole ${inr(amount)} would buy about ${num(r.alternative.expectedIncrementalVisitors)} visitors at ${inr(r.alternative.costPerIncrementalVisitor)} each.` : ""} Hold that money or fund the experiments instead.` : ""}`,
        { calculation: r.method, confidence: r.confidence ?? "Low", caveat: r.caveat }
      );
    }
    case "alerts": {
      const e = await use("get_alerts");
      const al = (e.raw as any[]).filter((a) => a.severity !== "info");
      const info = (e.raw as any[]).filter((a) => a.severity === "info");
      return out(al.length ? `${al.length} active alert(s): ${al.map((a) => `[${a.severity}] ${a.metric}: ${a.current} (threshold ${a.threshold})`).join("; ")}.` : "No critical, high or medium alerts.", { recommendation: al.map((a) => a.action).filter((v, i, arr) => arr.indexOf(v) === i).join(" "), diagnosis: info.length ? `Information: ${info.map((a) => a.metric).join("; ")}.` : undefined, confidence: "High" });
    }
    case "experiments": {
      const e = await use("get_experiments");
      return out(e.facts.map((f) => `${f.label}: ${f.display}`).join(" "), { caveat: "With small samples results are reported as directional only; significance is claimed only when p < 0.05.", confidence: "Medium" });
    }
    case "tasks": {
      const e = await use("get_tasks");
      const open = (e.raw as any[]).filter((t) => t.status !== "done" && t.status !== "cancelled");
      return out(open.length ? `${open.length} open task(s): ${open.slice(0, 8).map((t) => `#${t.task_id} ${t.title} (owner ${t.owner ?? "-"}, due ${t.deadline ?? "-"})`).join("; ")}.` : "There are no open tasks.", { confidence: "High" });
    }
    case "capacity": {
      const a = await use("get_assumptions");
      const ts = await use("get_target_status");
      const cap = ctx.s.assumptions.venue_capacity_per_day;
      const per = (ts.raw as any).perDay;
      const peak = per.perDay.length ? Math.max(...per.perDay.map((d: any) => d.uniqueVisitors)) : null;
      const stretch = (ts.raw as any).plan.stretchForecast;
      return out(`Venue capacity is an assumption of ${num(cap)} unique visitors per day (not in the dataset).${peak !== null ? ` The busiest observed day had ${num(peak)} unique visitors${per.peakHour ? ` and the peak hour had ${num(per.peakHour.admissions)} admissions` : ""}.` : ""} The stretch forecast is ${num(stretch)} visitors in total.`, { caveat: "Capacity is ASSUMED; edit it on the Data page to test the capacity alert.", confidence: "Medium" });
    }
    case "data_quality": {
      const e = await use("get_data_quality");
      return out(`Duplicates from import retries are ignored by stable ID: ${e.facts.filter((f) => Number(f.value) > 0 && f.label.includes("duplicate")).map((f) => `${f.label.replace(": duplicate rows ignored", "")} ${f.display}`).join(", ")}. ${factDisp(e, "Non-external people excluded")} internal/staff/test people are excluded; ${factDisp(e, "Negative spend rows (credits)")} negative spend rows are netted.`, { caveat: "Reach is not unique people; attribution is association, not causation; sponsor value is not cash.", confidence: "High" });
    }
    case "assumptions": {
      const e = await use("get_assumptions");
      return out(e.facts.map((f) => `${f.label}: ${f.display} [${f.tag}]`).join("; "), { caveat: "Every assumption is editable on the Data page and flows into forecasts, scenarios and alerts.", confidence: "High" });
    }
    case "definition": {
      const key = question.replace(/what (is|does)|define|definition of|mean|how is|calculated|\?/gi, "").trim();
      const e = await use("get_metric_definition", { metric: key });
      if (!e.available) return out("I don't have that metric in the data dictionary.", {});
      return out(`${e.title}: ${factDisp(e, "Definition")} Formula: ${factDisp(e, "Formula")}`, { caveat: factDisp(e, "Caveat"), confidence: "High" });
    }
    case "diagnosis": {
      const e = await use("get_campaign_diagnosis", st.campaignId ? { campaign_id: st.campaignId } : {});
      return out(e.facts.map((f) => `${f.label}: ${f.display}`).join(" "), { caveat: (e.notes ?? []).join(" "), confidence: "Medium" });
    }
    case "recommend": {
      const b = await use("get_bet_status");
      const bn = await use("identify_bottleneck");
      const al = await use("get_alerts");
      const sp = await use("get_sponsor_companies", { follow_up: true, limit: 3 });
      const bs = b.raw as any[];
      const bot = (bn.raw as any).bottleneck;
      const top = (al.raw as any[]).find((a) => a.severity !== "info");
      return out(
        `1) ${bs.filter((x) => x.status === "SCALE").map((x) => `Scale ${x.name}: ${x.action}`).join("; ") || "No bet meets its scale line yet."} 2) Fix the ${bot?.label ?? "weakest"} stage (${pct(bot?.rate)} vs ${pct(bot?.benchmark)} best). 3) ${top ? `Act on the ${top.type} alert: ${top.action}` : "No active alerts."} 4) Start the experiments for bets without data: ${bs.filter((x) => x.status === "INSUFFICIENT_DATA").map((x) => x.name).join(", ") || "none"}. 5) Sponsors: follow up the ${num(Number(sp.facts[0].value))} open conversations with no activity in 14+ days${(sp.raw as any[]).length ? `, starting with ${(sp.raw as any[]).slice(0, 3).map((r) => `${r.name} (${r.status})`).join(", ")}` : ""}.`,
        { confidence: "Medium", caveat: "Priorities come from live bet statuses, the bottleneck detector and alerts; incremental effects are modelled." }
      );
    }
    case "sponsor_pipeline": {
      const e = await use("get_sponsor_pipeline");
      const x = e.raw as any;
      const c = x.counts;
      return out(
        `Sponsor pipeline as of ${ctx.s.asOf.slice(0, 10)}: ${num(c.identified)} companies identified → ${num(c.contacted)} contacted → ${num(c.responded)} responded → ${num(c.interested)} interested → ${num(c.meetingsScheduled)} with meetings → ${num(c.qualified)} qualified → ${num(c.proposalsSent)} proposals → ${num(c.won)} signed. ${num(c.open)} opportunities are still open (${num(c.negotiation)} in negotiation) and ${num(c.lost)} were lost.${x.target ? ` Against the ${x.target.version} goals: ${num(c.qualified)} of ${num(x.target.qualifiedGoal)} qualified brands and ${num(c.won)} of ${num(x.target.confirmedGoal)} confirmed partnerships.` : ""}`,
        { calculation: "Counts are distinct brands or opportunities after removing duplicate IDs, using only rows on or before the reporting date; stage = latest opportunity-history version.", caveat: x.values.cashNote, confidence: "High" }
      );
    }
    case "sponsor_value": {
      const e = await use("get_sponsor_pipeline");
      const x = e.raw as any;
      return out(
        `Reported confirmed sponsor value is ${inr(x.values.confirmedReported)} across ${num(x.counts.won)} signed partnerships. A further ${inr(x.values.openPipeline)} is open pipeline (proposed, not signed) across ${num(x.counts.open)} opportunities; weighted by historical stage win rates that is about ${inr(x.values.weightedPipeline)}. Cash collected is not recorded in the dataset, so none of these figures should be read as money received.`,
        { calculation: x.values.weightedNote, caveat: "Interested companies, qualified prospects, signed deals and cash are different things: only signed deals carry a confirmed value, and cash is not tracked.", recommendation: "Add invoice and payment-receipt dates to the sponsor tables to make cash measurable.", confidence: "High" }
      );
    }
    case "sponsor_interest": {
      const e = await use("get_sponsor_companies", { status: "negotiation,proposal sent,meeting scheduled,interested" });
      const rows = e.raw as any[];
      const total = Number(e.facts[0].value);
      const list = rows.slice(0, 8).map((r) => `${r.name} (${r.industry}, ${r.status}${r.expectedValue !== null ? `, ${inr(r.expectedValue)} proposed` : ""})`).join("; ");
      return out(
        `${num(total)} companies are interested and not yet signed or lost. Furthest along: ${list || "none"}.`,
        { calculation: "Interested = positive reply or partner interest form; the status comes from the latest interaction, qualification and opportunity records on or before the reporting date.", caveat: "Interest is not a commitment. Signed partners are counted separately under Won.", recommendation: "Work the Negotiation and Proposal Sent companies first; the full list with owners and next actions is on Sponsor Intelligence.", confidence: "High" }
      );
    }
    case "sponsor_followup": {
      const e = await use("get_sponsor_companies", { follow_up: true });
      const rows = e.raw as any[];
      const total = Number(e.facts[0].value);
      return out(
        `${num(total)} open sponsor conversations have had no activity for more than 14 days before ${ctx.s.asOf.slice(0, 10)}. Highest priority: ${rows.slice(0, 8).map((r) => `${r.name} (${r.status}, owner ${r.owner}): ${r.nextAction}`).join("; ") || "none"}.`,
        { calculation: "Follow-up flag = status between Interested and Negotiation, and the last interaction or stage change is more than 14 days old.", confidence: "High", caveat: "Derived flag; the dataset has no follow-up due dates." }
      );
    }
    case "sponsor_industries": {
      const e = await use("get_sponsor_industries");
      const rows = e.raw as any[];
      const top = rows[0];
      return out(
        `${top.industry} shows the most sponsor interest: ${num(top.interested)} of ${num(top.companies)} companies interested, ${num(top.won)} signed. By interested companies: ${rows.map((r) => `${r.industry} ${num(r.interested)}`).join(", ")}. By signed deals the leader is ${[...rows].sort((a, b) => b.won - a.won)[0].industry} (${num([...rows].sort((a, b) => b.won - a.won)[0].won)}).`,
        { calculation: "Interested = positive reply or partner interest form. Signed = latest opportunity stage partner_confirmed.", confidence: "High", caveat: "Reported values are partnership amounts, not cash." }
      );
    }
    case "sponsor_campaigns": {
      const e = await use("get_sponsor_campaigns");
      const rows = e.raw as any[];
      return out(
        `${rows[0].name} converts best: ${num(rows[0].won)} of ${num(rows[0].opportunities)} opportunities signed (${inr(rows[0].confirmedValue)} reported). Full ranking: ${rows.map((r) => `${r.name} ${num(r.won)}/${num(r.opportunities)}`).join(", ")}.`,
        { caveat: "Small samples per outreach channel (under 15 opportunities each): read as directional.", confidence: "Medium" }
      );
    }
    case "trend": {
      const e = await use("get_trend", camps[0] ? { campaign_id: camps[0] } : {});
      const m = (e.raw as any).momentum;
      const per = e.facts.filter((f) => f.label.endsWith(": last 7 vs previous 7 days")).sort((a, b) => Number(a.value) - Number(b.value));
      const falling = per.filter((f) => Number(f.value) < 0).slice(0, 3);
      const dir = m.change === null ? "cannot be compared" : m.change < 0 ? "are declining" : "are not declining";
      return out(
        `Registrations ${dir}: ${num(m.last7)} in the last 7 days vs ${num(m.prev7)} in the 7 days before${m.change !== null ? ` (${m.change >= 0 ? "+" : ""}${pct(m.change)})` : ""}.${falling.length ? ` Campaigns with fewer registrations than the week before: ${falling.map((f) => `${f.label.replace(": last 7 vs previous 7 days", "")} (${f.display})`).join(", ")}.` : ""}`,
        { calculation: m.note, diagnosis: "Week-on-week comparison of first registrations by campaign; it shows where volume fell, not why people stopped registering.", caveat: "The dataset has no reason codes for registration declines; the cause is not recorded.", confidence: "Medium" }
      );
    }
    case "priority": {
      const e = await use("get_campaign_priority");
      const p = e.raw as any;
      const rows = p.rows as any[];
      const scale = rows.filter((r) => r.decision === "SCALE");
      const stop = rows.filter((r) => r.decision === "STOP");
      const a = await use("recommend_allocation", { amount: 100000 });
      const r = a.raw as any;
      const capM = ctx.plan.assumptions.cap_mult ?? 2;
      const atCap = scale.filter((x) => !r.lines.some((l: any) => l.campaignId === x.campaignId)).filter((x) => {
        const pl = ctx.plan.plan.find((p) => p.campaign_id === x.campaignId);
        return pl && Number(pl.budget_inr) >= x.spend * capM - 500;
      });
      return out(
        `${scale.length ? `${scale.map((x) => `${x.name} (${x.score}/100)`).join(", ")} rank highest and meet the SCALE rule: they are at or below blended cost with strong downstream quality and large samples.` : "No campaign meets the SCALE rule yet."}${stop.length ? ` Do not add money to ${stop.map((x) => `${x.name} (${x.score}/100)`).join(", ")}: STOP rule.` : ""} ${atCap.length ? `${atCap.map((x) => x.name).join(" and ")} ${atCap.length > 1 ? "are" : "is"} already planned at the channel capacity cap, so new money cannot go there.` : ""} For the next ${inr(100000)} the allocator puts ${r.lines.map((l: any) => `${l.name} ${inr(l.amount)}`).join(", ") || "nothing"}, about ${num(r.expectedIncrementalVisitors)} extra visitors (modelled).${r.unplaced > 0 ? ` The other ${inr(r.unplaced)} has no productive home without breaching channel caps or funding STOP campaigns, so hold it or fund experiments.` : ""}`,
        { calculation: p.method, caveat: p.caveat, confidence: "Medium" }
      );
    }
    case "create_task":
      return proposeTask(ctx, question, st, use, out);
    default:
      return out(
        "I can only answer from the Growth Center's data. Try: 'How are we doing against target?', 'Which companies are interested in sponsoring?', 'What is our sponsorship pipeline value?', 'Why are registrations declining?', 'Where is the funnel bottleneck?', 'Which campaign is best?', 'What if I move ₹20k from paid to referrals?', 'Where should the next ₹50k go?', 'Which bets should we scale?', or 'Create a task to contact 5 colleges'. If your question needs data we don't track (cash, demographics, causal lift), I'll say so.",
        { confidence: "Low" }
      );
  }
}

/* ------------------------------------------------------------------ */
function buildScenarioArgs(q: string, st: ConvState, ctx: Ctx): { args: any; desc: string; campaignId?: string } | null {
  const t = q.toLowerCase();
  const camps = findCampaigns(q);
  const amount = parseAmount(q);
  const pctv = parsePct(q);
  const name = (id: string) => ctx.plan.plan.find((p) => p.campaign_id === id)?.name ?? id;
  const poss = (id: string) => { const n = name(id); return n.endsWith("s") ? `${n}'` : `${n}'s`; };
  // move X from A to B
  const mv = t.match(/(?:move|shift|reallocate|transfer|take)\b(.*?)\bfrom\b(.*?)\b(?:to|into|toward|towards)\b(.*)/);
  if (mv && amount) {
    const from = findCampaigns(mv[2])[0], to = findCampaigns(mv[3])[0];
    if (from && to) return { args: { moves: [{ from, to, amount }] }, desc: `moving ${inr(amount)} from ${name(from)} to ${name(to)}`, campaignId: to };
  }
  // percentage change of a campaign budget
  const target = camps[0] ?? (/(its|that|this|it)\b/.test(t) ? st.campaignId : undefined);
  if (target && (pctv !== null || /double|halve/.test(t)) && /(cut|reduce|lower|decrease|increase|raise|boost|double|halve|grow)/.test(t) && !/conversion|show-?up/.test(t)) {
    let p = pctv ?? 0;
    if (/double/.test(t)) p = 100;
    if (/halve/.test(t)) p = -50;
    if (/(cut|reduce|lower|decrease)/.test(t)) p = -Math.abs(p);
    return { args: { campaign_pct_change: { campaign_id: target, pct: p } }, desc: `${p >= 0 ? "raising" : "cutting"} ${poss(target)} planned budget by ${Math.abs(p)}%`, campaignId: target };
  }
  // add / cut absolute amount on a campaign
  if (target && amount && /(add|put|spend|increase|raise|more|cut|reduce|remove)/.test(t)) {
    const p = ctx.plan.plan.find((x) => x.campaign_id === target);
    if (p) {
      const sign = /(cut|reduce|remove)/.test(t) ? -1 : 1;
      return { args: { budgets: { [target]: Number(p.budget_inr) + sign * amount } }, desc: `${sign > 0 ? "adding" : "cutting"} ${inr(amount)} ${sign > 0 ? "to" : "from"} ${name(target)}`, campaignId: target };
    }
  }
  if (/conversion/.test(t) && pctv !== null) {
    const p = /(fall|drop|declin|decreas|lower|down)/.test(t) ? -pctv : pctv;
    return { args: { conversion_change_pct: p }, desc: `registration conversion ${p >= 0 ? "rising" : "falling"} ${Math.abs(p)}%` };
  }
  if (/show-?up/.test(t) && pctv !== null) {
    const p = /(fall|drop|declin|decreas|lower|down)/.test(t) ? -pctv : pctv;
    return { args: { show_up_change_pts: p }, desc: `show-up ${p >= 0 ? "rising" : "falling"} ${Math.abs(p)} points in every channel` };
  }
  if (/target/.test(t)) {
    const m = q.match(/(\d[\d,]{2,})/);
    if (m) {
      const v = Number(m[1].replace(/,/g, ""));
      return { args: { target: v }, desc: `a target of ${num(v)} visitors` };
    }
    if (pctv !== null) {
      const v = ctx.plan.planTargets.base_target_visitors * (1 + pctv / 100);
      return { args: { target: v }, desc: `raising the base target by ${pctv}% to ${num(v)}` };
    }
  }
  if (/total budget|overall budget|budget (of|to|is)/.test(t) && amount) return { args: { total_budget: amount }, desc: `a total budget of ${inr(amount)} (plan scaled proportionally)` };
  if (/audience/.test(t)) {
    const m = q.match(/(\d[\d,]{2,})/);
    if (m) return { args: { audience_size: Number(m[1].replace(/,/g, "")) }, desc: `a reachable audience of ${m[1]} people` };
  }
  return null;
}

async function proposeTask(ctx: Ctx, q: string, st: ConvState, use: (n: string, a?: any) => Promise<Evidence>, out: (a: string, s?: any, e?: any) => CopilotAnswer) {
  const camps = findCampaigns(q);
  const cid = camps[0] ?? st.campaignId;
  const plan = cid ? ctx.s.plan.find((p) => p.campaign_id === cid) : undefined;
  const betId = plan?.bet_id ?? st.betId;
  let title = q.replace(/^(please\s+)?(create|add|make|log|open|raise|draft)\s+(a|an)?\s*(new\s+)?(task|action item|to-?do|reminder)\s*(to|for|:)?\s*/i, "").trim();
  if (!title || title.length < 4) title = "Follow up on the latest signal";
  title = title.charAt(0).toUpperCase() + title.slice(1);
  const ownerM = q.match(/(?:owner|assign(?:ed)? to|for)\s+([A-Z][a-z]+(?:\s[A-Z][a-z]+)?)/);
  let owner = ownerM?.[1] ?? plan?.owner ?? ctx.s.bets.find((b) => b.bet_id === betId)?.owner ?? "Growth lead";
  const dayM = q.match(/\b(by|before|on)\s+(monday|tuesday|wednesday|thursday|friday|saturday|sunday)\b/i);
  const dateM = q.match(/\b(\d{4}-\d{2}-\d{2})\b/);
  const deadline = dateM?.[1] ?? (dayM ? nextWeekday(dayM[2]) : nextWeekday("friday"));
  // reason must come from a live signal
  let reason = "";
  let signal = "";
  if (betId) {
    const e = await use("get_bet_status", { bet_id: betId });
    const b = (e.raw as any[])[0];
    if (b) {
      reason = `${b.name} is ${b.status}: ${b.reason}`;
      signal = `bet:${b.betId}:${b.status}`;
    }
  }
  let brandOwner: string | null = null;
  if (!reason && /sponsor|brand|compan|pantry|follow/i.test(q)) {
    const all = await sponsorIntel(ctx.db, ctx.s.asOf);
    const hit = all.companies.filter((c) => q.toLowerCase().includes(String(c.name).toLowerCase())).sort((a, b) => b.name.length - a.name.length)[0];
    if (hit) {
      await use("get_sponsor_companies", { name: hit.name });
      reason = `${hit.name} (${hit.industry}) is ${hit.status}${hit.stage ? `, stage ${hit.stage}` : ""}${hit.expectedValue !== null ? `, value ${inr(hit.expectedValue)}` : ""}. Suggested next action: ${hit.nextAction}.`;
      signal = `sponsor:${hit.brandId}:${hit.status}`;
      brandOwner = hit.owner;
    }
  }
  if (!reason) {
    const e = await use("get_alerts");
    const a = (e.raw as any[]).find((x) => x.severity !== "info");
    if (a) {
      reason = `${a.metric}: ${a.current} (threshold ${a.threshold}). ${a.diagnosis}`;
      signal = `alert:${a.id}`;
    }
  }
  if (brandOwner && !ownerM) owner = brandOwner;
  if (!reason) reason = "Requested by user; no live signal attached.";
  const priority = /urgent|asap|high/i.test(q) || /STOP|pacing/.test(signal) ? "high" : "medium";
  const payload = { title, owner, deadline, priority, campaign_id: cid ?? null, bet_id: betId ?? null, reason, source: "copilot", source_signal: signal || null };
  await use("propose_task", payload);
  return out(`Drafted a task for your confirmation: "${title}". Owner ${owner}, due ${deadline}, priority ${priority}. Nothing is saved until you click Confirm.`, { diagnosis: `Why: ${reason}`, confidence: "High" }, { proposedAction: { type: "create_task", payload } });
}
