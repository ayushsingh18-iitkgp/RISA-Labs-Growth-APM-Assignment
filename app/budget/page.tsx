"use client";
import { useState } from "react";
import { Bar, BarChart, CartesianGrid, Cell, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Banknote, CalendarClock, Coins, HandCoins, PiggyBank, Receipt, TrendingUp, Wallet } from "lucide-react";
import { useApi } from "@/components/app-context";
import { ScenarioLab } from "@/components/scenario";
import { axisProps, Banner, barTooltipStyle, CAMPAIGN_HEX, Card, CHART, DataTable, inr, inrShort, KpiCard, Loading, num, PageHead, pct, signed, Status, Tag } from "@/components/ui";

export default function BudgetRoi() {
  const { data, error } = useApi<any>("/api/budget");
  const { data: sp } = useApi<any>("/api/sponsors");
  const [kind, setKind] = useState<"base" | "stretch">("base");
  const { data: bets } = useApi<any>("/api/bets");
  if (!data) return <Loading error={error} />;
  const c = data.current, n = data.next;
  const alloc = bets ? bets.allocation[kind] : n.allocation;
  const tot = (k: string) => alloc.reduce((t: number, r: any) => t + (r[k] ?? 0), 0);
  const burnTone = c.burnGap === null ? undefined : c.burnGap > 0.15 ? "stop" : c.burnGap > 0 ? "mid" : "go";
  return (
    <div className="stack">
      <PageHead title="Budget & ROI" desc="Where the marketing money went, how efficiently it bought registrants and visitors, and what the next-edition plan buys. Revenue-based ROI is not shown because the dataset has no revenue or cash data." />

      <div className="section-title">{c.label}</div>
      <div className="grid g4">
        <KpiCard icon={Wallet} label="Total budget" tag="OBSERVED" value={inr(c.budget)} sub="target version in force" />
        <KpiCard icon={Coins} label="Spent" tag="CALCULATED" value={inr(c.spent)} progress={c.utilisation} tone={c.utilisation > 1 ? "stop" : "blue"} sub={`${pct(c.utilisation)} utilised · ${num(c.negativeSpendRows)} credit rows netted`} />
        <KpiCard icon={PiggyBank} label="Remaining" tag="CALCULATED" value={inr(c.remaining)} sub={c.remaining < 0 ? "over budget" : "unspent budget"} />
        <KpiCard icon={CalendarClock} label="Burn vs time elapsed" tag="CALCULATED" value={`${pct(c.utilisation, 0)} / ${pct(c.elapsedShare, 0)}`} progress={c.elapsedShare} tone={burnTone as any} sub={`${c.burnGap > 0 ? "spending ahead of time" : "spending at or behind time"} (${signed((c.burnGap ?? 0) * 100, 1)} pts)`} />
        <KpiCard icon={TrendingUp} label="Projected total spend" tag={c.projectedSpend === c.spent ? "CALCULATED" : "MODELLED"} value={inr(c.projectedSpend)} sub={c.projectedMethod} />
        <KpiCard icon={Receipt} label="Cost per registrant" tag="CALCULATED" value={inr(c.costPerRegistration)} sub="spend ÷ distinct registrants" />
        <KpiCard icon={Banknote} label="Cost per verified visitor" tag="CALCULATED" value={inr(c.costPerVisitor)} sub={c.costPerVisitor === null ? "visitors not observable yet" : "spend ÷ unique verified visitors"} />
        <KpiCard icon={HandCoins} label="Revenue / cash" tag="NOT_RECORDED" value={<span className="muted" style={{ fontSize: 18 }}>Not recorded</span>} sub={sp ? `Sponsor signed value ${inrShort(sp.values.confirmedReported)} is reported, not cash` : "free-entry event; no ticket or payment data"} />
      </div>
      <Banner kind="info">{data.revenue.roiNote} {data.revenue.ticketNote}</Banner>

      <div className="grid g2">
        <Card title={<>Spend by campaign <Tag t="CALCULATED" /></>} sub="Net marketing spend to the reporting date">
          <div style={{ height: 260 }}>
            <ResponsiveContainer>
              <BarChart data={c.byCampaign} layout="vertical" margin={{ top: 0, right: 40, left: 0, bottom: 0 }}>
                <CartesianGrid stroke={CHART.grid} horizontal={false} />
                <XAxis type="number" {...axisProps} tickFormatter={(v) => inrShort(v)} />
                <YAxis type="category" dataKey="name" {...axisProps} width={120} />
                <Tooltip {...barTooltipStyle} formatter={(v: any) => inr(Number(v))} />
                <Bar dataKey="spend" name="Spend" radius={[0, 4, 4, 0]} label={{ position: "right", fontSize: 10.5, fill: CHART.axis, formatter: (v: any) => inrShort(Number(v)) }}>
                  {c.byCampaign.map((r: any) => <Cell key={r.campaignId} fill={CAMPAIGN_HEX[r.campaignId] ?? CHART.primary} />)}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Card>
        <Card title={<>Efficiency by campaign <Tag t="CALCULATED" /></>} sub="What each rupee bought">
          <DataTable rows={c.byCampaign} rowKey={(r: any) => r.campaignId} initialSort="spend" cols={[
            { key: "n", label: "Campaign", sort: (r: any) => r.name, render: (r: any) => <span className="row" style={{ gap: 6 }}><span style={{ width: 8, height: 8, borderRadius: 2, background: CAMPAIGN_HEX[r.campaignId] }} />{r.name}</span> },
            { key: "spend", label: "Spend", num: true, sort: (r: any) => r.spend, render: (r: any) => inr(r.spend) },
            { key: "sh", label: "Share", num: true, sort: (r: any) => r.share, render: (r: any) => pct(r.share) },
            { key: "cpr", label: "₹/registrant", num: true, sort: (r: any) => r.costPerRegistration, render: (r: any) => inr(r.costPerRegistration) },
            { key: "cpv", label: "₹/visitor", num: true, sort: (r: any) => r.costPerVisitor, render: (r: any) => <b>{inr(r.costPerVisitor)}</b> },
          ]} />
        </Card>
      </div>

      <Card tour="bg-plan" title={<>Next-edition budget plan: {inr(n.total)} across five bets <Tag t="MODELLED" /></>} sub={`Base forecast ${num(n.baseVisitors)} visitors · stretch ${num(n.stretchVisitors)} · planned cost per visitor ${inr(n.costPerVisitorBase)} (base)`} right={
        <div className="seg"><button className={kind === "base" ? "on" : ""} onClick={() => setKind("base")}>Base</button><button className={kind === "stretch" ? "on" : ""} onClick={() => setKind("stretch")}>Stretch</button></div>
      }>
        <DataTable rows={alloc} rowKey={(r: any) => r.betId} cols={[
          { key: "b", label: "Bet", render: (r: any) => <><div className="cell-title">{r.betId} {r.name}</div><div className="cell-sub">{r.call}</div></> },
          { key: "c", label: "Campaigns", render: (r: any) => <span className="small">{r.campaigns.join(", ")}</span> },
          { key: "cur", label: "2025 actual", num: true, render: (r: any) => inr(r.currentBudget) },
          { key: "rec", label: "Planned", num: true, render: (r: any) => <b>{inr(r.recommendedBudget)}</b> },
          { key: "ch", label: "Change", num: true, render: (r: any) => signed(r.change) },
          { key: "inc", label: "Incremental visitors", num: true, render: (r: any) => <b>{signed(r.expectedIncrementalVisitors)}</b> },
          { key: "cpi", label: "₹ per incremental visitor", num: true, render: (r: any) => <>{inr(r.costPerIncrementalVisitor)}<div className="cell-sub">{r.costLabel}</div></> },
          { key: "cf", label: "Confidence", num: true, render: (r: any) => r.confidence },
          { key: "s", label: "Status", render: (r: any) => <Status s={r.status} /> },
        ]} />
        <div className="spread small" style={{ marginTop: 8 }}>
          <span>Total: 2025 {inr(tot("currentBudget"))} → plan {inr(tot("recommendedBudget"))} ({signed(tot("change"))}), net {signed(tot("expectedIncrementalVisitors"))} visitors vs 2025.</span>
          <span className="muted">Edit campaign budgets in Campaign Manager; this table recomputes.</span>
        </div>
      </Card>

      <div className="section-title">Scenario simulator and budget allocator</div>
      <ScenarioLab />
    </div>
  );
}
