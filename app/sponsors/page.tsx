"use client";
import { useMemo, useState } from "react";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { BadgeCheck, Building2, CalendarCheck, FileText, Handshake, HandCoins, MessageSquareHeart, PiggyBank, Scale, ShieldQuestion, Target } from "lucide-react";
import { send, useApi, useApp } from "@/components/app-context";
import { axisProps, Banner, barTooltipStyle, Card, CHART, DataTable, date, inr, inrShort, KpiCard, Legend, Loading, num, PageHead, pct, Tag } from "@/components/ui";

const STATUS_ORDER = ["Negotiation", "Proposal Sent", "Meeting Scheduled", "Interested", "Contacted", "Won", "Lost", "Opted out", "Not contacted"];
const statusClass = (s: string) => (s === "Won" ? "b-Won" : s === "Lost" ? "b-Lost" : s === "Negotiation" ? "b-Negotiation" : s === "Proposal Sent" || s === "Meeting Scheduled" || s === "Interested" ? "b-blue" : "b-na");

export default function SponsorIntelligence() {
  const { data, error } = useApi<any>("/api/sponsors");
  const { bump, toast } = useApp();
  const [q, setQ] = useState("");
  const [fs, setFs] = useState("");
  const [fi, setFi] = useState("");
  const [fl, setFl] = useState("");
  const [fu, setFu] = useState(false);
  const rows = useMemo(() => {
    if (!data) return [];
    return data.companies.filter((c: any) => (!q || `${c.name} ${c.owner} ${c.industry}`.toLowerCase().includes(q.toLowerCase())) && (!fs || c.status === fs) && (!fi || c.industry === fi) && (!fl || c.interest === fl) && (!fu || c.followUp));
  }, [data, q, fs, fi, fl, fu]);
  if (!data) return <Loading error={error} />;
  const c = data.counts, v = data.values, t = data.target;
  const stages = data.stages.map((s: any) => ({ ...s, value: s.key === "partner_confirmed" ? s.confirmedValue : s.proposedValue }));
  const task = async (r: any) => {
    await send("POST", "/api/tasks", { title: `${r.name}: ${r.nextAction}`.slice(0, 140), owner: r.owner, priority: r.status === "Negotiation" || r.followUp ? "high" : "medium", reason: `Sponsor ${r.name} (${r.industry}) is ${r.status}${r.stage ? `, stage ${r.stage}` : ""}${r.expectedValue !== null ? `, value ${inr(r.expectedValue)}` : ""}.${r.followUp ? " No activity for 14+ days." : ""}`, source: "dashboard", source_signal: `sponsor:${r.brandId}:${r.status}` });
    toast(`Task created for ${r.name}`);
    bump();
  };
  return (
    <div className="stack">
      <PageHead title="Sponsor Intelligence" desc={`Sponsor pipeline and company intelligence from the Sponsor workbook, as of ${date(data.asOf)}. Interested companies, qualified prospects, signed deals and cash are reported separately; pipeline value is never treated as revenue.`} />
      <Banner kind="info">
        <b>What is recorded vs derived.</b> Recorded: brands, contacts, outreach and replies, meetings, qualification history, opportunity stages, proposed and confirmed values, owners. Derived on this page (rules below): company status, interest level, follow-up flag, next action, win probability. <b>Not recorded:</b> cash collected, payment dates, expected closing dates, sponsor outreach costs.
      </Banner>

      <div className="section-title">Pipeline volume</div>
      <div className="grid g4" data-tour="sp-kpis">
        <KpiCard icon={Building2} label="Companies identified" tag="CALCULATED" value={num(c.identified)} sub={`${num(c.contacts)} contacts · ${num(c.contacted)} contacted`} />
        <KpiCard icon={MessageSquareHeart} label="Interested companies" tag="CALCULATED" value={num(c.interested)} sub={`${pct(c.identified ? c.interested / c.identified : null)} of identified · ${num(c.responded)} responded`} />
        <KpiCard icon={CalendarCheck} label="Meetings scheduled" tag="CALCULATED" value={num(c.meetingsScheduled)} sub={`${num(c.meetingsHeld)} held`} />
        <KpiCard icon={BadgeCheck} label="Qualified prospects" tag="CALCULATED" value={num(c.qualified)} progress={t ? c.qualified / t.qualifiedGoal : null} tone={t && c.qualified >= t.qualifiedGoal ? "go" : "mid"} sub={t ? `goal ${num(t.qualifiedGoal)} (${t.version})` : "no goal"} />
        <KpiCard icon={FileText} label="Proposals sent" tag="CALCULATED" value={num(c.proposalsSent)} sub={`${num(c.opportunities)} opportunities opened`} />
        <KpiCard icon={Scale} label="In negotiation" tag="CALCULATED" value={num(c.negotiation)} sub={`${num(c.open)} open in total`} />
        <KpiCard icon={Handshake} label="Signed partnerships" tag="CALCULATED" value={num(c.won)} progress={t ? c.won / t.confirmedGoal : null} tone={t && c.won >= t.confirmedGoal ? "go" : "mid"} sub={t ? `goal ${num(t.confirmedGoal)} · ${num(c.lost)} lost` : `${num(c.lost)} lost`} />
        <KpiCard icon={Target} label="Activations linked" tag="OBSERVED" value={num(data.activations)} sub="sponsor activations recorded" />
      </div>
      <div className="section-title">Pipeline value (kept separate)</div>
      <div className="grid g4">
        <KpiCard icon={PiggyBank} label="Open pipeline (proposed)" tag="OBSERVED" value={inrShort(v.openPipeline)} sub={`${num(c.open)} open opportunities · not signed`} title={inr(v.openPipeline)} />
        <KpiCard icon={Scale} label="Weighted pipeline" tag="CALCULATED" value={inrShort(v.weightedPipeline)} sub="proposed × historical stage win rate" title={v.weightedNote} />
        <KpiCard icon={Handshake} label="Signed value (reported)" tag="OBSERVED" value={inrShort(v.confirmedReported)} sub="confirmed_value_inr of won deals · not cash" title={inr(v.confirmedReported)} />
        <KpiCard icon={HandCoins} label="Cash collected" tag="NOT_RECORDED" value={<span className="muted" style={{ fontSize: 18 }}>Not recorded</span>} sub="no payment or receipt fields in the dataset" />
      </div>

      <div className="grid g2">
        <Card title={<>Opportunities by stage <Tag t="CALCULATED" /></>} sub="Latest stage per opportunity">
          <div style={{ height: 230 }}>
            <ResponsiveContainer>
              <BarChart data={data.stages} margin={{ top: 14, right: 8, left: 0, bottom: 0 }}>
                <CartesianGrid stroke={CHART.grid} vertical={false} />
                <XAxis dataKey="stage" {...axisProps} interval={0} fontSize={10.5} />
                <YAxis {...axisProps} width={34} allowDecimals={false} />
                <Tooltip {...barTooltipStyle} />
                <Bar dataKey="count" name="Opportunities" fill={CHART.primary} radius={[4, 4, 0, 0]} label={{ position: "top", fontSize: 11, fill: CHART.axis }} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Card>
        <Card title={<>Value by stage <Tag t="OBSERVED" /></>} sub="Proposed value for open and lost deals; confirmed (reported) value for won deals">
          <div style={{ height: 230 }}>
            <ResponsiveContainer>
              <BarChart data={stages} margin={{ top: 14, right: 8, left: 0, bottom: 0 }}>
                <CartesianGrid stroke={CHART.grid} vertical={false} />
                <XAxis dataKey="stage" {...axisProps} interval={0} fontSize={10.5} />
                <YAxis {...axisProps} width={50} tickFormatter={(x) => inrShort(x)} />
                <Tooltip {...barTooltipStyle} formatter={(x: any) => inr(Number(x))} />
                <Bar dataKey="value" name="Value" fill={CHART.secondary} radius={[4, 4, 0, 0]} label={{ position: "top", fontSize: 10.5, fill: CHART.axis, formatter: (x: any) => inrShort(Number(x)) }} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Card>
      </div>

      <div className="grid g2">
        <Card title={<>Interest by industry <Tag t="CALCULATED" /></>} sub="Companies with a positive reply or inbound form, vs signed">
          <Legend items={[{ label: "Interested", color: CHART.primary }, { label: "Signed", color: CHART.secondary }]} />
          <div style={{ height: 230, marginTop: 6 }}>
            <ResponsiveContainer>
              <BarChart data={data.industries} layout="vertical" margin={{ top: 0, right: 24, left: 0, bottom: 0 }} barGap={2}>
                <CartesianGrid stroke={CHART.grid} horizontal={false} />
                <XAxis type="number" {...axisProps} allowDecimals={false} />
                <YAxis type="category" dataKey="industry" {...axisProps} width={120} />
                <Tooltip {...barTooltipStyle} />
                <Bar dataKey="interested" name="Interested" fill={CHART.primary} radius={[0, 4, 4, 0]} />
                <Bar dataKey="won" name="Signed" fill={CHART.secondary} radius={[0, 4, 4, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Card>
        <Card title={<>Outreach campaigns <Tag t="CALCULATED" /></>} sub="Which sponsor-acquisition approach converts">
          <DataTable rows={data.campaigns} rowKey={(r: any) => r.id} initialSort="won" cols={[
            { key: "n", label: "Campaign", sort: (r: any) => r.name, render: (r: any) => <><div className="cell-title">{r.name}</div><div className="cell-sub">{r.channel}</div></> },
            { key: "t", label: "Brands", num: true, sort: (r: any) => r.brandsTouched, render: (r: any) => num(r.brandsTouched) },
            { key: "p", label: "Positive", num: true, sort: (r: any) => r.positive, render: (r: any) => num(r.positive) },
            { key: "o", label: "Opps", num: true, sort: (r: any) => r.opportunities, render: (r: any) => num(r.opportunities) },
            { key: "won", label: "Won", num: true, sort: (r: any) => r.won, render: (r: any) => <b>{num(r.won)}</b> },
            { key: "v", label: "Signed value", num: true, sort: (r: any) => r.confirmedValue, render: (r: any) => inrShort(r.confirmedValue) },
          ]} />
          <p className="hint" style={{ marginTop: 8 }}>Small samples (≤ 12 opportunities per campaign): directional only.</p>
        </Card>
      </div>

      <Card tour="sp-table" title={<>Company intelligence <Tag t="DERIVED" /></>} sub={`${num(rows.length)} of ${num(data.companies.length)} companies`} right={
        <div className="row" style={{ gap: 8 }}>
          <input placeholder="Search company, owner, industry" value={q} onChange={(e) => setQ(e.target.value)} style={{ width: 230 }} aria-label="Search companies" />
          <select value={fs} onChange={(e) => setFs(e.target.value)} aria-label="Status"><option value="">All statuses</option>{STATUS_ORDER.map((s) => <option key={s}>{s}</option>)}</select>
          <select value={fi} onChange={(e) => setFi(e.target.value)} aria-label="Industry"><option value="">All industries</option>{data.industries.map((i: any) => <option key={i.industry}>{i.industry}</option>)}</select>
          <select value={fl} onChange={(e) => setFl(e.target.value)} aria-label="Interest level"><option value="">Any interest</option>{["High", "Medium", "Low", "None"].map((s) => <option key={s}>{s}</option>)}</select>
          <label style={{ flexDirection: "row", alignItems: "center", gap: 6 }}><input type="checkbox" checked={fu} onChange={(e) => setFu(e.target.checked)} />Needs follow-up</label>
        </div>
      }>
        <DataTable
          rows={rows}
          rowKey={(r: any) => r.brandId}
          initialSort="status"
          initialDir="asc"
          maxHeight={560}
          cols={[
            { key: "name", label: "Company", sort: (r: any) => r.name, render: (r: any) => <div style={{ minWidth: 130 }}><div className="cell-title" style={{ whiteSpace: "nowrap" }}>{r.name}</div><div className="cell-sub">{r.brandId} · {r.contacts} contact{r.contacts === 1 ? "" : "s"}</div></div> },
            { key: "ind", label: "Industry", sort: (r: any) => r.industry, render: (r: any) => <span style={{ whiteSpace: "nowrap" }}>{r.industry}</span> },
            { key: "cat", label: "Category", sort: (r: any) => r.category, render: (r: any) => r.category ?? <span className="muted">—</span> },
            { key: "last", label: "Last contact", sort: (r: any) => r.lastActivity, render: (r: any) => <div style={{ minWidth: 150 }}><div className="small" style={{ whiteSpace: "nowrap" }}>{r.contactStatus}</div><div className="cell-sub">{r.lastActivity ? date(r.lastActivity) : "—"}</div></div> },
            { key: "status", label: "Status", sort: (r: any) => STATUS_ORDER.indexOf(r.status), render: (r: any) => <span className={`badge ${statusClass(r.status)}`}>{r.status}</span> },
            { key: "int", label: "Interest", sort: (r: any) => ["High", "Medium", "Low", "None"].indexOf(r.interest), render: (r: any) => <span className={`badge b-${r.interest}`}>{r.interest}</span> },
            { key: "val", label: "Value", num: true, sort: (r: any) => r.expectedValue, render: (r: any) => (r.expectedValue === null ? <span className="muted">—</span> : <span title={r.status === "Won" ? "Confirmed value (reported)" : "Proposed value"}>{inr(r.expectedValue)}</span>) },
            { key: "prob", label: "Win prob.", num: true, sort: (r: any) => r.probability, render: (r: any) => (r.probability === null ? <span className="muted">—</span> : pct(r.probability, 0)) },
            { key: "close", label: "Expected close", render: () => <Tag t="NOT_RECORDED" /> },
            { key: "owner", label: "Owner", sort: (r: any) => r.owner, render: (r: any) => <span style={{ whiteSpace: "nowrap" }}>{r.owner}</span> },
            { key: "next", label: "Next action", render: (r: any) => <div className="small" style={{ minWidth: 180 }}>{r.followUp && <span className="badge b-high" style={{ marginRight: 4 }}>Follow up</span>}{r.nextAction}</div> },
            { key: "t", label: "", render: (r: any) => (["Lost", "Opted out"].includes(r.status) ? null : <button className="sm" onClick={() => task(r)}>Task</button>) },
          ]}
        />
      </Card>

      <Card title={<><ShieldQuestion size={16} />How derived fields are calculated</>}>
        <dl className="def-list">
          <dt>Interested</dt><dd>{data.definitions.interested}</dd>
          <dt>Status</dt><dd>Latest opportunity stage if one exists (Won, Negotiation, Proposal Sent, Lost); otherwise Meeting Scheduled if a meeting was booked, Interested if a positive reply or form, Opted out, Contacted, or Not contacted.</dd>
          <dt>Interest level</dt><dd>{data.definitions.interestLevel}</dd>
          <dt>Follow-up flag</dt><dd>{data.definitions.followUp}</dd>
          <dt>Win probability</dt><dd>{data.definitions.probability} Current rates: {Object.entries(data.winRate).map(([k, w]: any) => `${k.replace("_", " ")} ${w.rate === null ? "n/a" : pct(w.rate, 0)} (n=${w.n})`).join(" · ")}.</dd>
          <dt>Weighted pipeline</dt><dd>{v.weightedNote}</dd>
          <dt>Expected close</dt><dd>{data.definitions.expectedClose}</dd>
          <dt>Cash collected</dt><dd>{v.cashNote}</dd>
        </dl>
      </Card>
    </div>
  );
}
