"use client";
import { useState } from "react";
import { send, useApi, useApp } from "@/components/app-context";
import { Card, inr, Loading, num, Tag, PageHead } from "@/components/ui";

function Editor() {
  const { bump, toast, asOf } = useApp();
  const [camp, setCamp] = useState("C02");
  const [rows, setRows] = useState<any[]>([]);
  const [regQ, setRegQ] = useState("R0001");
  const [reg, setReg] = useState<any>(null);
  const [spend, setSpend] = useState({ campaign_id: "C02", activity_date: "2025-04-01", marketing_spend_inr: "20000" });
  const [tgt, setTgt] = useState({ unique_external_visitors_goal: "2500", registration_goal: "", effective_at: "" });
  const [st, setSt] = useState({ registration_id: "R0001", status: "cancelled", effective_at: "" });
  const [bulk, setBulk] = useState({ campaign_id: "C05", status: "cancelled", count: "50", effective_at: "" });
  const go = async (body: any, msg: string) => {
    try {
      await send("POST", "/api/admin", body);
      toast(msg);
      bump();
    } catch (e: any) {
      toast(`Error: ${e.message}`);
    }
  };
  const eff = (v: string) => v || (asOf ? `${asOf}T12:00:00` : "2025-04-20T12:00:00");
  return (
    <Card tour="dt-editor" title="Data editor (live-data test)" right={<button onClick={() => { if (confirm("Restore the original source data and seed decisions? Tasks and edits will be removed.")) go({ action: "reset", confirm: "RESET" }, "Database reset to source data"); }}>Reset to source data</button>}>
      <p className="hint" style={{ marginBottom: 10 }}>Edits write to the source tables using the data's own versioning (new status versions, new target versions). Every page and the copilot recompute from these tables. All edits land in the decision log.</p>
      <div className="grid g2">
        <div className="card">
          <h3>1 · Change campaign spend</h3>
          <div className="row" style={{ margin: "6px 0" }}>
            <select value={camp} onChange={(e) => setCamp(e.target.value)}>{["C01", "C02", "C03", "C04", "C05", "C06", "C07"].map((c) => <option key={c}>{c}</option>)}</select>
            <button onClick={async () => setRows((await send("GET", `/api/admin?campaign=${camp}`)).rows)}>Load spend rows</button>
          </div>
          {rows.length > 0 && (
            <div className="tbl-wrap"><table className="t">
              <thead><tr><th>activity_id</th><th>date</th><th className="n">spend</th><th /></tr></thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.activity_id}>
                    <td className="mono">{r.activity_id}</td><td>{r.activity_date}</td>
                    <td className="n"><input type="number" defaultValue={r.marketing_spend_inr} style={{ width: 100 }} id={`sp-${r.activity_id}`} /></td>
                    <td><button onClick={() => go({ action: "update_spend", activity_id: r.activity_id, marketing_spend_inr: Number((document.getElementById(`sp-${r.activity_id}`) as HTMLInputElement).value) }, "Spend updated")}>Save</button></td>
                  </tr>
                ))}
              </tbody>
            </table></div>
          )}
          <form className="inline" style={{ marginTop: 8 }} onSubmit={(e) => { e.preventDefault(); go({ action: "add_spend", ...spend }, "Spend row added"); }}>
            <label>Campaign<input value={spend.campaign_id} onChange={(e) => setSpend({ ...spend, campaign_id: e.target.value })} /></label>
            <label>Date<input type="date" value={spend.activity_date} onChange={(e) => setSpend({ ...spend, activity_date: e.target.value })} /></label>
            <label>Spend (₹)<input type="number" value={spend.marketing_spend_inr} onChange={(e) => setSpend({ ...spend, marketing_spend_inr: e.target.value })} /></label>
            <button>Add spend row</button>
          </form>
        </div>
        <div className="card">
          <h3>2 · New target version</h3>
          <form className="inline" style={{ marginTop: 6 }} onSubmit={(e) => { e.preventDefault(); go({ action: "set_target", ...tgt, effective_at: eff(tgt.effective_at) }, "New target version saved"); }}>
            <label>Visitor goal<input type="number" value={tgt.unique_external_visitors_goal} onChange={(e) => setTgt({ ...tgt, unique_external_visitors_goal: e.target.value })} /></label>
            <label>Registration goal<input type="number" placeholder="unchanged" value={tgt.registration_goal} onChange={(e) => setTgt({ ...tgt, registration_goal: e.target.value })} /></label>
            <label>Effective at<input placeholder="as-of date" value={tgt.effective_at} onChange={(e) => setTgt({ ...tgt, effective_at: e.target.value })} /></label>
            <button>Save target version</button>
          </form>
          <h3 style={{ marginTop: 14 }}>3 · Registration status (new history version)</h3>
          <div className="row" style={{ margin: "6px 0" }}>
            <input value={regQ} onChange={(e) => setRegQ(e.target.value)} placeholder="R0001 / E0001 / name" />
            <button onClick={async () => setReg(await send("GET", `/api/admin?registration=${encodeURIComponent(regQ)}`))}>Look up</button>
          </div>
          {reg?.registrations?.map((r: any) => (
            <div key={r.registration_id} className="small"><b>{r.registration_id}</b> {r.person_name} ({r.person_id}, {r.campaign_id}): {reg.history.filter((h: any) => h.registration_id === r.registration_id).map((h: any) => `${h.status}@${String(h.effective_at).slice(0, 10)}`).join(" → ")}</div>
          ))}
          <form className="inline" style={{ marginTop: 8 }} onSubmit={(e) => { e.preventDefault(); go({ action: "add_status", ...st, effective_at: eff(st.effective_at) }, "Status version added"); }}>
            <label>Registration<input value={st.registration_id} onChange={(e) => setSt({ ...st, registration_id: e.target.value })} /></label>
            <label>Status<select value={st.status} onChange={(e) => setSt({ ...st, status: e.target.value })}>{["interested", "confirmed", "cancelled", "waitlisted"].map((s) => <option key={s}>{s}</option>)}</select></label>
            <label>Effective at<input placeholder="as-of date" value={st.effective_at} onChange={(e) => setSt({ ...st, effective_at: e.target.value })} /></label>
            <button>Add version</button>
          </form>
          <form className="inline" style={{ marginTop: 8 }} onSubmit={(e) => { e.preventDefault(); go({ action: "bulk_status", ...bulk, count: Number(bulk.count), effective_at: eff(bulk.effective_at) }, "Bulk status versions added"); }}>
            <label>Campaign<input value={bulk.campaign_id} onChange={(e) => setBulk({ ...bulk, campaign_id: e.target.value })} /></label>
            <label>Status<select value={bulk.status} onChange={(e) => setBulk({ ...bulk, status: e.target.value })}>{["interested", "confirmed", "cancelled", "waitlisted"].map((s) => <option key={s}>{s}</option>)}</select></label>
            <label>Count<input type="number" value={bulk.count} onChange={(e) => setBulk({ ...bulk, count: e.target.value })} /></label>
            <button>Bulk change</button>
          </form>
        </div>
      </div>
    </Card>
  );
}

