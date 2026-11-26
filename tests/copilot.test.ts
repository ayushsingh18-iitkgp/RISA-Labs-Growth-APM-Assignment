import { describe, expect, it, beforeAll, afterEach, vi } from "vitest";
import { freshDb, ask, ctx, record, flushRecords } from "./helpers";
import { betStates } from "../lib/engine/analytics";
import { validateNumbers, allowedNumbers } from "../lib/copilot/validator";
import { runTool } from "../lib/copilot/tools";
import type { DB } from "../lib/db";

let db: DB;
flushRecords("copilot");
beforeAll(async () => { db = await freshDb(); });
afterEach(() => { vi.unstubAllGlobals(); delete process.env.GEMINI_API_KEY; });

describe("T5 data modification changes answers", () => {
  it("cost per verified visitor, target gap and confirmed count all follow the data", async () => {
    const q1 = "What is the cost per verified visitor?", q2 = "How far are we from target?", q3 = "How many confirmed registrations do we have?";
    const a1 = (await ask(db, q1)).answer, a2 = (await ask(db, q2)).answer, a3 = (await ask(db, q3)).answer;
    await db.query("INSERT INTO att_daily_marketing (campaign_name, owner_name, activity_date, impressions, clicks, reported_reach, landing_page_sessions, registration_starts, marketing_spend_inr, platform, activity_id, campaign_id, owner_id) VALUES ('Paid Social','Arjun Verma','2025-04-01',0,0,0,0,0,20000,'test','TEST-1','C02','T04')");
    await db.query("INSERT INTO att_targets (effective_at, identified_external_people_goal, registration_goal, unique_external_visitors_goal, marketing_budget_inr, target_version) VALUES ('2025-04-20T12:00:00',3600,3200,2500,300000,'Test target')");
    await db.query(`INSERT INTO att_registration_history (person_name, campaign_name, owner_name, effective_at, status, history_id, registration_id, person_id, campaign_id, owner_id)
      SELECT person_name, campaign_name, owner_name, '2025-04-20T12:00:00', 'cancelled', 'TESTH' || registration_id, registration_id, person_id, campaign_id, owner_id FROM (SELECT DISTINCT ON (registration_id) * FROM att_registrations WHERE campaign_id = 'C05' ORDER BY registration_id) r LIMIT 50`);
    const b1 = (await ask(db, q1)).answer, b2 = (await ask(db, q2)).answer, b3 = (await ask(db, q3)).answer;
    const ok = a1 !== b1 && b1.includes("₹143") && a2 !== b2 && b2.includes("2,500") && b2.includes("gap of 450") && a3 !== b3 && /^2,4\d\d /.test(b3);
    record({ id: "T5", test: "Data modification", input: "Add ₹20,000 Paid Social spend; new target version 2,500; cancel 50 referral registrations (new status versions)", expected: "CPV ₹134 → ₹143; gap 150 → 450; confirmed 2,500 → lower", actual: `CPV: "${a1.slice(0, 60)}…" → "${b1.slice(0, 60)}…"; gap: ${a2.match(/gap of [\d,]+/)?.[0]} → ${b2.match(/gap of [\d,]+/)?.[0]}; confirmed: ${a3.split(" ")[0]} → ${b3.split(" ")[0]}`, pass: ok });
    expect(ok).toBe(true);
    // restore for later tests
    await db.query("DELETE FROM att_daily_marketing WHERE activity_id = 'TEST-1'");
    await db.query("DELETE FROM att_targets WHERE target_version = 'Test target'");
    await db.query("DELETE FROM att_registration_history WHERE history_id LIKE 'TESTH%'");
  });
});

