/**
 * Gemini (Google AI Studio) orchestration via REST function calling.
 * The model never sees the database directly: it can only call the allowed tools in TOOLS.
 * Its final text is validated (validator.ts) before it reaches the user.
 */
import type { Ctx } from "../engine/context";
import { TOOLS, runTool, type Evidence } from "./tools";
import type { ConvState } from "./rules";

const ENDPOINT = (model: string) => `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`;

function systemPrompt(ctx: Ctx, state: ConvState) {
  const camps = ctx.s.plan.map((p) => `${p.campaign_id}=${p.name} (bet ${p.bet_id})`).join("; ");
  return `You are the RISA Growth Analyst inside the CampusFest Bengaluru Growth Command Center (attendee growth and sponsor pipeline).
Data as of ${ctx.s.asOf}. Campaigns: ${camps}. Bets: B1 College & club partnerships, B2 Bring-a-friend, B3 Community hubs + search, B4 Show-up defense, B5 Paid rebuild.
Conversation context: ${JSON.stringify(state)}.

HARD RULES
1. Every number you state must come from a tool result in this conversation. Never estimate, never use outside knowledge, never do arithmetic the tools did not do. If a number is not available, say so.
2. Call check_data_availability first for questions about cash/bank receipts, causal or "actual incremental" effects, sponsor-activation uplift, unique reach, demographics, revenue or real venue capacity. If unavailable, say plainly that the data cannot answer it, then offer the closest proxy the tool returned.
3. Label claims: OBSERVED (read from data), CALCULATED (derived), MODELLED (scenario/forecast), ASSUMED (assumption). Scenario outputs are always "MODELLED, not observed".
4. Campaign attribution is association, not causation. Small samples are directional only.
4b. Sponsors: keep interested companies, qualified prospects, open pipeline (proposed value), signed deals (reported confirmed value) and cash collected separate. Pipeline value is never revenue, and cash collected is not recorded in the data.
5. To create a task, call propose_task with a reason that cites the live signal. The user must confirm; never claim it is saved.
6. Answer in this format (Markdown, concise):
**Answer:** one or two sentences.
**Evidence:** bullet list of the key numbers with their tags.
**Diagnosis:** (if relevant)
**Recommendation:** (if relevant)
**Confidence:** High/Medium/Low, and why.
**Caveat:** what the data cannot prove.`;
}

export async function answerWithGemini(ctx: Ctx, question: string, history: { role: "user" | "assistant"; text: string }[], state: ConvState, key: string, model: string): Promise<{ text: string; evidence: Evidence[]; proposed?: Record<string, any> }> {
  const contents: any[] = history.slice(-8).map((h) => ({ role: h.role === "assistant" ? "model" : "user", parts: [{ text: h.text }] }));
  contents.push({ role: "user", parts: [{ text: question }] });
  const tools = [{ functionDeclarations: TOOLS.map((t) => ({ name: t.name, description: t.description, parameters: t.parameters })) }];
  const evidence: Evidence[] = [];
  let proposed: Record<string, any> | undefined;
  for (let step = 0; step < 6; step++) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 30000);
    const res = await fetch(ENDPOINT(model), {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-goog-api-key": key },
      body: JSON.stringify({ systemInstruction: { parts: [{ text: systemPrompt(ctx, state) }] }, contents, tools, generationConfig: { temperature: 0.1 } }),
      signal: ctrl.signal,
    }).finally(() => clearTimeout(timer));
    if (!res.ok) throw new Error(`Gemini HTTP ${res.status}: ${(await res.text()).slice(0, 300)}`);
    const data: any = await res.json();
    const content = data?.candidates?.[0]?.content;
    if (!content?.parts?.length) throw new Error("Gemini returned no content");
    contents.push(content); // keep original parts (incl. thought signatures)
    const calls = content.parts.filter((p: any) => p.functionCall);
    if (!calls.length) {
      const text = content.parts.filter((p: any) => typeof p.text === "string" && !p.thought).map((p: any) => p.text).join("\n").trim();
      return { text, evidence, proposed };
    }
    const responses: any[] = [];
    for (const c of calls) {
      const { name, args, id } = c.functionCall;
      const ev = await runTool(ctx, name, args ?? {});
      evidence.push(ev);
      if (name === "propose_task") proposed = args;
      const payload = { title: ev.title, available: ev.available, facts: ev.facts.map((f) => ({ label: f.label, value: f.value, display: f.display, tag: f.tag })), notes: ev.notes ?? [], table: ev.table ?? null };
      responses.push({ functionResponse: { name, ...(id ? { id } : {}), response: { result: payload } } });
    }
    contents.push({ role: "user", parts: responses });
  }
  throw new Error("Gemini exceeded the tool-call budget");
}
