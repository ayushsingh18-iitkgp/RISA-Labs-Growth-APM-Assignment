"use client";
import Link from "next/link";
import { useState } from "react";
import { Bar, BarChart, CartesianGrid, Cell, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { send, useApi, useApp } from "@/components/app-context";
import { axisProps, Banner, barTooltipStyle, CAMPAIGN_HEX, Card, CHART, DataTable, inr, Loading, num, PageHead, pct, Progress, Status, Tag } from "@/components/ui";

const fmtVal = (b: any) => (b.value === null ? "cannot be calculated" : b.unit === "INR" ? inr(b.value) : b.unit === "share" ? pct(b.value) : num(b.value, 1));
const yn = (v: boolean | null) => (v === null ? <span className="muted">unknown</span> : v ? "Yes" : <span style={{ color: "var(--red)" }}>No</span>);

export default function CampaignPerformance() {
  const { data, error } = useApi<any>("/api/performance");
  const { bump, toast, asOf } = useApp();
  const [fDec, setFDec] = useState("");
  const [th, setTh] = useState<Record<string, any>>({});
  if (!data) return <Loading error={error} />;
  const rows = data.rows.filter((r: any) => !fDec || r.decision === fDec);
  const counts = ["SCALE", "TEST", "OPTIMIZE", "STOP"].map((d) => [d, data.rows.filter((r: any) => r.decision === d).length]);
  const betTask = async (b: any) => {
    await send("POST", "/api/tasks", { title: `${b.name}: ${b.action}`.slice(0, 140), owner: b.owner, priority: b.status === "STOP" ? "high" : "medium", bet_id: b.betId, reason: `${b.status}: ${b.reason}`, source: "dashboard", source_signal: `bet:${b.betId}:${b.status}` });
    toast("Task created from bet signal");
    bump();
  };
  const campTask = async (r: any) => {
    await send("POST", "/api/tasks", { title: `${r.name}: act on ${r.decision} decision`, owner: r.owner, priority: r.decision === "STOP" ? "high" : "medium", campaign_id: r.campaignId, bet_id: r.betId, reason: `${r.decision} (score ${r.score}/100): ${r.why}`, source: "dashboard", source_signal: `campaign:${r.campaignId}:${r.decision}` });
    toast("Task created from campaign decision");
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
      <PageHead title="Campaign Performance" desc="Prioritisation score and a rule-based decision for every campaign with history, plus the five growth bets with their configurable SCALE / OPTIMIZE / STOP thresholds." right={
        <div className="row" style={{ gap: 6 }}>
          <button className={`chip ${fDec === "" ? "on" : ""}`} onClick={() => setFDec("")}>All {data.rows.length}</button>
          {counts.map(([d, n]) => <button key={d as string} className={`chip ${fDec === d ? "on" : ""}`} onClick={() => setFDec(d as string)}>{d as string} {n as number}</button>)}
        </div>
      } />

      <div className="grid g21">
        <Card tour="cp-ranking" title={<>Priority ranking <Tag t="CALCULATED" /></>} sub={`Blended ${data.observable ? "cost per verified visitor" : "cost per registrant"}: ${inr(data.blendedUnitCost)}`}>
          <DataTable
            rows={rows}
            rowKey={(r: any) => r.campaignId}
            initialSort="score"
            cols={[
              { key: "name", label: "Campaign", sort: (r: any) => r.name, render: (r: any) => <div className="row" style={{ gap: 8 }}><span style={{ width: 9, height: 9, borderRadius: 2, background: CAMPAIGN_HEX[r.campaignId] }} /><div><div className="cell-title">{r.name}</div><div className="cell-sub">{r.campaignId} · {r.betId ?? "no bet"} · {r.owner}</div></div></div> },
              { key: "score", label: "Priority", num: true, sort: (r: any) => r.score, render: (r: any) => <div style={{ minWidth: 90 }}><b>{r.score}</b><span className="muted xs">/100</span><Progress value={r.score / 100} tone={r.score >= 75 ? "go" : r.score >= 55 ? "mid" : "stop"} /></div> },
              { key: "unit", label: "Unit cost", num: true, sort: (r: any) => r.unitCost, render: (r: any) => inr(r.unitCost) },
              { key: "vol", label: data.observable ? "Visitors" : "Registrants", num: true, sort: (r: any) => (data.observable ? r.visitors : r.registrations), render: (r: any) => num(data.observable ? r.visitors : r.registrations) },
              { key: "q", label: data.observable ? "Show-up" : "Brochure", num: true, sort: (r: any) => (data.observable ? r.showUpRate : r.brochureShare), render: (r: any) => pct(data.observable ? r.showUpRate : r.brochureShare) },
              { key: "ev", label: "Evidence", sort: (r: any) => r.registrations, render: (r: any) => <span className="small">{r.sample} <span className="muted">n={r.registrations}</span></span> },
              { key: "dec", label: "Decision", sort: (r: any) => ["SCALE", "TEST", "OPTIMIZE", "STOP"].indexOf(r.decision), render: (r: any) => <Status s={r.decision} /> },
              { key: "a", label: "", render: (r: any) => <button className="sm" onClick={() => campTask(r)}>Task</button> },
            ]}
          />
          <p className="hint" style={{ marginTop: 8 }}>{data.method}</p>
        </Card>
        <Card title="Score breakdown" sub="Weighted components, 0–100">
          <div style={{ height: 300 }}>
            <ResponsiveContainer>
              <BarChart data={data.rows} layout="vertical" margin={{ top: 0, right: 30, left: 0, bottom: 0 }}>
                <CartesianGrid stroke={CHART.grid} horizontal={false} />
                <XAxis type="number" domain={[0, 100]} {...axisProps} />
                <YAxis type="category" dataKey="name" {...axisProps} width={120} />
                <Tooltip {...barTooltipStyle} formatter={(v: any, _n: any, p: any) => [`${v}/100 · efficiency ${pct(p.payload.components.efficiency, 0)}, volume ${pct(p.payload.components.volume, 0)}, quality ${pct(p.payload.components.quality, 0)}, evidence ${pct(p.payload.components.evidence, 0)}`, "Score"]} />
                <Bar dataKey="score" radius={[0, 4, 4, 0]} label={{ position: "right", fontSize: 11, fill: CHART.axis }}>
                  {data.rows.map((r: any) => <Cell key={r.campaignId} fill={CAMPAIGN_HEX[r.campaignId] ?? CHART.primary} />)}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
          <div className="small muted">Weights: efficiency {data.weights.efficiency * 100}% · volume {data.weights.volume * 100}% · downstream quality {data.weights.quality * 100}% · evidence {data.weights.evidence * 100}%.</div>
        </Card>
      </div>

      <Card title={<>Decision diagnosis <Tag t="CALCULATED" /></>} sub="Why each campaign gets its decision">
        <DataTable rows={rows} rowKey={(r: any) => r.campaignId} cols={[
          { key: "n", label: "Campaign", render: (r: any) => <b>{r.name}</b> },
          { key: "e", label: "Efficient?", render: (r: any) => yn(r.efficient) },
          { key: "s", label: "Scalable?", render: (r: any) => yn(r.scalable) },
          { key: "d", label: "Downstream quality?", render: (r: any) => yn(r.downstream) },
          { key: "dec", label: "Decision", render: (r: any) => <Status s={r.decision} /> },
          { key: "w", label: "Evidence", render: (r: any) => <span className="small">{r.why}</span> },
        ]} />
        <div className="stack tight" style={{ marginTop: 10 }}>
          {data.decisionRules.text.map((t: string) => <div key={t} className="small">• {t}</div>)}
          <div className="small muted">Configurable thresholds (Data &amp; Governance → Assumptions): expensive multiple {data.decisionRules.expensiveMult}× · max cost drift {data.decisionRules.driftMax}× · pre-event brochure share {pct(data.decisionRules.brochureMin, 0)}. <Link href="/data">Edit</Link></div>
          <Banner kind="info">{data.caveat}</Banner>
        </div>
      </Card>

      <Card tour="cp-bets" title={<>Growth bets: SCALE / OPTIMIZE / STOP control panel <Tag t="CALCULATED" /></>} sub="Status is computed from the threshold table, never set by hand. Edit a threshold and every page recomputes.">
        <div className="grid g3">
          {data.bets.map((b: any) => {
            const t = data.thresholds.find((x: any) => x.bet_id === b.betId);
            const edit = th[b.betId];
            return (
              <div key={b.betId} className="card" style={{ padding: 14, boxShadow: "none" }}>
                <div className="spread"><span className="mono muted">{b.betId} · rank {b.rank}</span><Status s={b.status} /></div>
                <h3 style={{ margin: "6px 0 2px" }}>{b.name}</h3>
                <div className="xs muted">{b.call} · owner {b.owner} · confidence {b.confidence}</div>
                <div className="small" style={{ marginTop: 8 }}>{b.metricLabel}: <b style={{ fontSize: 16, color: "var(--ink)" }}>{fmtVal(b)}</b> <Tag t={b.value === null ? "NOT_RECORDED" : b.valueTag} /></div>
                {b.secondaryKey && <div className="xs muted">{b.secondaryKey.replace(/_/g, " ")}: <b>{pct(b.secondaryValue)}</b></div>}
                <table className="t" style={{ marginTop: 8 }}>
                  <tbody>
                    <tr><td style={{ width: 92 }}><Status s="SCALE" /></td><td className="small">{b.scaleRule}</td></tr>
                    <tr><td><Status s="OPTIMIZE" /></td><td className="small">{b.changeRule}</td></tr>
                    <tr><td><Status s="STOP" /></td><td className="small">{b.stopRule}</td></tr>
                  </tbody>
                </table>
                <div className="small" style={{ marginTop: 8 }}><b>Why:</b> {b.reason}</div>
                <div className="small"><b>Action:</b> {b.action}</div>
                <div className="row" style={{ marginTop: 10 }}>
                  <button className="sm" onClick={() => betTask(b)}>Create task</button>
                  <button className="sm ghost" onClick={() => setTh({ ...th, [b.betId]: edit ? undefined : { scale_threshold: t.scale_threshold, stop_threshold: t.stop_threshold, secondary_scale: t.secondary_scale ?? "", secondary_stop: t.secondary_stop ?? "" } })}>{edit ? "Cancel" : "Edit thresholds"}</button>
                </div>
                {edit && (
                  <form className="stack tight" style={{ marginTop: 8 }} onSubmit={(e) => { e.preventDefault(); saveTh(b.betId); }}>
                    {["scale_threshold", "stop_threshold", "secondary_scale", "secondary_stop"].map((k) => (
                      <label key={k}>{k.replace(/_/g, " ")}<input type="number" step="any" value={edit[k]} onChange={(e) => setTh({ ...th, [b.betId]: { ...edit, [k]: e.target.value } })} /></label>
                    ))}
                    <button className="primary sm">Save &amp; recompute</button>
                  </form>
                )}
              </div>
            );
          })}
        </div>
      </Card>
    </div>
  );
}