export default function DataPage() {
  const { data, error } = useApi<any>("/api/data");
  const { bump, toast } = useApp();
  if (!data) return <Loading error={error} />;
  const q = data.quality;
  const upd = async (action: string, key: string, value: string) => {
    try {
      await send("POST", "/api/admin", { action, key, value: Number(value) });
      toast(`${key} = ${value}: everything recomputed`);
      bump();
    } catch (e: any) {
      toast(`Error: ${e.message}`);
    }
  };
  return (
    <div className="stack">
      <PageHead title="Data & Governance" desc="Edit source rows and assumptions, check data quality, and read the metric dictionary. Every edit is logged and every page recomputes from the changed tables." />
      <Editor />
      <div className="grid g2">
        <Card tour="dt-assumptions" title={<>Assumptions (editable) <Tag t="ASSUMED" /></>}>
          <div className="tbl-wrap"><table className="t">
            <thead><tr><th>Assumption</th><th className="n">Value</th><th>Tag · source</th></tr></thead>
            <tbody>
              {data.assumptions.map((a: any) => (
                <tr key={a.key}>
                  <td className="small"><b>{a.label}</b><div className="mono muted">{a.key}</div>{a.sensitivity && <div className="muted">{a.sensitivity}</div>}</td>
                  <td className="n"><input type="number" step="any" defaultValue={a.value} style={{ width: 90 }} onBlur={(e) => Number(e.target.value) !== Number(a.value) && upd("update_assumption", a.key, e.target.value)} /></td>
                  <td className="small"><Tag t={a.tag} /> {a.source}</td>
                </tr>
              ))}
            </tbody>
          </table></div>
        </Card>
        <div className="stack">
          <Card title="Plan targets (next edition)">
            <div className="tbl-wrap"><table className="t">
              <tbody>
                {data.planTargets.map((t: any) => (
                  <tr key={t.key}><td className="small"><b>{t.label}</b><div className="muted">{t.source}</div></td><td className="n"><input type="number" defaultValue={t.value} style={{ width: 100 }} onBlur={(e) => Number(e.target.value) !== Number(t.value) && upd("update_plan_target", t.key, e.target.value)} /></td><td><Tag t={t.tag} /></td></tr>
                ))}
              </tbody>
            </table></div>
          </Card>
          <Card title="Dataset target versions (att_targets)">
            <div className="tbl-wrap"><table className="t">
              <thead><tr><th>Effective</th><th>Version</th><th className="n">Identified</th><th className="n">Registrations</th><th className="n">Visitors</th><th className="n">Budget</th></tr></thead>
              <tbody>{data.targets2025.map((t: any, i: number) => <tr key={i}><td className="small">{String(t.effective_at).replace("T", " ")}</td><td className="small">{t.target_version}</td><td className="n">{num(t.identified_external_people_goal)}</td><td className="n">{num(t.registration_goal)}</td><td className="n">{num(t.unique_external_visitors_goal)}</td><td className="n">{inr(t.marketing_budget_inr)}</td></tr>)}</tbody>
            </table></div>
          </Card>
          <Card title="What the data cannot answer">
            <ul className="small" style={{ margin: 0, paddingLeft: 18 }}>{data.unavailable.map((u: any) => <li key={u.topic}><b>{u.topic.replace(/_/g, " ")}:</b> {u.explanation}{u.proxy ? ` Proxy: ${u.proxy}.` : ""}</li>)}</ul>
          </Card>
        </div>
      </div>

      <Card tour="dt-quality" title="Source tables: row counts, duplicate IDs, missing values, date coverage" right={<span className="small muted">DB: {data.dbKind} · last change {String(q.latestRefresh ?? "").replace("T", " ")}</span>}>
        <div className="scroll">
          <div className="tbl-wrap"><table className="t">
            <thead><tr><th>Table</th><th>Stable ID</th><th className="n">Rows</th><th className="n">Unique IDs</th><th className="n">Duplicate rows</th><th>Date coverage</th><th>Missing values</th></tr></thead>
            <tbody>
              {q.tables.map((t: any) => (
                <tr key={t.table} className={t.duplicateRows > 0 ? "hl" : ""}>
                  <td className="mono">{t.table}</td><td className="mono">{t.idColumn}</td><td className="n">{num(t.rows)}</td><td className="n">{num(t.uniqueIds)}</td><td className="n"><b>{num(t.duplicateRows)}</b></td>
                  <td className="small">{t.dateFrom ? `${String(t.dateFrom).slice(0, 10)} → ${String(t.dateTo).slice(0, 10)}` : "—"}</td>
                  <td className="small">{t.missing.length ? t.missing.map((m: any) => `${m.column}: ${m.missing}`).join(", ") : "none"}</td>
                </tr>
              ))}
            </tbody>
          </table></div>
        </div>
        <p className="hint" style={{ marginTop: 8 }}>Duplicate rows are import retries of the same stable ID; the engine keeps one row per ID. Missing values are expected where a field does not apply (e.g. walk-ins have no campaign).</p>
      </Card>

      <div className="grid g2">
        <Card title="Entity definitions">
          <div className="tbl-wrap"><table className="t">
            <tbody>{q.entityDefinitions.map((e: any) => <tr key={e.entity}><td><b>{e.entity}</b><div className="mono muted">{e.grain}</div></td><td className="small">{e.rule}{e.counts ? <div className="mono muted">{JSON.stringify(e.counts)}</div> : null}</td></tr>)}</tbody>
          </table></div>
        </Card>
        <Card title="Known limitations and governance warnings">
          <ul className="small" style={{ margin: 0, paddingLeft: 18 }}>{q.warnings.map((w: any) => <li key={w.topic} style={{ marginBottom: 6 }}><b>{w.topic}:</b> {w.text}</li>)}</ul>
        </Card>
      </div>

      <Card title="Data dictionary">
        <div className="scroll">
          <div className="tbl-wrap"><table className="t">
            <thead><tr><th>Metric</th><th>Definition</th><th>Formula</th><th>Source</th><th>Grain</th><th>Caveat</th></tr></thead>
            <tbody>{data.dictionary.map((d: any) => <tr key={d.key}><td><b>{d.metric}</b> <Tag t={d.tag} /></td><td className="small">{d.definition}</td><td className="small mono">{d.formula}</td><td className="small">{d.source}</td><td className="small">{d.grain}</td><td className="small">{d.caveat}</td></tr>)}</tbody>
          </table></div>
        </div>
      </Card>
    </div>
  );
}
