"use client";
import { X } from "lucide-react";
import { NO_FILTERS, useApp } from "./app-context";
import { CAMPAIGN_COLOR } from "./ui";

export interface FilterOptions {
  campaigns: { id: string; name: string; channel: string }[];
  segments: { id: string; name: string }[];
  channels: string[];
}

const chLabel = (c: string) => c.replace(/_/g, " ").replace(/^\w/, (m) => m.toUpperCase());

/** Global filters: campaign (multi), growth segment (bet), channel, trend start date. Shared by every page that uses them. */
export function FilterBar({ options, label, showFrom = true, minDate, maxDate }: { options: FilterOptions | null | undefined; label?: string; showFrom?: boolean; minDate?: string; maxDate?: string }) {
  const { filters, setFilters } = useApp();
  if (!options) return null;
  const active = filters.campaigns.length || filters.segment || filters.channel || filters.from;
  const toggle = (id: string) => setFilters({ ...filters, campaigns: filters.campaigns.includes(id) ? filters.campaigns.filter((x) => x !== id) : [...filters.campaigns, id] });
  return (
    <div className="filters" role="region" aria-label="Filters" data-tour="filters">
      <div style={{ flex: "1 1 420px" }}>
        <div className="xs muted" style={{ fontWeight: 550, marginBottom: 4 }}>Campaigns {filters.campaigns.length ? `(${filters.campaigns.length})` : "(all)"}</div>
        <div className="row" style={{ gap: 6 }}>
          {options.campaigns.map((c) => (
            <button key={c.id} type="button" className={`chip ${filters.campaigns.includes(c.id) ? "on" : ""}`} onClick={() => toggle(c.id)} aria-pressed={filters.campaigns.includes(c.id)}>
              <span className="sw" style={{ background: CAMPAIGN_COLOR[c.id] }} />{c.name}
            </button>
          ))}
        </div>
      </div>
      <label>Growth segment (bet)
        <select value={filters.segment} onChange={(e) => setFilters({ ...filters, segment: e.target.value })}>
          <option value="">All segments</option>
          {options.segments.map((s) => <option key={s.id} value={s.id}>{s.id} · {s.name}</option>)}
        </select>
      </label>
      <label>Channel
        <select value={filters.channel} onChange={(e) => setFilters({ ...filters, channel: e.target.value })}>
          <option value="">All channels</option>
          {options.channels.map((c) => <option key={c} value={c}>{chLabel(c)}</option>)}
        </select>
      </label>
      {showFrom && (
        <label>Trend from
          <input type="date" value={filters.from} min={minDate} max={maxDate} onChange={(e) => setFilters({ ...filters, from: e.target.value })} />
        </label>
      )}
      {active ? <button type="button" className="ghost" onClick={() => setFilters(NO_FILTERS)}><X size={14} />Clear</button> : null}
      {label && <div className="xs muted" style={{ flexBasis: "100%" }}>{label}</div>}
    </div>
  );
}
