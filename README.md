# CampusFest Growth Center — Bengaluru, Attendee Growth

**RISA Labs Growth APM assignment · Challenge A (Attendee Growth) · Ayush Singh**

A working command center behind the 3-slide strategy: analytics dashboard, campaign/experiment/task management, and an embedded AI Growth Copilot that answers from the live database, refuses what the data cannot support, and turns insights into confirmed tasks.

**Live demo:** `https://<your-github-username>.github.io/<repo-name>/` (deployed by the included GitHub Actions workflow — see §15).
No server, no accounts: a real Postgres database (PGlite, compiled to WebAssembly) runs inside the browser, is loaded from the unchanged datasets on first visit, and keeps your edits in IndexedDB.

- **North star:** unique verified external visitors.
- **2025 baseline:** 2,050, against a revised goal of 2,200.
- **Plan:** 2,445 base and 2,790 stretch on the same ₹3.0L budget.

| Deliverable | Where |
|---|---|
| Working Growth Center (dashboard, funnel, bottleneck, pacing, alerts) | `/` Command Center |
| Campaign performance + diagnosis + campaign management (CRUD) | `/campaigns` |
| Five-bet control panel (computed Scale/Change/Stop) + ₹3.0L budget allocation | `/bets` |
| What-if simulator + "Where should the next ₹X go?" | `/scenarios` |
| Experiment management with significance / MDE | `/experiments` |
| Execution: tasks, owners, deadlines + decision log | `/tasks` |
| AI Growth Copilot (full page + drawer on every page) | `/copilot` |
| Data quality, governance warnings, data dictionary, assumptions, **data editor** | `/data` |
| Testing report (generated from a real run) | [`TESTING.md`](TESTING.md) |

---

## 1. Problem, challenge, city

**Problem:** maximise the number of people who actually attend a college festival in a Tier-1 Indian city, with limited time, budget and people.

**Why Challenge A, not B:**
1. The attendee data defines its outcome exactly: distinct external person, admitted and verified at check-in.
2. It includes daily spend per campaign, so the copilot can answer "where should the next ₹X go?" from real economics.
3. The sponsor challenge's objective, cash collected, does not exist in its data. There is no payment or receipt field.

Decision-matrix score: A = 32, B = 24 (full matrix in the strategy notes).

