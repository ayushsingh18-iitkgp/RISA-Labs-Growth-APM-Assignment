"use client";
export const inr = (v: number | null | undefined) => (v === null || v === undefined || !Number.isFinite(v) ? "n/a" : `₹${Math.round(v).toLocaleString("en-IN")}`);
export const num = (v: number | null | undefined, d = 0) => (v === null || v === undefined || !Number.isFinite(v) ? "n/a" : (Number(v.toFixed(d)) || 0).toLocaleString("en-IN", { maximumFractionDigits: d, minimumFractionDigits: d }));
export const pct = (v: number | null | undefined, d = 1) => (v === null || v === undefined || !Number.isFinite(v) ? "n/a" : `${(v * 100).toFixed(d)}%`);
export const signed = (v: number | null | undefined, d = 0) => (v === null || v === undefined || !Number.isFinite(v) ? "n/a" : `${v >= 0 ? "+" : "−"}${num(Math.abs(v), d)}`);

const STATUS_LABEL: Record<string, string> = { SCALE: "🟢 SCALE", CHANGE: "🟡 CHANGE", STOP: "🔴 STOP", INSUFFICIENT_DATA: "⚪ INSUFFICIENT DATA", TEST: "🟡 TEST" };
export function Status({ s }: { s: string }) {
  return <span className={`badge b-${s}`}>{STATUS_LABEL[s] ?? s}</span>;
}
export function Sev({ s }: { s: string }) {
  return <span className={`badge b-${s}`}>{s.toUpperCase()}</span>;
}
export function Tag({ t }: { t: string }) {
  return <span className={`tag tag-${t}`}>{t}</span>;
}
export function Card({ title, right, children, className = "" }: { title?: React.ReactNode; right?: React.ReactNode; children: React.ReactNode; className?: string }) {
  return (
    <section className={`card ${className}`}>
      {(title || right) && (
        <div className="spread" style={{ marginBottom: 10 }}>
          {title ? <h2 style={{ margin: 0 }}>{title}</h2> : <span />}
          {right}
        </div>
      )}
      {children}
    </section>
  );
}
export function Stat({ label, value, sub, small, tag }: { label: string; value: React.ReactNode; sub?: React.ReactNode; small?: boolean; tag?: string }) {
  return (
    <div className="stat">
      <span className="l">
        {label} {tag && <Tag t={tag} />}
      </span>
      <span className={`v ${small ? "sm" : ""}`}>{value}</span>
      {sub && <span className="l">{sub}</span>}
    </div>
  );
}
export function Loading({ error }: { error?: string | null }) {
  return <div className="card muted">{error ? `Error: ${error}` : "Computing from live tables…"}</div>;
}
export function Modelled({ children }: { children?: React.ReactNode }) {
  return <div className="banner violet">MODELLED SCENARIO — NOT OBSERVED DATA{children ? <span style={{ fontWeight: 400 }}> · {children}</span> : null}</div>;
}
