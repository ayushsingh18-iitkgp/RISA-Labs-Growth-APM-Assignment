"use client";
import { useState } from "react";
import { Link2, Lock, Plus, StickyNote } from "lucide-react";
import { send, useApi, useApp } from "@/components/app-context";
import { Card, DataTable, date, KpiCard, Loading, PageHead, Progress } from "@/components/ui";

const EMPTY = { title: "", owner: "", deadline: "", priority: "medium", campaign_id: "", bet_id: "", reason: "", status: "open", progress: 0, depends_on: "", notes: "" };
const STATUSES = ["open", "in_progress", "done", "cancelled"];
const LABEL: Record<string, string> = { open: "To do", in_progress: "In progress", done: "Done", cancelled: "Cancelled" };
const deps = (t: any) => String(t.depends_on ?? "").split(",").map((x) => x.trim()).filter(Boolean).map(Number);

export default function Tasks() {
  const { data, error } = useApi<any>("/api/tasks");
  const { bump, toast } = useApp();
  const [form, setForm] = useState<any>(null);
  const [view, setView] = useState<"board" | "table">("board");
  const [owner, setOwner] = useState("");
  if (!data) return <Loading error={error} />;
  const byId = new Map<number, any>(data.tasks.map((t: any) => [t.task_id, t]));
  const blockedBy = (t: any) => deps(t).filter((id) => byId.has(id) && byId.get(id).status !== "done");
  const save = async () => {
    try {
      const body = { ...form, progress: form.status === "done" ? 100 : Number(form.progress || 0) };
      if (form.task_id) await send("PATCH", "/api/tasks", body);
      else await send("POST", "/api/tasks", body);
      toast("Task saved");
      setForm(null);
      bump();
    } catch (e: any) {
      toast(`Error: ${e.message}`);
    }
  };
  const patch = async (id: number, b: any) => {
    try {
      await send("PATCH", "/api/tasks", { task_id: id, ...b });
      bump();
    } catch (e: any) {
      toast(`Error: ${e.message}`);
    }
  };
  const commit = (t: any, v: number) => {
    if (v === Number(t.progress ?? 0)) return;
    patch(t.task_id, { progress: v, ...(v > 0 && t.status === "open" ? { status: "in_progress" } : {}), ...(v === 100 ? { status: "done" } : {}) });
  };
  const owners = [...new Set<string>(data.tasks.map((t: any) => t.owner).filter(Boolean))];
  const tasks = data.tasks.filter((t: any) => !owner || t.owner === owner);
  const active = data.tasks.filter((t: any) => !["done", "cancelled"].includes(t.status));
  const today = new Date().toISOString().slice(0, 10);
  const overdue = active.filter((t: any) => t.deadline && t.deadline < today).length;
  const avgProgress = active.length ? active.reduce((s: number, t: any) => s + Number(t.progress ?? 0), 0) / active.length : null;
  const TaskCard = ({ t }: { t: any }) => {
    const bl = blockedBy(t);
    return (
      <div className="tcard">
        <div className="spread" style={{ alignItems: "flex-start" }}>
          <span className="tt">#{t.task_id} {t.title}</span>
          <span className={`badge b-${t.priority === "high" ? "high" : t.priority === "low" ? "Low" : "medium"}`}>{t.priority}</span>
        </div>
        <div className="xs muted">{t.owner ?? "unassigned"} · due {t.deadline ? date(t.deadline) : "—"}{t.deadline && t.deadline < today && !["done", "cancelled"].includes(t.status) ? " · overdue" : ""}</div>
        {t.reason && <div className="xs" title={t.source_signal ?? ""}>{String(t.reason).slice(0, 140)}{String(t.reason).length > 140 ? "…" : ""}</div>}
        {bl.length > 0 && <div className="xs" style={{ color: "var(--amber)" }}><Lock size={11} style={{ verticalAlign: -1 }} /> Blocked by #{bl.join(", #")}</div>}
        {deps(t).length > 0 && bl.length === 0 && <div className="xs muted"><Link2 size={11} style={{ verticalAlign: -1 }} /> Depends on #{deps(t).join(", #")} (done)</div>}
        {t.notes && <div className="xs muted"><StickyNote size={11} style={{ verticalAlign: -1 }} /> {t.notes}</div>}
        <div className="row" style={{ gap: 6 }}>
          <input key={`${t.task_id}-${t.progress}`} type="range" min={0} max={100} step={10} defaultValue={Number(t.progress ?? 0)} onPointerUp={(e) => commit(t, Number(e.currentTarget.value))} onKeyUp={(e) => commit(t, Number(e.currentTarget.value))} style={{ flex: 1 }} aria-label={`Progress for task ${t.task_id}`} />
          <span className="xs num" style={{ width: 32, textAlign: "right" }}>{Number(t.progress ?? 0)}%</span>
        </div>
        <div className="row" style={{ gap: 4 }}>
          <select value={t.status} onChange={(e) => patch(t.task_id, { status: e.target.value, ...(e.target.value === "done" ? { progress: 100 } : {}) })} style={{ fontSize: 11.5, padding: "3px 6px" }} aria-label="Status">{STATUSES.map((s) => <option key={s} value={s}>{LABEL[s]}</option>)}</select>
          <button className="sm ghost" onClick={() => setForm({ ...EMPTY, ...Object.fromEntries(Object.entries(t).map(([k, v]) => [k, v ?? ""])) })}>Edit</button>
          <span className="xs muted" style={{ marginLeft: "auto" }}>{t.source}</span>
        </div>
      </div>
    );
  };
  return (
    <div className="stack">
      <PageHead title="Tasks & Execution" desc="Every task carries the signal that created it (alert, bet status, sponsor status or analyst proposal), an owner, a deadline, progress, dependencies and notes. All changes are written to the decision log." right={
        <div className="row">
          <select value={owner} onChange={(e) => setOwner(e.target.value)} aria-label="Owner"><option value="">All owners</option>{owners.map((o) => <option key={o}>{o}</option>)}</select>
          <div className="seg"><button className={view === "board" ? "on" : ""} onClick={() => setView("board")}>Board</button><button className={view === "table" ? "on" : ""} onClick={() => setView("table")}>Table</button></div>
          <button className="primary" onClick={() => setForm({ ...EMPTY })}><Plus size={15} />New task</button>
        </div>
      } />
      <div className="grid g4" data-tour="tk-kpis">
        <KpiCard label="Active tasks" value={active.length} sub={`${data.tasks.length} in total`} />
        <KpiCard label="Average progress (active)" value={avgProgress === null ? "—" : `${Math.round(avgProgress)}%`} progress={avgProgress === null ? 0 : avgProgress / 100} />
        <KpiCard label="Overdue" value={overdue} tone={overdue ? "stop" : "go"} sub="deadline before today, not done" />
        <KpiCard label="Blocked" value={active.filter((t: any) => blockedBy(t).length).length} sub="waiting on an unfinished dependency" />
      </div>
      {form && (
        <Card title={form.task_id ? `Edit task #${form.task_id}` : "New task"}>
          <form className="inline" onSubmit={(e) => { e.preventDefault(); save(); }}>
            <label style={{ gridColumn: "span 2" }}>Title<input required value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} /></label>
            <label>Owner<input value={form.owner ?? ""} onChange={(e) => setForm({ ...form, owner: e.target.value })} /></label>
            <label>Deadline<input type="date" value={form.deadline ?? ""} onChange={(e) => setForm({ ...form, deadline: e.target.value })} /></label>
            <label>Priority<select value={form.priority} onChange={(e) => setForm({ ...form, priority: e.target.value })}>{["high", "medium", "low"].map((p) => <option key={p}>{p}</option>)}</select></label>
            <label>Status<select value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value })}>{STATUSES.map((p) => <option key={p} value={p}>{LABEL[p]}</option>)}</select></label>
            <label>Progress: {form.progress || 0}%<input type="range" min={0} max={100} step={5} value={form.progress || 0} onChange={(e) => setForm({ ...form, progress: Number(e.target.value) })} /></label>
            <label>Depends on (task #s, comma-separated)<input value={form.depends_on ?? ""} placeholder="e.g. 3, 5" onChange={(e) => setForm({ ...form, depends_on: e.target.value.replace(/[^\d,\s]/g, "") })} /></label>
            <label>Campaign ID<input value={form.campaign_id ?? ""} onChange={(e) => setForm({ ...form, campaign_id: e.target.value })} /></label>
            <label>Bet ID<input value={form.bet_id ?? ""} onChange={(e) => setForm({ ...form, bet_id: e.target.value })} /></label>
            <label style={{ gridColumn: "1 / -1" }}>Reason (signal)<textarea rows={2} value={form.reason ?? ""} onChange={(e) => setForm({ ...form, reason: e.target.value })} /></label>
            <label style={{ gridColumn: "1 / -1" }}>Notes<textarea rows={2} value={form.notes ?? ""} onChange={(e) => setForm({ ...form, notes: e.target.value })} /></label>
            <div className="row"><button className="primary">Save</button><button type="button" onClick={() => setForm(null)}>Cancel</button></div>
          </form>
        </Card>
      )}
      {data.tasks.length === 0 ? (
        <Card tour="tk-board"><div className="empty">No tasks yet. Create one here, from an alert on the Executive Overview, from a bet or campaign on Campaign Performance, from a company on Sponsor Intelligence, or ask the RISA Growth Analyst (it drafts, you confirm).</div></Card>
      ) : view === "board" ? (
        <div className="kanban" data-tour="tk-board">
          {STATUSES.map((s) => {
            const col = tasks.filter((t: any) => t.status === s);
            return (
              <div key={s} className="kcol">
                <h3><span>{LABEL[s]}</span><span>{col.length}</span></h3>
                {col.map((t: any) => <TaskCard key={t.task_id} t={t} />)}
              </div>
            );
          })}
        </div>
      ) : (
        <Card tour="tk-board">
          <DataTable rows={tasks} rowKey={(t: any) => String(t.task_id)} initialSort="deadline" initialDir="asc" cols={[
            { key: "id", label: "#", num: true, sort: (t: any) => t.task_id, render: (t: any) => t.task_id },
            { key: "title", label: "Task", sort: (t: any) => t.title, render: (t: any) => <><div className="cell-title">{t.title}</div>{t.notes && <div className="cell-sub">{t.notes}</div>}</> },
            { key: "owner", label: "Owner", sort: (t: any) => t.owner, render: (t: any) => t.owner ?? "—" },
            { key: "deadline", label: "Deadline", sort: (t: any) => t.deadline, render: (t: any) => (t.deadline ? date(t.deadline) : "—") },
            { key: "priority", label: "Priority", sort: (t: any) => ["high", "medium", "low"].indexOf(t.priority), render: (t: any) => <span className={`badge b-${t.priority === "high" ? "high" : t.priority === "low" ? "Low" : "medium"}`}>{t.priority}</span> },
            { key: "progress", label: "Progress", sort: (t: any) => Number(t.progress ?? 0), render: (t: any) => <div style={{ minWidth: 90 }}><span className="xs">{Number(t.progress ?? 0)}%</span><Progress value={Number(t.progress ?? 0) / 100} tone={t.status === "done" ? "go" : "blue"} /></div> },
            { key: "deps", label: "Depends on", render: (t: any) => (deps(t).length ? <span className="small">{blockedBy(t).length ? <Lock size={11} /> : null} #{deps(t).join(", #")}</span> : "—") },
            { key: "reason", label: "Reason / signal", render: (t: any) => <span className="small">{t.reason}<div className="mono muted">{t.source_signal}</div></span> },
            { key: "status", label: "Status", sort: (t: any) => STATUSES.indexOf(t.status), render: (t: any) => <select value={t.status} onChange={(e) => patch(t.task_id, { status: e.target.value, ...(e.target.value === "done" ? { progress: 100 } : {}) })}>{STATUSES.map((s) => <option key={s} value={s}>{LABEL[s]}</option>)}</select> },
            { key: "e", label: "", render: (t: any) => <button className="sm" onClick={() => setForm({ ...EMPTY, ...Object.fromEntries(Object.entries(t).map(([k, v]) => [k, v ?? ""])) })}>Edit</button> },
          ]} />
        </Card>
      )}
      <Card tour="tk-log" title="Decision log" sub="Every create and update, with who made it">
        <DataTable rows={data.log} rowKey={(l: any) => String(l.id)} maxHeight={360} cols={[
          { key: "w", label: "When", render: (l: any) => <span className="mono">{String(l.created_at).replace("T", " ").slice(0, 19)}</span> },
          { key: "a", label: "Actor", render: (l: any) => <span className="small">{l.actor}</span> },
          { key: "e", label: "Entity", render: (l: any) => <span className="small">{l.entity} {l.entity_id ?? ""}</span> },
          { key: "x", label: "Action", render: (l: any) => <span className="small">{l.action}</span> },
          { key: "d", label: "Detail", render: (l: any) => <span className="mono muted" style={{ display: "block", maxWidth: 520, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }} title={l.detail}>{l.detail}</span> },
        ]} />
      </Card>
    </div>
  );
}
