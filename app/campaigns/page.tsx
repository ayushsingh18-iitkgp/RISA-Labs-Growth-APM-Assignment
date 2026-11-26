"use client";
import { useMemo, useState } from "react";
import { send, useApi, useApp } from "@/components/app-context";
import { Card, inr, Loading, num, pct, Status, Tag } from "@/components/ui";

const SORTS: Record<string, { label: string; get: (c: any) => number | null; asc: boolean }> = {
  cpv: { label: "Cost per verified visitor (low → high)", get: (c) => c.costPerVisitor, asc: true },
  show: { label: "Show-up rate (high → low)", get: (c) => c.showUpRate, asc: false },
  contrib: { label: "Contribution to visitors (high → low)", get: (c) => c.contribution, asc: false },
  cpr: { label: "Cost per registrant (low → high)", get: (c) => c.costPerRegistration, asc: true },
  spend: { label: "Spend (high → low)", get: (c) => c.spend, asc: false },
};
const EMPTY = { name: "", channel: "", bet_id: "B1", owner: "", status: "planned", start_date: "", end_date: "", budget_inr: "", target_registrations: "", kpi: "", kpi_threshold: "", experiment_id: "", notes: "" };

export default function Campaigns() {
  const { data, error } = useApi<any>("/api/campaigns");
  const { bump, toast } = useApp();
  const [sort, setSort] = useState("cpv");
  const [fBet, setFBet] = useState("");
  const [fDec, setFDec] = useState("");
  const [fSample, setFSample] = useState("");
  const [edit, setEdit] = useState<any>(null);
  const rows = useMemo(() => {
    if (!data) return [];
    const s = SORTS[sort];
    return data.metrics
      .filter((c: any) => c.hasHistory)
      .map((c: any) => ({ ...c, dx: data.diagnosis.find((d: any) => d.campaignId === c.campaignId) }))
      .filter((c: any) => (!fBet || c.betId === fBet) && (!fDec || c.dx?.decision === fDec) && (!fSample || c.sample === fSample))
      .sort((a: any, b: any) => {
        const x = s.get(a), y = s.get(b);
        if (x === null) return 1;
        if (y === null) return -1;
        return s.asc ? x - y : y - x;
      });
  }, [data, sort, fBet, fDec, fSample]);
  if (!data) return <Loading error={error} />;
  const save = async () => {
    try {
      if (edit.campaign_id) await send("PATCH", "/api/campaigns", edit);
      else await send("POST", "/api/campaigns", edit);
      toast("Campaign saved");
      setEdit(null);
      bump();
    } catch (e: any) {
      toast(`Error: ${e.message}`);
    }
  };
  const betName = (id: string) => data.bets.find((b: any) => b.betId === id)?.name ?? id;
  return (
    <div className="stack">
      <h1>Campaigns</h1>
      <Card
        title={<>Channel / campaign performance <Tag t="CALCULATED" /></>}
        right={
          <div className="row">
            <label>Sort<select value={sort} onChange={(e) => setSort(e.target.value)}>{Object.entries(SORTS).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}</select></label>
            <label>Bet<select value={fBet} onChange={(e) => setFBet(e.target.value)}><option value="">All</option>{data.bets.map((b: any) => <option key={b.betId} value={b.betId}>{b.betId} {b.name}</option>)}</select></label>
            <label>Recommendation<select value={fDec} onChange={(e) => setFDec(e.target.value)}><option value="">All</option>{["SCALE", "TEST", "CHANGE", "STOP"].map((d) => <option key={d}>{d}</option>)}</select></label>
            <label>Evidence<select value={fSample} onChange={(e) => setFSample(e.target.value)}><option value="">All</option>{["High", "Medium", "Low"].map((d) => <option key={d}>{d}</option>)}</select></label>
          </div>
        }
      >
        <div className="scroll">
          <table className="t">
            <thead>
              <tr><th>Campaign</th><th className="n">Spend</th><th className="n">Reach*</th><th className="n">Impr.</th><th className="n">Registrants</th><th className="n">Confirmed</th><th className="n">Visitors</th><th className="n">Show-up</th><th className="n">₹/registrant</th><th className="n">₹/visitor</th><th className="n">Share of visitors</th><th className="n">Brochure</th><th>Evidence</th><th>Recommendation</th></tr>
            </thead>
            <tbody>
              {rows.map((c: any) => (
                <tr key={c.campaignId}>
                  <td><b>{c.name}</b><div className="small muted">{c.campaignId} · {c.betId ? `${c.betId} ${betName(c.betId)}` : "no bet"} · {c.owner}</div></td>
                  <td className="n">{inr(c.spend)}</td><td className="n">{num(c.reach)}</td><td className="n">{num(c.impressions)}</td>
                  <td className="n">{num(c.registrations)}</td><td className="n">{num(c.confirmed)}</td><td className="n">{c.visitors === null ? "—" : num(c.visitors)}</td>
                  <td className="n">{pct(c.showUpRate)}</td><td className="n">{inr(c.costPerRegistration)}</td><td className="n"><b>{inr(c.costPerVisitor)}</b></td>
                  <td className="n">{pct(c.contribution)}</td><td className="n">{pct(c.brochureShare)}</td>
                  <td>{c.sample} <span className="small muted">(n={c.registrations})</span></td>
                  <td><Status s={c.dx?.decision ?? "INSUFFICIENT_DATA"} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="hint" style={{ marginTop: 8 }}>*Reach and impressions are platform-reported events, not unique people. Visitors are credited to the campaign on the person's registration (association, not causation). Evidence: High ≥ 300 registrants, Medium ≥ 100.</p>
      </Card>

      <Card title="Campaign diagnosis (data-driven)">
        <div className="scroll">
          <table className="t">
            <thead><tr><th>Campaign</th><th>Efficient?</th><th>Scalable?</th><th>Downstream attendance?</th><th>Expensive?</th><th>Sample sufficient?</th><th>Evidence type</th><th>Decision</th><th>Why</th></tr></thead>
            <tbody>
              {data.diagnosis.map((d: any) => {
                const yn = (v: boolean | null) => (v === null ? "unknown" : v ? "Yes" : "No");
                return (
                  <tr key={d.campaignId}>
                    <td><b>{d.name}</b></td><td>{yn(d.efficient)}</td><td>{yn(d.scalable)}</td><td>{yn(d.downstreamAttendance)}</td><td>{yn(d.expensive)}</td><td>{d.sampleSufficient}</td><td className="small">Observational</td><td><Status s={d.decision} /></td><td className="small">{d.why}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <p className="hint" style={{ marginTop: 8 }}>Rules: efficient = cost per visitor ≤ blended; expensive = &gt; 1.5× blended; downstream = show-up ≥ overall; scalable = late/early cost drift ≤ 1.5× and plan within the 2× cap. SCALE needs all three positives plus a high sample; TEST if the sample is medium; STOP if expensive with weak downstream attendance.</p>
      </Card>

      <Card title="Campaign management (next edition plan)" right={<button className="primary" onClick={() => setEdit({ ...EMPTY })}>+ New campaign</button>}>
        <div className="scroll">
          <table className="t">
            <thead><tr><th>ID</th><th>Name</th><th>Bet</th><th>Owner</th><th>Status</th><th>Dates</th><th className="n">Budget</th><th className="n">Target regs</th><th>KPI · threshold</th><th>Experiment</th><th>Notes</th><th /></tr></thead>
            <tbody>
              {data.plan.map((p: any) => (
                <tr key={p.campaign_id}>
                  <td className="mono">{p.campaign_id}</td><td><b>{p.name}</b></td><td>{p.bet_id}</td><td>{p.owner}</td><td>{p.status}</td>
                  <td className="small">{p.start_date ?? "—"} → {p.end_date ?? "—"}</td><td className="n">{inr(Number(p.budget_inr))}</td><td className="n">{p.target_registrations ?? "—"}</td>
                  <td className="small">{p.kpi} · {p.kpi_threshold}</td><td>{p.experiment_id ?? "—"}</td><td className="small">{p.notes ?? ""}</td>
                  <td><button onClick={() => setEdit({ ...EMPTY, ...Object.fromEntries(Object.entries(p).map(([k, v]) => [k, v ?? ""])) })}>Edit</button></td>
                </tr>
              ))}
              <tr><td colSpan={6}><b>Total planned budget</b></td><td className="n"><b>{inr(data.plan.filter((p: any) => p.status !== "stopped").reduce((t: number, p: any) => t + Number(p.budget_inr), 0))}</b></td><td colSpan={5} className="small muted">Edits flow straight into forecasts, scenarios, budget allocation and the copilot.</td></tr>
            </tbody>
          </table>
        </div>
        {edit && (
          <div className="card" style={{ marginTop: 12, background: "#fafbfd" }}>
            <h3 style={{ marginBottom: 8 }}>{edit.campaign_id ? `Edit ${edit.campaign_id}` : "Create campaign"}</h3>
            <form className="inline" onSubmit={(e) => { e.preventDefault(); save(); }}>
              {[["name", "Name"], ["channel", "Channel"], ["owner", "Owner"], ["kpi", "KPI"], ["kpi_threshold", "Threshold"], ["experiment_id", "Experiment ID"]].map(([k, l]) => (
                <label key={k}>{l}<input value={edit[k]} onChange={(e) => setEdit({ ...edit, [k]: e.target.value })} required={k === "name"} /></label>
              ))}
              <label>Bet<select value={edit.bet_id} onChange={(e) => setEdit({ ...edit, bet_id: e.target.value })}>{data.bets.map((b: any) => <option key={b.betId} value={b.betId}>{b.betId} {b.name}</option>)}</select></label>
              <label>Status<select value={edit.status} onChange={(e) => setEdit({ ...edit, status: e.target.value })}>{["planned", "active", "paused", "stopped", "completed"].map((s) => <option key={s}>{s}</option>)}</select></label>
              <label>Start<input type="date" value={edit.start_date} onChange={(e) => setEdit({ ...edit, start_date: e.target.value })} /></label>
              <label>End<input type="date" value={edit.end_date} onChange={(e) => setEdit({ ...edit, end_date: e.target.value })} /></label>
              <label>Budget (₹)<input type="number" value={edit.budget_inr} onChange={(e) => setEdit({ ...edit, budget_inr: e.target.value })} /></label>
              <label>Target registrations<input type="number" value={edit.target_registrations} onChange={(e) => setEdit({ ...edit, target_registrations: e.target.value })} /></label>
              <label style={{ gridColumn: "1 / -1" }}>Notes<textarea rows={2} value={edit.notes} onChange={(e) => setEdit({ ...edit, notes: e.target.value })} /></label>
              <div className="row"><button className="primary" type="submit">Save</button><button type="button" onClick={() => setEdit(null)}>Cancel</button></div>
            </form>
            {!edit.campaign_id && <p className="hint">A new campaign has no history, so the model cannot estimate its return (it is shown as 0 incremental visitors until data arrives).</p>}
          </div>
        )}
      </Card>
    </div>
  );
}