describe("T6/T7 unsupported questions", () => {
  it("refuses causal incrementality and offers association", async () => {
    const r = await ask(db, "What was the actual incremental attendance caused by Paid Social?");
    const ok = r.intent === "refuse:causal_incrementality" && r.answer.includes("cannot establish causal") && r.answer.includes("340");
    record({ id: "T6", test: "Unsupported causal question", input: "What was the actual incremental attendance caused by Paid Social?", expected: "Refuse causal claim; offer associated visitors", actual: r.answer, pass: ok });
    expect(ok).toBe(true);
  });
  it("refuses cash collected and shows reported value instead", async () => {
    const r = await ask(db, "What was actual cash collected from sponsors?");
    const ok = r.intent === "refuse:cash_collected" && r.answer.includes("cannot determine actual cash") && r.answer.includes("₹22,40,000");
    record({ id: "T7", test: "Unsupported cash question", input: "What was actual cash collected from sponsors?", expected: "Refuse; say only reported confirmed value exists", actual: r.answer, pass: ok });
    expect(ok).toBe(true);
  });
  it("refuses demographics", async () => {
    const r = await ask(db, "How many female students attended?");
    const ok = r.intent === "refuse:demographics";
    record({ id: "T6b", test: "Unsupported demographic question", input: "How many female students attended?", expected: "Refuse: no gender field", actual: r.answer, pass: ok });
    expect(ok).toBe(true);
  });
  it("does NOT refuse a hypothetical 'expected incremental' scenario", async () => {
    const r = await ask(db, "What would be the expected incremental visitors if I move ₹10k from paid to referrals?");
    const ok = r.intent === "scenario";
    record({ id: "T6c", test: "Hypothetical is not a causal claim", input: "What would be the expected incremental visitors if I move ₹10k from paid to referrals?", expected: "Runs a MODELLED scenario (no refusal)", actual: `${r.intent}: ${r.answer}`, pass: ok });
    expect(ok).toBe(true);
  });
});

describe("T8 follow-up context", () => {
  it("best → why → cut its budget → should I do it", async () => {
    let st = {};
    const r1 = await ask(db, "Which campaign is best?", st); st = r1.state;
    const r2 = await ask(db, "Why?", st); st = r2.state;
    const r3 = await ask(db, "What if I cut its budget by 20%?", st); st = r3.state;
    const r4 = await ask(db, "Should I do it?", st);
    const ok = r1.answer.includes("Student Referrals") && r2.answer.startsWith("Student Referrals leads") && r3.answer.includes("Student Referrals") && r3.answer.startsWith("MODELLED") && r4.answer.startsWith("Not yet");
    record({ id: "T8", test: "Follow-up questions", input: "Which campaign is best? → Why? → What if I cut its budget by 20%? → Should I do it?", expected: "Context carried: 'its' = Student Referrals; final answer judges the scenario", actual: [r1, r2, r3, r4].map((r) => r.answer.slice(0, 110)).join(" ⟶ "), pass: ok });
    expect(ok).toBe(true);
  });
});

describe("T9 threshold crossing", () => {
  it("bet statuses flip when live data crosses thresholds", async () => {
    const before = betStates((await ctx(db)).s);
    await db.query("INSERT INTO att_daily_marketing (campaign_name, owner_name, activity_date, impressions, clicks, reported_reach, landing_page_sessions, registration_starts, marketing_spend_inr, platform, activity_id, campaign_id, owner_id) VALUES ('College Partnerships','Meera Iyer','2025-04-01',0,0,0,0,0,70000,'test','TEST-2','C04','T03')");
    await db.query("INSERT INTO experiment_results (experiment_id, arm, metric, n, successes, recorded_at) VALUES ('EXP-01','treatment','reconfirmed',1000,620,'2025-04-10T00:00:00'), ('EXP-01','treatment','opted_out',1000,40,'2025-04-10T00:00:00')");
    const after = betStates((await ctx(db)).s);
    const b1 = [before.find((b) => b.betId === "B1")!.status, after.find((b) => b.betId === "B1")!.status];
    const b4 = [before.find((b) => b.betId === "B4")!.status, after.find((b) => b.betId === "B4")!.status];
    const ok = b1[0] === "SCALE" && b1[1] === "STOP" && b4[0] === "INSUFFICIENT_DATA" && b4[1] === "SCALE";
    record({ id: "T9", test: "Threshold crossing", input: "Add ₹70,000 College Partnerships spend (cost/registrant ₹69 → ₹224 for 2 weekly checks); record EXP-01 reconfirm 62%, opt-out 4%", expected: "B1 SCALE → STOP; B4 INSUFFICIENT_DATA → SCALE", actual: `B1 ${b1.join(" → ")} (${after.find((b) => b.betId === "B1")!.reason}); B4 ${b4.join(" → ")}`, pass: ok });
    expect(ok).toBe(true);
    await db.query("DELETE FROM att_daily_marketing WHERE activity_id = 'TEST-2'");
    await db.query("DELETE FROM experiment_results");
  });
});

