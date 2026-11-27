"use client";
import { useState } from "react";
import { Plus } from "lucide-react";
import { send, useApi, useApp } from "@/components/app-context";
import { Banner, CAMPAIGN_HEX, Card, DataTable, inr, Loading, num, PageHead, Status, Tag } from "@/components/ui";

const EMPTY = { name: "", channel: "", bet_id: "B1", owner: "", status: "planned", start_date: "", end_date: "", budget_inr: "", target_registrations: "", kpi: "", kpi_threshold: "", experiment_id: "", notes: "" };
const STATUSES = ["planned", "active", "paused", "stopped", "completed"];
const stTone: Record<string, string> = { active: "go", planned: "blue", paused: "mid", stopped: "stop", completed: "na" };

export default function CampaignManager() {
  const { data, error } = useApi<any>("/api/campaigns");
  const { bump, toast } = useApp();
  const [edit, setEdit] = useState<any>(null);
  const [fs, setFs] = useState("");
  if (!data) return <Loading error={error} />;
  const save = async () => {
    try {
      if (edit.campaign_id && data.plan.some((p: any) => p.campaign_id === edit.campaign_id)) await send("PATCH", "/api/campaigns", edit);
      else await send("POST", "/api/campaigns", edit);
      toast("Campaign saved: forecasts and allocation recomputed");
      setEdit(null);
      bump();
    } catch (e: any) {
      toast(`Error: ${e.message}`);
    }
  };
  const quick = async (p: any, status: string) => {
    await send("PATCH", "/api/campaigns", { campaign_id: p.campaign_id, status });
    toast(`${p.name} → ${status}`);
    bump();
  };
  const betName = (id: string) => data.bets.find((b: any) => b.betId === id)?.name ?? id;
  const betStatus = (id: string) => data.bets.find((b: any) => b.betId === id)?.status;
  const hist = (id: string) => data.metrics.find((m: any) => m.campaignId === id);
  const rows = data.plan.filter((p: any) => !fs || p.status === fs);
  const total = data.plan.filter((p: any) => p.status !== "stopped").reduce((t: number, p: any) => t + Number(p.budget_inr), 0);
  return (
    <div className="stack">
      <PageHead title="Campaign Manager" desc="Create, edit, pause or stop the next-edition campaigns. Every change is logged and flows straight into forecasts, scenarios, budget allocation and the analyst." right={<button className="primary" onClick={() => setEdit({ ...EMPTY })}><Plus size={15} />New campaign</button>} />
      {edit && (
        <Card title={edit.campaign_id ? `Edit ${edit.campaign_id}` : "Create campaign"} className="modelled">
          <form className="inline" onSubmit={(e) => { e.preventDefault(); save(); }}>
            {[["name", "Name"], ["channel", "Channel"], ["owner", "Owner"], ["kpi", "KPI"], ["kpi_threshold", "KPI threshold"], ["experiment_id", "Experiment ID"]].map(([k, l]) => (
              <label key={k}>{l}<input value={edit[k]} onChange={(e) => setEdit({ ...edit, [k]: e.target.value })} required={k === "name"} /></label>
            ))}
            <label>Growth bet<select value={edit.bet_id} onChange={(e) => setEdit({ ...edit, bet_id: e.target.value })}>{data.bets.map((b: any) => <option key={b.betId} value={b.betId}>{b.betId} {b.name}</option>)}</select></label>
            <label>Status<select value={edit.status} onChange={(e) => setEdit({ ...edit, status: e.target.value })}>{STATUSES.map((s) => <option key={s}>{s}</option>)}</select></label>
            <label>Start<input type="date" value={edit.start_date} onChange={(e) => setEdit({ ...edit, start_date: e.target.value })} /></label>
            <label>End<input type="date" value={edit.end_date} onChange={(e) => setEdit({ ...edit, end_date: e.target.value })} /></label>
            <label>Budget (₹)<input type="number" min={0} value={edit.budget_inr} onChange={(e) => setEdit({ ...edit, budget_inr: e.target.value })} /></label>
            <label>Target registrations<input type="number" min={0} value={edit.target_registrations} onChange={(e) => setEdit({ ...edit, target_registrations: e.target.value })} /></label>
            <label style={{ gridColumn: "1 / -1" }}>Notes<textarea rows={2} value={edit.notes} onChange={(e) => setEdit({ ...edit, notes: e.target.value })} /></label>
            <div className="row"><button className="primary" type="submit">Save</button><button type="button" onClick={() => setEdit(null)}>Cancel</button></div>
          </form>
          {!edit.campaign_id && <Banner kind="info">A new campaign has no history, so the model cannot estimate its return: it shows 0 incremental visitors until data arrives.</Banner>}
        </Card>
      )}
      <Card tour="mg-list" title={<>Next-edition campaigns <Tag t="DECISION" /></>} sub={`${data.plan.length} campaigns · planned budget ${inr(total)} (stopped campaigns excluded)`} right={
        <select value={fs} onChange={(e) => setFs(e.target.value)} aria-label="Status filter"><option value="">All statuses</option>{STATUSES.map((s) => <option key={s}>{s}</option>)}</select>
      }>
        <DataTable rows={rows} rowKey={(p: any) => p.campaign_id} initialSort="budget" cols={[
          { key: "name", label: "Campaign", sort: (p: any) => p.name, render: (p: any) => <div className="row" style={{ gap: 8 }}><span style={{ width: 9, height: 9, borderRadius: 2, background: CAMPAIGN_HEX[p.campaign_id] ?? "#cbd5e1" }} /><div><div className="cell-title">{p.name}</div><div className="cell-sub">{p.campaign_id} · {p.channel ?? "no channel"}</div></div></div> },
          { key: "bet", label: "Bet", sort: (p: any) => p.bet_id, render: (p: any) => <><div className="small">{p.bet_id} {betName(p.bet_id)}</div>{betStatus(p.bet_id) && <Status s={betStatus(p.bet_id)} />}</> },
          { key: "owner", label: "Owner", sort: (p: any) => p.owner, render: (p: any) => <span style={{ whiteSpace: "nowrap" }}>{p.owner ?? "—"}</span> },
          { key: "status", label: "Status", sort: (p: any) => p.status, render: (p: any) => <span className={`badge b-${stTone[p.status] ?? "na"}`}>{p.status}</span> },
          { key: "dates", label: "Dates", sort: (p: any) => p.start_date, render: (p: any) => (p.start_date || p.end_date ? <span className="small" style={{ whiteSpace: "nowrap" }}>{p.start_date ?? "?"} → {p.end_date ?? "?"}</span> : <span className="muted small">not set</span>) },
          { key: "budget", label: "Budget", num: true, sort: (p: any) => Number(p.budget_inr), render: (p: any) => <b>{inr(Number(p.budget_inr))}</b> },
          { key: "hist", label: "2025 spend", num: true, sort: (p: any) => hist(p.campaign_id)?.spend ?? null, render: (p: any) => (hist(p.campaign_id)?.hasHistory ? inr(hist(p.campaign_id).spend) : <span className="muted">new</span>) },
          { key: "tr", label: "Target regs", num: true, sort: (p: any) => p.target_registrations, render: (p: any) => (p.target_registrations === null ? "—" : num(p.target_registrations)) },
          { key: "kpi", label: "KPI · threshold", render: (p: any) => <span className="small">{p.kpi} · {p.kpi_threshold}</span> },
          { key: "exp", label: "Experiment", render: (p: any) => p.experiment_id ?? "—" },
          { key: "act", label: "", render: (p: any) => (
            <div className="row" style={{ gap: 4, flexWrap: "nowrap" }}>
              <button className="sm" onClick={() => setEdit({ ...EMPTY, ...Object.fromEntries(Object.entries(p).map(([k, v]) => [k, v ?? ""])) })}>Edit</button>
              {p.status === "active" && <button className="sm ghost" onClick={() => quick(p, "paused")}>Pause</button>}
              {(p.status === "paused" || p.status === "planned") && <button className="sm ghost" onClick={() => quick(p, "active")}>Activate</button>}
            </div>
          ) },
        ]} />
        {rows.some((p: any) => p.notes) && <div className="stack tight" style={{ marginTop: 10 }}>{rows.filter((p: any) => p.notes).map((p: any) => <div key={p.campaign_id} className="small"><b>{p.name}:</b> <span className="muted">{p.notes}</span></div>)}</div>}
      </Card>
    </div>
  );
}
