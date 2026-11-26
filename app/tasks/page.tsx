"use client";
import { useState } from "react";
import { send, useApi, useApp } from "@/components/app-context";
import { Card, Loading } from "@/components/ui";

const EMPTY = { title: "", owner: "", deadline: "", priority: "medium", campaign_id: "", bet_id: "", reason: "", status: "open" };

export default function Tasks() {
  const { data, error } = useApi<any>("/api/tasks");
  const { bump, toast } = useApp();
  const [form, setForm] = useState<any>(null);
  const [filter, setFilter] = useState("active");
  if (!data) return <Loading error={error} />;
  const save = async () => {
    try {
      if (form.task_id) await send("PATCH", "/api/tasks", form);
      else await send("POST", "/api/tasks", form);
      toast("Task saved");
      setForm(null);
      bump();
    } catch (e: any) {
      toast(`Error: ${e.message}`);
    }
  };
  const setStatus = async (id: number, status: string) => {
    await send("PATCH", "/api/tasks", { task_id: id, status });
    bump();
  };
  const tasks = data.tasks.filter((t: any) => filter === "all" || (filter === "active" ? !["done", "cancelled"].includes(t.status) : t.status === filter));
  return (
    <div className="stack">
      <div className="spread"><h1>Execution</h1><button className="primary" onClick={() => setForm({ ...EMPTY })}>+ New task</button></div>
      {form && (
        <Card title={form.task_id ? `Edit task #${form.task_id}` : "New task"}>
          <form className="inline" onSubmit={(e) => { e.preventDefault(); save(); }}>
            <label style={{ gridColumn: "span 2" }}>Title<input required value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} /></label>
            <label>Owner<input value={form.owner ?? ""} onChange={(e) => setForm({ ...form, owner: e.target.value })} /></label>
            <label>Deadline<input type="date" value={form.deadline ?? ""} onChange={(e) => setForm({ ...form, deadline: e.target.value })} /></label>
            <label>Priority<select value={form.priority} onChange={(e) => setForm({ ...form, priority: e.target.value })}>{["high", "medium", "low"].map((p) => <option key={p}>{p}</option>)}</select></label>
            <label>Status<select value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value })}>{["open", "in_progress", "done", "cancelled"].map((p) => <option key={p}>{p}</option>)}</select></label>
            <label>Campaign ID<input value={form.campaign_id ?? ""} onChange={(e) => setForm({ ...form, campaign_id: e.target.value })} /></label>
            <label>Bet ID<input value={form.bet_id ?? ""} onChange={(e) => setForm({ ...form, bet_id: e.target.value })} /></label>
            <label style={{ gridColumn: "1 / -1" }}>Reason (signal)<textarea rows={2} value={form.reason ?? ""} onChange={(e) => setForm({ ...form, reason: e.target.value })} /></label>
            <div className="row"><button className="primary">Save</button><button type="button" onClick={() => setForm(null)}>Cancel</button></div>
          </form>
        </Card>
      )}
      <Card title={`Tasks (${tasks.length})`} right={<select value={filter} onChange={(e) => setFilter(e.target.value)}>{["active", "all", "open", "in_progress", "done", "cancelled"].map((f) => <option key={f}>{f}</option>)}</select>}>
        {tasks.length === 0 ? (
          <p className="muted">No tasks yet. Create one here, from an alert on the Command Center, from a bet card, or ask the copilot (it drafts, you confirm).</p>
        ) : (
          <div className="scroll">
            <table className="t">
              <thead><tr><th>#</th><th>Task</th><th>Owner</th><th>Deadline</th><th>Priority</th><th>Related</th><th>Reason / signal</th><th>Source</th><th>Status</th><th /></tr></thead>
              <tbody>
                {tasks.map((t: any) => (
                  <tr key={t.task_id}>
                    <td className="mono">{t.task_id}</td><td><b>{t.title}</b></td><td>{t.owner ?? "—"}</td><td>{t.deadline ?? "—"}</td>
                    <td><span className={`badge b-${t.priority === "high" ? "high" : t.priority === "low" ? "info" : "medium"}`}>{t.priority}</span></td>
                    <td className="small">{[t.campaign_id, t.bet_id].filter(Boolean).join(" · ") || "—"}</td>
                    <td className="small">{t.reason}<div className="mono muted">{t.source_signal}</div></td>
                    <td className="small">{t.source}</td>
                    <td><select value={t.status} onChange={(e) => setStatus(t.task_id, e.target.value)}>{["open", "in_progress", "done", "cancelled"].map((s) => <option key={s}>{s}</option>)}</select></td>
                    <td><button onClick={() => setForm(Object.fromEntries(Object.entries(t).map(([k, v]) => [k, v ?? ""])))}>Edit</button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
      <Card title="Decision log (every change is recorded)">
        <div className="scroll" style={{ maxHeight: 360, overflowY: "auto" }}>
          <table className="t">
            <thead><tr><th>When</th><th>Actor</th><th>Entity</th><th>Action</th><th>Detail</th></tr></thead>
            <tbody>
              {data.log.map((l: any) => (
                <tr key={l.id}><td className="small mono">{String(l.created_at).replace("T", " ")}</td><td className="small">{l.actor}</td><td className="small">{l.entity} {l.entity_id ?? ""}</td><td className="small">{l.action}</td><td className="small mono" style={{ maxWidth: 520, overflow: "hidden", textOverflow: "ellipsis" }}>{l.detail}</td></tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
}