describe("T10 action creation", () => {
  it("copilot drafts a task from a live signal; nothing is saved until confirmed", async () => {
    const r = await ask(db, "Create a task to contact five colleges by Friday");
    const before = await db.query<any>("SELECT count(*)::int AS n FROM tasks");
    const { callApi } = await import("../lib/api-core");
    const res = await callApi({ db, loadSql: () => "" }, "POST", "/api/tasks", r.proposedAction!.payload);
    const after = await db.query<any>("SELECT * FROM tasks");
    const t = after[after.length - 1];
    const ok = r.intent === "create_task" && before[0].n === 0 && res.ok === true && after.length === 1 && t.owner === "Meera Iyer" && t.source === "copilot" && String(t.reason).includes("SCALE") && t.source_signal === "bet:B1:SCALE";
    record({ id: "T10", test: "Action creation", input: "Create a task to contact five colleges by Friday → Confirm", expected: "Draft cites the live B1 signal; 0 tasks before confirm, 1 after; owner from campaign plan", actual: `before ${before[0].n}, after ${after.length}; "${t.title}" owner ${t.owner}, due ${t.deadline}, signal ${t.source_signal}; reason: ${t.reason}`, pass: ok });
    expect(ok).toBe(true);
  });
});

describe("Anti-hallucination validator + Gemini path (offline stub)", () => {
  it("rejects a number that is not in the evidence", async () => {
    const c = await ctx(db);
    const ev = [await runTool(c, "get_target_status", {})];
    const good = validateNumbers("We have 2,050 visitors vs a target of 2,200 (93.2%).", allowedNumbers(ev, "how are we doing"));
    const bad = validateNumbers("We have 2,050 visitors and paid social drove 9,999 of them.", allowedNumbers(ev, "how are we doing"));
    const ok = good.passed && !bad.passed && bad.unverified.includes("9,999");
    record({ id: "H1", test: "Validator catches invented numbers", input: "Draft with an invented '9,999'", expected: "grounded draft passes; invented number flagged", actual: `grounded: ${good.passed}; invented: ${bad.passed} (unverified ${bad.unverified.join(", ")})`, pass: ok });
    expect(ok).toBe(true);
  });
  it("falls back to the grounded answer when the LLM invents a number", async () => {
    process.env.GEMINI_API_KEY = "test-key";
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ candidates: [{ content: { role: "model", parts: [{ text: "**Answer:** We hit 2,050 visitors; creators caused 777 extra." }] } }] }), { status: 200 })));
    const r = await ask(db, "How are we doing against target?");
    const ok = r.mode === "gemini-fallback" && r.answer.startsWith("As of") && !r.answer.includes("777");
    record({ id: "H2", test: "LLM hallucination fallback", input: "Stubbed Gemini reply containing an invented '777'", expected: "Draft rejected; grounded rule-based answer shown", actual: `mode ${r.mode}; note: ${r.validation?.note}`, pass: ok });
    expect(ok).toBe(true);
  });
  it("accepts an LLM answer whose numbers come from a tool call", async () => {
    process.env.GEMINI_API_KEY = "test-key";
    let call = 0;
    vi.stubGlobal("fetch", vi.fn(async (_u: any, init: any) => {
      call++;
      if (call === 1) return new Response(JSON.stringify({ candidates: [{ content: { role: "model", parts: [{ functionCall: { id: "c1", name: "get_target_status", args: {} } }] } }] }), { status: 200 });
      const body = JSON.parse(init.body);
      const fr = body.contents[body.contents.length - 1].parts[0].functionResponse;
      const actual = fr.response.result.facts.find((f: any) => f.label.startsWith("Unique verified")).display;
      return new Response(JSON.stringify({ candidates: [{ content: { role: "model", parts: [{ text: `**Answer:** ${actual} unique verified visitors (CALCULATED).` }] } }] }), { status: 200 });
    }));
    const r = await ask(db, "How are we doing against target?");
    const ok = r.mode === "gemini" && r.answer.includes("2,050") && r.evidence.some((e) => e.tool === "get_target_status");
    record({ id: "H3", test: "LLM tool-calling path", input: "Stubbed Gemini: functionCall get_target_status → answer citing its result", expected: "Accepted (mode gemini) with tool evidence attached", actual: `mode ${r.mode}; answer: ${r.answer}; validation: ${r.validation?.note}`, pass: ok });
    expect(ok).toBe(true);
  });
});
