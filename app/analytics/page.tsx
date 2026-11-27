"use client";
import { useState } from "react";
import { Bar, BarChart, CartesianGrid, Cell, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { filterQuery, useApi, useApp } from "@/components/app-context";
import { FilterBar } from "@/components/filters";
import { axisProps, barTooltipStyle, CAMPAIGN_HEX, Card, CHART, DataTable, Delta, inr, KpiCard, Loading, num, PageHead, pct, Status, Tag, tooltipStyle } from "@/components/ui";
import { Activity, CalendarRange, Coins, UserPlus } from "lucide-react";

const short = (d: string) => new Date(d + "T00:00:00Z").toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "UTC" });

export default function GrowthAnalytics() {
  const { filters } = useApp();
  const { data, error } = useApi<any>(`/api/analytics${filterQuery(filters)}`);
  const { data: perf } = useApi<any>("/api/performance");
  const [metric, setMetric] = useState<"registrations" | "spend" | "admissions">("registrations");
  if (!data) return <Loading error={error} />;
  const daily = data.trends.daily.map((d: any) => ({ ...d, label: short(d.date) }));
  const weekly = data.trends.weekly.filter((w: any) => w.label.startsWith("T-")).map((w: any, i: number, arr: any[]) => ({ ...w, newRegs: i ? w.registered - arr[i - 1].registered : w.registered }));
  const k = data.kpis;
  const m = data.trends.momentum;
  const decision = (id: string) => perf?.rows?.find((r: any) => r.campaignId === id)?.decision;
  const camps = data.breakdown.campaigns;
  const metricLabel = { registrations: "New registrations per day", spend: "Marketing spend per day (₹, net of credits)", admissions: "Verified admissions per day" }[metric];
  return (
    <div className="stack">
      <PageHead title="Growth Analytics" desc="Trends over time and campaign comparisons for the selected filters. Daily series start at the 'Trend from' date; cumulative KPIs are as of the reporting date." />
      <FilterBar options={data.filters} label={data.selection.label} minDate={data.dataRange.start.slice(0, 10)} maxDate={data.asOf.slice(0, 10)} />
      <div className="grid g4">
        <KpiCard icon={UserPlus} label="Registrants" tag="CALCULATED" value={num(k.now.registered)} sub="distinct external people" delta={<Delta now={k.now.registered} prev={k.prev?.registered} />} spark={k.registrationsSpark} />
        <KpiCard icon={Activity} label="Confirmed" tag="CALCULATED" value={num(k.now.confirmed)} sub={`${pct(k.now.confirmRate)} of registrants`} delta={<Delta now={k.now.confirmed} prev={k.prev?.confirmed} />} spark={k.confirmedSpark} sparkColor={CHART.secondary} />
        <KpiCard icon={Coins} label="Cost per registrant" tag="CALCULATED" value={inr(k.now.costPerRegistrant)} sub={`spend ${inr(k.now.spend)}`} delta={<Delta now={k.now.costPerRegistrant} prev={k.prev?.costPerRegistrant} goodWhen="down" fmt={(v) => `${v >= 0 ? "+" : "−"}₹${Math.abs(v).toFixed(0)}`} />} />
        <KpiCard icon={CalendarRange} label="Registrations, last 7 days" tag="CALCULATED" value={num(m.last7)} sub={`vs ${num(m.prev7)} the 7 days before`} delta={<Delta now={m.last7} prev={m.prev7} asPct />} />
      </div>

      <Card tour="an-trend" title={<>{metricLabel} <Tag t="CALCULATED" /></>} sub={`${short(daily[0]?.date ?? data.dataRange.start.slice(0, 10))} → ${short(daily[daily.length - 1]?.date ?? data.asOf.slice(0, 10))}`} right={
        <div className="seg" role="tablist">
          {(["registrations", "spend", "admissions"] as const).map((x) => <button key={x} className={metric === x ? "on" : ""} onClick={() => setMetric(x)}>{x === "registrations" ? "Registrations" : x === "spend" ? "Spend" : "Admissions"}</button>)}
        </div>
      }>
        <div style={{ height: 260 }}>
          <ResponsiveContainer>
            <BarChart data={daily} margin={{ top: 6, right: 8, left: 0, bottom: 0 }} barCategoryGap={1}>
              <CartesianGrid stroke={CHART.grid} vertical={false} />
              <XAxis dataKey="label" {...axisProps} interval="preserveStartEnd" minTickGap={24} />
              <YAxis {...axisProps} width={52} tickFormatter={(v) => (metric === "spend" ? `₹${Math.round(v / 1000)}k` : String(v))} />
              <Tooltip {...barTooltipStyle} formatter={(v: any) => (metric === "spend" ? inr(Number(v)) : num(Number(v)))} labelFormatter={(l) => String(l)} />
              <Bar dataKey={metric} name={metricLabel} fill={metric === "spend" ? CHART.secondary : CHART.primary} radius={[3, 3, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </div>
        <p className="hint">{metric === "admissions" ? "Admissions only exist on event days; walk-ins are included only when no campaign filter is set." : metric === "spend" ? "Negative rows in the source are credits/refunds and are netted, as recorded." : "First registration per person, credited to the registration's campaign."}</p>
      </Card>

      <div className="grid g2">
        <Card title={<>New registrations per week <Tag t="CALCULATED" /></>} sub="Weekly checkpoints counted back from the event (T-n weeks)">
          <div style={{ height: 220 }}>
            <ResponsiveContainer>
              <BarChart data={weekly} margin={{ top: 6, right: 8, left: 0, bottom: 0 }}>
                <CartesianGrid stroke={CHART.grid} vertical={false} />
                <XAxis dataKey="label" {...axisProps} />
                <YAxis {...axisProps} width={42} />
                <Tooltip {...barTooltipStyle} formatter={(v: any) => num(Number(v))} />
                <Bar dataKey="newRegs" name="New registrations" fill={CHART.primary} radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Card>
        <Card title={<>Cumulative cost per registrant <Tag t="CALCULATED" /></>} sub="Spend to date ÷ registrants to date at each checkpoint">
          <div style={{ height: 220 }}>
            <ResponsiveContainer>
              <LineChart data={weekly.filter((w: any) => w.costPerRegistrant !== null)} margin={{ top: 6, right: 12, left: 0, bottom: 0 }}>
                <CartesianGrid stroke={CHART.grid} vertical={false} />
                <XAxis dataKey="label" {...axisProps} />
                <YAxis {...axisProps} width={48} tickFormatter={(v) => `₹${v}`} />
                <Tooltip {...tooltipStyle} formatter={(v: any) => inr(Number(v))} />
                <Line dataKey="costPerRegistrant" name="₹ per registrant" stroke={CHART.secondary} strokeWidth={2} dot={{ r: 3 }} />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </Card>
      </div>

      <Card tour="an-compare" title={<>Campaign comparison <Tag t="CALCULATED" /></>} sub="Click a column to sort. Reach and impressions are platform events, not unique people.">
        <DataTable
          rows={camps}
          rowKey={(c: any) => c.campaignId}
          initialSort="visitors"
          cols={[
            { key: "name", label: "Campaign", sort: (c: any) => c.name, render: (c: any) => <div className="row" style={{ gap: 8 }}><span style={{ width: 9, height: 9, borderRadius: 2, background: CAMPAIGN_HEX[c.campaignId] }} /><div><div className="cell-title">{c.name}</div><div className="cell-sub">{c.campaignId} · {c.betId ?? "no bet"} · {c.owner}</div></div></div> },
            { key: "spend", label: "Spend", num: true, sort: (c: any) => c.spend, render: (c: any) => inr(c.spend) },
            { key: "reach", label: "Reach*", num: true, sort: (c: any) => c.reach, render: (c: any) => num(c.reach) },
            { key: "registrations", label: "Registrants", num: true, sort: (c: any) => c.registrations, render: (c: any) => num(c.registrations) },
            { key: "confirmed", label: "Confirmed", num: true, sort: (c: any) => c.confirmed, render: (c: any) => num(c.confirmed) },
            { key: "visitors", label: "Visitors", num: true, sort: (c: any) => c.visitors, render: (c: any) => (c.visitors === null ? "—" : num(c.visitors)) },
            { key: "show", label: "Show-up", num: true, sort: (c: any) => c.showUpRate, render: (c: any) => pct(c.showUpRate) },
            { key: "cpr", label: "₹/registrant", num: true, sort: (c: any) => c.costPerRegistration, render: (c: any) => inr(c.costPerRegistration) },
            { key: "cpv", label: "₹/visitor", num: true, sort: (c: any) => c.costPerVisitor, render: (c: any) => <b>{inr(c.costPerVisitor)}</b> },
            { key: "contrib", label: "Share of visitors", num: true, sort: (c: any) => c.contribution, render: (c: any) => pct(c.contribution) },
            { key: "sample", label: "Evidence", sort: (c: any) => c.registrations, render: (c: any) => <span className="small">{c.sample} <span className="muted">n={c.registrations}</span></span> },
            { key: "dec", label: "Decision", render: (c: any) => (decision(c.campaignId) ? <Status s={decision(c.campaignId)} /> : "—") },
          ]}
        />
        <div style={{ height: 230, marginTop: 14 }}>
          <ResponsiveContainer>
            <BarChart data={camps.filter((c: any) => c.costPerVisitor !== null || c.costPerRegistration !== null)} margin={{ top: 10, right: 8, left: 0, bottom: 0 }}>
              <CartesianGrid stroke={CHART.grid} vertical={false} />
              <XAxis dataKey="name" {...axisProps} interval={0} fontSize={10.5} />
              <YAxis {...axisProps} width={48} tickFormatter={(v) => `₹${v}`} />
              <Tooltip {...barTooltipStyle} formatter={(v: any) => inr(Number(v))} />
              <Bar dataKey={camps.some((c: any) => c.costPerVisitor !== null) ? "costPerVisitor" : "costPerRegistration"} name={camps.some((c: any) => c.costPerVisitor !== null) ? "₹ per verified visitor" : "₹ per registrant"} radius={[4, 4, 0, 0]} label={{ position: "top", fontSize: 10.5, fill: CHART.axis, formatter: (v: any) => `₹${Math.round(Number(v))}` }}>
                {camps.map((c: any) => <Cell key={c.campaignId} fill={CAMPAIGN_HEX[c.campaignId] ?? CHART.primary} />)}
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </div>
        <p className="hint">Lower is better. Visitors are credited by the campaign on the person's registration (association, not causation).</p>
      </Card>
    </div>
  );
}
