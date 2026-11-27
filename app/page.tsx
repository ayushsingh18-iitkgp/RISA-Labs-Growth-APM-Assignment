"use client";
import Link from "next/link";
import { Bar, BarChart, CartesianGrid, Cell, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { AlertTriangle, ArrowRight, Banknote, Coins, Flag, Gauge, Handshake, Target, TrendingUp, Trophy, Users, Wallet } from "lucide-react";
import { filterQuery, send, useApi, useApp } from "@/components/app-context";
import { FilterBar } from "@/components/filters";
import { axisProps, Banner, barTooltipStyle, CAMPAIGN_HEX, Card, CHANNEL_CAMPAIGN, CHART, Delta, inr, inrShort, KpiCard, Legend, Loading, num, PageHead, pct, Sev, signed, Status, Tag, tooltipStyle } from "@/components/ui";

const chLabel = (c: string) => c.replace(/_/g, " ").replace(/^\w/, (m) => m.toUpperCase());

export default function ExecutiveOverview() {
  const { filters, bump, toast } = useApp();
  const fq = filterQuery(filters);
  const { data, error } = useApi<any>(`/api/analytics${fq}`);
  const { data: ov } = useApi<any>("/api/overview");
  const { data: sp } = useApi<any>("/api/sponsors");
  const { data: perf } = useApi<any>("/api/performance");
  if (!data) return <Loading error={error} />;
  const k = data.kpis, c = k.cards, all = k.selectionIsAll;
  const observable = k.now.visitors > 0 || data.asOf >= data.event.startsAt;
  const pctTone = (v: number | null) => (v === null ? undefined : v >= 1 ? "go" : v >= 0.9 ? "mid" : "stop");
  const spentShare = c.budget.value ? c.spent.value / c.budget.value : null;
  const expected = new Map<string, number>((data.pacing.points ?? []).map((p: any) => [p.label, p.expected]));
  const trend = data.trends.weekly.map((w: any) => ({ label: w.label, registered: w.registered, confirmed: w.confirmed, expected: all ? expected.get(w.label) ?? null : null }));
  const regGoal = ov?.target?.dataset2025Targets?.registrationGoal ?? null;
  const channels = data.breakdown.channels.map((x: any) => ({ ...x, name: chLabel(x.channel), color: x.channel === "walk_in" ? CHART.muted : CAMPAIGN_HEX[CHANNEL_CAMPAIGN[x.channel]] ?? CHART.primary }));
  const taskFromAlert = async (a: any) => {
    await send("POST", "/api/tasks", { title: a.action.split(";")[0].slice(0, 120), owner: null, priority: a.severity === "critical" || a.severity === "high" ? "high" : "medium", campaign_id: a.campaignId ?? null, bet_id: a.betId ?? null, reason: `${a.metric}: ${a.current} (threshold ${a.threshold}). ${a.diagnosis}`, source: "alert", source_signal: `alert:${a.id}` });
    toast("Task created from alert");
    bump();
  };
  const bn = ov?.bottleneck?.bottleneck;
  const mom = data.trends.momentum;
  const top = perf?.rows?.[0];
  const stopRows = perf?.rows?.filter((r: any) => r.decision === "STOP") ?? [];
  const follow = sp ? sp.companies.filter((x: any) => x.followUp).length : null;
  const activeAlerts = (ov?.alerts ?? []).filter((a: any) => a.severity !== "info");

  return (
    <div className="stack">
      <PageHead title="Executive Overview" desc="Where the festival stands against its growth target, what is driving it, and what needs a decision. Every figure is recomputed from the source tables for the reporting date." />
      <FilterBar options={data.filters} label={`${data.selection.label}. Targets and budget are festival-wide; achievement, spend and efficiency follow the filters.${all ? "" : " Walk-ins (no registration) are only counted when all campaigns are selected."}`} minDate={data.dataRange.start.slice(0, 10)} maxDate={data.asOf.slice(0, 10)} />

      <div className="section-title">Growth target</div>
      <div className="grid g4" data-tour="kpi-target">
        <KpiCard icon={Target} label="Overall growth target" tag="OBSERVED" value={num(c.target.value)} sub={`Unique verified external visitors · ${k.targetVersion ?? "no target"}`} />
        <KpiCard icon={Users} label={all ? "Current achievement" : "Achievement (selection)"} tag="CALCULATED" value={observable ? num(c.achievement.value) : "Not yet"} sub={observable ? `vs 7 days earlier` : "Visitors are observable once the event starts"} delta={observable ? <Delta now={c.achievement.value} prev={c.achievement.prev} /> : undefined} spark={k.cards.achievement.spark} />
        <KpiCard icon={Gauge} label={all ? "Achievement %" : "Share of festival target"} tag="CALCULATED" value={pct(c.pct.value)} progress={c.pct.value} tone={pctTone(c.pct.value)} sub={observable ? "of the visitor target" : "pre-event: projection on the right"} delta={<Delta now={c.pct.value} prev={c.pct.prev} fmt={(v) => `${v >= 0 ? "+" : "−"}${Math.abs(v * 100).toFixed(1)} pts`} />} />
        <KpiCard icon={Flag} label="Remaining gap" tag="CALCULATED" value={num(c.gap.value)} sub="visitors still needed" delta={<Delta now={c.gap.value} prev={c.gap.prev} goodWhen="down" />} />
      </div>
      <div className="section-title">Money and efficiency</div>
      <div className="grid g4" data-tour="kpi-money">
        <KpiCard icon={Wallet} label="Total marketing budget" tag="OBSERVED" value={inr(c.budget.value)} sub={`Target version ${k.targetVersion ?? "n/a"}`} />
        <KpiCard icon={Coins} label={all ? "Budget spent" : "Spent (selection)"} tag="CALCULATED" value={inr(c.spent.value)} progress={spentShare} tone={spentShare !== null && spentShare > 1 ? "stop" : "blue"} sub={`${pct(spentShare)} of budget · net of credits`} delta={<Delta now={c.spent.value} prev={c.spent.prev} goodWhen="down" fmt={(v) => `${v >= 0 ? "+" : "−"}${inrShort(Math.abs(v))}`} />} spark={c.spent.spark} sparkColor={CHART.secondary} />
        <KpiCard icon={TrendingUp} label="Projected final result" tag={observable && data.asOf >= data.event.endsAt ? "CALCULATED" : "MODELLED"} value={num(c.projected.value)} sub={<span title={c.projected.method}>{data.asOf >= data.event.endsAt ? "Event complete: final = actual" : "Confirmed × show-up benchmark"} · next edition {num(c.projected.nextBase)} base / {num(c.projected.nextStretch)} stretch</span>} />
        <KpiCard icon={Banknote} label="Cost per verified visitor" tag="CALCULATED" value={inr(c.efficiency.value)} sub={`Target ${inr(c.efficiency.target)} (budget ÷ goal) · ₹/registrant ${inr(c.efficiency.registrantCost)}`} delta={<Delta now={c.efficiency.value} prev={c.efficiency.prev} goodWhen="down" fmt={(v) => `${v >= 0 ? "+" : "−"}₹${Math.abs(v).toFixed(0)}`} />} spark={c.efficiency.spark} sparkColor={CHART.secondary} />
      </div>

      <div className="grid g21">
        <Card tour="ov-pace" title={<>Registrations vs expected pace <Tag t="CALCULATED" /></>} sub="Cumulative people at each weekly checkpoint, using only data available on that date">
          <Legend items={[{ label: "Registered", color: CHART.primary }, { label: "Confirmed", color: CHART.secondary }, ...(all ? [{ label: "Expected (goal × 2025 curve)", color: CHART.muted, dash: true }] : [])]} />
          <div style={{ height: 250, marginTop: 8 }}>
            <ResponsiveContainer>
              <LineChart data={trend} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
                <CartesianGrid stroke={CHART.grid} vertical={false} />
                <XAxis dataKey="label" {...axisProps} />
                <YAxis {...axisProps} width={46} />
                <Tooltip {...tooltipStyle} formatter={(v: any) => num(Number(v))} />
                {all && regGoal && <ReferenceLine y={regGoal} stroke={CHART.muted} strokeDasharray="2 4" label={{ value: `Registration goal ${num(regGoal)}`, fontSize: 11, fill: CHART.axis, position: "insideTopLeft" }} />}
                <Line dataKey="registered" name="Registered" stroke={CHART.primary} strokeWidth={2} dot={false} activeDot={{ r: 4 }} />
                <Line dataKey="confirmed" name="Confirmed" stroke={CHART.secondary} strokeWidth={2} dot={false} activeDot={{ r: 4 }} />
                {all && <Line dataKey="expected" name="Expected" stroke={CHART.muted} strokeWidth={2} strokeDasharray="5 4" dot={false} connectNulls />}
              </LineChart>
            </ResponsiveContainer>
          </div>
          <p className="hint">Momentum: {num(mom.last7)} registrations in the last 7 days vs {num(mom.prev7)} the week before {mom.change !== null ? `(${signed(mom.change * 100, 1)}%)` : ""}. {mom.note}</p>
        </Card>
        <Card tour="ov-channels" title={<>Contribution by channel <Tag t="CALCULATED" /></>} sub={observable ? "Unique verified visitors credited by registration source" : "Registrations by channel (visitors not observable yet)"}>
          <div style={{ height: 270 }}>
            <ResponsiveContainer>
              <BarChart data={channels} layout="vertical" margin={{ top: 0, right: 30, left: 0, bottom: 0 }} barCategoryGap={4}>
                <CartesianGrid stroke={CHART.grid} horizontal={false} />
                <XAxis type="number" {...axisProps} />
                <YAxis type="category" dataKey="name" {...axisProps} width={110} />
                <Tooltip {...barTooltipStyle} formatter={(v: any) => num(Number(v))} />
                <Bar dataKey={observable ? "visitors" : "registrations"} name={observable ? "Visitors" : "Registrations"} radius={[0, 4, 4, 0]} label={{ position: "right", fontSize: 11, fill: CHART.axis }}>
                  {channels.map((x: any) => <Cell key={x.channel} fill={x.color} />)}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
          <p className="hint">Attribution is association (registration source), not causal lift.</p>
        </Card>
      </div>

      <div className="grid g3">
        <Card tour="ov-insights" title="Key insights" sub="Generated from live calculations, not written by hand">
          <div>
            {bn && <div className="insight"><div className="ic stop"><AlertTriangle /></div><div><b>Biggest leak: {bn.label}</b><div className="small muted">{pct(bn.rate)} overall vs {pct(bn.benchmark)} for {bn.benchmarkCampaign}; about {num(bn.recoverable)} people recoverable.</div></div></div>}
            {top && <div className="insight"><div className="ic go"><Trophy /></div><div><b>Top priority: {top.name} ({top.score}/100)</b><div className="small muted">{top.unitLabel} {inr(top.unitCost)} vs blended {inr(perf.blendedUnitCost)}. Decision: {top.decision}.</div></div></div>}
            {stopRows.length > 0 && <div className="insight"><div className="ic mid"><Coins /></div><div><b>Stop adding money: {stopRows.map((r: any) => r.name).join(", ")}</b><div className="small muted">Unit cost above {perf.decisionRules.expensiveMult}× blended with weak downstream quality.</div></div></div>}
            {sp && <div className="insight"><div className="ic blue"><Handshake /></div><div><b>Sponsors: {num(sp.counts.won)} signed of {num(sp.target?.confirmedGoal)} goal</b><div className="small muted">{num(follow)} open conversations idle 14+ days. Open pipeline {inrShort(sp.values.openPipeline)} (proposed, not signed).</div></div></div>}
            {mom.change !== null && <div className="insight"><div className={`ic ${mom.change < 0 ? "mid" : "go"}`}><TrendingUp /></div><div><b>Registrations {mom.change < 0 ? "slowing" : "growing"} week on week</b><div className="small muted">{num(mom.last7)} vs {num(mom.prev7)} ({signed(mom.change * 100, 1)}%).</div></div></div>}
          </div>
        </Card>
        <Card title={<>Sponsor pipeline snapshot <Tag t="CALCULATED" /></>} sub="Interest, prospects, signed deals and cash kept separate" right={<Link href="/sponsors" className="small">Open <ArrowRight size={12} style={{ verticalAlign: -2 }} /></Link>}>
          {sp ? (
            <table className="t">
              <tbody>
                <tr><td>Interested companies</td><td className="n strong">{num(sp.counts.interested)}</td></tr>
                <tr><td>Qualified prospects</td><td className="n strong">{num(sp.counts.qualified)} <span className="muted xs">/ {num(sp.target?.qualifiedGoal)} goal</span></td></tr>
                <tr><td>Open opportunities</td><td className="n strong">{num(sp.counts.open)}</td></tr>
                <tr><td>Signed partnerships</td><td className="n strong">{num(sp.counts.won)} <span className="muted xs">/ {num(sp.target?.confirmedGoal)} goal</span></td></tr>
                <tr><td>Open pipeline (proposed) <Tag t="OBSERVED" /></td><td className="n">{inr(sp.values.openPipeline)}</td></tr>
                <tr><td>Signed value (reported) <Tag t="OBSERVED" /></td><td className="n">{inr(sp.values.confirmedReported)}</td></tr>
                <tr><td>Cash collected <Tag t="NOT_RECORDED" /></td><td className="n muted">not in dataset</td></tr>
              </tbody>
            </table>
          ) : <div className="skeleton" />}
        </Card>
        <Card tour="ov-decisions" title={<>Campaign decisions <Tag t="CALCULATED" /></>} sub="Rule-based SCALE / TEST / OPTIMIZE / STOP" right={<Link href="/campaigns" className="small">Open <ArrowRight size={12} style={{ verticalAlign: -2 }} /></Link>}>
          {perf ? (
            <table className="t">
              <tbody>
                {perf.rows.map((r: any) => (
                  <tr key={r.campaignId}><td><span className="sw" style={{ display: "inline-block", width: 8, height: 8, borderRadius: 2, background: CAMPAIGN_HEX[r.campaignId], marginRight: 6 }} />{r.name}</td><td className="n num">{r.score}</td><td><Status s={r.decision} /></td></tr>
                ))}
              </tbody>
            </table>
          ) : <div className="skeleton" />}
        </Card>
      </div>

      <Card tour="ov-alerts" title={`Alerts (${activeAlerts.length} active)`} sub="Each alert comes from a threshold in the assumptions table and can be turned into a task">
        {!ov ? <div className="skeleton" /> : activeAlerts.length === 0 ? <Banner kind="ok">No critical, high or medium alerts for this reporting date.</Banner> : (
          <div className="grid g2">
            {activeAlerts.map((a: any) => (
              <div key={a.id} className={`alert-item ${a.severity}`}>
                <div className="spread"><span className="row" style={{ gap: 6 }}><Sev s={a.severity} /><b>{a.metric}</b></span><span className="xs muted">{a.type}</span></div>
                <div className="small" style={{ marginTop: 4 }}>Current <b>{a.current}</b> · threshold {a.threshold}</div>
                <div className="small muted">{a.diagnosis}</div>
                <div className="spread small" style={{ marginTop: 6 }}><span>{a.action}</span><button className="sm" onClick={() => taskFromAlert(a)}>Create task</button></div>
              </div>
            ))}
          </div>
        )}
      </Card>
    </div>
  );
}
