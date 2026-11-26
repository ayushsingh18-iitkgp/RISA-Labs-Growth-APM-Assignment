"use client";
import { useState } from "react";
import { send, useApi, useApp } from "@/components/app-context";
import { Card, inr, Loading, num, pct, signed, Status, Tag } from "@/components/ui";

const fmtVal = (b: any) => (b.value === null ? "cannot be calculated" : b.unit === "INR" ? inr(b.value) : b.unit === "share" ? pct(b.value) : num(b.value, 1));

export default function Bets() {
  const { data, error } = useApi<any>("/api/bets");
  const { bump, toast, asOf } = useApp();
  const [kind, setKind] = useState<"base" | "stretch">("base");
  const [th, setTh] = useState<Record<string, any>>({});
  if (!data) return <Loading error={error} />;
  const alloc = data.allocation[kind];
  const tot = (k: string) => alloc.reduce((t: number, r: any) => t + (r[k] ?? 0), 0);
  const task = async (b: any) => {
    await send("POST", "/api/tasks", { title: `${b.name}: ${b.action}`.slice(0, 140), owner: b.owner, priority: b.status === "STOP" ? "high" : "medium", bet_id: b.betId, reason: `${b.status}: ${b.reason}`, source: "dashboard", source_signal: `bet:${b.betId}:${b.status}` });
    toast("Task created from bet signal");
    bump();
  };
  const saveTh = async (betId: string) => {
    await send("PATCH", "/api/bets", { bet_id: betId, ...th[betId] }, asOf);
    toast("Thresholds saved: statuses recomputed");
    setTh({ ...th, [betId]: undefined });
    bump();
  };
  return (
    <div className="stack">
      <h1>Bets &amp; Budget</h1>
      <Card title={<>Five-bet control panel <Tag t="CALCULATED" /></>} right={<span className="small muted">Status is computed from the threshold table, never set by hand.</span>}>
        <div className="grid g5">
          {data.states.map((b: any) => {
            const t = data.thresholds.find((x: any) => x.bet_id === b.betId);
            const edit = th[b.betId];
            return (
              <div key={b.betId} className="card" style={{ padding: 12 }}>
                <div className="spread"><span className="mono">{b.betId} · #{b.rank}</span><Status s={b.status} /></div>
                <h3 style={{ margin: "6px 0" }}>{b.name}</h3>
                <div className="small muted">{b.call} · owner {b.owner} · confidence {b.confidence}</div>
                <div className="small" style={{ marginTop: 6 }}><b>Critical variable:</b> {b.criticalVariable}</div>
                <div className="small"><b>Leading indicator:</b> {b.leadingIndicator}</div>
                <div className="small" style={{ marginTop: 6 }}><b>{b.metricLabel}:</b> <span style={{ fontSize: 16, fontWeight: 700, color: "var(--ink)" }}>{fmtVal(b)}</span> <Tag t={b.value === null ? "ASSUMED" : b.valueTag} /></div>
                {b.secondaryKey && <div className="small">{b.secondaryKey.replace(/_/g, " ")}: <b>{pct(b.secondaryValue)}</b></div>}
                <table className="t" style={{ marginTop: 6 }}>
                  <tbody>
                    <tr><td><span className="badge b-SCALE">Scale</span></td><td className="small">{b.scaleRule}</td></tr>
                    <tr><td><span className="badge b-CHANGE">Change</span></td><td className="small">{b.changeRule}</td></tr>
                    <tr><td><span className="badge b-STOP">Stop</span></td><td className="small">{b.stopRule}</td></tr>
                  </tbody>
                </table>
                <div className="small" style={{ marginTop: 6 }}><b>Why:</b> {b.reason}</div>
                <div className="small"><b>Action:</b> {b.action}</div>
                <div className="small muted" style={{ marginTop: 4 }}>{b.basis}</div>
                <div className="row" style={{ marginTop: 8 }}>
                  <button onClick={() => task(b)}>Create task</button>
                  <button className="ghost" onClick={() => setTh({ ...th, [b.betId]: edit ? undefined : { scale_threshold: t.scale_threshold, stop_threshold: t.stop_threshold, secondary_scale: t.secondary_scale ?? "", secondary_stop: t.secondary_stop ?? "" } })}>Edit thresholds</button>
                </div>
                {edit && (
                  <form className="stack" style={{ marginTop: 8 }} onSubmit={(e) => { e.preventDefault(); saveTh(b.betId); }}>
                    {["scale_threshold", "stop_threshold", "secondary_scale", "secondary_stop"].map((k) => (
                      <label key={k}>{k.replace(/_/g, " ")}<input type="number" step="any" value={edit[k]} onChange={(e) => setTh({ ...th, [b.betId]: { ...edit, [k]: e.target.value } })} /></label>
                    ))}
                    <button className="primary">Save &amp; recompute</button>
                  </form>
                )}
              </div>
            );
          })}
        </div>
      </Card>

      <Card
        title={<>Budget allocation: ₹3.0L across five bets <Tag t="MODELLED" /></>}
        right={<div className="row"><button className={kind === "base" ? "primary" : ""} onClick={() => setKind("base")}>Base</button><button className={kind === "stretch" ? "primary" : ""} onClick={() => setKind("stretch")}>Stretch</button></div>}
      >
        <table className="t">
          <thead><tr><th>Bet</th><th>Campaigns</th><th className="n">Current (2025 actual)</th><th className="n">Recommended</th><th className="n">Change</th><th className="n">Expected incremental visitors</th><th className="n">₹ per incremental visitor</th><th className="n">Confidence</th><th>Status</th></tr></thead>
          <tbody>
            {alloc.map((r: any) => (
              <tr key={r.betId}>
                <td><b>{r.betId} {r.name}</b><div className="small muted">{r.call}</div></td>
                <td className="small">{r.campaigns.join(", ")}</td>
                <td className="n">{inr(r.currentBudget)}</td><td className="n"><b>{inr(r.recommendedBudget)}</b></td><td className="n">{signed(r.change)}</td>
                <td className="n"><b>{signed(r.expectedIncrementalVisitors)}</b></td>
                <td className="n">{inr(r.costPerIncrementalVisitor)}<div className="small muted">{r.costLabel}</div></td>
                <td className="n">{r.confidence}</td><td><Status s={r.status} /></td>
              </tr>
            ))}
            <tr><td colSpan={2}><b>Total</b></td><td className="n"><b>{inr(tot("currentBudget"))}</b></td><td className="n"><b>{inr(tot("recommendedBudget"))}</b></td><td className="n">{signed(tot("change"))}</td><td className="n"><b>{signed(tot("expectedIncrementalVisitors"))}</b></td><td colSpan={3} className="small muted">Net visitors vs 2025 from the planning model</td></tr>
          </tbody>
        </table>
        {(() => {
          const cut = alloc.filter((r: any) => r.change < 0);
          const grow = alloc.filter((r: any) => r.change > 0 && r.expectedIncrementalVisitors > 0 && r.currentBudget > 0);
          const costs = grow.map((r: any) => r.costPerIncrementalVisitor).filter((x: any) => x !== null);
          return (
            <p className="hint" style={{ marginTop: 8 }}>
              How to read it: {cut.map((r: any) => `${r.name} frees ${inr(-r.change)} by giving up visitors that cost ${inr(r.costPerIncrementalVisitor)} each`).join("; ") || "no bet is cut"}
              {costs.length ? `; growth bets buy visitors back at ${inr(Math.min(...costs))}–${inr(Math.max(...costs))} each` : ""}. Extra spend in a channel is priced at m× its observed cost per registrant (assumption on the Data page); show-up and lead gains carry an overlap haircut so contributions are not double-counted. All values recompute from live data.
            </p>
          );
        })()}
      </Card>
    </div>
  );
}
