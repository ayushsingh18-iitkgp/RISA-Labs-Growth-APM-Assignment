"use client";
import { CartesianGrid, Legend, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { send, useApi, useApp } from "@/components/app-context";
import { Card, inr, Loading, num, pct, Sev, signed, Stat, Tag } from "@/components/ui";

export default function CommandCenter() {
  const { data, error } = useApi<any>("/api/overview");
  const { bump, toast } = useApp();
  if (!data) return <Loading error={error} />;
  const t = data.target, n = t.northStar, p = t.plan, f = data.funnel, bn = data.bottleneck, pc = data.pacing;
  const maxStage = Math.max(...f.stages.filter((s: any) => s.key !== "reach" && s.value !== null).map((s: any) => s.value));
  const taskFromAlert = async (a: any) => {
    await send("POST", "/api/tasks", { title: a.action.split(";")[0].slice(0, 120), owner: null, priority: a.severity === "critical" || a.severity === "high" ? "high" : "medium", campaign_id: a.campaignId ?? null, bet_id: a.betId ?? null, reason: `${a.metric}: ${a.current} (threshold ${a.threshold}). ${a.diagnosis}`, source: "alert", source_signal: `alert:${a.id}` });
    toast("Task created from alert");
    bump();
  };
  return (
    <div className="stack">
      <div className="spread">
        <h1>Command Center</h1>
        <span className="small muted">As of {data.asOf.replace("T", " ")} · phase: {t.phase.replace("_", " ")}</span>
      </div>

      {/* NORTH STAR */}
      <Card title={<>North star: unique verified external visitors <Tag t="CALCULATED" /></>}>
        <div className="grid g5">
          <Stat label="Actual" value={n.actual === null ? "—" : num(n.actual)} sub={n.actual === null ? `Pre-event projection ${num(n.projectedIfPreEvent)} (MODELLED)` : "distinct admitted + verified"} />
          <Stat label={`Target (${n.targetVersion ?? "none"})`} value={num(n.target)} sub={`in force since ${String(n.targetEffectiveAt ?? "").slice(0, 10)}`} tag="OBSERVED" />
          <Stat label="Gap to target" value={num(n.gap)} sub={`${pct(n.pctOfTarget)} of target achieved`} />
          <Stat label="Next-edition base forecast" value={num(p.baseForecast)} sub={`target ${num(p.baseTarget)}`} tag="MODELLED" />
          <Stat label="Next-edition stretch forecast" value={num(p.stretchForecast)} sub={`target ${num(p.stretchTarget)}`} tag="MODELLED" />
        </div>
        <div className="bar accent" style={{ marginTop: 12 }}><span style={{ width: `${Math.min(100, (n.pctOfTarget ?? 0) * 100)}%` }} /></div>
        <div style={{ height: 150, marginTop: 10 }}>
          <ResponsiveContainer>
            <LineChart data={t.trend}>
              <CartesianGrid strokeDasharray="3 3" stroke="#e5e9f0" />
              <XAxis dataKey="label" fontSize={11} />
              <YAxis fontSize={11} />
              <Tooltip />
              <Legend wrapperStyle={{ fontSize: 12 }} />
              <Line type="monotone" dataKey="registered" name="Registered (cumulative)" stroke="#14213d" dot={false} strokeWidth={2} />
              <Line type="monotone" dataKey="confirmed" name="Confirmed (status at checkpoint)" stroke="#c2410c" dot={false} strokeWidth={2} />
            </LineChart>
          </ResponsiveContainer>
        </div>
        <p className="hint">Trend: weekly checkpoints, each computed only from data on or before that date (no future leakage).{t.perDay.perDay.length ? ` Event days: ${t.perDay.perDay.map((d: any) => `${d.date} ${num(d.uniqueVisitors)} unique`).join(" · ")}.` : ""}</p>
      </Card>

      <div className="grid g2">
        {/* TARGET VS ACTUAL */}
        <Card title="Target vs actual">
          <table className="t">
            <tbody>
              <tr><td>2025 baseline visitors <Tag t="OBSERVED" /></td><td className="n">{num(p.baseline2025)}</td></tr>
              <tr><td>Current actual <Tag t="CALCULATED" /></td><td className="n">{num(p.currentActual)}</td></tr>
              <tr><td>Base target <Tag t="DECISION" /></td><td className="n">{num(p.baseTarget)}</td></tr>
              <tr><td>Stretch target <Tag t="DECISION" /></td><td className="n">{num(p.stretchTarget)}</td></tr>
              <tr><td>Gap to base (absolute · %)</td><td className="n">{num(p.currentVsBase)} · {pct(p.currentVsBasePct)}</td></tr>
              <tr><td>Gap to stretch (absolute · %)</td><td className="n">{num(p.currentVsStretch)} · {pct(p.currentVsStretchPct)}</td></tr>
              <tr><td>Required incremental visitors vs 2025 (base · stretch)</td><td className="n">{signed(p.requiredIncrementalBase)} · {signed(p.requiredIncrementalStretch)}</td></tr>
              <tr><td>Base forecast vs base target <Tag t="MODELLED" /></td><td className="n">{signed(p.baseForecast - p.baseTarget, 1)}</td></tr>
            </tbody>
          </table>
          {t.dataset2025Targets && (
            <>
              <h3 style={{ margin: "12px 0 6px" }}>Dataset goals in force ({n.targetVersion})</h3>
              <table className="t">
                <thead><tr><th>Goal</th><th className="n">Actual</th><th className="n">Goal</th><th className="n">%</th></tr></thead>
                <tbody>
                  <tr><td>Identified external people</td><td className="n">{num(t.dataset2025Targets.identifiedActual)}</td><td className="n">{num(t.dataset2025Targets.identifiedGoal)}</td><td className="n">{pct(t.dataset2025Targets.identifiedActual / t.dataset2025Targets.identifiedGoal)}</td></tr>
                  <tr><td>Registrations (people)</td><td className="n">{num(t.dataset2025Targets.registrationActual)}</td><td className="n">{num(t.dataset2025Targets.registrationGoal)}</td><td className="n">{pct(t.dataset2025Targets.registrationActual / t.dataset2025Targets.registrationGoal)}</td></tr>
                  <tr><td>Unique verified visitors</td><td className="n">{num(n.actual)}</td><td className="n">{num(t.dataset2025Targets.visitorGoal)}</td><td className="n">{pct(n.pctOfTarget)}</td></tr>
                  <tr><td>Marketing spend</td><td className="n">{inr(t.dataset2025Targets.spendActual)}</td><td className="n">{inr(t.dataset2025Targets.budget)}</td><td className="n">{pct(t.dataset2025Targets.spendActual / t.dataset2025Targets.budget)}</td></tr>
                </tbody>
              </table>
            </>
          )}
        </Card>

        {/* BOTTLENECK */}
        <Card title={<>Funnel bottleneck detector <Tag t="CALCULATED" /></>}>
          {bn.bottleneck ? (
            <div className="banner warn" style={{ marginBottom: 10 }}>
              Bottleneck: <b>{bn.bottleneck.label}</b> at {pct(bn.bottleneck.rate)} vs {pct(bn.bottleneck.benchmark)} for {bn.bottleneck.benchmarkCampaign}: ~{num(bn.bottleneck.recoverable)} people recoverable. Driven by {bn.bottleneck.drivers.map((d: any) => `${d.name} (${pct(d.rate)})`).join(", ")}.
            </div>
          ) : <p className="muted">Not enough data.</p>}
          <table className="t">
            <thead><tr><th>Stage</th><th className="n">Rate</th><th className="n">Best campaign</th><th className="n">Lost</th><th className="n">Recoverable</th></tr></thead>
            <tbody>
              {bn.stages.map((s: any) => (
                <tr key={s.key} className={bn.bottleneck?.key === s.key ? "hl" : ""}>
                  <td>{s.label}</td><td className="n">{pct(s.rate)}</td><td className="n">{pct(s.benchmark)} <span className="muted small">{s.benchmarkCampaign}</span></td><td className="n">{num(s.lost)}</td><td className="n"><b>{num(s.recoverable)}</b></td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="hint" style={{ marginTop: 8 }}>{bn.method}</p>
        </Card>
      </div>

      {/* FUNNEL */}
      <Card title="Funnel" right={<span className="small muted">volume · conversion from previous stage · drop-off</span>}>
        {f.stages.map((s: any) => (
          <div key={s.key} className={`funnel-row ${s.key === "walkins" ? "walk" : ""} ${s.key === "visitors" ? "ns" : ""}`}>
            <div><b>{s.label}</b> <Tag t={s.tag} />{s.note && <div className="small muted">{s.note}</div>}</div>
            <div className="fb">{s.key !== "reach" && s.value !== null && <span style={{ width: `${(s.value / maxStage) * 100}%` }} />}</div>
            <div className="n"><b>{s.value === null ? "—" : num(s.value)}</b></div>
            <div className="small">{s.conversion !== null ? `${pct(s.conversion, s.key === "identified" ? 2 : 1)}${s.conversionLabel ? " " + s.conversionLabel : ""}` : ""}{s.dropOff !== null && s.dropOff !== undefined ? ` · −${num(s.dropOff)}` : ""}</div>
          </div>
        ))}
        <p className="hint" style={{ marginTop: 8 }}>
          Status counts as of date: {Object.entries(f.statusCounts).map(([k, v]) => `${k} ${v}`).join(" · ")}. Other platform metrics (not people): impressions {num(f.other.impressions)}, clicks {num(f.other.clicks)}, landing sessions {num(f.other.landingSessions)}, anonymous registration starts {num(f.other.anonymousRegistrationStarts)}.
        </p>
      </Card>

      <div className="grid g2">
        {/* PACING */}
        <Card title={<>Pacing tracker {pc.alert ? <span className="badge b-high">ALERT</span> : <span className="badge b-go">ON PACE</span>}</>}>
          <div className="grid g3" style={{ marginBottom: 8 }}>
            <Stat small label="Pacing index (latest)" value={num(pc.latest?.index, 2)} sub={pc.latest ? `${pc.latest.label} · ${num(pc.latest.actual)} vs ${num(pc.latest.expected)}` : ""} />
            <Stat small label="Alert rule" value={`< ${pc.threshold}`} sub={`${pc.weeksRequired} consecutive weekly checks`} tag="DECISION" />
            <Stat small label="Projected final sign-ups" value={num(pc.projectedFinalSignups)} sub="at current pace" tag="MODELLED" />
          </div>
          <div style={{ height: 210 }}>
            <ResponsiveContainer>
              <LineChart data={pc.points.filter((x: any) => x.expected)}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e5e9f0" />
                <XAxis dataKey="label" fontSize={11} />
                <YAxis yAxisId="l" fontSize={11} />
                <YAxis yAxisId="r" orientation="right" domain={[0.5, 1.3]} fontSize={11} />
                <Tooltip />
                <Legend wrapperStyle={{ fontSize: 12 }} />
                <Line yAxisId="l" dataKey="actual" name="Actual cumulative" stroke="#14213d" strokeWidth={2} dot={false} />
                <Line yAxisId="l" dataKey="expected" name="Expected cumulative" stroke="#94a3b8" strokeDasharray="5 4" strokeWidth={2} dot={false} />
                <Line yAxisId="r" dataKey="index" name="Pacing index" stroke="#c2410c" strokeWidth={2} />
                <ReferenceLine yAxisId="r" y={pc.threshold} stroke="#b91c1c" strokeDasharray="3 3" />
              </LineChart>
            </ResponsiveContainer>
          </div>
          <p className="hint">{pc.note}</p>
        </Card>

        {/* ALERTS */}
        <Card title={`Alert engine (${data.alerts.filter((a: any) => a.severity !== "info").length} active, ${data.alerts.filter((a: any) => a.severity === "info").length} info)`}>
          <div className="stack" style={{ maxHeight: 420, overflowY: "auto" }}>
            {data.alerts.map((a: any) => (
              <div key={a.id} className={`alert ${a.severity}`}>
                <div className="spread"><span><Sev s={a.severity} /> <b>{a.metric}</b></span><span className="small muted">{a.type}</span></div>
                <div className="small">Current: <b>{a.current}</b> · Threshold: {a.threshold}</div>
                <div className="small">{a.diagnosis}</div>
                <div className="spread small"><span>Action: {a.action}</span>{a.severity !== "info" && <button onClick={() => taskFromAlert(a)}>Create task</button>}</div>
              </div>
            ))}
          </div>
        </Card>
      </div>
    </div>
  );
}
