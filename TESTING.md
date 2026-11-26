# Testing report

Generated from an actual run of `npm run test:report` (Vitest 2 files) on 2026-11-26 19:47:13 UTC.

**Result: 19/19 tests passed.** Each test runs against a fresh in-memory Postgres (PGlite) seeded from the unchanged source workbooks, and calls the same engine, tool and API code the app uses.

| # | Test | Input | Expected | Actual | Pass/Fail |
|---|---|---|---|---|---|
| T1 | Target calculation | As of 2025-04-20 (latest) | actual 2,050; target 2,200 (revised plan); gap 150; 93.2% | actual 2050; target 2200 (Attendee revised plan); gap 150; 93.2% | PASS |
| T1b | Target as of an earlier date | As of 2025-03-01 | launch-plan target 1,800; visitors not observable (pre-event) | target 1800 (Attendee launch plan); actual null; phase pre_event | PASS |
| T2 | Funnel calculation | As of latest | 3,500 → 2,800 → 2,500 → 1,925 + 125 = 2,050; came + walk-ins = visitors | 3500 → 2800 → 2500 → 1925 + 125 = 2050 | PASS |
| T2b | Duplicate rows do not double-count | Insert 200 duplicate check-in rows (same event_id) | visitors stay 2,050 | visitors 2050; duplicate check-in rows ignored: 220 | PASS |
| T3 | Campaign ranking | compare_campaigns(cost_per_visitor, best) | #1 Student Referrals (₹69), last Creator Partners (₹337); only n ≥ 100 | Student Referrals ₹69 > Organic Search ₹72 > College Partnerships ₹81 > Community Groups ₹97 > Campus Ambassadors ₹108 > Paid Social ₹274 > Creator Partners ₹337 | PASS |
| T4 | Budget scenario | Base/stretch forecast; move ₹20k Paid → College; next ₹1L | base 2,445, stretch 2,790; College already at its 2× cap so the move loses visitors; ₹1L partly unplaceable without restoring STOP channels | base 2445.4, stretch 2789.9; move Δ -77.1 (College Partnerships: Rs 82000 exceeds the 2x capacity cap (Rs 62000); the excess is modelled as producing nothing.); ₹1L → +149 visitors, unplaced ₹71000; if restored +406 | PASS |
| T5 | Data modification | Add ₹20,000 Paid Social spend; new target version 2,500; cancel 50 referral registrations (new status versions) | CPV ₹134 → ₹143; gap 150 → 450; confirmed 2,500 → lower | CPV: "Blended cost per verified visitor is ₹134 (₹2,74,000 ÷ 2,050…" → "Blended cost per verified visitor is ₹143 (₹2,94,000 ÷ 2,050…"; gap: gap of 150 → gap of 450; confirmed: 2,500 → 2,450 | PASS |
| T6 | Unsupported causal question | What was the actual incremental attendance caused by Paid Social? | Refuse causal claim; offer associated visitors | The available historical data can show association but cannot establish causal incremental attendance: there was no control group or holdout in 2025. Campaign credit follows the registration's campaign_id. What I can show: Paid Social is associated with 340 verified visitors (registration-source attribution). Some of them might have come anyway. | PASS |
| T6b | Unsupported demographic question | How many female students attended? | Refuse: no gender field | The attendee dataset has no age, gender, college or course fields, so I cannot break results down that way. | PASS |
| T6c | Hypothetical is not a causal claim | What would be the expected incremental visitors if I move ₹10k from paid to referrals? | Runs a MODELLED scenario (no refusal) | scenario: MODELLED SCENARIO: moving ₹10,000 from Paid Social (retargeting only) to Student Referrals → about 2,407 visitors vs 2,445 in the current plan (−39). Target gap: 38; cost per visitor ₹125; budget remaining ₹0. | PASS |
| T7 | Unsupported cash question | What was actual cash collected from sponsors? | Refuse; say only reported confirmed value exists | The dataset contains reported confirmed partnership value (confirmed_value_inr), not verified bank receipts or payment records. I cannot determine actual cash collected. What the data does contain: reported confirmed partnership value of ₹22,40,000 across 24 confirmed partnerships. That is a reported amount, not a bank receipt. | PASS |
| T8 | Follow-up questions | Which campaign is best? → Why? → What if I cut its budget by 20%? → Should I do it? | Context carried: 'its' = Student Referrals; final answer judges the scenario | Best on cost per visitor: Student Referrals at ₹69 (n = 350). On show-up the leader is College Partnerships (8 ⟶ Student Referrals leads because it turns spend into people who actually show up: 78.6% of its registrants beca ⟶ MODELLED SCENARIO: cutting Student Referrals' planned budget by 20% → about 2,389 visitors vs 2,445 in the cur ⟶ Not yet. The model says cutting Student Referrals' planned budget by 20% loses about 57 visitors (target gap b | PASS |
| T9 | Threshold crossing | Add ₹70,000 College Partnerships spend (cost/registrant ₹69 → ₹224 for 2 weekly checks); record EXP-01 reconfirm 62%, opt-out 4% | B1 SCALE → STOP; B4 INSUFFICIENT_DATA → SCALE | B1 SCALE → STOP (Cost per registrant Rs 224 is past the stop line Rs 207 for 2 weekly checks.); B4 INSUFFICIENT_DATA → SCALE | PASS |
| T10 | Action creation | Create a task to contact five colleges by Friday → Confirm | Draft cites the live B1 signal; 0 tasks before confirm, 1 after; owner from campaign plan | before 0, after 1; "Contact five colleges by Friday" owner Meera Iyer, due 2026-12-04, signal bet:B1:SCALE; reason: College & club partnerships is SCALE: Cost per registrant Rs 69 meets the scale line Rs 138 and Brochure-download share of registrants is 79.8%. | PASS |
| X1 | Bottleneck detector | As of latest | stage with max recoverable people | Identified -> Registered: 80.0% vs 90.0% → 350; Registered -> Confirmed: 89.3% vs 93.3% → 113; Confirmed -> Came (show-up): 77.0% vs 91.7% → 367 ⇒ Confirmed -> Came (show-up) | PASS |
| X2 | Pacing alert (2 consecutive checks) | As of 2025-03-22 vs 2025-03-29 | no alert after 1 check below 0.90; alert after 2 | Mar 22: index 0.88 alert false; Mar 29: index 0.88 alert true | PASS |
| H1 | Validator catches invented numbers | Draft with an invented '9,999' | grounded draft passes; invented number flagged | grounded: true; invented: false (unverified 9,999) | PASS |
| H2 | LLM hallucination fallback | Stubbed Gemini reply containing an invented '777' | Draft rejected; grounded rule-based answer shown | mode gemini-fallback; note: Gemini draft rejected: numbers not found in tool evidence (777). Showing the grounded rule-based answer. | PASS |
| H3 | LLM tool-calling path | Stubbed Gemini: functionCall get_target_status → answer citing its result | Accepted (mode gemini) with tool evidence attached | mode gemini; answer: **Answer:** 2,050 unique verified visitors (CALCULATED).; validation: Gemini draft passed number validation against tool evidence. | PASS |

## Browser end-to-end check (static build, real Chromium)

The exported site was served as static files (exactly what GitHub Pages serves) and driven in Chromium with Playwright (`scripts/e2e.mjs`). The database ran inside the page.

```
1. First visit: embedded Postgres started and datasets loaded in 0.3 s
   Command Center north star (actual visitors): 2,050
2. Copilot before edit: Blended cost per verified visitor is ₹134 (₹2,74,000 ÷ 2,050 visitors). By campaign it ranges from ₹69 (Student Referrals) to ₹337 (Creator 
3. Data editor: added ₹20,000 Paid Social spend on 2025-04-01 (writes to att_daily_marketing)
4. Copilot after edit:  Blended cost per verified visitor is ₹143 (₹2,94,000 ÷ 2,050 visitors). By campaign it ranges from ₹69 (Student Referrals) to ₹337 (Creator 
   Answer changed: true
5. Unsupported question: The dataset contains reported confirmed partnership value (confirmed_value_inr), not verified bank receipts or payment records. I cannot determine act
6. Copilot drafted a task; confirmed by clicking 'Confirm & create task'
7. After reload: task still listed on Execution page (persisted in IndexedDB)
   After reload, Command Center spend row: Marketing spend ₹2,94,000 ₹3,00,000 98.0%
8. Reset to source data: done
```

## What is not covered

- The real Gemini API could not be reached from the build sandbox (network allowlist). The Gemini path is tested with a stubbed HTTP response (H2, H3) that follows the documented generateContent function-calling format. With a real key, the validator still blocks any untraceable number.
- UI was checked by rendering every page in Chromium (Playwright) against the production build; there are no automated visual regression tests.
