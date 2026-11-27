/**
 * Sponsor Pipeline & Company Intelligence (from the unchanged Sponsor workbook).
 * Same governance as the attendee engine: dedup by stable ID, as-of filtering, latest version per entity.
 *
 * What the data CONTAINS: brands, industries, contacts, outreach/replies/meetings, qualification history,
 *   opportunities with stage history, proposed_value_inr and confirmed_value_inr (reported), owners.
 * What it does NOT contain: cash/bank receipts, expected closing dates, sponsor outreach costs.
 * Derived fields (labelled in the UI): interest level, status chip, follow-up flag, suggested next action,
 *   and conversion probability = historical win rate of closed opportunities that reached the same stage.
 */
import type { DB } from "../db";

type Row = Record<string, any>;
const OPEN = ["prospecting", "contacted", "proposal_sent", "negotiating"];
const STAGE_ORDER = ["prospecting", "contacted", "proposal_sent", "negotiating", "partner_confirmed"];
const STAGE_LABEL: Record<string, string> = { prospecting: "Prospecting", contacted: "Contacted", proposal_sent: "Proposal sent", negotiating: "Negotiation", partner_confirmed: "Won", lost: "Lost", withdrawn: "Lost (withdrawn)" };

function dedup(rows: Row[], key: string) {
  const seen = new Set<string>();
  return rows.filter((r) => (seen.has(String(r[key])) ? false : (seen.add(String(r[key])), true)));
}
function latestBy(rows: Row[], group: string) {
  const m = new Map<string, Row>();
  for (const r of rows) {
    const k = `${r.effective_at}|${r.history_id}`;
    const p = m.get(r[group]);
    if (!p || k > `${p.effective_at}|${p.history_id}`) m.set(r[group], r);
  }
  return m;
}
const daysBetween = (a: string, b: string) => (new Date(b.slice(0, 19) + "Z").getTime() - new Date(a.slice(0, 19) + "Z").getTime()) / 864e5;

