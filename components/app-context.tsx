"use client";
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { api } from "@/lib/client-api";

interface ChatMsg {
  role: "user" | "assistant";
  text: string;
  answer?: any;
}

export interface Filters {
  campaigns: string[];
  segment: string;
  channel: string;
  from: string;
}
export const NO_FILTERS: Filters = { campaigns: [], segment: "", channel: "", from: "" };
export function filterQuery(f: Filters) {
  const q = new URLSearchParams();
  if (f.campaigns.length) q.set("campaigns", f.campaigns.join(","));
  if (f.segment) q.set("segment", f.segment);
  if (f.channel) q.set("channel", f.channel);
  if (f.from) q.set("from", f.from);
  const s = q.toString();
  return s ? `?${s}` : "";
}

interface AppState {
  filters: Filters;
  setFilters: (f: Filters) => void;
  asOf: string | null; // YYYY-MM-DD or null = latest
  setAsOf: (v: string | null) => void;
  version: number;
  bump: () => void;
  toast: (m: string) => void;
  chat: ChatMsg[];
  setChat: (f: (c: ChatMsg[]) => ChatMsg[]) => void;
  convState: any;
  setConvState: (s: any) => void;
  drawer: boolean;
  setDrawer: (v: boolean) => void;
}

const Ctx = createContext<AppState | null>(null);

export function AppProvider({ children }: { children: React.ReactNode }) {
  const [asOf, setAsOfState] = useState<string | null>(null);
  const [version, setVersion] = useState(0);
  const [msg, setMsg] = useState<string | null>(null);
  const [chat, setChatState] = useState<ChatMsg[]>([]);
  const [convState, setConvState] = useState<any>({});
  const [drawer, setDrawer] = useState(false);
  const [filters, setFilters] = useState<Filters>(NO_FILTERS);
  useEffect(() => {
    try {
      const v = localStorage.getItem("gc_asof");
      if (v) setAsOfState(v);
    } catch {}
  }, []);
  const setAsOf = useCallback((v: string | null) => {
    setAsOfState(v);
    try {
      if (v) localStorage.setItem("gc_asof", v);
      else localStorage.removeItem("gc_asof");
    } catch {}
  }, []);
  const toast = useCallback((m: string) => {
    setMsg(m);
    setTimeout(() => setMsg(null), 2600);
  }, []);
  const value = useMemo(
    () => ({ filters, setFilters, asOf, setAsOf, version, bump: () => setVersion((v) => v + 1), toast, chat, setChat: (f: (c: ChatMsg[]) => ChatMsg[]) => setChatState(f), convState, setConvState, drawer, setDrawer }),
    [filters, asOf, setAsOf, version, toast, chat, convState, drawer]
  );
  return (
    <Ctx.Provider value={value}>
      {children}
      {msg && <div className="toast">{msg}</div>}
    </Ctx.Provider>
  );
}

export function useApp() {
  const c = useContext(Ctx);
  if (!c) throw new Error("AppProvider missing");
  return c;
}

/** GET a JSON API with the global as-of date; refetches when as-of or data version changes. */
export function useApi<T = any>(path: string, extraDeps: unknown[] = []) {
  const { asOf, version } = useApp();
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    let live = true;
    setLoading(true);
    const sep = path.includes("?") ? "&" : "?";
    api("GET", `${path}${asOf ? `${sep}asOf=${asOf}` : ""}`)
      .then((j) => live && (setData(j), setError(null)))
      .catch((e) => live && setError(String(e.message || e)))
      .finally(() => live && setLoading(false));
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [path, asOf, version, ...extraDeps]);
  return { data, error, loading };
}

export async function send(method: string, path: string, body?: unknown, asOf?: string | null) {
  const sep = path.includes("?") ? "&" : "?";
  return api(method, `${path}${asOf ? `${sep}asOf=${asOf}` : ""}`, body);
}
