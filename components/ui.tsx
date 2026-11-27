"use client";
import { useMemo, useState } from "react";
import { AlertTriangle, ArrowDownRight, ArrowUpRight, Info, Minus, ChevronDown, ChevronUp, CheckCircle2, XCircle, CircleDashed, FlaskConical } from "lucide-react";

export const inr = (v: number | null | undefined) => (v === null || v === undefined || !Number.isFinite(v) ? "n/a" : `₹${Math.round(v).toLocaleString("en-IN")}`);
export const inrShort = (v: number | null | undefined) => {
  if (v === null || v === undefined || !Number.isFinite(v)) return "n/a";
  const a = Math.abs(v);
  if (a >= 1e7) return `₹${(v / 1e7).toFixed(2)}Cr`;
  if (a >= 1e5) return `₹${(v / 1e5).toFixed(2)}L`;
  if (a >= 1e3) return `₹${(v / 1e3).toFixed(1)}k`;
  return `₹${Math.round(v)}`;
};
export const num = (v: number | null | undefined, d = 0) => (v === null || v === undefined || !Number.isFinite(v) ? "n/a" : (Number(v.toFixed(d)) || 0).toLocaleString("en-IN", { maximumFractionDigits: d, minimumFractionDigits: d }));
export const pct = (v: number | null | undefined, d = 1) => (v === null || v === undefined || !Number.isFinite(v) ? "n/a" : `${(v * 100).toFixed(d)}%`);
export const signed = (v: number | null | undefined, d = 0) => (v === null || v === undefined || !Number.isFinite(v) ? "n/a" : `${v >= 0 ? "+" : "−"}${num(Math.abs(v), d)}`);
export const date = (v: string | null | undefined) => (v ? new Date(String(v).slice(0, 10) + "T00:00:00Z").toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }) : "n/a");

/** Fixed categorical colour per campaign (identity follows the entity, never its rank). */
export const CAMPAIGN_COLOR: Record<string, string> = { C01: "var(--s1)", C02: "var(--s2)", C03: "var(--s3)", C04: "var(--s4)", C05: "var(--s5)", C06: "var(--s6)", C07: "var(--s7)", N01: "var(--s8)" };
export const CAMPAIGN_HEX: Record<string, string> = { C01: "#257de0", C02: "#f47230", C03: "#00b894", C04: "#f2a600", C05: "#ee7fac", C06: "#008a17", C07: "#6a4ce2", N01: "#ec4647" };
export const CHANNEL_CAMPAIGN: Record<string, string> = { ambassadors: "C01", paid_social: "C02", creators: "C03", college_partners: "C04", referrals: "C05", organic: "C06", community: "C07" };
export const CHART = { primary: "#257de0", secondary: "#0f172a", muted: "#94a3b8", grid: "#eef1f5", axis: "#64748b" };

const STATUS_ICON: Record<string, any> = { SCALE: CheckCircle2, OPTIMIZE: AlertTriangle, STOP: XCircle, INSUFFICIENT_DATA: CircleDashed, TEST: FlaskConical };
const STATUS_LABEL: Record<string, string> = { SCALE: "Scale", OPTIMIZE: "Optimize", STOP: "Stop", INSUFFICIENT_DATA: "Insufficient data", TEST: "Test" };
export function Status({ s }: { s: string }) {
  const I = STATUS_ICON[s];
  return <span className={`badge b-${s}`}>{I && <I />}{STATUS_LABEL[s] ?? s}</span>;
}
export function Sev({ s }: { s: string }) {
  return <span className={`badge b-${s}`}>{s.toUpperCase()}</span>;
}
export function Badge({ k, children }: { k: string; children: React.ReactNode }) {
  return <span className={`badge b-${k.split(" ")[0]}`}>{children}</span>;
}
const TAG_LABEL: Record<string, string> = { NOT_RECORDED: "Not recorded", DERIVED: "Derived", SIMULATED: "Simulated" };
export function Tag({ t }: { t: string }) {
  return <span className={`tag tag-${t}`} title={TAG_TITLE[t]}>{TAG_LABEL[t] ?? t}</span>;
}
const TAG_TITLE: Record<string, string> = {
  OBSERVED: "Read directly from the source tables",
  CALCULATED: "Computed from source rows with a stated formula",
  MODELLED: "Model estimate (forecast / scenario), not observed",
  ASSUMED: "Assumption, editable in Data & Governance",
  EXTERNAL: "External benchmark",
  DECISION: "A product decision or threshold",
  DERIVED: "Rule-based label derived from the data (rule shown on the page)",
  NOT_RECORDED: "The dataset does not contain this field",
  SIMULATED: "Simulated value, not from the dataset",
};

