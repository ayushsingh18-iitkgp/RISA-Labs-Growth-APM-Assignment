/**
 * Filtered views, trends and period-over-period changes for the redesigned dashboard.
 * A "selection" is a set of campaign IDs (from campaign / segment / channel filters).
 * Everything is computed from the as-of Snapshot; values at earlier cut-offs use only rows
 * on or before that cut-off (no future leakage).
 */
import type { Snapshot } from "./snapshot";
import { base, campaignMetrics, checkpoints, totals } from "./analytics";

export interface Selection {
  campaigns: string[] | null; // null = all campaigns (+ walk-ins)
  from: string | null; // trend window start (YYYY-MM-DD)
}

export function parseSelection(s: Snapshot, q: URLSearchParams): Selection & { label: string; segment: string | null; channel: string | null } {
  const camp = q.get("campaigns");
  const seg = q.get("segment");
  const ch = q.get("channel");
  let ids: string[] | null = null;
  const all = base(s).campaignIds.filter((id) => s.campaigns.some((c) => c.campaign_id === id));
  if (camp) ids = camp.split(",").filter(Boolean);
  if (seg) {
    const inSeg = s.plan.filter((p) => p.bet_id === seg).map((p) => p.campaign_id);
    ids = (ids ?? all).filter((id) => inSeg.includes(id));
  }
  if (ch) {
    const inCh = s.campaigns.filter((c) => c.channel === ch).map((c) => c.campaign_id);
    ids = (ids ?? all).filter((id) => inCh.includes(id));
  }
  const from = q.get("from");
  const label = ids === null ? "All channels" : ids.length === 0 ? "No campaign matches the filters" : `${ids.length} campaign${ids.length > 1 ? "s" : ""} selected`;
  return { campaigns: ids, from: from && /^\d{4}-\d{2}-\d{2}$/.test(from) ? from : null, label, segment: seg, channel: ch };
}

const inSel = (sel: Selection, id: string | undefined | null) => sel.campaigns === null || (!!id && sel.campaigns.includes(id));
const div = (a: number, b: number) => (b > 0 ? a / b : null);

/** Core metrics at cut-off T for a selection. */
export function metricsAt(s: Snapshot, T: string, sel: Selection) {
  const b = base(s);
  const tDate = T.slice(0, 10);
  let identified = 0;
  for (const p of s.people) {
    if (p.person_type !== "external" || !p.first_campaign_id) continue;
    if (String(p.first_seen_at) > T) continue;
    if (inSel(sel, String(p.first_campaign_id))) identified++;
  }
  let registered = 0;
  const regSet: string[] = [];
  for (const [p, first] of b.personFirstReg) {
    if (first > T) continue;
    if (!inSel(sel, b.personRegCampaign.get(p))) continue;
    registered++;
    regSet.push(p);
  }
  // confirmed as of T: latest status version <= T
  const latest = new Map<string, { k: string; status: string }>();
  for (const h of s.history) {
    if (String(h.effective_at) > T) continue;
    const k = `${h.effective_at}|${h.history_id}`;
    const prev = latest.get(h.registration_id);
    if (!prev || k > prev.k) latest.set(h.registration_id, { k, status: String(h.status) });
  }
  let confirmed = 0;
  for (const p of regSet) {
    const ids = b.personRegIds.get(p) ?? [];
    if (ids.some((id) => latest.get(id)?.status === "confirmed")) confirmed++;
  }
  const visitorsSet = new Set<string>();
  for (const c of s.checkins) {
    if (String(c.occurred_at) > T) continue;
    if (c.result !== "admitted" || c.verification !== "verified") continue;
    const p = String(c.person_id);
    if (!s.externalIds.has(p)) continue;
    visitorsSet.add(p);
  }
  let came = 0, walkins = 0;
  for (const p of visitorsSet) {
    if (b.regPersons.has(p) && (b.personFirstReg.get(p) ?? "") <= T) {
      if (inSel(sel, b.personRegCampaign.get(p))) came++;
    } else if (sel.campaigns === null) walkins++;
  }
  let spend = 0;
  for (const d of s.daily) if (String(d.activity_date).slice(0, 10) <= tDate && inSel(sel, d.campaign_id)) spend += Number(d.marketing_spend_inr ?? 0);
  const visitors = came + walkins;
  return { at: T, identified, registered, confirmed, came, walkins, visitors, spend, costPerVisitor: div(spend, visitors), costPerRegistrant: div(spend, registered), confirmRate: div(confirmed, registered), regConversion: div(registered, identified), showUp: div(came, confirmed) };
}

