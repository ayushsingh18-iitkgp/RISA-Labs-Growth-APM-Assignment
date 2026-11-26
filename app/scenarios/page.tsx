"use client";
import { useEffect, useState } from "react";
import { send, useApi, useApp } from "@/components/app-context";
import { Card, inr, Loading, Modelled, num, pct, signed, Tag } from "@/components/ui";

export default function Scenarios() {
  const { data: camp, error } = useApi<any>("/api/campaigns");
  const { asOf } = useApp();
  const [kind, setKind] = useState<"base" | "stretch">("base");
  const [budgets, setBudgets] = useState<Record<string, string>>({});
  const [total, setTotal] = useState("");
  const [conv, setConv] = useState("0");
  const [show, setShow] = useState("0");
  const [lift, setLift] = useState("");
  const [m, setM] = useState("");
  const [target, setTarget] = useState("");
  const [aud, setAud] = useState("");
  const [res, setRes] = useState<any>(null);
  const [amount, setAmount] = useState("50000");
  const [incl, setIncl] = useState(false);
  const [alloc, setAlloc] = useState<any>(null);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    if (camp && !Object.keys(budgets).length) setBudgets(Object.fromEntries(camp.plan.map((p: any) => [p.campaign_id, String(Number(p.budget_inr))])));
  }, [camp, budgets]);

  const run = async () => {
    setErr(null);
    try {
      const plan = Object.fromEntries((camp?.plan ?? []).map((p: any) => [p.campaign_id, Number(p.budget_inr)]));
      const changed = Object.fromEntries(Object.entries(budgets).filter(([k, v]) => Number(v) !== plan[k]).map(([k, v]) => [k, Number(v)]));
      const r = await send("POST", "/api/scenario", {
        kind,
        budgets: Object.keys(changed).length ? changed : undefined,
        totalBudget: total ? Number(total) : null,
        conversionChangePct: Number(conv) || 0,
        showUpChangePts: Number(show) || 0,
        showLiftPts: lift === "" ? null : Number(lift),
        m: m === "" ? null : Number(m),
        target: target === "" ? null : Number(target),
        audienceSize: aud === "" ? null : Number(aud),
      }, asOf);
      setRes(r);
    } catch (e: any) {
      setErr(e.message);
    }
  };
  const runAlloc = async () => {
    setErr(null);
    try {
      setAlloc(await send("POST", "/api/allocate", { amount: Number(amount), includeStopCampaigns: incl, kind }, asOf));
    } catch (e: any) {
      setErr(e.message);
    }
  };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { if (camp) run(); }, [camp, kind]);
  if (!camp) return <Loading error={error} />;
  const e = res?.expected;
  return (
    <div className="stack">
      <h1>Scenarios &amp; allocation</h1>
      {err && <div className="banner warn">{err}</div>}
      <div className="grid g2">
        <Card title="What-if simulator" right={<div className="row"><button className={kind === "base" ? "primary" : ""} onClick={() => setKind("base")}>Base assumptions</button><button className={kind === "stretch" ? "primary" : ""} onClick={() => setKind("stretch")}>Stretch</button></div>}>
          <form className="stack" onSubmit={(ev) => { ev.preventDefault(); run(); }}>
            <div className="grid g3">
              <label>Total budget (₹, scales plan)<input type="number" value={total} placeholder="plan total" onChange={(x) => setTotal(x.target.value)} /></label>
              <label>Registration conversion change (%)<input type="number" value={conv} onChange={(x) => setConv(x.target.value)} /></label>
              <label>Show-up change (pts, every channel)<input type="number" value={show} onChange={(x) => setShow(x.target.value)} /></label>
              <label>Show-up lift from reconfirm (pts)<input type="number" value={lift} placeholder="assumption" onChange={(x) => setLift(x.target.value)} /></label>
              <label>Diminishing returns m (×)<input type="number" step="0.1" value={m} placeholder="assumption" onChange={(x) => setM(x.target.value)} /></label>
              <label>Target visitors<input type="number" value={target} placeholder="plan target" onChange={(x) => setTarget(x.target.value)} /></label>
              <label>Reachable audience (identified people cap)<input type="number" value={aud} placeholder="none" onChange={(x) => setAud(x.target.value)} /></label>
            </div>
            <table className="t">
              <thead><tr><th>Campaign budget (next edition)</th><th className="n">Plan</th><th className="n">Scenario (₹)</th></tr></thead>
              <tbody>
                {camp.plan.map((p: any) => (
                  <tr key={p.campaign_id}>
                    <td>{p.name} <span className="small muted">{p.bet_id}{p.status === "stopped" ? " · stopped" : ""}</span></td>
                    <td className="n">{inr(Number(p.budget_inr))}</td>
                    <td className="n"><input type="number" style={{ width: 110, textAlign: "right" }} value={budgets[p.campaign_id] ?? ""} onChange={(x) => setBudgets({ ...budgets, [p.campaign_id]: x.target.value })} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div className="row"><button className="primary">Run scenario</button><button type="button" onClick={() => { setBudgets(Object.fromEntries(camp.plan.map((p: any) => [p.campaign_id, String(Number(p.budget_inr))]))); setTotal(""); setConv("0"); setShow("0"); setLift(""); setM(""); setTarget(""); setAud(""); }}>Reset to plan</button></div>
          </form>
        </Card>

        <Card title="Scenario result" className="modelled">
          <Modelled>outputs are estimates from observed channel economics + assumptions</Modelled>
          {e && (
            <div className="stack" style={{ marginTop: 10 }}>
              <div className="grid g3">
                <div className="stat"><span className="l">Expected visitors</span><span className="v">{num(e.visitors)}</span><span className="l">plan {num(res.planReference.visitors)} ({signed(e.incrementalVsPlan, 0)})</span></div>
                <div className="stat"><span className="l">Target gap</span><span className="v">{num(e.targetGap)}</span><span className="l">target {num(e.target)}</span></div>
                <div className="stat"><span className="l">Cost per visitor</span><span className="v">{inr(e.costPerVisitor)}</span><span className="l">incremental vs 2025: {signed(e.incrementalVsBaseline2025)}</span></div>
                <div className="stat"><span className="l">Expected registrations</span><span className="v sm">{num(e.registrations)}</span></div>
                <div className="stat"><span className="l">Expected confirmed</span><span className="v sm">{num(e.confirmed)}</span></div>
                <div className="stat"><span className="l">Budget remaining</span><span className="v sm">{inr(e.budgetRemaining)}</span><span className="l">allocated {inr(e.budgetAllocated)} of {inr(e.budgetTotal)}</span></div>
              </div>
              {res.warnings.map((w: string, i: number) => <div key={i} className="banner warn">{w}</div>)}
              <table className="t">
                <thead><tr><th>Campaign</th><th className="n">2025 spend</th><th className="n">Scenario spend</th><th className="n">Registrants</th><th className="n">Visitors</th><th className="n">2025 visitors</th></tr></thead>
                <tbody>
                  {res.result.rows.map((r: any) => (
                    <tr key={r.id}><td>{r.name}{r.capped ? <span className="badge b-mid" style={{ marginLeft: 6 }}>capped</span> : null}</td><td className="n">{inr(r.histSpend)}</td><td className="n">{inr(r.newSpend)}</td><td className="n">{num(r.registrations)}</td><td className="n">{num(r.visitors)}</td><td className="n">{num(r.histVisitors)}</td></tr>
                  ))}
                  <tr><td>Behavioural levers (show-up lift, lead recovery, waitlist) after overlap haircut</td><td colSpan={3} /><td className="n">{num(res.result.levers.showLift + res.result.levers.leadRecovery + res.result.levers.waitlist)}</td><td /></tr>
                  <tr><td>Walk-ins (observed level carried forward)</td><td colSpan={3} /><td className="n">{num(res.result.walkins)}</td><td /></tr>
                </tbody>
              </table>
              <div className="small muted">Assumptions used: m {res.assumptionsUsed.m}× · cut productivity {res.assumptionsUsed.cutMult}× · cap {res.assumptionsUsed.capMult}× · show-up lift {pct(res.assumptionsUsed.showLift)} · overlap {pct(res.assumptionsUsed.overlap)} <Tag t="ASSUMED" /></div>
            </div>
          )}
        </Card>
      </div>

      <Card title={<>Where should the next ₹X go? <Tag t="MODELLED" /></>}>
        <form className="row" onSubmit={(ev) => { ev.preventDefault(); runAlloc(); }}>
          <label>Incremental budget (₹)<input type="number" value={amount} onChange={(x) => setAmount(x.target.value)} /></label>
          <label style={{ flexDirection: "row", alignItems: "center", gap: 6 }}><input type="checkbox" checked={incl} onChange={(x) => setIncl(x.target.checked)} /> allow campaigns the diagnosis marks STOP</label>
          <button className="primary">Recommend allocation</button>
        </form>
        {alloc && (
          <div className="stack" style={{ marginTop: 10 }}>
            <Modelled />
            <table className="t">
              <thead><tr><th>Campaign</th><th className="n">Amount</th><th className="n">Expected visitors</th><th className="n">Marginal ₹/visitor</th><th className="n">Observed ₹/registrant</th><th className="n">Observed show-up</th><th className="n">Bet confidence</th><th>Reason</th></tr></thead>
              <tbody>
                {alloc.lines.map((l: any) => (
                  <tr key={l.campaignId}><td><b>{l.name}</b></td><td className="n">{inr(l.amount)}</td><td className="n">{num(l.expectedVisitors)}</td><td className="n">{inr(l.marginalCostPerVisitor)}</td><td className="n">{inr(l.observedCostPerRegistrant)}</td><td className="n">{pct(l.observedShowUp)}</td><td className="n">{l.confidence}</td><td className="small">{l.reason}</td></tr>
                ))}
              </tbody>
            </table>
            <div className="grid g4">
              <div className="stat"><span className="l">Expected incremental visitors</span><span className="v">{num(alloc.expectedIncrementalVisitors)}</span></div>
              <div className="stat"><span className="l">Cost per incremental visitor</span><span className="v">{inr(alloc.costPerIncrementalVisitor)}</span></div>
              <div className="stat"><span className="l">Confidence</span><span className="v">{alloc.confidence ?? "n/a"}</span></div>
              <div className="stat"><span className="l">Unplaced</span><span className="v">{inr(alloc.unplaced)}</span></div>
            </div>
            {alloc.notes.map((n: string, i: number) => <div key={i} className="banner warn">{n}</div>)}
            {alloc.alternative && <div className="banner info">If you also restored {alloc.excludedCampaigns.join(" and ")}: the full amount would buy about {num(alloc.alternative.expectedIncrementalVisitors)} visitors at {inr(alloc.alternative.costPerIncrementalVisitor)} each.</div>}
            <div className="small muted">{alloc.method}</div>
            <div className="small"><b>Caveat:</b> {alloc.caveat}</div>
          </div>
        )}
      </Card>
    </div>
  );
}
