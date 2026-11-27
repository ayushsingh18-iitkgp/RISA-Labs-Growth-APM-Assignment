"use client";
import { useState } from "react";
import { send, useApi, useApp } from "@/components/app-context";
import { Card, inr, Loading, num, pct, PageHead } from "@/components/ui";

const EMPTY = { name: "", bet_id: "B1", campaign_id: "", hypothesis: "", audience: "", control: "", treatment: "", budget_inr: "0", start_date: "", end_date: "", primary_kpi: "", success_threshold: "", stop_threshold: "", status: "planned" };

export default function Experiments() {
  const { data, error } = useApi<any>("/api/experiments");
  const { bump, toast } = useApp();
  const [form, setForm] = useState<any>(null);
  const [res, setRes] = useState<any>({ experiment_id: "EXP-01", arm: "treatment", metric: "reconfirmed", n: "", successes: "" });
  if (!data) return <Loading error={error} />;
  const save = async () => {
    try {
      if (form.experiment_id) await send("PATCH", "/api/experiments", form);
      else await send("POST", "/api/experiments", form);
      toast("Experiment saved");
      setForm(null);
      bump();
    } catch (e: any) {
      toast(`Error: ${e.message}`);
    }
  };
  const addRes = async () => {
    try {
      await send("POST", "/api/experiments/results", res);
      toast("Result recorded: evaluation and bet status recomputed");
      bump();
    } catch (e: any) {
      toast(`Error: ${e.message}`);
    }
  };
  return (
    <div className="stack">
      <PageHead title="Growth Experiments" desc="Pre-registered tests for the bets that need causal evidence. Results use a two-proportion z-test with the minimum detectable effect; anything with p ≥ 0.05 is reported as directional only." right={<button className="primary" onClick={() => setForm({ ...EMPTY })}>+ New experiment</button>} />
      {form && (
        <Card title={form.experiment_id ? `Edit ${form.experiment_id}` : "New experiment"}>
          <form className="inline" onSubmit={(e) => { e.preventDefault(); save(); }}>
            {[["name", "Name"], ["campaign_id", "Campaign ID"], ["audience", "Audience"], ["control", "Control"], ["treatment", "Treatment"], ["primary_kpi", "Primary KPI"], ["success_threshold", "Success threshold"], ["stop_threshold", "Stop threshold"], ["result", "Result"], ["decision", "Decision"]].map(([k, l]) => (
              <label key={k}>{l}<input value={form[k] ?? ""} onChange={(e) => setForm({ ...form, [k]: e.target.value })} required={k === "name"} /></label>
            ))}
            <label>Bet<select value={form.bet_id ?? ""} onChange={(e) => setForm({ ...form, bet_id: e.target.value })}>{["B1", "B2", "B3", "B4", "B5"].map((b) => <option key={b}>{b}</option>)}</select></label>
            <label>Status<select value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value })}>{["planned", "running", "completed", "stopped"].map((s) => <option key={s}>{s}</option>)}</select></label>
            <label>Budget (₹)<input type="number" value={form.budget_inr} onChange={(e) => setForm({ ...form, budget_inr: e.target.value })} /></label>
            <label>Start<input type="date" value={form.start_date ?? ""} onChange={(e) => setForm({ ...form, start_date: e.target.value })} /></label>
            <label>End<input type="date" value={form.end_date ?? ""} onChange={(e) => setForm({ ...form, end_date: e.target.value })} /></label>
            <label style={{ gridColumn: "1 / -1" }}>Hypothesis<textarea rows={2} required value={form.hypothesis} onChange={(e) => setForm({ ...form, hypothesis: e.target.value })} /></label>
            <div className="row"><button className="primary">Save</button><button type="button" onClick={() => setForm(null)}>Cancel</button></div>
          </form>
        </Card>
      )}
      {data.experiments.map((e: any, i: number) => (
        <Card key={e.experiment_id} tour={i === 0 ? "ex-card" : undefined} title={<>{e.experiment_id} · {e.name} <span className="badge b-na">{e.status}</span></>} right={<button onClick={() => setForm(Object.fromEntries(Object.entries(e).filter(([k]) => !["evaluation", "results"].includes(k)).map(([k, v]) => [k, v ?? ""])))}>Edit</button>}>
          <div className="grid g2">
            <div className="tbl-wrap"><table className="t">
              <tbody>
                <tr><td>Hypothesis</td><td>{e.hypothesis}</td></tr>
                <tr><td>Bet · campaign</td><td>{e.bet_id} · {e.campaign_id}</td></tr>
                <tr><td>Audience</td><td>{e.audience}</td></tr>
                <tr><td>Control</td><td>{e.control}</td></tr>
                <tr><td>Treatment</td><td>{e.treatment}</td></tr>
                <tr><td>Budget · dates</td><td>{inr(Number(e.budget_inr))} · {e.start_date ?? "—"} → {e.end_date ?? "—"}</td></tr>
                <tr><td>Primary KPI</td><td>{e.primary_kpi}</td></tr>
                <tr><td>Success threshold</td><td>{e.success_threshold}</td></tr>
                <tr><td>Stop threshold</td><td>{e.stop_threshold}</td></tr>
                <tr><td>Result · decision</td><td>{e.result ?? "—"} · {e.decision ?? "—"}</td></tr>
              </tbody>
            </table></div>
            <div className="stack">
              <div className={`banner ${e.evaluation?.hasResults ? "info" : "warn"}`}><b>Evaluation:</b> {e.evaluation?.verdict}</div>
              {e.evaluation?.metrics?.map((m: any) => (
                <table key={m.metric} className="t">
                  <thead><tr><th>{m.metric}</th><th className="n">n</th><th className="n">successes</th><th className="n">rate / avg</th></tr></thead>
                  <tbody>
                    {m.arms.map((a: any) => <tr key={a.arm}><td>{a.arm}</td><td className="n">{num(a.n)}</td><td className="n">{num(a.successes)}</td><td className="n">{a.rate !== null && a.rate <= 1 ? pct(a.rate) : num(a.rate, 1)}</td></tr>)}
                    {m.test && <tr><td colSpan={4} className="small">{m.test.difference !== undefined && `Difference ${m.test.drop !== undefined ? `drop ${pct(m.test.drop)}` : `${(m.test.difference * 100).toFixed(1)} pts`}`}{m.test.pValue !== undefined && ` · p = ${m.test.pValue.toFixed(3)} · MDE(80%) ≈ ${(m.test.mde80 * 100).toFixed(1)} pts`}</td></tr>}
                  </tbody>
                </table>
              ))}
              {e.results?.length > 0 && <div className="small muted">Recorded: {e.results.map((r: any) => `${r.arm}/${r.metric} n=${r.n} k=${r.successes}`).join(" · ")}</div>}
            </div>
          </div>
        </Card>
      ))}
      <Card tour="ex-result" title="Record an experiment result">
        <form className="inline" onSubmit={(e) => { e.preventDefault(); addRes(); }}>
          <label>Experiment<select value={res.experiment_id} onChange={(e) => setRes({ ...res, experiment_id: e.target.value })}>{data.experiments.map((x: any) => <option key={x.experiment_id}>{x.experiment_id}</option>)}</select></label>
          <label>Arm<select value={res.arm} onChange={(e) => setRes({ ...res, arm: e.target.value })}>{["treatment", "control", "on_week", "off_week"].map((a) => <option key={a}>{a}</option>)}</select></label>
          <label>Metric<input value={res.metric} onChange={(e) => setRes({ ...res, metric: e.target.value })} placeholder="attended | reconfirmed | opted_out | registrations" /></label>
          <label>n (people or weeks)<input type="number" value={res.n} onChange={(e) => setRes({ ...res, n: e.target.value })} required /></label>
          <label>Successes (count or total)<input type="number" value={res.successes} onChange={(e) => setRes({ ...res, successes: e.target.value })} required /></label>
          <button className="primary">Record</button>
        </form>
        <p className="hint" style={{ marginTop: 8 }}>Bet 4 reads EXP-01 metrics <span className="mono">reconfirmed</span> and <span className="mono">opted_out</span> (treatment arm). Bet 5 reads EXP-02 <span className="mono">registrations</span> on on_week / off_week arms. Significance uses a two-proportion z-test; anything with p ≥ 0.05 is labelled "directional only".</p>
      </Card>
    </div>
  );
}
