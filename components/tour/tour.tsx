"use client";
/**
 * Guided product tour for the Growth Command Center.
 * - Dependency-free spotlight: dims the page, highlights the target, keeps it clickable ("Try it" steps).
 * - Crosses pages with the Next.js router and waits for each page's data to render its target.
 * - Full tour, single chapter, or "this page"; progress and finished chapters persist in localStorage.
 * - Keyboard: → next, ← back, Esc exit, ? opens the tour menu.
 */
import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { ArrowLeft, ArrowRight, Check, Compass, Lightbulb, MapPinned, PlayCircle, RotateCcw, X } from "lucide-react";
import { useApp } from "../app-context";
import { CHAPTERS, normRoute, STEPS, stepsFor, stepsForRoute, type TourStep } from "./steps";

const LS_SEEN = "gc_tour_seen_v1"; // "done" | "dismissed"
const LS_PROGRESS = "gc_tour_progress_v1"; // { mode, index } for the full tour
const LS_CHAPTERS = "gc_tour_chapters_v1"; // finished chapter ids

export type TourMode = { kind: "full" } | { kind: "chapter"; id: string } | { kind: "page"; route: string };

const lsGet = (k: string) => { try { return localStorage.getItem(k); } catch { return null; } };
const lsSet = (k: string, v: string | null) => { try { if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch {} };

function stepsForMode(m: TourMode): TourStep[] {
  if (m.kind === "chapter") return stepsFor(m.id);
  if (m.kind === "page") return stepsForRoute(m.route);
  return STEPS;
}

interface TourState {
  active: boolean;
  mode: TourMode | null;
  steps: TourStep[];
  index: number;
  start: (mode?: TourMode, index?: number) => void;
  next: () => void;
  back: () => void;
  stop: (finished?: boolean) => void;
  menuOpen: boolean;
  setMenuOpen: (v: boolean) => void;
  seen: string | null | undefined; // undefined = not read yet
  dismissPrompt: () => void;
  saved: number | null; // saved index of an unfinished full tour
  finishedChapters: string[];
}

const Ctx = createContext<TourState | null>(null);
export function useTour() {
  const c = useContext(Ctx);
  if (!c) throw new Error("TourProvider missing");
  return c;
}

export function TourProvider({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const pathname = normRoute(usePathname() || "/");
  const { setDrawer, toast } = useApp();
  const [mode, setMode] = useState<TourMode | null>(null);
  const [index, setIndex] = useState(0);
  const [menuOpen, setMenuOpen] = useState(false);
  const [seen, setSeen] = useState<string | null | undefined>(undefined);
  const [saved, setSaved] = useState<number | null>(null);
  const [finishedChapters, setFinished] = useState<string[]>([]);
  const steps = useMemo(() => (mode ? stepsForMode(mode) : []), [mode]);
  const active = !!mode && steps.length > 0;
  const step = active ? steps[Math.min(index, steps.length - 1)] : null;
  const ourNav = useRef<string | null>(null); // route we pushed ourselves

  useEffect(() => {
    setSeen(lsGet(LS_SEEN));
    try {
      const p = JSON.parse(lsGet(LS_PROGRESS) || "null");
      if (p && typeof p.index === "number" && p.index > 0 && p.index < STEPS.length) setSaved(p.index);
      setFinished(JSON.parse(lsGet(LS_CHAPTERS) || "[]"));
    } catch {}
  }, []);

  const markChapter = useCallback((id: string) => {
    setFinished((f) => {
      if (f.includes(id)) return f;
      const n = [...f, id];
      lsSet(LS_CHAPTERS, JSON.stringify(n));
      return n;
    });
  }, []);

  const start = useCallback((m: TourMode = { kind: "full" }, i = 0) => {
    setMenuOpen(false);
    setDrawer(false);
    setSeen((s) => { const v = s === "done" ? s : "dismissed"; lsSet(LS_SEEN, v); return v; });
    setMode(m);
    setIndex(Math.max(0, Math.min(i, stepsForMode(m).length - 1)));
  }, [setDrawer]);

  const stop = useCallback((finished = false) => {
    ourNav.current = null;
    if (finished) {
      lsSet(LS_SEEN, "done");
      setSeen("done");
      if (mode?.kind === "full") { lsSet(LS_PROGRESS, null); setSaved(null); }
    }
    setMode(null);
    setIndex(0);
  }, [mode]);

  const next = useCallback(() => {
    if (!step) return;
    const following = steps[index + 1];
    if (mode?.kind !== "page" && (!following || following.chapter !== step.chapter)) markChapter(step.chapter);
    if (!following) { stop(true); return; }
    setIndex(index + 1);
  }, [step, steps, index, mode, markChapter, stop]);

  const back = useCallback(() => setIndex((i) => Math.max(0, i - 1)), []);

  const dismissPrompt = useCallback(() => { lsSet(LS_SEEN, "dismissed"); setSeen("dismissed"); }, []);

  // Persist full-tour progress so a reload can resume.
  useEffect(() => {
    if (mode?.kind === "full" && active) { lsSet(LS_PROGRESS, JSON.stringify({ mode: "full", index })); setSaved(index > 0 ? index : null); }
  }, [mode, index, active]);

  // Go to the step's page, and keep the analyst drawer out of the way.
  useEffect(() => {
    if (!step) return;
    setDrawer(step.drawer === "open");
    if (pathname !== step.route) { ourNav.current = step.route; router.push(step.route); }
    else ourNav.current = null;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [step?.id]);

  // The user navigated on their own (e.g. clicked a highlighted link): follow them if the tour covers that page.
  useEffect(() => {
    if (!step) { ourNav.current = null; return; }
    if (ourNav.current) {
      if (ourNav.current === pathname) ourNav.current = null;
      else if (pathname !== step.route) { ourNav.current = step.route; router.push(step.route); }
      return;
    }
    if (pathname === step.route) return;
    const j = steps.findIndex((s) => s.route === pathname && s.target);
    if (j >= 0) setIndex(j);
    else { setMode(null); toast("Tour paused. Resume it from the Guided tour button."); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pathname]);

  // Keyboard shortcuts.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      const typing = !!t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.tagName === "SELECT" || t.isContentEditable);
      if (active) {
        if (e.key === "Escape") { e.preventDefault(); stop(false); }
        else if (!typing && e.key === "ArrowRight") { e.preventDefault(); next(); }
        else if (!typing && e.key === "ArrowLeft") { e.preventDefault(); back(); }
        return;
      }
      if (typing) return;
      if (e.key === "?") { e.preventDefault(); setMenuOpen((v) => !v); }
      else if (e.key === "Escape" && menuOpen) setMenuOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [active, next, back, stop, menuOpen]);

  const value: TourState = { active, mode, steps, index, start, next, back, stop, menuOpen, setMenuOpen, seen, dismissPrompt, saved, finishedChapters };
  return (
    <Ctx.Provider value={value}>
      {children}
      {active && step && <TourOverlay step={step} onRoute={pathname === step.route} />}
    </Ctx.Provider>
  );
}

/* ---------------------------------------------------------------- overlay */

interface Box { top: number; left: number; width: number; height: number }
const PAD = 8, GAP = 14, EDGE = 12;
const sameBox = (a: Box | null, b: Box) => !!a && Math.abs(a.top - b.top) < 0.5 && Math.abs(a.left - b.left) < 0.5 && Math.abs(a.width - b.width) < 0.5 && Math.abs(a.height - b.height) < 0.5;

function bringIntoView(el: HTMLElement, r: DOMRect, instant = false) {
  const vh = window.innerHeight;
  const anc = el.closest(".header, .side, .fab, .drawer") as HTMLElement | null;
  if (anc) {
    const pos = getComputedStyle(anc).position;
    if (pos === "fixed") return;
    if (pos === "sticky" && r.top >= 0 && r.bottom <= vh && (!anc.classList.contains("header") || r.top < vh * 0.4)) return;
  }
  const head = anc?.classList.contains("header") ? 0 : ((document.querySelector(".header") as HTMLElement | null)?.offsetHeight ?? 0);
  if (r.top >= head + PAD && r.bottom <= vh - PAD - 200) return; // visible with room for the card
  const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
  const offScreen = r.bottom <= 0 || r.top >= vh;
  const top = Math.max(0, window.scrollY + r.top - head - 16);
  window.scrollTo({ top, behavior: reduce || instant || offScreen ? "auto" : "smooth" });
}

function TourOverlay({ step, onRoute }: { step: TourStep; onRoute: boolean }) {
  const { steps, index, next, back, stop, mode } = useTour();
  const [box, setBox] = useState<Box | null>(null);
  const [status, setStatus] = useState<"searching" | "found" | "center">(step.target ? "searching" : "center");
  const [size, setSize] = useState<{ w: number; h: number } | null>(null);
  const [vp, setVp] = useState({ w: 1280, h: 800 });
  const pop = useRef<HTMLDivElement>(null);
  const nextBtn = useRef<HTMLButtonElement>(null);

  // Find the target (pages load data asynchronously), scroll to it once, then track it every frame.
  useEffect(() => {
    setBox(null);
    setStatus(step.target ? "searching" : "center");
    if (!step.target || !onRoute) return;
    let raf = 0, live = true, scrolls = 0, lastScrollAt = 0;
    const t0 = performance.now();
    const tick = () => {
      if (!live) return;
      const el = document.querySelector<HTMLElement>(`[data-tour="${step.target}"]`);
      const r = el?.getBoundingClientRect();
      if (el && r && r.width > 0 && r.height > 0) {
        const now = performance.now();
        const off = r.bottom <= 0 || r.top >= window.innerHeight;
        if (scrolls === 0 || (off && scrolls < 3 && now - lastScrollAt > 180)) {
          scrolls++;
          lastScrollAt = now;
          bringIntoView(el, r, scrolls > 1);
        }
        const nr = el.getBoundingClientRect();
        const b = { top: nr.top, left: nr.left, width: nr.width, height: nr.height };
        setBox((prev) => (sameBox(prev, b) ? prev : b));
        setStatus("found");
      } else if (performance.now() - t0 > 8000) {
        setBox(null);
        setStatus("center");
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => { live = false; cancelAnimationFrame(raf); };
  }, [step.id, step.target, onRoute]);

  useEffect(() => {
    const on = () => setVp({ w: window.innerWidth, h: window.innerHeight });
    on();
    window.addEventListener("resize", on);
    return () => window.removeEventListener("resize", on);
  }, []);

  useLayoutEffect(() => {
    const el = pop.current;
    if (!el) return;
    const s = { w: el.offsetWidth, h: el.offsetHeight };
    setSize((p) => (p && p.w === s.w && p.h === s.h ? p : s));
  });

  useEffect(() => { nextBtn.current?.focus({ preventScroll: true }); }, [step.id]);

  // Spotlight hole, clipped to the viewport.
  const hole = box && status === "found" ? (() => {
    const x1 = Math.max(0, box.left - PAD), y1 = Math.max(0, box.top - PAD);
    const x2 = Math.min(vp.w, box.left + box.width + PAD), y2 = Math.min(vp.h, box.top + box.height + PAD);
    return x2 > x1 && y2 > y1 ? { left: x1, top: y1, width: x2 - x1, height: y2 - y1 } : null;
  })() : null;

  // Card placement: preferred side, then any side that fits, then a corner.
  let pos: React.CSSProperties;
  const pw = size?.w ?? 360, ph = size?.h ?? 220;
  const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(v, hi));
  if (vp.w < 640) {
    pos = { left: EDGE, right: EDGE, ...(hole && hole.top + hole.height / 2 > vp.h / 2 ? { top: EDGE } : { bottom: EDGE }) };
  } else if (!hole) {
    pos = { left: (vp.w - pw) / 2, top: Math.max(EDGE, (vp.h - ph) / 2) };
  } else {
    const fits = {
      bottom: hole.top + hole.height + GAP + ph <= vp.h - EDGE,
      top: hole.top - GAP - ph >= EDGE,
      right: hole.left + hole.width + GAP + pw <= vp.w - EDGE,
      left: hole.left - GAP - pw >= EDGE,
    };
    const order = [step.placement && step.placement !== "auto" ? step.placement : "bottom", "bottom", "top", "right", "left"] as const;
    const side = order.find((s) => fits[s]);
    const cx = clamp(hole.left + hole.width / 2 - pw / 2, EDGE, vp.w - pw - EDGE);
    const cy = clamp(hole.top + hole.height / 2 - ph / 2, EDGE, vp.h - ph - EDGE);
    pos = side === "bottom" ? { left: cx, top: hole.top + hole.height + GAP }
      : side === "top" ? { left: cx, top: hole.top - GAP - ph }
      : side === "right" ? { left: hole.left + hole.width + GAP, top: cy }
      : side === "left" ? { left: hole.left - GAP - pw, top: cy }
      : { left: vp.w - pw - 24, top: vp.h - ph - 24 }; // target fills the screen: float in a corner
  }

  const chapter = CHAPTERS.find((c) => c.id === step.chapter);
  const last = index === steps.length - 1;
  const progress = ((index + 1) / steps.length) * 100;
  const scope = mode?.kind === "full" ? "Full tour" : mode?.kind === "page" ? "This page" : "Chapter";

  return (
    <div className="tour-root" aria-live="polite">
      {hole ? (
        <>
          <div className="tour-block" style={{ left: 0, top: 0, width: "100%", height: hole.top }} />
          <div className="tour-block" style={{ left: 0, top: hole.top + hole.height, width: "100%", bottom: 0 }} />
          <div className="tour-block" style={{ left: 0, top: hole.top, width: hole.left, height: hole.height }} />
          <div className="tour-block" style={{ left: hole.left + hole.width, top: hole.top, right: 0, height: hole.height }} />
          <div className="tour-spot" style={hole} />
        </>
      ) : (
        <div className="tour-block dim" style={{ inset: 0 }} />
      )}
      <div ref={pop} key={step.id} className={`tour-pop ${hole ? "" : "centered"}`} style={{ ...pos, visibility: size ? "visible" : "hidden" }} role="dialog" aria-modal="true" aria-labelledby="tour-title" aria-describedby="tour-body">
        <div className="tour-top">
          <span className="tour-chapter"><MapPinned size={13} />{chapter?.title ?? "Tour"}<span className="tour-scope">· {scope}</span></span>
          <span className="tour-count">{index + 1} / {steps.length}</span>
          <button className="ghost sm tour-x" onClick={() => stop(false)} aria-label="Close tour"><X size={14} /></button>
        </div>
        <div className="tour-bar" aria-hidden><span style={{ width: `${progress}%` }} /></div>
        <h3 id="tour-title">{step.title}</h3>
        <p id="tour-body">{step.body}</p>
        {step.tip && <div className="tour-tip"><Lightbulb size={14} /><span>{step.tip}</span></div>}
        {status === "searching" && <div className="xs muted">Loading this view…</div>}
        <div className="tour-actions">
          <button className="ghost sm" onClick={() => stop(false)}>{last ? "Close" : "Skip tour"}</button>
          <span className="xs muted tour-keys">← → keys · Esc</span>
          <div className="row" style={{ gap: 6 }}>
            {index > 0 && <button className="sm" onClick={back}><ArrowLeft size={13} />Back</button>}
            <button ref={nextBtn} className="primary sm" onClick={next}>{last ? <><Check size={13} />Finish</> : <>Next<ArrowRight size={13} /></>}</button>
          </div>
        </div>
      </div>
    </div>
  );
}

/* ---------------------------------------------------------------- launcher + first-visit prompt */

/** Header button with a menu: full tour (or resume), this page, or any chapter. */
export function TourButton() {
  const { start, menuOpen, setMenuOpen, saved, finishedChapters, active } = useTour();
  const pathname = normRoute(usePathname() || "/");
  const wrap = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!menuOpen) return;
    const on = (e: MouseEvent) => { if (wrap.current && !wrap.current.contains(e.target as Node)) setMenuOpen(false); };
    document.addEventListener("mousedown", on);
    return () => document.removeEventListener("mousedown", on);
  }, [menuOpen, setMenuOpen]);
  const [alignRight, setAlignRight] = useState(false);
  const [alignUp, setAlignUp] = useState(false);
  useLayoutEffect(() => {
    if (!menuOpen || !wrap.current) return;
    const r = wrap.current.getBoundingClientRect();
    setAlignRight(r.left + 352 > window.innerWidth); // open toward the free side
    setAlignUp(r.bottom + 460 > window.innerHeight && r.top > window.innerHeight - r.bottom);
  }, [menuOpen]);
  const pageSteps = stepsForRoute(pathname);
  const count = (id: string) => STEPS.filter((s) => s.chapter === id).length;
  return (
    <div className="tour-launch" ref={wrap} data-tour="tour-button">
      <button className="sm" onClick={() => setMenuOpen(!menuOpen)} aria-expanded={menuOpen} aria-haspopup="menu" disabled={active} title="Guided tour (press ?)">
        <Compass size={14} />Guided tour
      </button>
      {menuOpen && (
        <div className={`tour-menu ${alignRight ? "right" : ""} ${alignUp ? "up" : ""}`} role="menu">
          <div className="tour-menu-head">
            <b>Learn the Command Center</b>
            <span className="xs muted">{STEPS.length} steps · about 4 minutes · {finishedChapters.length}/{CHAPTERS.length} chapters done</span>
          </div>
          <div className="tour-menu-main">
            {saved ? (
              <>
                <button className="primary" role="menuitem" onClick={() => start({ kind: "full" }, saved)}><PlayCircle size={15} />Resume at step {saved + 1}</button>
                <button role="menuitem" onClick={() => start({ kind: "full" }, 0)}><RotateCcw size={14} />Restart</button>
              </>
            ) : (
              <button className="primary" role="menuitem" onClick={() => start({ kind: "full" }, 0)}><PlayCircle size={15} />Start full tour</button>
            )}
            {pageSteps.length > 0 && <button role="menuitem" onClick={() => start({ kind: "page", route: pathname })}><MapPinned size={14} />Tour this page ({pageSteps.length})</button>}
          </div>
          <div className="tour-menu-list">
            {CHAPTERS.map((c, i) => (
              <button key={c.id} role="menuitem" className="tour-chap" onClick={() => start({ kind: "chapter", id: c.id })}>
                <span className={`tour-num ${finishedChapters.includes(c.id) ? "done" : ""}`}>{finishedChapters.includes(c.id) ? <Check size={12} /> : i + 1}</span>
                <span className="tour-chap-txt"><b>{c.title}</b><span>{c.summary}</span></span>
                <span className="xs muted">{count(c.id)}</span>
              </button>
            ))}
          </div>
          <div className="tour-menu-foot xs muted">Press <kbd>?</kbd> anywhere to open this menu.</div>
        </div>
      )}
    </div>
  );
}

/** Shown once, after the database is ready. Also starts the tour from a shared link with ?tour=1. */
export function TourPrompt() {
  const { seen, start, dismissPrompt, active } = useTour();
  const pathname = normRoute(usePathname() || "/");
  const fromLink = useRef(false);
  useEffect(() => {
    if (fromLink.current) return;
    try {
      const q = new URLSearchParams(window.location.search).get("tour");
      if (q === "1" || q === "start") {
        fromLink.current = true;
        start({ kind: "full" }, 0);
      } else if (q === "page") {
        fromLink.current = true;
        start({ kind: "page", route: pathname });
      }
    } catch {}
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  if (seen !== null || active) return null;
  return (
    <div className="tour-prompt" role="dialog" aria-labelledby="tour-prompt-title">
      <div className="tour-prompt-ic"><Compass size={18} /></div>
      <div className="stack tight" style={{ gap: 6 }}>
        <b id="tour-prompt-title">New here? Take the guided tour</b>
        <span className="small muted">A step-by-step walkthrough of every section, about 4 minutes. You can jump to a single chapter anytime.</span>
        <div className="row" style={{ gap: 6, marginTop: 2 }}>
          <button className="primary sm" onClick={() => start({ kind: "full" }, 0)}><PlayCircle size={14} />Start tour</button>
          <button className="ghost sm" onClick={dismissPrompt}>Maybe later</button>
        </div>
      </div>
      <button className="ghost sm tour-x" onClick={dismissPrompt} aria-label="Dismiss"><X size={14} /></button>
    </div>
  );
}
