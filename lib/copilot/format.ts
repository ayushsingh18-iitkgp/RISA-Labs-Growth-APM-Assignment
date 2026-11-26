export const inr = (v: number | null | undefined) =>
  v === null || v === undefined || !Number.isFinite(v) ? "n/a" : `₹${Math.round(v).toLocaleString("en-IN")}`;
export const num = (v: number | null | undefined, d = 0) =>
  v === null || v === undefined || !Number.isFinite(v) ? "n/a" : (Number(v.toFixed(d)) || 0).toLocaleString("en-IN", { maximumFractionDigits: d, minimumFractionDigits: d });
export const pct = (v: number | null | undefined, d = 1) =>
  v === null || v === undefined || !Number.isFinite(v) ? "n/a" : `${(v * 100).toFixed(d)}%`;
export const signed = (v: number, d = 0) => `${v >= 0 ? "+" : "−"}${num(Math.abs(v), d)}`;