**City: Bengaluru.**
- Bengaluru Urban has **1,106 colleges, the most of any district in India** (AISHE 2021-22; Jaipur is second with 703).
- Karnataka has the highest college density in India: 66 per lakh population (AISHE 2021-22).
- Estimated pool: **≈4.6 lakh college students** = 1,106 colleges × 413 average enrolment per college (Karnataka, AISHE 2020-21). *Model output; excludes universities.*
- The stretch target needs under 1% of that pool, so **audience size is not the constraint; channel mix is.**
- Our most efficient channels (college partnerships, referrals, communities) scale with the number of colleges and clubs.
- *Counterpoint, stated openly:* Delhi has more total higher-education students (11.45 lakh in Delhi state vs 24.4 lakh in all of Karnataka) and the largest metro network (374.5 km vs Bengaluru's ~103.6 km).

## 2. Strategy summary (from the deck)

- **Same ₹3.0L, +19% to +36% verified visitors.** Move money from channels whose sign-ups don't show up to channels whose sign-ups do, then protect show-up.
- 2025's shortfall was not reach or budget: 100.7% of the identified-people goal was hit, and ₹26k went unspent.
- The shortfall was mix. Paid Social and Creators took **55.5% of spend for 26.8% of attributed visitors**, and only 50% of their registrants came.

| # | Bet | Call | Δ visitors base / stretch | Budget | ₹ per Δ visitor | Confidence |
|---|---|---|---:|---:|---:|---:|
| 1 | College & club partnerships | Double down | +271 / +362 | ₹1.21L | 177 | 0.7 |
| 2 | Bring-a-friend referrals | Double down | +138 / +183 | ₹38k | 138 | 0.7 |
| 3 | Community hubs + search | Test → scale | +152 / +203 | ₹56k | 171 | 0.6 |
| 4 | Show-up defense (WhatsApp reconfirm-or-release) | Test from week 1 | +81 / +194 | ₹5k | 62 | 0.4 |
| 5 | Paid rebuild / retargeting | Restructure | −247 / −202 | ₹80k | ₹292 forgone | 0.5 |
| | **Net** | | **+395 / +740** | **₹3.0L** | | |

These figures are computed by the app (`/bets`), not typed in. Rows may differ by ±1 from the deck because of rounding.

**Prioritisation framework.**
- Rank = extra visitors × evidence confidence.
- Confidence scale:
  - 0.7 — observed, n ≥ 300
  - 0.6 — observed, n < 300
  - 0.5 — needs a causal test
  - 0.4 — outside evidence only
- Check: ₹ per extra visitor against the ₹292 per visitor forgone in cut channels.
- Gate: first signal within 3 weeks.

**Rejected:**
- Paid prospecting at scale: half of its sign-ups don't come.
- More nurture email: no attendance association (68.7% vs 69.1%).
- A celebrity headliner: eats the budget, with no evidence.

**Deprioritised:**
- Ticket deposits: they cut sign-ups, and our goal is a count.
- Sponsor activations as a lever: association only.
- Walk-in push: walk-ins were 6% of visitors and are unattributed.

## 3. Data sources

| Source | Use |
|---|---|
| `data/source/Attendee Dataset.xlsx` (unchanged) | All growth analytics. 10 sheets loaded raw (duplicates kept). |
| `data/source/Sponsor Dataset.xlsx` (unchanged) | Governance page, and to prove the copilot refuses "cash collected" (only reported `confirmed_value_inr` exists). |
| AISHE 2021-22 / 2020-21 (Ministry of Education), via Free Press Journal / PTI, Careers360 / PTI, Deccan Herald, Lok Sabha answer | City choice and audience size |
| PheedLoop Event Data Lab #05 (2026): free-event median no-show ~28% vs ~17% for paid | Show-up alert benchmark (72%); sizing the show-up lift |
| Cochrane review CD007458 (2013): SMS reminders, attendance risk ratio 1.14 (moderate-quality evidence, healthcare) | Upper reference for reminder lift (we use ¼–½ of it) |
| Meta WhatsApp Business India rate card: ₹0.115 per utility message | Show-up defense budget |
| Siasat / BMRCL reporting (Nov 2026): Namma Metro ~103.6 km | Accessibility |

The source event is **fictional** (CampusFest 2025). Bengaluru facts are external, and every assumption is labelled.

## 4. Data model

```
SOURCE (raw, loaded as-is; duplicates preserved)
  att_event, att_targets (versioned), att_campaigns, att_daily_marketing (campaign-day),
  att_people (person_id), att_interactions, att_registrations (registration_id),
  att_registration_history (versioned status), att_checkins (event_id), att_field_guide
  sp_* (sponsor workbook: brands, contacts, interactions, qualification, opportunities, history, activations)

APP (decisions, plans, execution)
  plan_targets     committed next-edition targets + 2025 baseline
  assumptions      every model/alert assumption, tagged ASSUMED / EXTERNAL / DECISION
  bets, bet_thresholds   the five bets and their scale/change/stop rules
  campaigns_plan   next-edition campaigns: owner, status, dates, budget, KPI, threshold, experiment, notes
  pace_curve       2025 cumulative sign-up share by week (OBSERVED)
  experiments, experiment_results
  tasks, decision_log   execution + audit trail of every change
```

Keys:
- `person_id` joins people ↔ registrations ↔ check-ins.
- `registration_id` joins registrations ↔ history.
- `campaign_id` joins everything to campaigns.

Names are display labels only and are never used for joins.

## 5. Cleaning and governance rules (enforced in `lib/engine/snapshot.ts`)

1. **Repeated IDs are removed at query time.** One row is kept per stable ID (`activity_id`, `person_id`, `registration_id`, `history_id`, `event_id`, `interaction_id`).
   - Repeated rows found: Daily Marketing 2, Registration History 4, Check-ins 20 (attendee); interactions 3, qualification 1, opportunity history 2 (sponsor).
   - The governance page counts them live. An inserted duplicate is handled (test T2b).
2. **No future leakage.**
   - Every metric is computed *as of* the selected date: later rows are invisible.
   - Status is the latest history version with `effective_at ≤ as-of`, ties broken by `history_id`.
   - Targets use the version in force at that date. Pacing checkpoints use only data up to each checkpoint.
3. **Only `person_type = 'external'` counts.** 40 internal, 10 staff and 10 test people are excluded.
4. **Only admitted + verified check-ins count**, deduplicated to people. The 3,290 verified admissions belong to 2,050 people.
5. **Spend is net of credits.** There are 4 negative rows, 2 of them after the event.
6. **Platform reach is never treated as people.**
7. **Attribution = the campaign on the person's earliest registration.** It shows association, not causation.
8. **Edits respect versioning.** Status edits insert a new history version, and target edits insert a new target version.

## 6. Metric definitions (data dictionary — also in-app on `/data`)

| Metric | Formula | Grain | Caveat |
|---|---|---|---|
| Unique verified external visitors | COUNT DISTINCT person_id, external, `result='admitted' AND verification='verified'`, ≤ as-of | person | Re-entries count once |
| Identified people | DISTINCT external person_id with `first_campaign_id`, first_seen ≤ as-of | person | Walk-ins excluded |
| Registration conversion | registered / identified | person | Per campaign: person's first campaign |
| Confirmation rate | confirmed / registered (latest status ≤ as-of) | person | No later statuses used |
| Show-up rate | came / registered (channel); came / confirmed | person | Observable only after the event starts |
| Cost per registrant | spend / registrants | campaign | Spend posts on few days; short windows are noisy |
| Cost per verified visitor | spend / verified visitors | campaign / overall | Attribution is association |
| Brochure share | registrants with brochure download / registrants | campaign | Tracks show-up across 7 campaigns (r = 0.93), directional |
| Pacing index | actual cumulative sign-ups / (registration goal × 2025 cumulative share at T−w) | week | The 2025 curve is fitted on 2025 itself |
| Target gap | target − actual; % = gap / target | overall | Target version in force |
| Incremental visitors (modelled) | model(scenario) − model(reference) | scenario | Never observed |
| Marginal cost per visitor (modelled) | cost per registrant × m / show-up | campaign | m is an assumption |

## 7. Forecast methodology (`lib/engine/model.ts`)

For every campaign *c* (all inputs read live):

```
extra spend  -> extra registrants = Δ / (cost_per_registrant_c × m)        m = 2.0 base, 1.5 stretch (ASSUMED)
cut spend    -> lost registrants  = Δ / cost_per_registrant_c × cut_mult    cut_mult = 1 (ASSUMED, conservative)
channel cap  -> spend ≤ 2 × 2025 spend (ASSUMED operating capacity)
visitors_c   =  registrants_c × observed show-up_c
total        =  Σ visitors_c + (show-up lift × registrants + lead recovery × avg show-up + waitlist) × (1 − overlap) + walk-ins
```

| Case | m | Show-up lift | Lead recovery | Waitlist | Overlap | Visitors | ₹/visitor |
|---|---|---|---|---|---|---:|---:|
| 2025 actual | – | – | – | – | – | 2,050 | 134 |
| Base | 2.0 | +3 pts | 0 | 0 | 10% | **2,445** | 123 |
| Stretch | 1.5 | +6 pts | 70 | 34 | 15% | **2,790** | 108 |

**Sensitivity (base):**
- m (3.0 → 1.5): ±193 visitors.
- Productivity of the cut spend: −120 / +60.
- Show-up lift: ±82.
- Walk-ins: ±65.

**Break-even:** the base still beats the 2,200 goal unless m > **3.47**.

The 3× stop thresholds were set below that line. The next ₹1L buys about +406 visitors at ₹246 each, but only by restoring channels the diagnosis says to stop. That is why the allocator recommends holding ₹71k of it.

**Planning vs monitoring.** Monitoring views use the as-of snapshot. The next-edition forecast always uses the last completed edition (all data), so viewing an earlier date never produces a forecast built on a partial month.

## 8. Assumptions register (all editable on `/data`; changes flow everywhere)

| Assumption | Value | Tag | Evidence | Sensitivity |
|---|---:|---|---|---|
| Diminishing-returns multiplier m (base / stretch) | 2.0 / 1.5 | ASSUMED | Above the worst observed drift (Paid Social 1.5× after Mar 15) | Largest |
| Cut-spend productivity | 1.0× | ASSUMED | Conservative | −120 / +60 |
| Channel capacity cap | 2× 2025 spend | ASSUMED | Colleges and ambassadors are finite | Binds College in the plan |
| Show-up lift (base / stretch) | 3 / 6 pts | ASSUMED | ¼–½ of Cochrane RR 1.14 (E); internal email null (O) | ±82 |
| Lead recovery / waitlist (stretch) | 70 / 34 | ASSUMED | 700 unregistered leads, 88 waitlisted never admitted (O) | Small |
| Overlap haircut | 10% / 15% | ASSUMED | Shared audiences | Small |
| Venue capacity | 2,500 / day | ASSUMED | Stretch peak ~1,950 + 25% buffer | Drives the capacity alert |
| Show-up alert | 72% | EXTERNAL | PheedLoop: free-event no-show ~28% | Alert only |
| Pacing alert | < 0.90 for 2 checks | DECISION | Deck slide 3 | Alert only |
| Cost thresholds | 2× / 3× 2025 cost per registrant | DECISION | 3× < 3.47× break-even | Bet status |
| Reconfirm 50% / 30%; switchback 5% / 10% | — | ASSUMED | No 2025 analogue | Bet status |
| Minimum sample to judge a bet | 30 registrants | DECISION | Avoids judging a channel on a few sign-ups | Bet status |

## 9. Dashboard architecture

```
GitHub Pages (static files only: HTML/JS + PGlite WASM + db/schema.sql + db/seed.sql)
   │
   ▼
Browser
  Next.js static export (React, Recharts)  ── pages call api("GET", "/api/overview?asOf=…")
        │
        ▼
  lib/api-core.ts   one dispatcher for every endpoint (overview, campaigns, bets, scenario,
        │           allocate, experiments, tasks, copilot, data, admin) + decision_log on every write
        ▼
  Analytics engine  lib/engine/*  (snapshot → analytics → model → insights)   + Copilot lib/copilot/*
        │  plain SQL
        ▼
  PGlite = PostgreSQL 17 compiled to WebAssembly, persisted in IndexedDB ("idb://campusfest-growth-center")
        seeded on first visit from db/schema.sql + db/seed.sql (generated by data/prepare.py from the
        unchanged Excel files in data/source/)
```

Why this shape: the brief asks for an *accessible link* with *persistent changes and reliable data updates*. A static site on GitHub Pages is free, needs no accounts or keys, and cannot go down for lack of a server. The analytics run on a real relational database (the same SQL the tests run in Node), not on hardcoded JSON.

**Each page and what it does:**

- **Command Center**
  - North star: actual, target in force, gap, % achieved, base and stretch forecasts, weekly trend.
  - Target vs actual table.
  - Real funnel with conversion and drop-off.
  - Bottleneck detector: calculated by "recoverable people" against the best campaign at each stage.
  - Pacing tracker: index and alert rule.
  - Alert engine, with a "Create task" button on each alert.
- **Campaigns**
  - Performance table sorted by a decision metric, filterable by bet, recommendation and evidence.
  - Data-driven diagnosis: efficient / scalable / downstream / expensive / sample / evidence type / decision.
  - Campaign management CRUD: owner, status, dates, budget, target, KPI, threshold, experiment, notes.
- **Bets & Budget**
  - Five-bet control panel. Status is computed from `bet_thresholds` and never set by hand.
  - A fourth state, ⚪ INSUFFICIENT DATA, is used instead of pretending to know.
  - ₹3.0L allocation: current vs recommended, change, modelled incremental visitors, ₹ per incremental visitor, confidence, status.
  - Editable thresholds.
- **Scenarios**
  - Simulator inputs: total budget, campaign budgets, conversion %, show-up pts, show-up lift, m, target, audience cap.
  - The output is labelled *MODELLED SCENARIO — NOT OBSERVED DATA*.
  - The "next ₹X" allocator is greedy and marginal: model gain × bet confidence, with caps, skipping STOP campaigns.
- **Experiments:** hypothesis, arms, thresholds, status, results.
  - Two-proportion z-test with p-value and minimum detectable effect.
  - Anything with p ≥ 0.05 is labelled "directional only".
- **Execution:** tasks (owner, deadline, priority, related campaign/bet, reason, source signal, status) and the decision log.
- **Data & Governance:** data editor, assumptions, plan targets, target versions, row counts and duplicates, missing values, date coverage, entity definitions, warnings, dictionary.

## 10. AI architecture and anti-hallucination

```
question
 → intent detection + policy (lib/copilot/rules.ts)
     · unsupported topics (cash/bank, causal "actual incremental", sponsor uplift, unique reach,
       demographics, revenue, real capacity) → check_data_availability → explicit refusal + closest proxy
 → allowed tools only (lib/copilot/tools.ts):
     get_target_status, get_funnel_metrics, get_campaign_metrics, compare_campaigns,
     get_campaign_diagnosis, get_bet_status, get_budget_allocation, get_pacing, identify_bottleneck,
     run_scenario, recommend_allocation, get_experiments, get_alerts, get_tasks, propose_task,
     check_data_availability, get_metric_definition, get_assumptions, get_data_quality
 → each tool queries the live DB at the as-of date → Evidence {facts tagged OBSERVED/CALCULATED/MODELLED/ASSUMED}
 → answer:  (a) grounded composer (no key)  or  (b) Gemini via function calling (GEMINI_API_KEY)
 → validator (lib/copilot/validator.ts): every number in the answer must match evidence
     (rounding, %, k, lakh, Indian grouping tolerated) — an LLM draft that fails is discarded
     and the grounded answer is shown
 → structured response: Answer · Calculation · Diagnosis · Recommendation · Confidence · Caveat · Evidence
 → optional action: propose_task → user clicks Confirm → POST /api/tasks (logged)
```

- **Follow-ups:** a small conversation state (last intent, campaign, ranking, scenario, amount) travels with each request.
  - Example chain: "Which campaign is best?" → "Why?" → "What if I cut *its* budget by 20%?" → "Should I do it?"
  - No server session is needed: the state travels with each question.
- **Live data:** nothing is cached or hardcoded. Change spend, a target or a status, and the next answer changes (tests T5 and T9, plus the live HTTP run in `TESTING.md`).
- **No key? No problem.** The grounded mode is a complete copilot, not a stub. Gemini only improves the wording and handles unusual phrasings.
- **Caveat:** the Gemini path was verified offline with stubbed HTTP responses (my sandbox cannot reach Google's API). Add a key and it runs live.

## 11. Experiment, alert and scenario frameworks

**Experiments (seeded):**
- **EXP-01 — WhatsApp reconfirmation.**
  - Design: 25% random holdout.
  - Success: reconfirm ≥ 50% and treated show-up ≥ holdout.
  - Stop: opt-out ≥ 12.7% (the 2025 email opt-out rate).
  - Minimum detectable effect is ≈ 5.5 pts at 80% power, so a 3-pt lift will read "directional only".
- **EXP-02 — Paid on/off switchback.** Off-week drop: ≤ 5% keep the cut; > 10% restore it.
- **EXP-03 — 10-college pilot.** Cost per registrant ≤ ₹138 and brochure share ≥ 55%.
- **How they drive bets:** recording results changes bet 4 and bet 5 status automatically (test T9).

**Alerts.** Each alert carries severity, metric, current value, threshold, diagnosis and recommended action:
- Pacing: below 0.90 for 2 weekly checks.
- Cost: a bet past its change or stop line.
- Show-up: confirmed → came below 72%.
- Budget: spend share above time share + 15%, or over budget.
- Capacity: projected peak day ≥ 90% of venue capacity.
- Data quality: duplicates, credits, pre-event, insufficient data.

**Scenario engine:** the same model as the forecast. Every output is labelled modelled.

## 12. Testing

See [`TESTING.md`](TESTING.md), generated by `npm run test:report` from an actual run.

**Result: 19/19 tests pass.** Coverage:
- Target, funnel and ranking (T1–T3).
- Budget scenario (T4).
- Data modification (T5).
- Unsupported causal, demographic and cash questions (T6, T6b, T7), plus a hypothetical that should *not* be refused (T6c).
- Follow-ups (T8).
- Threshold crossing (T9).
- Action creation with confirmation (T10).
- Bottleneck and pacing (X1–X2).
- Hallucination validator and LLM fallback (H1–H3).
- No future leakage (T1b) and duplicate handling (T2b).

The static build was also served exactly as GitHub Pages serves it and driven end to end in Chromium: first-visit seeding, a data edit changing the copilot's answer, a refusal, a confirmed task, persistence after reload, and reset (results in `TESTING.md`).

## 13. Known limitations

- The data is a fictional single edition. The pace curve and channel economics come from 2025 itself, so the 2025 replay is illustrative. A real next edition would stream into the same tables.
- Attribution is association only. No campaign had a control group, which is why bets 4 and 5 are experiments first.
- m, caps, show-up lift and capacity are assumptions. They are visible, editable, and their sensitivity is shown.
- Channel cost data is lumpy (spend posts on ~8 days per campaign), so weekly cost per registrant is noisy. Bet rules use cumulative values plus a 2-check persistence for stops, and a 30-registrant minimum before judging.
- **Persistence is per browser.** Each visitor gets their own copy of the database in IndexedDB; edits survive reloads in that browser but are not shared between people. (For a shared team database, the same SQL runs on any Postgres such as Supabase: swap `lib/db-browser.ts` for a server connection.) Use **Data & Governance → Reset to source data** to restore the original datasets at any time.
- Use one tab at a time: two tabs writing to the same in-browser database can conflict.
- There is no authentication (fine for a demo).
- The copilot's rule-based intent detection covers the documented question families. Unusual phrasings fall back to a help message. Gemini, when enabled, widens coverage, and the validator keeps it grounded.

## 14. Setup (local)

Requirements: Node.js 20+ (22 recommended). No accounts, keys or database server.

```bash
npm install
npm run dev            # http://localhost:3000   (copies PGlite + SQL into public/, then starts Next.js)
npm test               # 19 tests on a fresh in-memory Postgres with the real datasets
npm run build          # static site in ./out
npm run preview        # serve ./out locally
npm run test:report    # regenerate TESTING.md from a real run
npm run prep:data      # regenerate db/*.sql from data/source/*.xlsx (Python 3 + pandas + openpyxl)
```

Optional Gemini: open **AI Copilot → Optional: Gemini wording**, paste a free Google AI Studio key. It is stored only in that browser (never in the repo).

## 15. Deployment to GitHub Pages (free)

1. Create a new **public** GitHub repository (e.g. `campusfest-growth-center`) and push this folder to the `main` branch (Antigravity, VS Code or `git push`).
2. In the repository: **Settings → Pages → Build and deployment → Source: GitHub Actions**.
3. The workflow `.github/workflows/deploy.yml` runs on every push: `npm ci` → `npm test` → `npm run build` (base path `/<repo-name>` is set automatically) → publishes `out/` to Pages.
4. Your link: `https://<username>.github.io/<repo-name>/` (shown in **Actions → Deploy to GitHub Pages → deploy**). First run takes ~3 minutes.

If the repository is named `<username>.github.io`, the site is served at the root and the workflow sets an empty base path automatically.

## 16. Example copilot questions

- How are we doing against target? · Why are visitors below target? · Where is the funnel bottleneck?
- Which campaign is best? → Why? → What if I cut its budget by 20%? → Should I do it?
- What happens if I move ₹20k from paid to referrals? · What if conversion falls by 10%? · What if the target is 3,000?
- Where should the next ₹50k go? · Which bets should we scale? · Are we on pace with sign-ups? · Any alerts?
- What is the cost per verified visitor? · How many confirmed registrations do we have? · What does show-up rate mean?
- Create a task to contact five colleges by Friday (→ Confirm)
- What was the actual incremental attendance caused by Paid Social? *(refused: association only)*
- What was actual cash collected from sponsors? *(refused: only reported value exists)*
- How many female students attended? *(refused: no such field)*

## 17. Tools used, and what was reused, modified and verified

**Stack (all free):**
- Next.js 16 (static export), React 19, TypeScript, Recharts.
- PGlite 0.6 (PostgreSQL in WebAssembly) in the browser with IndexedDB persistence, and in Node for tests.
- GitHub Pages + GitHub Actions for hosting and CI.
- Vitest; Python + pandas for data preparation; Playwright for the browser end-to-end check.
- Gemini API (optional, free tier, key entered in the browser).

**How it was built:**
- Written for this assignment with Claude (Anthropic) as a coding and analysis assistant.
- No templates were reused.
- Every metric was verified against an independent pandas audit of the workbooks. The engine reproduces the deck's base (2,445), stretch (2,790) and next-₹1L (+406 at ₹246) figures.
