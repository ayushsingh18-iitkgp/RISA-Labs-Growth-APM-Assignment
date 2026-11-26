"use client";
import { useEffect, useRef, useState } from "react";
import { send, useApp } from "./app-context";
import { Tag } from "./ui";

const SUGGESTIONS = [
  "How are we doing against target?",
  "Why are visitors below target?",
  "Which campaign is best?",
  "Why?",
  "What if I cut its budget by 20%?",
  "Should I do it?",
  "What happens if I move ₹20k from paid to referrals?",
  "Where should the next ₹50k go?",
  "Which bets should we scale?",
  "Are we on pace with sign-ups?",
  "Create a task to contact five colleges by Friday",
  "What was the actual incremental attendance caused by Paid Social?",
  "What was actual cash collected from sponsors?",
];

function Answer({ a, onConfirm }: { a: any; onConfirm: (p: any) => Promise<void> }) {
  const [done, setDone] = useState(false);
  const [saving, setSaving] = useState(false);
  const s = a.sections ?? {};
  return (
    <div className={`msg bot ${a.refusal ? "refusal" : ""}`}>
      <div className="row small muted" style={{ marginBottom: 4 }}>
        <span className="badge b-na">{a.mode === "gemini" ? "Gemini + tools" : a.mode === "gemini-fallback" ? "Grounded fallback" : "Grounded rules"}</span>
        <span className="mono">{a.intent}</span>
        {a.validation && <span className={`badge ${a.validation.passed ? "b-go" : "b-stop"}`}>{a.validation.passed ? `✓ ${a.validation.checked} numbers verified` : `✗ unverified: ${a.validation.unverified.join(", ")}`}</span>}
        {a.refusal && <span className="badge b-mid">DATA CANNOT ANSWER</span>}
      </div>
      <div className="ans" style={{ whiteSpace: "pre-wrap" }}>{a.answer}</div>
      {s.calculation && <div className="sec"><b>Calculation:</b> {s.calculation}</div>}
      {s.diagnosis && <div className="sec"><b>Diagnosis:</b> {s.diagnosis}</div>}
      {s.recommendation && <div className="sec"><b>Recommendation:</b> {s.recommendation}</div>}
      {s.confidence && <div className="sec"><b>Confidence:</b> {s.confidence}</div>}
      {s.caveat && <div className="sec"><b>Caveat:</b> {s.caveat}</div>}
      {a.validation?.note && <div className="sec muted">{a.validation.note}</div>}
      {a.proposedAction && (
        <div className="card" style={{ marginTop: 8, padding: 10 }}>
          <div className="small"><b>Proposed task</b> (not saved yet)</div>
          <div className="small">{a.proposedAction.payload.title} · owner {a.proposedAction.payload.owner} · due {a.proposedAction.payload.deadline} · {a.proposedAction.payload.priority}</div>
          <div className="small muted">Reason: {a.proposedAction.payload.reason}</div>
          <div className="row" style={{ marginTop: 6 }}>
            <button className="accent" disabled={done || saving} onClick={async () => { setSaving(true); try { await onConfirm(a.proposedAction.payload); setDone(true); } finally { setSaving(false); } }}>{done ? "Saved ✓" : saving ? "Saving…" : "Confirm & create task"}</button>
          </div>
        </div>
      )}
      {a.evidence?.length > 0 && (
        <details>
          <summary>Evidence from {a.evidence.length} tool call(s): {a.evidence.map((e: any) => e.tool).join(", ")}</summary>
          {a.evidence.map((e: any, i: number) => (
            <div key={i} className="ev">
              <div className="mono">{e.tool}({JSON.stringify(e.args)})</div>
              <ul>
                {e.facts.slice(0, 14).map((f: any, j: number) => (
                  <li key={j}><Tag t={f.tag} /> {f.label}: <b>{f.display}</b></li>
                ))}
              </ul>
              {e.notes?.map((n: string, k: number) => <div key={k} className="muted">{n}</div>)}
            </div>
          ))}
        </details>
      )}
    </div>
  );
}

export function CopilotChat({ compact = false }: { compact?: boolean }) {
  const { chat, setChat, convState, setConvState, asOf, bump, toast } = useApp();
  const [q, setQ] = useState("");
  const [busy, setBusy] = useState(false);
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => {
    end.current?.scrollIntoView({ behavior: "smooth" });
  }, [chat.length, busy]);
  const ask = async (question: string) => {
    if (!question.trim() || busy) return;
    setQ("");
    setChat((c) => [...c, { role: "user", text: question }]);
    setBusy(true);
    try {
      const history = chat.slice(-8).map((m) => ({ role: m.role, text: m.role === "assistant" ? m.answer?.answer ?? m.text : m.text }));
      const r = await send("POST", "/api/copilot", { question, history, state: convState }, asOf);
      setConvState(r.state);
      setChat((c) => [...c, { role: "assistant", text: r.answer, answer: r }]);
    } catch (e: any) {
      setChat((c) => [...c, { role: "assistant", text: `Error: ${e.message}` }]);
    } finally {
      setBusy(false);
    }
  };
  const confirm = async (p: any) => {
    await send("POST", "/api/tasks", p);
    toast("Task created from copilot proposal");
    bump();
  };
  return (
    <div className="chat">
      <div className="msgs">
        {chat.length === 0 && (
          <div className="muted small">
            Ask about performance, diagnosis, scenarios or actions. Every number comes from the live tables through allowed analytical tools; answers say when the data cannot support a claim.
          </div>
        )}
        {chat.map((m, i) => (m.role === "user" ? <div key={i} className="msg user">{m.text}</div> : m.answer ? <Answer key={i} a={m.answer} onConfirm={confirm} /> : <div key={i} className="msg bot">{m.text}</div>))}
        {busy && <div className="msg bot muted">Querying tools…</div>}
        <div ref={end} />
      </div>
      <div className="sugg">
        {SUGGESTIONS.slice(0, compact ? 7 : SUGGESTIONS.length).map((s) => (
          <button key={s} onClick={() => ask(s)} disabled={busy}>{s}</button>
        ))}
      </div>
      <form className="composer" onSubmit={(e) => { e.preventDefault(); ask(q); }}>
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Ask the Growth Copilot…" />
        <button className="primary" disabled={busy}>Ask</button>
        <button type="button" className="ghost" onClick={() => { setChat(() => []); setConvState({}); }}>Clear</button>
      </form>
    </div>
  );
}
