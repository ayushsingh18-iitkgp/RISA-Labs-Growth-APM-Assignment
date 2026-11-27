"use client";
import { useEffect, useState } from "react";
import { CopilotChat } from "@/components/copilot";
import { useApp } from "@/components/app-context";
import { Card, PageHead } from "@/components/ui";

function GeminiSettings() {
  const { bump, toast } = useApp();
  const [key, setKey] = useState("");
  const [model, setModel] = useState("gemini-3.8-flash");
  const [saved, setSaved] = useState(false);
  useEffect(() => {
    try {
      setSaved(!!localStorage.getItem("gc_gemini_key"));
      setModel(localStorage.getItem("gc_gemini_model") || "gemini-3.8-flash");
    } catch {}
  }, []);
  const save = () => {
    try {
      if (key.trim()) localStorage.setItem("gc_gemini_key", key.trim());
      localStorage.setItem("gc_gemini_model", model.trim() || "gemini-3.8-flash");
      setSaved(!!localStorage.getItem("gc_gemini_key"));
      setKey("");
      toast("Gemini settings saved in this browser");
      bump();
    } catch {}
  };
  const clear = () => {
    try {
      localStorage.removeItem("gc_gemini_key");
    } catch {}
    setSaved(false);
    toast("Gemini key removed: grounded rule-based mode");
    bump();
  };
  return (
    <Card title="Optional: Gemini wording" sub="Off by default">
      <p className="small muted" style={{ marginBottom: 8 }}>
        Works fully without a key (grounded rule-based mode). With a free Google AI Studio key, Gemini writes the answers using the same tools; the validator still rejects any number not found in tool evidence. The key is stored only in this browser (localStorage), never in the repo.
      </p>
      <div className="stack">
        <label>API key {saved ? "(saved ✓)" : ""}<input type="password" value={key} placeholder={saved ? "•••••• saved" : "paste key"} onChange={(e) => setKey(e.target.value)} /></label>
        <label>Model<input value={model} onChange={(e) => setModel(e.target.value)} /></label>
        <div className="row"><button className="primary" onClick={save}>Save</button>{saved && <button onClick={clear}>Remove key</button>}</div>
      </div>
    </Card>
  );
}

export default function AnalystPage() {
  return (
    <div className="stack">
    <PageHead title="RISA Growth Analyst" desc="Ask about targets, funnel, campaigns, sponsors, budget and experiments. Answers come only from allowed analytical tools over the live tables; every number is checked against tool evidence, and the analyst says plainly when the data cannot answer." />
    <div className="grid g21" style={{ alignItems: "start" }}>
      <div className="card" data-tour="ai-chat" style={{ padding: 0, height: "calc(100vh - 210px)", minHeight: 520, display: "flex", flexDirection: "column" }}>
        <div style={{ flex: 1, minHeight: 0 }}><CopilotChat /></div>
      </div>
      <div className="stack">
        <GeminiSettings />
        <Card tour="ai-grounded" title="How it stays grounded">
          <ol className="small" style={{ paddingLeft: 18, margin: 0 }}>
            <li>Intent detection + policy check (cash, causality, demographics, unique reach are refused unless the data supports them).</li>
            <li>Only allowed analytical tools run (target status, funnel, campaigns, priority, trend, bets, pacing, bottleneck, scenario, allocation, sponsor pipeline, sponsor companies, sponsor industries, experiments, alerts, tasks).</li>
            <li>Tools query the live database at the selected as-of date and return an evidence object; each fact is tagged OBSERVED / CALCULATED / MODELLED / ASSUMED.</li>
            <li>The answer is composed from that evidence (or written by Gemini when a key is configured).</li>
            <li>A validator checks every number in the answer against the evidence; a Gemini draft with an untraceable number is rejected and the grounded answer is shown.</li>
            <li>Tasks are drafted, never saved, until you click Confirm.</li>
            <li>Sponsor answers keep interested companies, qualified prospects, open pipeline, signed value and cash separate; cash is not recorded, so it is never reported.</li>
          </ol>
        </Card>
        <Card title="Live-data test">
          <ol className="small" style={{ paddingLeft: 18, margin: 0 }}>
            <li>Ask "What is the cost per verified visitor?"</li>
            <li>In Data &amp; Governance, raise a campaign's spend (or add a spend row).</li>
            <li>Ask again: the answer changes.</li>
            <li>Same for "How far are we from target?" after adding a target version, and "How many confirmed registrations do we have?" after changing statuses.</li>
          </ol>
        </Card>
        <Card title="Follow-ups keep context">
          <p className="small">"Which campaign is best?" → "Why?" → "What if I cut its budget by 20%?" → "Should I do it?" The copilot carries the campaign and scenario from turn to turn.</p>
        </Card>
      </div>
    </div>
    </div>
  );
}
