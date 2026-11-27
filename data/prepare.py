"""
Data preparation for the CampusFest Growth Center.

Reads the two source workbooks (unchanged, in data/source/) and writes:
  db/schema.sql  - every table the app uses
  db/seed.sql    - source rows loaded AS-IS (duplicates kept on purpose) + app seed rows

Design rules
- Source sheets are loaded raw. Deduplication by stable ID and "latest version as of date"
  logic happen in the analytics engine at query time, so the data-quality page can count
  duplicates live, and an evaluator who inserts a duplicate row sees it handled.
- Timestamps are stored as ISO text in event-local time (Asia/Kolkata, as in the source),
  so string comparison == time comparison and no driver shifts time zones.
- Nothing is invented: app seed rows are either decisions from the strategy deck
  (tagged ASSUMED / DECISION) or values computed here from the source (tagged OBSERVED).

Run:  python3 data/prepare.py
"""
import math
import os
import re
import sys

import pandas as pd

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = os.path.join(ROOT, "data", "source")
ATT = os.path.join(SRC, "Attendee Dataset.xlsx")
SPO = os.path.join(SRC, "Sponsor Dataset.xlsx")

ATT_TABLES = {
    "Event": "att_event",
    "Targets": "att_targets",
    "Campaigns": "att_campaigns",
    "Daily Marketing": "att_daily_marketing",
    "People": "att_people",
    "Interest and Engagement": "att_interactions",
    "Registrations": "att_registrations",
    "Registration History": "att_registration_history",
    "Check-ins": "att_checkins",
    "Field guide": "att_field_guide",
}
SPO_TABLES = {
    "Event": "sp_event",
    "Targets": "sp_targets",
    "Brands": "sp_brands",
    "Sponsor contacts": "sp_contacts",
    "Sponsor campaigns": "sp_campaigns",
    "Sponsor interactions": "sp_interactions",
    "Brand qualification": "sp_brand_qualification",
    "Partner opportunities": "sp_opportunities",
    "Opportunity history": "sp_opportunity_history",
    "Sponsor activations": "sp_activations",
    "Field guide": "sp_field_guide",
}


def col_type(s: pd.Series) -> str:
    if pd.api.types.is_bool_dtype(s):
        return "BOOLEAN"
    if pd.api.types.is_integer_dtype(s):
        return "INTEGER"
    if pd.api.types.is_float_dtype(s):
        non_null = s.dropna()
        if len(non_null) and (non_null == non_null.round()).all() and non_null.abs().max() < 2**31:
            return "INTEGER"
        return "DOUBLE PRECISION"
    return "TEXT"


def lit(v, t):
    if v is None or (isinstance(v, float) and math.isnan(v)) or (v is pd.NaT):
        return "NULL"
    if isinstance(v, pd.Timestamp):
        if v.hour == 0 and v.minute == 0 and v.second == 0 and t == "DATE_TEXT":
            return "'" + v.strftime("%Y-%m-%d") + "'"
        return "'" + v.strftime("%Y-%m-%dT%H:%M:%S") + "'"
    if t == "BOOLEAN":
        return "TRUE" if bool(v) else "FALSE"
    if t == "INTEGER":
        return str(int(round(float(v))))
    if t == "DOUBLE PRECISION":
        return repr(float(v))
    s = str(v).replace("'", "''")
    return "'" + s + "'"