const addDays = (iso: string, d: number) => {
  const x = new Date(iso.slice(0, 19) + "Z");
  x.setUTCDate(x.getUTCDate() + d);
  return x.toISOString().slice(0, 19);
};

/** Weekly checkpoints (T-w) within the window + daily series for trend charts. */
export function trends(s: Snapshot, sel: Selection) {
  const from = sel.from ? sel.from + "T00:00:00" : s.dataStart;
  const weekly = checkpoints(s)
    .filter((c) => c.at >= from)
    .map((c) => ({ label: c.weeks >= 0 ? `T-${c.weeks}w` : "End", ...metricsAt(s, c.at, sel) }));
  // ensure the reporting date itself is the last point
  const lastAt = weekly.length ? weekly[weekly.length - 1].at : "";
  if (!weekly.length || (lastAt < s.asOf && lastAt < s.event.endsAt)) weekly.push({ label: "Now", ...metricsAt(s, s.asOf, sel) });
  const b = base(s);
  const days = new Map<string, { date: string; registrations: number; spend: number; admissions: number; newVisitors: number }>();
  const day = (d: string) => {
    if (!days.has(d)) days.set(d, { date: d, registrations: 0, spend: 0, admissions: 0, newVisitors: 0 });
    return days.get(d)!;
  };
  const fromD = from.slice(0, 10), toD = s.asOf.slice(0, 10);
  for (let d = fromD; d <= toD; d = addDays(d + "T00:00:00", 1).slice(0, 10)) day(d);
  for (const [p, first] of b.personFirstReg) {
    const d = first.slice(0, 10);
    if (d >= fromD && inSel(sel, b.personRegCampaign.get(p))) day(d).registrations++;
  }
  for (const r of s.daily) {
    const d = String(r.activity_date).slice(0, 10);
    if (d >= fromD && inSel(sel, r.campaign_id)) day(d).spend += Number(r.marketing_spend_inr ?? 0);
  }
  const seen = new Set<string>();
  const sortedCk = [...s.checkins].sort((x, y) => (x.occurred_at < y.occurred_at ? -1 : 1));
  for (const c of sortedCk) {
    if (c.result !== "admitted" || c.verification !== "verified" || !s.externalIds.has(String(c.person_id))) continue;
    const p = String(c.person_id);
    const credited = b.regPersons.has(p) ? inSel(sel, b.personRegCampaign.get(p)) : sel.campaigns === null;
    if (!credited) continue;
    const d = String(c.occurred_at).slice(0, 10);
    if (d < fromD) continue;
    day(d).admissions++;
    if (!seen.has(p)) {
      seen.add(p);
      day(d).newVisitors++;
    }
  }
  const daily = [...days.values()].sort((a, b2) => (a.date < b2.date ? -1 : 1));
  // registration momentum: last 7 days vs previous 7 days, ending at the reporting date or the event start (registrations stop then)
  const endD = (s.asOf < s.event.startsAt ? s.asOf : s.event.startsAt).slice(0, 10);
  const upto = daily.filter((d) => d.date < endD || (s.asOf < s.event.startsAt && d.date === endD));
  const last7 = upto.slice(-7).reduce((t, d) => t + d.registrations, 0);
  const prev7 = upto.slice(-14, -7).reduce((t, d) => t + d.registrations, 0);
  return { weekly, daily, momentum: { last7, prev7, change: prev7 > 0 ? (last7 - prev7) / prev7 : null, windowEnd: endD, note: s.asOf < s.event.startsAt ? "Last 7 days vs the 7 days before." : "Registrations closed at event start: last 7 days before the event vs the 7 days before that." } };
}

