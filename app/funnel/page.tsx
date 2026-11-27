"use client";
import { useState } from "react";
import { filterQuery, useApi, useApp } from "@/components/app-context";
import { FilterBar } from "@/components/filters";
import { Banner, CAMPAIGN_HEX, Card, DataTable, Loading, num, PageHead, pct, Tag } from "@/components/ui";

function FunnelRows({ stages, highlight }: { stages: { key: string; label: string; value: number | null; conv?: string; tag?: string; note?: string; cls?: string }[]; highlight?: string }) {
  const max = Math.max(1, ...stages.map((s) => s.value ?? 0));
  return (
    <div className="funnel">
      {stages.map((s) => (
        <div key={s.key} className={`f-row ${s.cls ?? ""} ${highlight === s.key ? "bn" : ""}`} style={{ padding: "3px 6px" }}>
          <div><span className="lbl">{s.label}</span> {s.tag && <Tag t={s.tag} />}{s.note && <div className="xs muted">{s.note}</div>}</div>
          <div className="f-bar">{s.value !== null && <span style={{ width: `${(s.value / max) * 100}%` }} />}</div>
          <div className="val">{s.value === null ? "—" : num(s.value)}</div>
          <div className="conv">{s.conv ?? ""}</div>
        </div>
      ))}
    </div>
  );
}

