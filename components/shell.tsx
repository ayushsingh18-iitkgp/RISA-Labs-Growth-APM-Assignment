"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { AppProvider, useApp } from "./app-context";
import { api } from "@/lib/client-api";
import { onDbProgress } from "@/lib/db-browser";
import { CopilotChat } from "./copilot";

const NAV = [
  ["/", "Command Center"],
  ["/campaigns", "Campaigns"],
  ["/bets", "Bets & Budget"],
  ["/scenarios", "Scenarios"],
  ["/experiments", "Experiments"],
  ["/tasks", "Execution"],
  ["/copilot", "AI Copilot"],
  ["/data", "Data & Governance"],
];

function Inner({ children }: { children: React.ReactNode }) {
  const path = usePathname();
  const { asOf, setAsOf, drawer, setDrawer } = useApp();
  const [meta, setMeta] = useState<any>(null);
  const [boot, setBoot] = useState<string>("Starting…");
  const [bootErr, setBootErr] = useState<string | null>(null);
  const { version } = useApp();
  useEffect(() => {
    onDbProgress((m) => setBoot(m));
    api("GET", "/api/meta").then((m) => { setMeta(m); setBoot(""); }).catch((e) => setBootErr(String(e.message || e)));
  }, [version]);
  const start = meta?.event?.history_start?.slice(0, 10);
  const end = meta?.event?.history_end?.slice(0, 10);
  return (
    <div className="shell">
      <nav className="side">
        <div className="brand">CampusFest Growth Center</div>
        <div className="sub">Bengaluru · Attendee growth</div>
        {NAV.map(([href, label]) => (
          <Link key={href} href={href} className={path === href ? "active" : ""}>{label}</Link>
        ))}
        <div className="foot">
          North star: unique verified external visitors.<br />
          DB: Postgres in your browser (PGlite) · LLM: {meta?.llm ?? "off (grounded rules)"}
        </div>
      </nav>
      <main className="main">
        <div className="topbar">
          <div className="small muted">Data: {meta?.event?.event_name ?? "…"} (fictional source) · every number recomputed from live tables</div>
          <div className="asof">
            <span className="small"><b>As of</b></span>
            <input type="date" value={asOf ?? end ?? ""} min={start} max={end} onChange={(e) => setAsOf(e.target.value || null)} />
            <button className="ghost" onClick={() => setAsOf(null)} title="Latest data">Latest</button>
          </div>
        </div>
        {bootErr ? (
          <div className="card"><b>Could not start the embedded database.</b><p className="small">{bootErr}</p><p className="small muted">Use a recent Chrome, Edge or Firefox. If you are in a private window, IndexedDB may be blocked.</p></div>
        ) : !meta ? (
          <div className="card"><b>Preparing the Growth Center…</b><p className="small muted">{boot || "Starting…"}</p><p className="small muted">Everything runs in your browser: a real Postgres database (PGlite) is loaded with the unchanged CampusFest datasets. Later visits are instant, and your edits are saved in this browser.</p></div>
        ) : (
          children
        )}
      </main>
      {path !== "/copilot" && !drawer && <button className="fab" onClick={() => setDrawer(true)}>Ask the Copilot</button>}
      {drawer && path !== "/copilot" && (
        <div className="drawer">
          <div className="spread" style={{ padding: "10px 12px", borderBottom: "1px solid var(--line)" }}>
            <h3>AI Growth Copilot</h3>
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
      <Inner>{children}</Inner>
    </AppProvider>
  );
}