/** KPI values now vs 7 days earlier, with weekly sparkline series. */
export function kpis(s: Snapshot, sel: Selection, forecast: { base: number; stretch: number } | null) {
  const now = metricsAt(s, s.asOf, sel);
  const prevT = addDays(s.asOf, -7);
  const prev = prevT >= s.dataStart ? metricsAt(s, prevT, sel) : null;
  const t = s.target;
  const visitorGoal = t ? Number(t.unique_external_visitors_goal) : null;
  const budget = t ? Number(t.marketing_budget_inr) : null;
  const b = base(s);
  const prior = s.assumptions.showup_alert_rate ?? 0.72;
  const eventDone = s.asOf >= s.event.endsAt;
  const projected = b.attendanceObservable && eventDone ? now.visitors : Math.max(now.visitors, now.confirmed * prior);
  const projectedMethod = eventDone ? "Event complete: final = actual." : `Projection = confirmed registrants (${now.confirmed}) × external free-event show-up benchmark ${(prior * 100).toFixed(0)}% (assumption); walk-ins excluded.`;
  const tr = trends(s, { ...sel, from: null });
  const spark = (k: keyof ReturnType<typeof metricsAt>) => tr.weekly.map((w) => (typeof w[k] === "number" ? (w[k] as number) : null));
  const targetCpv = visitorGoal && budget ? budget / visitorGoal : null;
  return {
    selectionIsAll: sel.campaigns === null,
    now,
    prev,
    prevAt: prev ? prevT : null,
    target: visitorGoal,
    targetVersion: t?.target_version ?? null,
    budget,
    cards: {
      target: { value: visitorGoal, label: "Overall growth target", sub: `Unique verified external visitors · ${t?.target_version ?? "no target"}` },
      achievement: { value: now.visitors, prev: prev?.visitors ?? null, target: visitorGoal, spark: spark("visitors") },
      pct: { value: visitorGoal ? now.visitors / visitorGoal : null, prev: visitorGoal && prev ? prev.visitors / visitorGoal : null },
      gap: { value: visitorGoal !== null ? visitorGoal - now.visitors : null, prev: visitorGoal !== null && prev ? visitorGoal - prev.visitors : null },
      budget: { value: budget },
      spent: { value: now.spend, prev: prev?.spend ?? null, target: budget, spark: spark("spend") },
      projected: { value: projected, method: projectedMethod, nextBase: forecast?.base ?? null, nextStretch: forecast?.stretch ?? null },
      efficiency: { value: now.costPerVisitor, prev: prev?.costPerVisitor ?? null, target: targetCpv, spark: spark("costPerVisitor"), registrantCost: now.costPerRegistrant },
    },
    registrationsSpark: spark("registered"),
    confirmedSpark: spark("confirmed"),
    totals: totals(s),
  };
}

/** Campaign comparison + channel contribution for the selection. */
export function campaignBreakdown(s: Snapshot, sel: Selection) {
  const cms = campaignMetrics(s).filter((c) => c.hasHistory && inSel(sel, c.campaignId));
  const byChannel = new Map<string, { channel: string; visitors: number; registrations: number; spend: number }>();
  for (const c of cms) {
    const k = c.channel ?? "other";
    const v = byChannel.get(k) ?? { channel: k, visitors: 0, registrations: 0, spend: 0 };
    v.visitors += c.visitors ?? 0;
    v.registrations += c.registrations;
    v.spend += c.spend;
    byChannel.set(k, v);
  }
  if (sel.campaigns === null && base(s).attendanceObservable) byChannel.set("walk_in", { channel: "walk_in", visitors: base(s).walkins.size, registrations: 0, spend: 0 });
  return { campaigns: cms, channels: [...byChannel.values()].sort((a, b) => b.visitors - a.visitors) };
}

export function overallStatus(pct: number | null, pacingIndex: number | null, eventDone: boolean) {
  const v = eventDone ? pct : pacingIndex ?? pct;
  if (v === null) return { status: "No data", tone: "na" };
  if (v >= 1) return { status: eventDone ? "Target met" : "On track", tone: "go" };
  if (v >= 0.9) return { status: eventDone ? "Narrowly missed" : "At risk", tone: "mid" };
  return { status: eventDone ? "Missed" : "Off track", tone: "stop" };
}
