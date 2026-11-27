/**
 * Guided tour content. Each step points at an element marked with data-tour="<target>".
 * Steps without a target (or whose target never appears) are shown as a centred card.
 * Text deliberately avoids hard-coded figures: the data is editable, so the tour explains
 * where to look, not what the number is.
 */
export type Placement = "auto" | "top" | "bottom" | "left" | "right";

export interface TourStep {
  id: string;
  chapter: string;
  route: string;
  target?: string;
  title: string;
  body: string;
  tip?: string; // "Try it" action shown under the body
  placement?: Placement;
  drawer?: "open" | "closed"; // analyst drawer state required for this step
}

export interface TourChapter {
  id: string;
  title: string;
  summary: string;
}

export const CHAPTERS: TourChapter[] = [
  { id: "start", title: "Getting started", summary: "Navigation, reporting date, filters and data tags" },
  { id: "overview", title: "Executive Overview", summary: "Target, money, pace, insights and alerts" },
  { id: "analysis", title: "Analytics & Funnel", summary: "Trends, campaign comparison and the bottleneck" },
  { id: "sponsors", title: "Sponsor Intelligence", summary: "Pipeline and company follow-ups" },
  { id: "decide", title: "Campaigns & Budget", summary: "Priority scores, bets, scenarios and the next ₹X" },
  { id: "execute", title: "Experiments & Execution", summary: "Tests, campaign plans, tasks and the decision log" },
  { id: "analyst", title: "RISA Growth Analyst", summary: "Grounded Q&A that turns answers into tasks" },
  { id: "data", title: "Data & Governance", summary: "Edit data and assumptions, then reset" },
];

