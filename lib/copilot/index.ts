/**
 * Copilot entry point.
 *  question -> intent detection + policy (rules.ts) -> allowed tools -> evidence -> answer
 *  If GEMINI_API_KEY is set, Gemini writes the explanation using the same tools, and the
 *  validator rejects any draft containing numbers not present in tool evidence.
 *  Refusals and task proposals always use the deterministic path.
 */
import type { Ctx } from "../engine/context";
import { answerWithRules, detectIntent, type ConvState, type CopilotAnswer } from "./rules";
import { answerWithGemini } from "./gemini";
import { allowedNumbers, validateNumbers } from "./validator";

export type { ConvState, CopilotAnswer };

export interface CopilotOptions {
  geminiKey?: string | null;
  geminiModel?: string | null;
}

const envKey = () => (typeof process !== "undefined" && process.env ? process.env.GEMINI_API_KEY : undefined);
const envModel = () => (typeof process !== "undefined" && process.env ? process.env.GEMINI_MODEL : undefined);

export async function handleCopilot(ctx: Ctx, question: string, history: { role: "user" | "assistant"; text: string }[] = [], state: ConvState = {}, opts: CopilotOptions = {}): Promise<CopilotAnswer> {
  const key = opts.geminiKey || envKey();
  const model = opts.geminiModel || envModel() || "gemini-3.8-flash";
  const rules = await answerWithRules(ctx, question, state);
  const v = validateNumbers(rules.answer + " " + Object.values(rules.sections).join(" "), allowedNumbers(rules.evidence, question));
  rules.validation = { ...v, note: "Rule-based answer: every number is read from tool evidence." };
  const intent = detectIntent(question, state);
  if (!key || intent.startsWith("refuse:") || intent === "create_task" || intent === "unknown") return rules;
  try {
    const g = await answerWithGemini(ctx, question, history, state, key, model);
    const evidence = [...g.evidence, ...rules.evidence];
    const check = validateNumbers(g.text, allowedNumbers(evidence, question));
    if (!check.passed || !g.text) {
      return { ...rules, mode: "gemini-fallback", validation: { ...check, note: `Gemini draft rejected: numbers not found in tool evidence (${check.unverified.slice(0, 5).join(", ")}). Showing the grounded rule-based answer.` } };
    }
    return {
      ...rules,
      mode: "gemini",
      answer: g.text,
      sections: { confidence: rules.sections.confidence, caveat: rules.sections.caveat },
      evidence,
      proposedAction: g.proposed ? { type: "create_task", payload: { source: "copilot", ...g.proposed } } : rules.proposedAction,
      validation: { ...check, note: "Gemini draft passed number validation against tool evidence." },
    };
  } catch (e: any) {
    return { ...rules, mode: "gemini-fallback", validation: { ...(rules.validation ?? { passed: true, checked: 0, unverified: [] }), note: `Gemini unavailable (${String(e?.message ?? e).slice(0, 120)}); showing the grounded rule-based answer.` } };
  }
}