export default function FunnelAnalysis() {
  const { filters } = useApp();
  const { data, error } = useApi<any>(`/api/funnel${filterQuery(filters)}`);
  const { data: sp } = useApi<any>("/api/sponsors");
  const [tab, setTab] = useState<"att" | "sp">("att");
  if (!data) return <Loading error={error} />;
  const f = data.overall, m = data.selected, bn = data.bottleneck;
  const filtered = filters.campaigns.length || filters.segment || filters.channel;
  const bnKey = bn.bottleneck?.key;
  const overallStages = f.stages.filter((s: any) => s.key !== "reach").map((s: any) => ({
    key: s.key,
    label: s.label,
    value: s.value,
    tag: s.tag,
    note: s.note,
    cls: s.key === "visitors" ? "ns" : s.key === "walkins" ? "alt" : "",
    conv: s.conversion !== null ? `${pct(s.conversion, s.key === "identified" ? 2 : 1)} ${s.conversionLabel ?? "from previous"}${s.dropOff ? ` · −${num(s.dropOff)}` : ""}` : "",
  }));
  const keyMap: Record<string, string> = { identified_to_registered: "registered", registered_to_confirmed: "confirmed", confirmed_to_came: "came" };
  const selStages = [
    { key: "identified", label: "Identified people", value: m.identified },
    { key: "registered", label: "Registered", value: m.registered, conv: `${pct(m.regConversion)} of identified` },
    { key: "confirmed", label: "Confirmed", value: m.confirmed, conv: `${pct(m.confirmRate)} of registered` },
    { key: "came", label: "Came (from registrations)", value: f.stages.find((x: any) => x.key === "visitors")?.value === null ? null : m.came, conv: m.showUp !== null ? `${pct(m.showUp)} of confirmed` : "not observable yet", cls: "ns" },
  ];
  return (
    <div className="stack">
      <PageHead title="Funnel Analysis" desc="Where people (and sponsors) drop out between stages, and which stage costs the most visitors. Counts are distinct external people; status is the latest version on or before the reporting date." />
      <div className="tabs" data-tour="fn-tabs">
        <button className={tab === "att" ? "on" : ""} onClick={() => setTab("att")}>Attendee funnel</button>
        <button className={tab === "sp" ? "on" : ""} onClick={() => setTab("sp")}>Sponsor funnel</button>
      </div>
      {tab === "att" ? (
        <>
          <FilterBar options={data.filters} label={data.selection.label} showFrom={false} />
          <div className="grid g21">
            <Card tour="fn-main" title={<>{filtered ? "Selected campaigns" : "Full attendee funnel"} <Tag t="CALCULATED" /></>} sub={filtered ? "Stage conversion for the filtered campaigns" : "Volume, conversion from the previous stage and drop-off"}>
              {filtered ? <FunnelRows stages={selStages} highlight={bnKey ? keyMap[bnKey] : undefined} /> : <FunnelRows stages={overallStages} highlight={bnKey ? keyMap[bnKey] : undefined} />}
              <p className="hint" style={{ marginTop: 10 }}>Platform reach ({num(f.stages.find((s: any) => s.key === "reach")?.value)}) is not unique people and is not used as a denominator. Status counts: {Object.entries(f.statusCounts).map(([k, v]) => `${k} ${v}`).join(" · ")}.</p>
            </Card>
            <Card tour="fn-bottleneck" title={<>Bottleneck <Tag t="CALCULATED" /></>} sub="Stage with the most people recoverable if every channel matched the best one">
              {bn.bottleneck ? (
                <div className="stack tight">
                  <Banner kind="warn"><b>{bn.bottleneck.label}</b>: {pct(bn.bottleneck.rate)} overall vs {pct(bn.bottleneck.benchmark)} for {bn.bottleneck.benchmarkCampaign}. About <b>{num(bn.bottleneck.recoverable)}</b> people recoverable.</Banner>
                  <div className="small"><b>Where the loss concentrates</b></div>
                  {bn.bottleneck.drivers.map((d: any) => (
                    <div key={d.id} className="spread small"><span className="row" style={{ gap: 6 }}><span style={{ width: 8, height: 8, borderRadius: 2, background: CAMPAIGN_HEX[d.id] }} />{d.name}</span><span>{pct(d.rate)} · ~{num(d.lostVsBenchmark)} people</span></div>
                  ))}
                  <p className="hint">{bn.method}</p>
                </div>
              ) : <p className="muted">Not enough data.</p>}
            </Card>
          </div>
          <Card title={<>Stage conversion by campaign <Tag t="CALCULATED" /></>} sub="Sort to find the weakest stage per channel">
            <DataTable
              rows={data.campaigns}
              rowKey={(c: any) => c.campaignId}
              initialSort="show"
              initialDir="asc"
              cols={[
                { key: "name", label: "Campaign", sort: (c: any) => c.name, render: (c: any) => <span className="row" style={{ gap: 6 }}><span style={{ width: 8, height: 8, borderRadius: 2, background: CAMPAIGN_HEX[c.campaignId] }} /><b>{c.name}</b></span> },
                { key: "id", label: "Identified", num: true, sort: (c: any) => c.identified, render: (c: any) => num(c.identified) },
                { key: "reg", label: "Registered", num: true, sort: (c: any) => c.registrations, render: (c: any) => num(c.registrations) },
                { key: "r1", label: "Identified → registered", num: true, sort: (c: any) => (c.identified ? c.registrations / c.identified : null), render: (c: any) => pct(c.identified ? c.registrations / c.identified : null) },
                { key: "conf", label: "Confirmed", num: true, sort: (c: any) => c.confirmed, render: (c: any) => num(c.confirmed) },
                { key: "r2", label: "Registered → confirmed", num: true, sort: (c: any) => (c.registrations ? c.confirmed / c.registrations : null), render: (c: any) => pct(c.registrations ? c.confirmed / c.registrations : null) },
                { key: "vis", label: "Visitors", num: true, sort: (c: any) => c.visitors, render: (c: any) => (c.visitors === null ? "—" : num(c.visitors)) },
                { key: "show", label: "Confirmed → came", num: true, sort: (c: any) => c.confirmedToCame, render: (c: any) => pct(c.confirmedToCame) },
                { key: "bro", label: "Brochure share", num: true, sort: (c: any) => c.brochureShare, render: (c: any) => pct(c.brochureShare) },
              ]}
            />
          </Card>
          <Card title="All stage benchmarks">
            <DataTable
              rows={bn.stages}
              rowKey={(s: any) => s.key}
              rowClass={(s: any) => (s.key === bnKey ? "hl" : "")}
              cols={[
                { key: "label", label: "Stage", render: (s: any) => <b>{s.label}</b> },
                { key: "rate", label: "Overall rate", num: true, render: (s: any) => pct(s.rate) },
                { key: "bench", label: "Best campaign", num: true, render: (s: any) => <>{pct(s.benchmark)} <span className="muted xs">{s.benchmarkCampaign}</span></> },
                { key: "lost", label: "Lost at stage", num: true, render: (s: any) => num(s.lost) },
                { key: "rec", label: "Recoverable", num: true, render: (s: any) => <b>{num(s.recoverable)}</b> },
              ]}
            />
          </Card>
        </>
      ) : !sp ? <Loading /> : (
        <div className="grid g21">
          <Card title={<>Sponsor funnel <Tag t="CALCULATED" /></>} sub={`Distinct companies, as of ${sp.asOf.slice(0, 10)}`}>
            <FunnelRows stages={sp.funnel.map((s: any, i: number) => ({ key: s.key, label: s.label, value: s.value, cls: s.key === "won" ? "ns" : "", conv: i ? `${pct(sp.funnel[i - 1].value ? s.value / sp.funnel[i - 1].value : null)} of previous` : "" }))} />
            <p className="hint" style={{ marginTop: 10 }}>{sp.definitions.interested} Qualified = latest brand-qualification status is "qualified". Signed = latest opportunity stage is partner_confirmed. Cash collected is not recorded.</p>
          </Card>
          <Card title="Stage win rates" sub="Share of closed opportunities that reached the stage and were won">
            <DataTable rows={sp.stages.filter((s: any) => !["partner_confirmed", "lost"].includes(s.key))} rowKey={(s: any) => s.key} cols={[
              { key: "s", label: "Stage", render: (s: any) => s.stage },
              { key: "c", label: "Open now", num: true, render: (s: any) => num(s.count) },
              { key: "w", label: "Win rate", num: true, render: (s: any) => (s.winRate === null ? "n/a" : pct(s.winRate)) },
              { key: "n", label: "Closed n", num: true, render: (s: any) => num(s.winRateN) },
            ]} />
            <p className="hint" style={{ marginTop: 8 }}>Win rates are similar across stages because most closed deals in this dataset passed through every stage; with only {num(sp.counts.won + sp.counts.lost)} closed opportunities, treat them as directional.</p>
          </Card>
        </div>
      )}
    </div>
  );
}
