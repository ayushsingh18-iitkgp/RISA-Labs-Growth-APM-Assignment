"use client";
/**
 * Browser database: real Postgres (PGlite, compiled to WebAssembly) running inside the page,
 * persisted in IndexedDB. Loaded at runtime from /pglite/ (copied there by scripts/copy-static.mjs),
 * seeded on first visit from /db/schema.sql + /db/seed.sql (generated from the unchanged Excel files).
 * Changes survive reloads in the same browser. "Reset to source data" re-seeds.
 */
import type { DB } from "./db";

export const BASE = process.env.NEXT_PUBLIC_BASE_PATH || "";
const SEED_VERSION = "2026-11-27.1"; // bump when db/*.sql changes so returning visitors get re-seeded
const DB_NAME = "idb://campusfest-growth-center";

export async function loadSql(name: "schema.sql" | "seed.sql"): Promise<string> {
  const r = await fetch(`${BASE}/db/${name}`, { cache: "no-cache" });
  if (!r.ok) throw new Error(`Could not load ${name} (${r.status})`);
  return r.text();
}

// Hidden from the bundler on purpose: PGlite is served as static files next to its .wasm/.data.
const runtimeImport = new Function("u", "return import(u)") as (u: string) => Promise<any>;

let dbPromise: Promise<DB> | null = null;
export let persistent = false;
export type Progress = (msg: string) => void;
let progress: Progress = () => {};
export function onDbProgress(fn: Progress) {
  progress = fn;
}

async function open(): Promise<DB> {
  progress("Loading embedded Postgres (WebAssembly)…");
  const { PGlite } = await runtimeImport(`${window.location.origin}${BASE}/pglite/index.js`);
  let pg: any;
  try {
    pg = new PGlite(DB_NAME); // default durability: every write is flushed to IndexedDB before it resolves
    await pg.waitReady;
    persistent = true;
  } catch (e) {
    console.warn("IndexedDB unavailable, using an in-memory database (changes will not survive a reload):", e);
    pg = new PGlite();
    await pg.waitReady;
    persistent = false;
  }
  const db: DB = {
    kind: "pglite-browser",
    async query<T>(sql: string, params: unknown[] = []) {
      return (await pg.query(sql, params)).rows as T[];
    },
    async exec(sql: string) {
      await pg.exec(sql);
    },
  };
  const [t] = await db.query<any>("SELECT count(*)::int AS n FROM information_schema.tables WHERE table_name IN ('att_event','app_meta')");
  let current: string | null = null;
  if (Number(t?.n) === 2) current = (await db.query<any>("SELECT v FROM app_meta WHERE k = 'seed_version'"))[0]?.v ?? null;
  if (current !== SEED_VERSION) {
    progress("First visit: loading the CampusFest datasets into the database (a few seconds)…");
    await db.exec(await loadSql("schema.sql"));
    await db.exec(await loadSql("seed.sql"));
    await db.exec(`CREATE TABLE IF NOT EXISTS app_meta (k TEXT PRIMARY KEY, v TEXT); DELETE FROM app_meta WHERE k = 'seed_version'; INSERT INTO app_meta VALUES ('seed_version', '${SEED_VERSION}');`);
  }
  progress("");
  return db;
}

export function getBrowserDb(): Promise<DB> {
  if (!dbPromise) {
    dbPromise = open();
    dbPromise.catch(() => (dbPromise = null));
  }
  return dbPromise;
}