export const STEPS: TourStep[] = [
  // ---------- Getting started ----------
  {
    id: "welcome", chapter: "start", route: "/",
    title: "Welcome to the Growth Command Center",
    body: "This dashboard runs CampusFest Bengaluru's attendee growth against one north star: unique verified external visitors. A real Postgres database runs in your browser, so every number is computed live from the source datasets.",
    tip: "Use → / ← to move, Esc to exit. You can replay any chapter from the Guided tour button.",
  },
  {
    id: "nav", chapter: "start", route: "/", target: "nav", placement: "right",
    title: "Four workspaces",
    body: "Overview tells you where you stand. Growth explains why and what to fund. Execution turns decisions into campaigns and tasks. Intelligence holds the analyst and the data controls.",
  },
  {
    id: "status", chapter: "start", route: "/", target: "status", placement: "bottom",
    title: "Status at a glance",
    body: "This pill is computed, never typed: before the event it uses the pacing index, after the event it uses the share of target reached.",
  },
  {
    id: "asof", chapter: "start", route: "/", target: "asof", placement: "bottom",
    title: "Time-travel with the reporting date",
    body: "Pick any date in the campaign period and every page recomputes using only rows on or before it, with no future leakage. Latest jumps back to the full dataset.",
    tip: "Try it: pick a date three weeks before the event, then press Latest.",
  },
  {
    id: "filters", chapter: "start", route: "/", target: "filters", placement: "bottom",
    title: "Shared filters",
    body: "Campaign chips, growth segment (bet), channel and trend start date. The same selection applies on Overview, Growth Analytics and Funnel Analysis, so you can drill into one channel across all three.",
    tip: "Try it: click one campaign chip and watch the KPIs change. Clear resets it.",
  },
  {
    id: "tags", chapter: "start", route: "/", target: "kpi-target", placement: "bottom",
    title: "Every number carries a tag",
    body: "Observed = read from source tables. Calculated = stated formula. Modelled = forecast, not observed. Assumed = editable assumption. Not recorded = the dataset has no such field, so nothing is invented.",
    tip: "Hover any tag to see its definition.",
  },

  // ---------- Executive Overview ----------
  {
    id: "ov-target", chapter: "overview", route: "/", target: "kpi-target",
    title: "Growth target row",
    body: "Target, current achievement, achievement % and the remaining gap. Each card shows the change vs 7 days earlier and a sparkline, so you see direction, not just level.",
  },
  {
    id: "ov-money", chapter: "overview", route: "/", target: "kpi-money",
    title: "Money and efficiency row",
    body: "Budget, spend (net of credits), the projected final result and cost per verified visitor against the target cost. Projected is tagged Modelled until the event is over.",
  },
  {
    id: "ov-pace", chapter: "overview", route: "/", target: "ov-pace",
    title: "Are registrations on pace?",
    body: "Registered and confirmed people at each weekly checkpoint vs the expected curve (goal × the 2025 sign-up curve). A gap that keeps widening is your earliest warning sign.",
  },
  {
    id: "ov-channels", chapter: "overview", route: "/", target: "ov-channels",
    title: "Which channels deliver",
    body: "Visitors credited by registration source. Read it as association, not causal lift: no channel had a control group.",
  },
  {
    id: "ov-insights", chapter: "overview", route: "/", target: "ov-insights",
    title: "Key insights, generated live",
    body: "The biggest funnel leak, the top-priority campaign, where to stop adding money, sponsor status and week-on-week momentum. They are regenerated from the data for the reporting date.",
  },
  {
    id: "ov-decisions", chapter: "overview", route: "/", target: "ov-decisions",
    title: "Campaign decisions",
    body: "Each campaign gets a rule-based SCALE, TEST, OPTIMIZE or STOP call with its priority score. Open takes you to the full reasoning on Campaign Performance.",
  },
  {
    id: "ov-alerts", chapter: "overview", route: "/", target: "ov-alerts", placement: "top",
    title: "Alerts become tasks",
    body: "Pacing, cost, show-up, budget, capacity and data-quality alerts, each with its threshold, diagnosis and action.",
    tip: "Try it: press Create task on any alert. It lands in Tasks & Execution with the alert as its source.",
  },

  // ---------- Analytics & Funnel ----------
  {
    id: "an-trend", chapter: "analysis", route: "/analytics", target: "an-trend",
    title: "Daily trends",
    body: "Switch the metric with the buttons on the card: registrations, spend or admissions per day. The series starts at the Trend from date in the filter bar.",
  },
  {
    id: "an-compare", chapter: "analysis", route: "/analytics", target: "an-compare", placement: "top",
    title: "Campaign comparison",
    body: "One row per campaign with spend, people, conversion and cost per outcome. Reach and impressions are platform events, not unique people.",
    tip: "Try it: click a column header to sort, click again to flip the order.",
  },
  {
    id: "fn-tabs", chapter: "analysis", route: "/funnel", target: "fn-tabs", placement: "bottom",
    title: "Two funnels",
    body: "The attendee funnel (identified people through to verified visitors) and the sponsor funnel (companies from first contact to signed) sit on separate tabs.",
  },
  {
    id: "fn-main", chapter: "analysis", route: "/funnel", target: "fn-main",
    title: "Conversion and drop-off",
    body: "Each stage shows its volume, conversion from the previous stage and how many people dropped. The highlighted row is the bottleneck.",
  },
  {
    id: "fn-bottleneck", chapter: "analysis", route: "/funnel", target: "fn-bottleneck",
    title: "The bottleneck, sized",
    body: "The stage with the most people recoverable if every channel matched the best one, and the campaigns driving the leak. Fix this before buying more reach.",
  },

  // ---------- Sponsors ----------
  {
    id: "sp-kpis", chapter: "sponsors", route: "/sponsors", target: "sp-kpis",
    title: "Pipeline volume",
    body: "Companies identified, interested, meetings, qualified and signed are kept separate. Pipeline value is never shown as revenue, and cash collected is marked Not recorded because the workbook has no payment field.",
  },
  {
    id: "sp-table", chapter: "sponsors", route: "/sponsors", target: "sp-table", placement: "top",
    title: "Company intelligence",
    body: "Every company with its derived status, interest level, follow-up flag and next action. The rules behind each derived field are listed at the bottom of the page.",
    tip: "Try it: search for a company or filter by status to find who needs a follow-up.",
  },

  // ---------- Campaigns & Budget ----------
  {
    id: "cp-ranking", chapter: "decide", route: "/campaigns", target: "cp-ranking",
    title: "Priority ranking (0–100)",
    body: "40% efficiency, 25% volume, 20% downstream quality, 15% evidence. The weights are a product decision and are shown next to the ranking. Use the chips at the top to filter by decision.",
  },
  {
    id: "cp-bets", chapter: "decide", route: "/campaigns", target: "cp-bets", placement: "top",
    title: "Five-bet control panel",
    body: "Each growth bet has scale, change and stop lines. Status is computed from those thresholds, never set by hand. Edit a threshold and every page recomputes.",
  },
  {
    id: "bg-plan", chapter: "decide", route: "/budget", target: "bg-plan",
    title: "Next-edition budget plan",
    body: "The same ₹3.0L split across the five bets, with incremental visitors, rupees per incremental visitor and confidence for each. Toggle Base and Stretch assumptions on the card.",
  },
  {
    id: "bg-sim", chapter: "decide", route: "/budget", target: "bg-sim",
    title: "What-if simulator",
    body: "Edit any campaign's scenario budget, or change conversion, show-up and the diminishing-returns multiplier, then press Run scenario. The result card shows modelled visitors, target gap and cost per visitor.",
    tip: "Try it: take ₹20k off Paid Social, add it to Referrals, and run the scenario.",
  },
  {
    id: "bg-alloc", chapter: "decide", route: "/budget", target: "bg-alloc", placement: "top",
    title: "Where should the next ₹X go?",
    body: "The allocator spends extra money where the model says it buys the most visitors, and tells you when holding cash beats funding channels the diagnosis says to stop.",
  },

  // ---------- Experiments & Execution ----------
  {
    id: "ex-card", chapter: "execute", route: "/experiments", target: "ex-card",
    title: "Pre-registered experiments",
    body: "Bets that need causal evidence run as experiments. Each card fixes the hypothesis, audience, control, success rule and stop rule before any result arrives. Edit changes the design; every change is logged.",
  },
  {
    id: "ex-result", chapter: "execute", route: "/experiments", target: "ex-result", placement: "top",
    title: "Record a result",
    body: "Enter treated and control numbers. The app runs a two-proportion z-test with p-value and minimum detectable effect, and results feed straight into bet status.",
  },
  {
    id: "mg-list", chapter: "execute", route: "/manager", target: "mg-list",
    title: "Campaign Manager",
    body: "Create, edit, activate or pause next-edition campaigns with owner, bet, dates, budget, target KPI and linked experiment. Budgets here drive the plan on Budget & ROI.",
  },
  {
    id: "tk-kpis", chapter: "execute", route: "/tasks", target: "tk-kpis",
    title: "Execution health",
    body: "Active, average progress, overdue and blocked tasks. Blocked means a task is waiting on an unfinished dependency.",
  },
  {
    id: "tk-board", chapter: "execute", route: "/tasks", target: "tk-board", placement: "top",
    title: "Board or table",
    body: "Every task shows its owner, deadline, priority, progress and the signal that created it (an alert, a bet, a sponsor or the analyst). Switch between Board and Table views at the top of the page.",
  },
  {
    id: "tk-log", chapter: "execute", route: "/tasks", target: "tk-log", placement: "top",
    title: "Decision log",
    body: "Every create and update across the app is written here, so you can audit who changed what and when.",
  },

  // ---------- Analyst ----------
  {
    id: "ai-chat", chapter: "analyst", route: "/analyst", target: "ai-chat", placement: "right",
    title: "Ask in plain English",
    body: "The analyst answers only through allowed analytical tools over the live tables. Each answer shows the calculation, diagnosis, recommendation, confidence and evidence. Follow-ups such as \"Why?\" keep context.",
    tip: "Try it: click \"Are we on track?\" in the suggestions, then ask \"Why?\".",
  },
  {
    id: "ai-grounded", chapter: "analyst", route: "/analyst", target: "ai-grounded", placement: "left",
    title: "It refuses what the data cannot support",
    body: "Every number in an answer is checked against tool evidence. Questions about cash collected, causal lift or demographics get a clear refusal and the closest proxy. Proposed tasks only save after you confirm.",
  },
  {
    id: "ai-fab", chapter: "analyst", route: "/", target: "fab", placement: "left", drawer: "closed",
    title: "The analyst follows you",
    body: "On every other page, this button opens the analyst in a side drawer, so you can ask about the chart you are looking at without losing your place.",
  },

  // ---------- Data & Governance ----------
  {
    id: "dt-editor", chapter: "data", route: "/data", target: "dt-editor",
    title: "Live-data editor",
    body: "Change spend, a registration status or a target. Edits respect the data's versioning, and every page and the analyst recompute from the changed tables.",
    tip: "Reset to source data (top right of this card) restores the original datasets at any time.",
  },
  {
    id: "dt-assumptions", chapter: "data", route: "/data", target: "dt-assumptions",
    title: "Assumptions register",
    body: "Every model and alert assumption is here, tagged Assumed, External or Decision with its source. Change one and the forecast, alerts and bet statuses update everywhere.",
  },
  {
    id: "dt-quality", chapter: "data", route: "/data", target: "dt-quality", placement: "top",
    title: "Data quality, counted live",
    body: "Row counts, duplicate IDs, missing values and date coverage for every source table. Duplicates are removed at query time, never silently deleted.",
  },
  {
    id: "done", chapter: "data", route: "/",
    title: "You're ready",
    body: "Start each session on Executive Overview, act on alerts, check the bottleneck, decide on Campaign Performance and Budget, then track execution in Tasks. Ask the analyst when you need the why.",
    tip: "Replay the full tour or a single chapter anytime from the Guided tour button in the header.",
  },
];

export const normRoute = (p: string) => p.replace(/\/+$/, "") || "/";

export function stepsFor(chapterId?: string | null): TourStep[] {
  return chapterId ? STEPS.filter((s) => s.chapter === chapterId) : STEPS;
}

export function stepsForRoute(route: string): TourStep[] {
  const r = normRoute(route);
  return STEPS.filter((s) => s.route === r && s.target && s.chapter !== "start");
}