export async function sponsorIntel(db: DB, asOfInput: string | null) {
  const q = (sql: string) => db.query<Row>(sql);
  const [ev] = await q("SELECT * FROM sp_event");
  const end = String(ev.history_end).slice(0, 10) + "T23:59:59";
  let asOf = asOfInput && /^\d{4}-\d{2}-\d{2}/.test(asOfInput) ? asOfInput : end;
  if (asOf.length === 10) asOf += "T23:59:59";
  const le = (v: any) => String(v) <= asOf;
  const [brandsRaw, contactsRaw, interRaw, qualRaw, oppRaw, histRaw, camps, targets, acts] = await Promise.all([
    q("SELECT * FROM sp_brands ORDER BY _row_id"),
    q("SELECT contact_id, brand_id, created_at FROM sp_contacts ORDER BY _row_id"),
    q("SELECT interaction_id, brand_id, sponsor_campaign_id, event_type, outcome, occurred_at FROM sp_interactions ORDER BY _row_id"),
    q("SELECT * FROM sp_brand_qualification ORDER BY _row_id"),
    q("SELECT * FROM sp_opportunities ORDER BY _row_id"),
    q("SELECT * FROM sp_opportunity_history ORDER BY _row_id"),
    q("SELECT * FROM sp_campaigns ORDER BY sponsor_campaign_id"),
    q("SELECT * FROM sp_targets ORDER BY effective_at"),
    q("SELECT * FROM sp_activations ORDER BY _row_id"),
  ]);
  const brands = dedup(brandsRaw, "brand_id").filter((b) => le(b.created_at));
  const contacts = dedup(contactsRaw, "contact_id").filter((c) => le(c.created_at));
  const inter = dedup(interRaw, "interaction_id").filter((i) => le(i.occurred_at));
  const qual = dedup(qualRaw, "history_id").filter((x) => le(x.effective_at));
  const opps = dedup(oppRaw, "opportunity_id").filter((o) => le(o.created_at));
  const hist = dedup(histRaw, "history_id").filter((h) => le(h.effective_at));
  const target = targets.filter((t) => le(t.effective_at)).slice(-1)[0] ?? null;
  const latestQual = latestBy(qual, "brand_id");
  const latestOpp = latestBy(hist, "opportunity_id");
  const everStages = new Map<string, Set<string>>();
  for (const h of hist) {
    if (!everStages.has(h.opportunity_id)) everStages.set(h.opportunity_id, new Set());
    everStages.get(h.opportunity_id)!.add(h.stage);
  }

  // historical win rate per stage among CLOSED opportunities that reached it
  const closed = [...latestOpp.values()].filter((h) => !OPEN.includes(h.stage));
  const winRate: Record<string, { rate: number | null; n: number }> = {};
  for (const st of STAGE_ORDER.slice(0, 4)) {
    const reached = closed.filter((h) => everStages.get(h.opportunity_id)?.has(st) || STAGE_ORDER.indexOf(h.stage) > STAGE_ORDER.indexOf(st));
    const won = reached.filter((h) => h.stage === "partner_confirmed").length;
    winRate[st] = { rate: reached.length >= 5 ? won / reached.length : null, n: reached.length };
  }

  const byBrand = new Map<string, Row[]>();
  for (const i of inter) {
    if (!byBrand.has(i.brand_id)) byBrand.set(i.brand_id, []);
    byBrand.get(i.brand_id)!.push(i);
  }
  const has = (b: string, et: string, out?: string) => (byBrand.get(b) ?? []).some((i) => i.event_type === et && (!out || i.outcome === out));
  const brandSet = (pred: (b: string) => boolean) => brands.filter((b) => pred(b.brand_id)).length;

  const contacted = brandSet((b) => has(b, "outreach_sent") || has(b, "introduction_received") || has(b, "web_inbound"));
  const responded = brandSet((b) => has(b, "replied") || has(b, "web_inbound"));
  const interestedPred = (b: string) => has(b, "replied", "positive") || has(b, "web_inbound", "interest_submitted");
  const interested = brandSet(interestedPred);
  const meetingsScheduled = brandSet((b) => has(b, "meeting_booked"));
  const meetingsHeld = brandSet((b) => has(b, "meeting_held", "attended"));
  const qualified = [...latestQual.values()].filter((x) => x.qualification_status === "qualified" && brands.some((b) => b.brand_id === x.brand_id)).length;
  const latest = [...latestOpp.values()];
  const stageCount = (st: string[]) => latest.filter((h) => st.includes(h.stage)).length;
  const proposalsSent = latest.filter((h) => { const ev = everStages.get(h.opportunity_id)!; return ev.has("proposal_sent") || ev.has("negotiating") || h.stage === "partner_confirmed"; }).length;
  const won = latest.filter((h) => h.stage === "partner_confirmed");
  const open = latest.filter((h) => OPEN.includes(h.stage));
  const openValue = open.reduce((t, h) => t + Number(h.proposed_value_inr ?? 0), 0);
  const weightedValue = open.reduce((t, h) => t + Number(h.proposed_value_inr ?? 0) * (winRate[h.stage]?.rate ?? 0), 0);
  const confirmedValue = won.reduce((t, h) => t + Number(h.confirmed_value_inr ?? 0), 0);

  // company table
  const oppByBrand = new Map<string, { opp: Row; h: Row }>();
  for (const o of opps) {
    const h = latestOpp.get(o.opportunity_id);
    if (!h) continue;
    const prev = oppByBrand.get(o.brand_id);
    // a brand can have several opportunities: show the most advanced one (won > negotiating > … > lost), then the latest
    const rank = (st: string) => (st === "partner_confirmed" ? 10 : OPEN.indexOf(st) >= 0 ? 2 + OPEN.indexOf(st) : 0);
    if (!prev || rank(h.stage) > rank(prev.h.stage) || (rank(h.stage) === rank(prev.h.stage) && `${h.effective_at}` > `${prev.h.effective_at}`)) oppByBrand.set(o.brand_id, { opp: o, h });
  }
  const companies = brands.map((b) => {
    const ints = (byBrand.get(b.brand_id) ?? []).sort((x, y) => (x.occurred_at < y.occurred_at ? -1 : 1));
    const last = ints[ints.length - 1];
    const op = oppByBrand.get(b.brand_id);
    const stage = op?.h.stage ?? null;
    const qs = latestQual.get(b.brand_id)?.qualification_status ?? "unreviewed";
    const optedOut = has(b.brand_id, "opt_out");
    const interestedB = interestedPred(b.brand_id);
    const met = has(b.brand_id, "meeting_booked");
    let status: string;
    if (stage === "partner_confirmed") status = "Won";
    else if (stage === "lost" || stage === "withdrawn") status = "Lost";
    else if (stage === "negotiating") status = "Negotiation";
    else if (stage === "proposal_sent") status = "Proposal Sent";
    else if (met) status = "Meeting Scheduled";
    else if (interestedB) status = "Interested";
    else if (optedOut) status = "Opted out";
    else if (ints.length) status = "Contacted";
    else status = "Not contacted";
    const lastActivity = [last?.occurred_at, op?.h.effective_at].filter(Boolean).sort().slice(-1)[0] ?? null;
    const stale = lastActivity ? daysBetween(String(lastActivity), asOf) > 14 : false;
    const followUp = ["Interested", "Meeting Scheduled", "Proposal Sent", "Negotiation"].includes(status) && stale;
    const interest = ["Won", "Negotiation", "Proposal Sent"].includes(status) || qs === "qualified" ? "High" : met || interestedB || qs === "engaged" ? "Medium" : optedOut || qs === "unqualified" ? "None" : ints.length ? "Low" : "None";
    const value = op ? (stage === "partner_confirmed" ? Number(op.h.confirmed_value_inr ?? 0) : Number(op.h.proposed_value_inr ?? 0)) : null;
    const probability = !op ? null : stage === "partner_confirmed" ? 1 : stage === "lost" || stage === "withdrawn" ? 0 : winRate[stage!]?.rate ?? null;
    const nextAction =
      status === "Won" ? "Plan activation; track payment (payments not recorded in data)" :
      status === "Lost" || status === "Opted out" ? "No action (closed)" :
      status === "Negotiation" ? "Send final terms and confirm value" :
      status === "Proposal Sent" ? "Follow up on the proposal" :
      status === "Meeting Scheduled" ? (op ? "Advance the opportunity to a proposal" : "Hold meeting, then open an opportunity") :
      status === "Interested" ? "Book a meeting" :
      status === "Contacted" ? (qs === "dormant" ? "Revive via warm intro or deprioritise" : "Send a follow-up") :
      "Not yet contacted: prioritise warm introductions";
    const lastLabel = last ? `${String(last.event_type).replace(/_/g, " ")}${last.outcome && last.outcome !== last.event_type ? ` (${String(last.outcome).replace(/_/g, " ")})` : ""}` : "no outreach yet";
    return {
      brandId: b.brand_id,
      name: b.brand_name,
      industry: b.industry,
      category: op ? (op.opp.support_type === "in_kind" ? "In-kind" : "Cash") : null,
      contactStatus: lastLabel,
      status,
      followUp,
      interest,
      qualification: qs,
      stage: stage ? STAGE_LABEL[stage] ?? stage : null,
      expectedValue: value,
      probability,
      expectedClose: null as string | null,
      owner: op?.h.owner_name ?? b.owner_name,
      nextAction,
      lastActivity,
      contacts: contacts.filter((c) => c.brand_id === b.brand_id).length,
      opportunities: opps.filter((o) => o.brand_id === b.brand_id).length,
      source: op ? op.opp.originating_campaign_name : null,
    };
  });

  const industries = [...new Set(brands.map((b) => b.industry))].map((ind) => {
    const cs = companies.filter((c) => c.industry === ind);
    return {
      industry: ind,
      companies: cs.length,
      interested: cs.filter((c) => interestedPred(c.brandId)).length,
      opportunities: cs.filter((c) => c.stage).length,
      won: cs.filter((c) => c.status === "Won").length,
      openValue: cs.filter((c) => c.stage && !["Won", "Lost", "Lost (withdrawn)"].includes(c.stage)).reduce((t, c) => t + (c.expectedValue ?? 0), 0),
      confirmedValue: cs.filter((c) => c.status === "Won").reduce((t, c) => t + (c.expectedValue ?? 0), 0),
    };
  }).sort((a, b) => b.interested - a.interested);

  const stages = [...STAGE_ORDER, "lost"].map((st) => {
    const rows = latest.filter((h) => (st === "lost" ? h.stage === "lost" || h.stage === "withdrawn" : h.stage === st));
    return { stage: STAGE_LABEL[st], key: st, count: rows.length, proposedValue: rows.reduce((t, h) => t + Number(h.proposed_value_inr ?? 0), 0), confirmedValue: rows.reduce((t, h) => t + Number(h.confirmed_value_inr ?? 0), 0), winRate: winRate[st]?.rate ?? (st === "partner_confirmed" ? 1 : st === "lost" ? 0 : null), winRateN: winRate[st]?.n ?? null };
  });

  const campaigns = camps.map((c) => {
    const ints = inter.filter((i) => i.sponsor_campaign_id === c.sponsor_campaign_id);
    const bset = (pred: (i: Row) => boolean) => new Set(ints.filter(pred).map((i) => i.brand_id)).size;
    const os = opps.filter((o) => o.sponsor_campaign_id === c.sponsor_campaign_id);
    const w = os.filter((o) => latestOpp.get(o.opportunity_id)?.stage === "partner_confirmed");
    return {
      id: c.sponsor_campaign_id,
      name: c.campaign_name,
      channel: c.channel,
      brandsTouched: bset((i) => ["outreach_sent", "introduction_received", "web_inbound"].includes(i.event_type)),
      positive: bset((i) => (i.event_type === "replied" && i.outcome === "positive") || i.event_type === "web_inbound"),
      meetings: bset((i) => i.event_type === "meeting_held"),
      opportunities: os.length,
      won: w.length,
      confirmedValue: w.reduce((t, o) => t + Number(latestOpp.get(o.opportunity_id)?.confirmed_value_inr ?? 0), 0),
    };
  });

  const funnel = [
    { key: "identified", label: "Companies identified", value: brands.length },
    { key: "contacted", label: "Contacted", value: contacted },
    { key: "responded", label: "Responded", value: responded },
    { key: "interested", label: "Interested (positive reply or inbound form)", value: interested },
    { key: "meetings", label: "Meetings scheduled", value: meetingsScheduled },
    { key: "qualified", label: "Qualified", value: qualified },
    { key: "proposals", label: "Proposals sent", value: proposalsSent },
    { key: "won", label: "Signed (partner confirmed)", value: won.length },
  ];

  return {
    asOf,
    target: target ? { version: target.target_version, qualifiedGoal: Number(target.qualified_brands_goal), confirmedGoal: Number(target.confirmed_partnerships_goal) } : null,
    counts: { identified: brands.length, contacts: contacts.length, contacted, responded, interested, meetingsScheduled, meetingsHeld, qualified, opportunities: latest.length, proposalsSent, negotiation: stageCount(["negotiating"]), won: won.length, lost: stageCount(["lost", "withdrawn"]), open: open.length },
    values: {
      openPipeline: openValue,
      weightedPipeline: weightedValue,
      confirmedReported: confirmedValue,
      cashCollected: null as number | null,
      cashNote: "Not recorded in the dataset: there are no payment or bank-receipt fields. Confirmed value is a reported partnership amount, not cash.",
      weightedNote: "Open proposed value × historical win rate of closed 2025 opportunities that reached the same stage (calculated, not a forecast guarantee).",
    },
    funnel,
    stages,
    winRate,
    industries,
    companies,
    campaigns,
    activations: acts.filter((a) => le(a.linked_at)).length,
    definitions: {
      interested: "Brand sent a positive reply or submitted the partner interest form.",
      interestLevel: "High = proposal, negotiation, won or qualified · Medium = meeting, positive reply or engaged · Low = contacted without response · None = not contacted, unqualified or opted out.",
      followUp: "Open conversation (interested → negotiation) with no activity for more than 14 days before the reporting date.",
      probability: "Share of closed opportunities that reached the same stage and were won (needs ≥ 5 closed).",
      expectedClose: "Not recorded in the dataset.",
    },
  };
}
