/**
 * Number validator: every number in an LLM draft must be traceable to tool evidence
 * (or to the user's own question). Formatting variants are accepted: rounding, percentages,
 * thousands (k) and lakhs (L), Indian digit grouping.
 */
import type { Evidence } from "./tools";

function collectNumbers(v: unknown, out: number[], depth = 0) {
  if (depth > 8 || v === null || v === undefined) return;
  if (typeof v === "number") {
    if (Number.isFinite(v)) out.push(v);
    return;
  }
  if (typeof v === "string") {
    for (const m of v.matchAll(/-?\d[\d,]*(?:\.\d+)?/g)) {
      const n = Number(m[0].replace(/,/g, ""));
      if (Number.isFinite(n)) out.push(n);
    }
    return;
  }
  if (Array.isArray(v)) {
    for (const x of v.slice(0, 400)) collectNumbers(x, out, depth + 1);
    return;
  }
  if (typeof v === "object") for (const x of Object.values(v as Record<string, unknown>)) collectNumbers(x, out, depth + 1);
}

export function allowedNumbers(evidence: Evidence[], question: string): number[] {
  const base: number[] = [];
  for (const e of evidence) {
    collectNumbers(e.facts, base);
    collectNumbers(e.raw, base);
    collectNumbers(e.notes, base);
    collectNumbers(e.table, base);
    collectNumbers(e.args, base);
  }
  collectNumbers(question, base);
  const out = new Set<number>();
  for (const v of base) {
    for (const x of [v, Math.abs(v), v * 100, v / 1000, v / 100000, Math.abs(v * 100)]) {
      out.add(x);
    }
  }
  // generic small integers (counts like "5 colleges", list numbering, "2 weeks") and years
  for (let i = 0; i <= 12; i++) out.add(i);
  for (const y of [2024, 2025, 2026, 2027]) out.add(y);
  return [...out];
}

export interface ValidationResult {
  passed: boolean;
  checked: number;
  unverified: string[];
}

export function validateNumbers(text: string, allowed: number[]): ValidationResult {
  const tokens = [...text.matchAll(/(?<![A-Za-z])[−-]?\d[\d,]*(?:\.\d+)?/g)].map((m) => m[0]);
  const unverified: string[] = [];
  for (const tok of tokens) {
    const clean = tok.replace(/[−]/g, "-").replace(/,/g, "");
    const x = Number(clean);
    if (!Number.isFinite(x)) continue;
    const dec = clean.includes(".") ? clean.split(".")[1].length : 0;
    const tol = 0.5 * Math.pow(10, -dec) + 1e-9;
    const ok = allowed.some((a) => Math.abs(a - x) <= tol || Math.abs(a - Math.abs(x)) <= tol);
    if (!ok) unverified.push(tok);
  }
  return { passed: unverified.length === 0, checked: tokens.length, unverified };
}