export function Card({ title, sub, right, children, className = "", id, tour }: { title?: React.ReactNode; sub?: React.ReactNode; right?: React.ReactNode; children: React.ReactNode; className?: string; id?: string; tour?: string }) {
  return (
    <section className={`card ${className}`} id={id} data-tour={tour}>
      {(title || right) && (
        <div className="card-head">
          <div>
            {title && <h2>{title}</h2>}
            {sub && <div className="sub">{sub}</div>}
          </div>
          {right}
        </div>
      )}
      {children}
    </section>
  );
}
export function PageHead({ title, desc, right }: { title: string; desc?: React.ReactNode; right?: React.ReactNode }) {
  return (
    <div className="page-head">
      <div>
        <h1>{title}</h1>
        {desc && <p>{desc}</p>}
      </div>
      {right}
    </div>
  );
}
export function Stat({ label, value, sub, small, tag }: { label: string; value: React.ReactNode; sub?: React.ReactNode; small?: boolean; tag?: string }) {
  return (
    <div className="kpi" style={{ padding: 0 }}>
      <span className="k-label">{label} {tag && <Tag t={tag} />}</span>
      <span className="k-val" style={small ? { fontSize: 19 } : undefined}>{value}</span>
      {sub && <span className="k-sub">{sub}</span>}
    </div>
  );
}
export function Progress({ value, tone, lg }: { value: number | null | undefined; tone?: "go" | "mid" | "stop" | "blue"; lg?: boolean }) {
  const w = Math.max(0, Math.min(1, value ?? 0)) * 100;
  return <div className={`progress ${tone ?? ""} ${lg ? "lg" : ""}`} role="progressbar" aria-valuenow={Math.round(w)} aria-valuemin={0} aria-valuemax={100}><span style={{ width: `${w}%` }} /></div>;
}
/** Change vs previous period. goodWhen = "up" | "down" decides the colour. */
export function Delta({ now, prev, goodWhen = "up", fmt = (v: number) => signed(v), asPct = false }: { now: number | null | undefined; prev: number | null | undefined; goodWhen?: "up" | "down"; fmt?: (v: number) => string; asPct?: boolean }) {
  if (now === null || now === undefined || prev === null || prev === undefined || !Number.isFinite(now) || !Number.isFinite(prev)) return <span className="delta flat"><Minus />no prior</span>;
  const d = now - prev;
  if (Math.abs(d) < 1e-9) return <span className="delta flat"><Minus />no change</span>;
  const good = goodWhen === "up" ? d > 0 : d < 0;
  const label = asPct && prev !== 0 ? `${d >= 0 ? "+" : "−"}${Math.abs((d / Math.abs(prev)) * 100).toFixed(1)}%` : fmt(d);
  return <span className={`delta ${good ? "up" : "down"}`}>{d > 0 ? <ArrowUpRight /> : <ArrowDownRight />}{label}</span>;
}
export function Sparkline({ data, color = CHART.primary, w = 96, h = 30 }: { data: (number | null)[]; color?: string; w?: number; h?: number }) {
  const pts = data.map((v, i) => [i, v] as const).filter((p): p is readonly [number, number] => p[1] !== null && Number.isFinite(p[1]));
  if (pts.length < 2) return <svg className="spark" width={w} height={h} aria-hidden />;
  const xs = data.length - 1 || 1;
  const vals = pts.map((p) => p[1]);
  const mn = Math.min(...vals), mx = Math.max(...vals);
  const y = (v: number) => (mx === mn ? h / 2 : h - 3 - ((v - mn) / (mx - mn)) * (h - 6));
  const d = pts.map(([i, v], k) => `${k ? "L" : "M"}${((i / xs) * (w - 4) + 2).toFixed(1)},${y(v).toFixed(1)}`).join(" ");
  const last = pts[pts.length - 1];
  return (
    <svg className="spark" width={w} height={h} viewBox={`0 0 ${w} ${h}`} aria-hidden>
      <path d={d} fill="none" stroke={color} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
      <circle cx={(last[0] / xs) * (w - 4) + 2} cy={y(last[1])} r={2.5} fill={color} />
    </svg>
  );
}
export function KpiCard({ icon: I, label, value, tag, sub, progress, tone, delta, spark, sparkColor, title }: { icon?: any; label: string; value: React.ReactNode; tag?: string; sub?: React.ReactNode; progress?: number | null; tone?: "go" | "mid" | "stop" | "blue"; delta?: React.ReactNode; spark?: (number | null)[]; sparkColor?: string; title?: string }) {
  return (
    <div className="card kpi" title={title}>
      <div className="k-top">
        <span className="k-label">{I && <I />}{label}</span>
        {tag && <Tag t={tag} />}
      </div>
      <div className="k-row">
        <span className="k-val">{value}</span>
        {spark && <Sparkline data={spark} color={sparkColor} />}
      </div>
      {progress !== undefined && <Progress value={progress} tone={tone} />}
      <div className="spread" style={{ gap: 6 }}>
        <span className="k-sub">{sub}</span>
        {delta}
      </div>
    </div>
  );
}
export function StatusPill({ status, tone }: { status: string; tone: string }) {
  return <span className={`status-pill ${tone}`}><span className="dot" />{status}</span>;
}
export function Banner({ kind = "info", children }: { kind?: "info" | "warn" | "violet" | "danger" | "ok"; children: React.ReactNode }) {
  return <div className={`banner ${kind}`}>{kind === "warn" || kind === "danger" ? <AlertTriangle /> : <Info />}<div>{children}</div></div>;
}
export function Loading({ error }: { error?: string | null }) {
  if (error) return <Banner kind="danger">Error: {error}</Banner>;
  return (
    <div className="stack">
      <div className="grid g4">{[0, 1, 2, 3].map((i) => <div key={i} className="skeleton" style={{ height: 110 }} />)}</div>
      <div className="skeleton" style={{ height: 280 }} />
    </div>
  );
}
export function Modelled({ children }: { children?: React.ReactNode }) {
  return <Banner kind="violet"><b>Modelled estimate, not observed data</b>{children ? <> · {children}</> : null}</Banner>;
}
export function Legend({ items }: { items: { label: string; color: string; dash?: boolean }[] }) {
  return <div className="legend">{items.map((i) => <span key={i.label}><i className={i.dash ? "dash" : ""} style={{ background: i.color }} />{i.label}</span>)}</div>;
}