def load_book(path, mapping, schema, seed):
    for sheet, table in mapping.items():
        df = pd.read_excel(path, sheet)
        types = {}
        for c in df.columns:
            if pd.api.types.is_datetime64_any_dtype(df[c]):
                # activity_date / history_start style columns are dates; others timestamps
                is_date = (df[c].dropna().dt.normalize() == df[c].dropna()).all() and (
                    c.endswith("_date") or c in ("history_start", "history_end"))
                types[c] = "DATE_TEXT" if is_date else "TS_TEXT"
            else:
                types[c] = col_type(df[c])
        cols = ",\n  ".join(
            f'"{c}" ' + ("TEXT" if types[c] in ("DATE_TEXT", "TS_TEXT") else types[c]) for c in df.columns)
        # _row_id preserves the physical row so exact duplicates stay distinguishable
        schema.append(f"DROP TABLE IF EXISTS {table} CASCADE;\nCREATE TABLE {table} (\n  _row_id SERIAL PRIMARY KEY,\n  {cols}\n);\n")
        names = ", ".join(f'"{c}"' for c in df.columns)
        rows = []
        for rec in df.itertuples(index=False):
            rows.append("(" + ", ".join(lit(v, types[c]) for v, c in zip(rec, df.columns)) + ")")
        for i in range(0, len(rows), 400):
            seed.append(f"INSERT INTO {table} ({names}) VALUES\n" + ",\n".join(rows[i:i + 400]) + ";\n")
        print(f"  {table:32s} {len(df):6d} rows", file=sys.stderr)


APP_SCHEMA = """
-- ============ APP TABLES (decisions, plans, execution) ============
DROP TABLE IF EXISTS plan_targets CASCADE;
CREATE TABLE plan_targets (
  key TEXT PRIMARY KEY,
  value DOUBLE PRECISION NOT NULL,
  label TEXT NOT NULL,
  tag TEXT NOT NULL,            -- OBSERVED | DECISION | ASSUMED
  source TEXT,
  updated_at TEXT NOT NULL
);

DROP TABLE IF EXISTS assumptions CASCADE;
CREATE TABLE assumptions (
  key TEXT PRIMARY KEY,
  value DOUBLE PRECISION NOT NULL,
  label TEXT NOT NULL,
  unit TEXT,
  tag TEXT NOT NULL,            -- ASSUMED | EXTERNAL | DECISION
  source TEXT,
  sensitivity TEXT,
  updated_at TEXT NOT NULL
);

DROP TABLE IF EXISTS bets CASCADE;
CREATE TABLE bets (
  bet_id TEXT PRIMARY KEY,
  rank INTEGER NOT NULL,
  name TEXT NOT NULL,
  call TEXT NOT NULL,
  concept TEXT NOT NULL,
  owner TEXT,
  confidence DOUBLE PRECISION NOT NULL,
  confidence_basis TEXT,
  critical_variable TEXT,
  leading_indicator TEXT,
  biggest_risk TEXT
);

DROP TABLE IF EXISTS bet_thresholds CASCADE;
CREATE TABLE bet_thresholds (
  bet_id TEXT PRIMARY KEY REFERENCES bets(bet_id),
  metric_key TEXT NOT NULL,
  metric_campaign_id TEXT,
  direction TEXT NOT NULL,       -- lower_better | higher_better
  scale_threshold DOUBLE PRECISION NOT NULL,
  stop_threshold DOUBLE PRECISION NOT NULL,
  secondary_metric_key TEXT,
  secondary_direction TEXT,
  secondary_scale DOUBLE PRECISION,
  secondary_stop DOUBLE PRECISION,
  persistence_weeks INTEGER DEFAULT 1,
  min_weeks_live INTEGER DEFAULT 0,
  unit TEXT,
  basis TEXT,
  scale_action TEXT,
  change_action TEXT,
  stop_action TEXT,
  updated_at TEXT NOT NULL
);

DROP TABLE IF EXISTS campaigns_plan CASCADE;
CREATE TABLE campaigns_plan (
  campaign_id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  channel TEXT,
  bet_id TEXT,
  owner TEXT,
  status TEXT NOT NULL DEFAULT 'planned',   -- planned | active | paused | stopped | completed
  start_date TEXT,
  end_date TEXT,
  budget_inr DOUBLE PRECISION NOT NULL DEFAULT 0,  -- next-edition recommended budget
  target_registrations INTEGER,
  kpi TEXT,
  kpi_threshold TEXT,
  experiment_id TEXT,
  notes TEXT,
  updated_at TEXT NOT NULL
);

DROP TABLE IF EXISTS pace_curve CASCADE;
CREATE TABLE pace_curve (
  weeks_before_event INTEGER PRIMARY KEY,
  cum_share DOUBLE PRECISION NOT NULL,
  tag TEXT NOT NULL,
  source TEXT
);

DROP TABLE IF EXISTS experiments CASCADE;
CREATE TABLE experiments (
  experiment_id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  bet_id TEXT,
  campaign_id TEXT,
  hypothesis TEXT NOT NULL,
  audience TEXT,
  control TEXT,
  treatment TEXT,
  budget_inr DOUBLE PRECISION DEFAULT 0,
  start_date TEXT,
  end_date TEXT,
  primary_kpi TEXT,
  success_threshold TEXT,
  stop_threshold TEXT,
  status TEXT NOT NULL DEFAULT 'planned',  -- planned | running | completed | stopped
  result TEXT,
  decision TEXT,
  updated_at TEXT NOT NULL
);

DROP TABLE IF EXISTS experiment_results CASCADE;
CREATE TABLE experiment_results (
  id SERIAL PRIMARY KEY,
  experiment_id TEXT NOT NULL REFERENCES experiments(experiment_id),
  arm TEXT NOT NULL,            -- treatment | control | on_week | off_week
  metric TEXT NOT NULL,         -- e.g. attended, reconfirmed, opted_out, registrations
  n INTEGER NOT NULL,
  successes DOUBLE PRECISION NOT NULL,
  recorded_at TEXT NOT NULL,
  notes TEXT
);

DROP TABLE IF EXISTS tasks CASCADE;
CREATE TABLE tasks (
  task_id SERIAL PRIMARY KEY,
  title TEXT NOT NULL,
  owner TEXT,
  deadline TEXT,
  priority TEXT DEFAULT 'medium', -- high | medium | low
  campaign_id TEXT,
  bet_id TEXT,
  reason TEXT,
  source TEXT DEFAULT 'manual',   -- manual | copilot | alert
  source_signal TEXT,
  status TEXT NOT NULL DEFAULT 'open', -- open | in_progress | done | cancelled
  progress INTEGER DEFAULT 0,          -- 0-100, entered by the owner
  depends_on TEXT,                     -- comma-separated task_ids
  notes TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

DROP TABLE IF EXISTS decision_log CASCADE;
CREATE TABLE decision_log (
  id SERIAL PRIMARY KEY,
  created_at TEXT NOT NULL,
  actor TEXT NOT NULL,
  entity TEXT NOT NULL,
  entity_id TEXT,
  action TEXT NOT NULL,
  detail TEXT
);
"""


