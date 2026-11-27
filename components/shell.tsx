"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { BarChart3, Bot, Briefcase, CalendarDays, Clock, Database, Filter, FlaskConical, Gauge, Handshake, LayoutDashboard, ListChecks, MapPin, Megaphone, RotateCcw, Sparkles, Target, Wallet } from "lucide-react";
import { AppProvider, useApp } from "./app-context";
import { api } from "@/lib/client-api";
import { onDbProgress } from "@/lib/db-browser";
import { CopilotChat } from "./copilot";
import { TourButton, TourPrompt, TourProvider } from "./tour/tour";
import { date, StatusPill } from "./ui";

const NAV: { group: string; items: [string, string, any][] }[] = [
  { group: "Overview", items: [["/", "Executive Overview", LayoutDashboard], ["/analytics", "Growth Analytics", BarChart3], ["/funnel", "Funnel Analysis", Filter]] },
  { group: "Growth", items: [["/sponsors", "Sponsor Intelligence", Handshake], ["/campaigns", "Campaign Performance", Megaphone], ["/experiments", "Growth Experiments", FlaskConical], ["/budget", "Budget & ROI", Wallet]] },
  { group: "Execution", items: [["/manager", "Campaign Manager", Briefcase], ["/tasks", "Tasks & Execution", ListChecks]] },
  { group: "Intelligence", items: [["/analyst", "RISA Growth Analyst", Sparkles], ["/data", "Data & Governance", Database]] },
];

function Header({ meta }: { meta: any }) {
  const { asOf, setAsOf, version } = useApp();
  const [st, setSt] = useState<any>(null);
  useEffect(() => {
    api("GET", `/api/status${asOf ? `?asOf=${asOf}` : ""}`).then(setSt).catch(() => setSt(null));
  }, [asOf, version]);
  const start = meta?.event?.history_start?.slice(0, 10);
  const end = meta?.event?.history_end?.slice(0, 10);
  return (
    <header className="header">
      <div className="top">
        <div className="title">
          <h1 style={{ fontSize: 18 }}>{meta?.event?.event_name ?? "CampusFest"} · Growth Command Center</h1>
          <div className="meta">
            <span><MapPin />{meta?.city ?? "Bengaluru"}</span>
            <span title="Campaign period: first recorded activity to event start"><CalendarDays />Campaign {date(st?.campaignStart ?? start)} → {date(st?.eventStart)} · Event {date(st?.eventStart)}–{date(st?.eventEnd)}</span>
            <span title="All numbers use only rows on or before this date"><Target />Reporting date {date(st?.asOf ?? end)}</span>
            <span title="Last change recorded in the decision log (edits made in this browser), or when the source data was loaded"><Clock />{meta?.lastUpdate ? `${meta.lastUpdateKind} ${String(meta.lastUpdate).replace("T", " ").slice(0, 16)}` : "Source data"}</span>
          </div>
        </div>
        <div className="ctrl">
          <TourButton />
          {st && <span data-tour="status" title={`Status basis: ${st.basis}`}><StatusPill status={st.status} tone={st.tone} /></span>}
          <div className="datebox" data-tour="asof">
            <Gauge size={14} />
            As of
            <input type="date" aria-label="Reporting date" value={asOf ?? end ?? ""} min={start} max={end} onChange={(e) => setAsOf(e.target.value || null)} />
            <button className="ghost sm" onClick={() => setAsOf(null)} title="Use the latest data"><RotateCcw size={13} />Latest</button>
          </div>
        </div>
      </div>
    </header>
  );
}

function Inner({ children }: { children: React.ReactNode }) {
  const path = usePathname();
  const norm = path.replace(/\/+$/, "") || "/";
  const { drawer, setDrawer, version } = useApp();
  const [meta, setMeta] = useState<any>(null);
  const [boot, setBoot] = useState<string>("Starting…");
  const [bootErr, setBootErr] = useState<string | null>(null);
  useEffect(() => {
    onDbProgress((m) => setBoot(m));
    api("GET", "/api/meta").then((m) => { setMeta(m); setBoot(""); }).catch((e) => setBootErr(String(e.message || e)));
  }, [version]);
  const active = (href: string) => (href === "/" ? norm === "/" : norm.endsWith(href));
  return (
    <div className="shell">
      <nav className="side" aria-label="Main">
        <div className="brand"><div className="logo">R</div><div><b>RISA Growth</b><span>Command Center</span></div></div>
        <div data-tour="nav">
        {NAV.map((g) => (
          <div key={g.group}>
            <div className="grp">{g.group}</div>
            {g.items.map(([href, label, I]) => (
              <Link key={href} href={href} className={active(href) ? "active" : ""}><I />{label}</Link>
            ))}
          </div>
        ))}
        </div>
        <div className="foot">
          North star: unique verified external visitors.<br />
          Database: Postgres in your browser (PGlite).<br />
          Analyst: {meta?.llm ? `Gemini (${meta.llm}) + tools` : "grounded rules"}.
        </div>
      </nav>
      <main className="main">
        {bootErr ? (
          <div className="boot card"><h2>Could not start the embedded database</h2><p className="small" style={{ marginTop: 8 }}>{bootErr}</p><p className="small muted" style={{ marginTop: 8 }}>Use a recent Chrome, Edge or Firefox. In a private window IndexedDB may be blocked.</p></div>
        ) : !meta ? (
          <div className="boot card"><h2>Preparing the Command Center…</h2><p className="small muted" style={{ marginTop: 8 }}>{boot || "Starting…"}</p><p className="small muted" style={{ marginTop: 8 }}>A real Postgres database (PGlite) is loading the unchanged CampusFest attendee and sponsor datasets in your browser. Later visits are instant and your edits are saved here.</p></div>
        ) : (
          <>
            <Header meta={meta} />
            {children}
            <TourPrompt />
          </>
        )}
      </main>
      {meta && !norm.endsWith("/analyst") && !drawer && <button className="fab" data-tour="fab" onClick={() => setDrawer(true)}><Bot size={16} />Ask RISA Analyst</button>}
      {drawer && !norm.endsWith("/analyst") && (
        <div className="drawer" role="dialog" aria-label="RISA Growth Analyst">
          <div className="spread" style={{ padding: "12px 16px", borderBottom: "1px solid var(--line)" }}>
            <h3 className="row" style={{ gap: 6 }}><Sparkles size={16} color="#2563eb" />RISA Growth Analyst</h3>
            <button className="ghost" onClick={() => setDrawer(false)}>Close</button>
          </div>
          <CopilotChat compact />
        </div>
      )}
    </div>
  );
}

export function Shell({ children }: { children: React.ReactNode }) {
  return (
    <AppProvider>
      <TourProvider>
        <Inner>{children}</Inner>
      </TourProvider>
    </AppProvider>
  );
}