/* ---------------- sortable / filterable table ---------------- */
export interface Col<T> {
  key: string;
  label: React.ReactNode;
  num?: boolean;
  sort?: (r: T) => number | string | null;
  render: (r: T) => React.ReactNode;
  width?: number;
}
export function DataTable<T>({ rows, cols, initialSort, initialDir = "desc", rowKey, empty = "No rows match the filters.", maxHeight, rowClass }: { rows: T[]; cols: Col<T>[]; initialSort?: string; initialDir?: "asc" | "desc"; rowKey: (r: T) => string; empty?: string; maxHeight?: number; rowClass?: (r: T) => string }) {
  const [sk, setSk] = useState(initialSort);
  const [dir, setDir] = useState<"asc" | "desc">(initialDir);
  const sorted = useMemo(() => {
    const c = cols.find((x) => x.key === sk);
    if (!c?.sort) return rows;
    const get = c.sort;
    return [...rows].sort((a, b) => {
      const x = get(a), y = get(b);
      if (x === null || x === undefined) return 1;
      if (y === null || y === undefined) return -1;
      const r = typeof x === "number" && typeof y === "number" ? x - y : String(x).localeCompare(String(y));
      return dir === "asc" ? r : -r;
    });
  }, [rows, cols, sk, dir]);
  return (
    <div className="tbl-wrap" style={maxHeight ? { maxHeight, overflowY: "auto" } : undefined}>
      <table className="t">
        <thead>
          <tr>
            {cols.map((c) => (
              <th key={c.key} className={`${c.num ? "n" : ""} ${c.sort ? "sortable" : ""}`} style={c.width ? { width: c.width } : undefined} onClick={() => { if (!c.sort) return; if (sk === c.key) setDir(dir === "asc" ? "desc" : "asc"); else { setSk(c.key); setDir(c.num ? "desc" : "asc"); } }}>
                {c.label}{sk === c.key && c.sort ? (dir === "asc" ? <ChevronUp size={12} style={{ verticalAlign: -2 }} /> : <ChevronDown size={12} style={{ verticalAlign: -2 }} />) : null}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {sorted.length === 0 ? (
            <tr><td colSpan={cols.length} className="empty">{empty}</td></tr>
          ) : (
            sorted.map((r) => (
              <tr key={rowKey(r)} className={rowClass?.(r)}>
                {cols.map((c) => <td key={c.key} className={c.num ? "n" : ""}>{c.render(r)}</td>)}
              </tr>
            ))
          )}
        </tbody>
      </table>
    </div>
  );
}

/** Shared recharts tooltip styling. */
export const tooltipStyle = { contentStyle: { borderRadius: 10, border: "1px solid #e2e8f0", fontSize: 12, boxShadow: "0 10px 30px rgba(15,23,42,.12)" }, cursor: { stroke: "#cbd5e1", strokeWidth: 1 } } as const;
export const barTooltipStyle = { contentStyle: tooltipStyle.contentStyle, cursor: { fill: "rgba(37,99,235,0.06)" } } as const;
export const axisProps = { fontSize: 11, stroke: CHART.axis, tickLine: false, axisLine: { stroke: "#e2e8f0" } } as const;