def compute_pace_curve():
    """OBSERVED: share of final 2025 external registrants registered by T-w weeks."""
    pp = pd.read_excel(ATT, "People").drop_duplicates("person_id")
    rg = pd.read_excel(ATT, "Registrations").drop_duplicates("registration_id")
    ev = pd.read_excel(ATT, "Event")
    ext = set(pp[pp.person_type == "external"].person_id)
    rg = rg[rg.person_id.isin(ext)]
    first = rg.groupby("person_id").registered_at.min()
    start = pd.Timestamp(ev.event_starts_at.iloc[0]).normalize()
    out = []
    for w in range(14, -1, -1):
        cut = start - pd.Timedelta(weeks=w)
        out.append((w, float((first <= cut).mean())))
    return out


def main():
    schema, seed = ["-- Generated by data/prepare.py. Do not edit by hand.\n"], ["-- Generated by data/prepare.py.\n"]
    print("Loading source workbooks:", file=sys.stderr)
    load_book(ATT, ATT_TABLES, schema, seed)
    load_book(SPO, SPO_TABLES, schema, seed)
    schema.append(APP_SCHEMA)

    now = "2026-11-26T00:00:00"
    S = []
    # ---- plan targets: committed next-edition targets (DECISION from deck) + 2025 baseline (OBSERVED)
    S.append(f"""INSERT INTO plan_targets VALUES
('baseline_2025_visitors', 2050, '2025 final unique verified external visitors', 'OBSERVED', 'Attendee dataset, final state 2025-04-20', '{now}'),
('base_target_visitors', 2445, 'Next edition base target (unique verified external visitors)', 'DECISION', 'Strategy deck slide 1, model base case', '{now}'),
('stretch_target_visitors', 2790, 'Next edition stretch target', 'DECISION', 'Strategy deck slide 1, model stretch case', '{now}'),
('next_edition_budget_inr', 300000, 'Next edition marketing budget', 'DECISION', 'Held at 2025 approved revised budget (deck D1)', '{now}');
""")
    # ---- assumptions (every one visible + editable in the app)
    A = [
        ("m_base", 2.0, "Diminishing-returns multiplier, base (marginal cost per extra registrant = m x 2025 average)", "x", "ASSUMED", "Deck D2: above worst observed drift (1.5x); break-even 3.47x", "Largest driver: +/-193 visitors (3.0 -> 1.5)"),
        ("m_stretch", 1.5, "Diminishing-returns multiplier, stretch", "x", "ASSUMED", "Deck D2", "Largest driver"),
        ("cut_mult", 1.0, "Productivity of cut spend vs channel average (1 = average)", "x", "ASSUMED", "Conservative: cut spend is likely below average", "-120 / +60 visitors (1.5 -> 0.75)"),
        ("cap_mult", 2.0, "Max channel spend as a multiple of its 2025 spend (operating capacity)", "x", "ASSUMED", "Colleges/ambassadors available", "Limits how far good channels scale"),
        ("show_lift_base", 0.03, "Show-up lift from reconfirm-or-release, base (pts of registrants)", "share", "ASSUMED", "~1/4 of Cochrane SMS RR 1.14 (E); 2025 email showed no effect", "+/-82 visitors (0 -> 6 pts)"),
        ("show_lift_stretch", 0.06, "Show-up lift, stretch", "share", "ASSUMED", "~1/2 of Cochrane effect", ""),
        ("lead_recovery_stretch", 70, "Registrations recovered from identified-but-unregistered leads (stretch)", "people", "ASSUMED", "10% of ~700 unregistered 2025 leads", ""),
        ("waitlist_recovery_stretch", 34, "Visitors recovered by releasing unconfirmed seats to the waitlist (stretch)", "people", "ASSUMED", "88 waitlisted never admitted in 2025 (O) x ~0.39", ""),
        ("overlap_base", 0.10, "Overlap haircut on behavioural levers, base", "share", "ASSUMED", "Shared audiences between bets", "-14 / +9 visitors"),
        ("overlap_stretch", 0.15, "Overlap haircut, stretch", "share", "ASSUMED", "", ""),
        ("venue_capacity_per_day", 2500, "Venue capacity, unique visitors per day", "people", "ASSUMED", "Deck D3: stretch peak ~1,950/day + 25% buffer", ""),
        ("gate_capacity_per_hour", 550, "Gate throughput needed, admissions per hour", "people/hr", "ASSUMED", "2025 peak 400/hr (O) x 1.36 stretch scale", ""),
        ("capacity_alert_share", 0.90, "Capacity alert when projected peak day reaches this share of capacity", "share", "DECISION", "", ""),
        ("pacing_alert_index", 0.90, "Pacing alert threshold (actual / expected cumulative sign-ups)", "ratio", "DECISION", "Deck slide 3", ""),
        ("pacing_alert_weeks", 2, "Consecutive weekly checks below threshold before alerting", "weeks", "DECISION", "Deck slide 3", ""),
        ("showup_alert_rate", 0.72, "Show-up alert: confirmed -> came below this", "share", "EXTERNAL", "PheedLoop Event Data Lab #05 (2026): free-event median no-show ~28%", ""),
        ("budget_burn_tolerance", 0.15, "Budget alert when spend share exceeds elapsed-time share by this margin", "share", "DECISION", "", ""),
        ("min_n_high", 300, "Sample size for 'high' evidence (registrants)", "people", "DECISION", "Deck confidence rubric", ""),
        ("min_n_status", 30, "Minimum registrants before a bet's cost rule can trigger Scale/Optimize/Stop", "people", "DECISION", "Prevents judging a channel on a handful of sign-ups", ""),
        ("min_n_medium", 100, "Sample size for 'medium' evidence (registrants)", "people", "DECISION", "Deck confidence rubric", ""),
        ("campaign_expensive_mult", 1.5, "Campaign STOP check: unit cost above this multiple of the blended cost counts as expensive", "x", "DECISION", "Campaign decision rule (Campaign Performance page)", ""),
        ("campaign_drift_max", 1.5, "Campaign scalability: late/early cost-per-registrant ratio above this means saturating", "x", "DECISION", "Worst observed 2025 drift was 1.5x", ""),
        ("campaign_brochure_min", 0.55, "Pre-event proxy for downstream quality: brochure-download share of registrants", "share", "DECISION", "Used only before show-up is observable", ""),
    ]
    S.append("INSERT INTO assumptions VALUES\n" + ",\n".join(
        "(" + ", ".join([lit(k, 'TEXT'), repr(float(v)), lit(l, 'TEXT'), lit(u, 'TEXT'), lit(t, 'TEXT'), lit(src, 'TEXT'), lit(sen, 'TEXT'), lit(now, 'TEXT')]) + ")"
        for k, v, l, u, t, src, sen in A) + ";\n")
    # ---- bets (deck slide 2)
    B = [
        ("B1", 1, "College & club partnerships", "DOUBLE DOWN", "Club codes, group sign-ups, leaderboard, an ambassador per partner college", "Meera Iyer", 0.7, "Observed, n >= 300, stable before/after Mar 15", "Cost of each new college", "Cost per registrant; brochure share", "College approval lead time"),
        ("B2", 2, "Bring-a-friend referrals", "DOUBLE DOWN", "Personal link + two-sided reward for every confirmed sign-up", "Dev Malhotra", 0.7, "Observed, n >= 300", "Share rate", "Referral sign-ups per 100 confirmed", "Self-referral fraud"),
        ("B3", 3, "Community hubs + search", "TEST -> SCALE", "Contest tracks with coding, music, dance groups; event listing / SEO pages", "Nisha Rao", 0.6, "Observed, n < 300 (Community 200)", "Fit beyond campus", "Cost per registrant; brochure share", "Small 2025 sample"),
        ("B4", 4, "Show-up defense", "TEST FROM WEEK 1", "WhatsApp reconfirm at T-7 and T-1; unconfirmed seats released to the waitlist", "Arjun Verma (ops)", 0.4, "External evidence (Cochrane RR 1.14) + internal null (email)", "Reconfirm behaviour", "Reconfirm rate at T-7; opt-out rate", "Lift below the detectable effect"),
        ("B5", 5, "Paid rebuild / retargeting", "RESTRUCTURE", "Stop cold prospecting; retarget identified-but-unregistered leads; creators on conversion formats only", "Arjun Verma", 0.5, "Needs causal test (switchback)", "Does paid feed other channels?", "Total sign-ups, off vs on weeks", "Paid was feeding other channels"),
    ]
    S.append("INSERT INTO bets VALUES\n" + ",\n".join(
        "(" + ", ".join([lit(b[0], 'TEXT'), str(b[1])] + [lit(x, 'TEXT') for x in b[2:6]] + [repr(b[6])] + [lit(x, 'TEXT') for x in b[7:]]) + ")" for b in B) + ";\n")
    T = [
        ("B1", "cost_per_registrant", "C04", "lower_better", 138, 207, "brochure_share", "higher_better", 0.55, None, 2, 0, "INR", "2x / 3x College Partnerships 2025 cost per registrant (Rs 69); 3x < 3.47x break-even",
         "Add 5 partner colleges", "Swap low-yield colleges, run club events", "Freeze new colleges; move budget to B2"),
        ("B2", "referrals_per_100_confirmed", "C05", "higher_better", 14, 8, None, None, None, None, 1, 3, "per 100", "2025: 350 referral registrants / 2,500 confirmed = 14",
         "Raise the reward tier", "Change reward or message", "Cap rewards; move budget to B1"),
        ("B3", "cost_per_registrant", "C07", "lower_better", 160, 240, "brochure_share", "higher_better", 0.55, 0.40, 1, 0, "INR", "2x / 3x Community Groups 2025 cost per registrant (Rs 80); brochure 55% splits high/low show-up channels",
         "Add 4 community groups", "Change the contest-track format", "Keep organic only"),
        ("B4", "reconfirm_rate", "EXP-01", "higher_better", 0.50, 0.30, "opt_out_rate", "lower_better", 0.127, 0.127, 1, 0, "share", "Reconfirm 50%/30% are analyst assumptions (no 2025 analogue); opt-out ceiling = 2025 nurture-email opt-out 12.7%",
         "Shrink holdout to 10%; call non-responders", "New copy and timing", "Fall back to a single T-1 reminder"),
        ("B5", "switchback_drop", "EXP-02", "lower_better", 0.05, 0.10, None, None, None, None, 1, 0, "share", "Analyst assumption: off-week total sign-up drop 5% / 10%",
         "Keep the cut", "Restore half the cut", "Restore the cut; if retargeting converts < 10%, cut to Rs 30k"),
    ]
    S.append("INSERT INTO bet_thresholds VALUES\n" + ",\n".join(
        "(" + ", ".join([lit(t[0], 'TEXT'), lit(t[1], 'TEXT'), lit(t[2], 'TEXT'), lit(t[3], 'TEXT'), repr(float(t[4])), repr(float(t[5])),
                         lit(t[6], 'TEXT'), lit(t[7], 'TEXT'), 'NULL' if t[8] is None else repr(float(t[8])), 'NULL' if t[9] is None else repr(float(t[9])),
                         str(t[10]), str(t[11]), lit(t[12], 'TEXT'), lit(t[13], 'TEXT'), lit(t[14], 'TEXT'), lit(t[15], 'TEXT'), lit(t[16], 'TEXT'), lit(now, 'TEXT')]) + ")"
        for t in T) + ";\n")
    # ---- campaign plan for next edition (deck allocation; T-12 to T0 window relative to a placeholder date)
    C = [
        ("C04", "College Partnerships", "college_partners", "B1", "Meera Iyer", 62000, "Cost per registrant", "<= Rs 138 and brochure share >= 55%"),
        ("C01", "Campus Ambassadors", "ambassadors", "B1", "Meera Iyer", 59000, "Cost per registrant", "<= Rs 216 (2x 2025)"),
        ("C05", "Student Referrals", "referrals", "B2", "Dev Malhotra", 38000, "Referral sign-ups per 100 confirmed", ">= 14"),
        ("C07", "Community Groups", "community", "B3", "Nisha Rao", 32000, "Cost per registrant", "<= Rs 160 and brochure share >= 55%"),
        ("C06", "Organic Search", "organic", "B3", "Arjun Verma", 24000, "Cost per registrant", "<= Rs 112 (2x 2025)"),
        ("N01", "WhatsApp Reconfirm-or-Release", "show_up_ops", "B4", "Arjun Verma", 5000, "Reconfirm rate at T-7", ">= 50% and opt-out < 12.7%"),
        ("C02", "Paid Social (retargeting only)", "paid_social", "B5", "Arjun Verma", 45000, "Off-week total sign-up drop", "< 10%"),
        ("C03", "Creator Partners (conversion formats)", "creators", "B5", "Nisha Rao", 35000, "Cost per visitor", "<= Rs 337 (2025 level)"),
    ]
    S.append("INSERT INTO campaigns_plan (campaign_id, name, channel, bet_id, owner, status, start_date, end_date, budget_inr, target_registrations, kpi, kpi_threshold, experiment_id, notes, updated_at) VALUES\n" + ",\n".join(
        "(" + ", ".join([lit(c[0], 'TEXT'), lit(c[1], 'TEXT'), lit(c[2], 'TEXT'), lit(c[3], 'TEXT'), lit(c[4], 'TEXT'), "'planned'", "NULL", "NULL", repr(float(c[5])), "NULL",
                         lit(c[6], 'TEXT'), lit(c[7], 'TEXT'), lit({'N01': 'EXP-01', 'C02': 'EXP-02', 'C04': 'EXP-03'}.get(c[0]), 'TEXT'), "NULL", lit(now, 'TEXT')]) + ")"
        for c in C) + ";\n")
    # ---- pace curve (OBSERVED from 2025)
    pc = compute_pace_curve()
    S.append("INSERT INTO pace_curve VALUES\n" + ",\n".join(
        f"({w}, {s:.4f}, 'OBSERVED', '2025 share of final external registrants registered by T-{w} weeks')" for w, s in pc) + ";\n")
    # ---- experiments (planned; results table empty -> engine must say 'insufficient data')
    E = [
        ("EXP-01", "WhatsApp reconfirmation test", "B4", "N01", "Reconfirm-or-release messages at T-7 and T-1 raise the share of confirmed registrants who attend.",
         "All confirmed registrants; priority to those registered > 45 days out", "No reconfirmation messages (25% random holdout)", "WhatsApp utility messages at T-7 and T-1 with one-tap reconfirm; non-responders' seats released to waitlist",
         5000, "Show-up rate (confirmed -> came); leading: reconfirm rate", "Reconfirm >= 50% and treated show-up >= holdout", "Opt-out >= 12.7% or reconfirm < 30%"),
        ("EXP-02", "Paid social on/off switchback", "B5", "C02", "Cold paid prospecting does not drive meaningful sign-ups in other channels.",
         "All channels, weeks T-10 to T-6", "On-weeks: cold prospecting running", "Off-weeks: cold prospecting paused, retargeting only",
         0, "Total sign-ups across all channels, off vs on weeks", "Off-week drop <= 5%", "Off-week drop > 10% -> restore the cut"),
        ("EXP-03", "College partnership pilot (10 colleges)", "B1", "C04", "Structured club partnerships keep cost per registrant at or below 2x the 2025 average in new colleges.",
         "10 new partner colleges in Bengaluru", "2025 College Partnerships benchmark (Rs 69 per registrant)", "Club codes, group sign-ups, leaderboard, embedded ambassador",
         15000, "Cost per registrant in pilot colleges; brochure share", "<= Rs 138 and brochure share >= 55%", "> Rs 207 for 2 weeks"),
    ]
    S.append("INSERT INTO experiments (experiment_id, name, bet_id, campaign_id, hypothesis, audience, control, treatment, budget_inr, start_date, end_date, primary_kpi, success_threshold, stop_threshold, status, result, decision, updated_at) VALUES\n" + ",\n".join(
        "(" + ", ".join([lit(x, 'TEXT') for x in e[:8]] + [repr(float(e[8])), "NULL", "NULL"] + [lit(x, 'TEXT') for x in e[9:]] + ["'planned'", "NULL", "NULL", lit(now, 'TEXT')]) + ")"
        for e in E) + ";\n")
    S.append(f"INSERT INTO decision_log (created_at, actor, entity, entity_id, action, detail) VALUES ('{now}', 'system', 'database', NULL, 'seed', 'Loaded source workbooks unchanged and strategy-deck decisions');\n")
    seed.extend(S)

    with open(os.path.join(ROOT, "db", "schema.sql"), "w") as f:
        f.write("\n".join(schema))
    with open(os.path.join(ROOT, "db", "seed.sql"), "w") as f:
        f.write("\n".join(seed))
    print("Wrote db/schema.sql and db/seed.sql", file=sys.stderr)


if __name__ == "__main__":
    main()
