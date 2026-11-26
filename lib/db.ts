/**
 * Node-side database (tests and scripts). The deployed app runs the SAME schema/seed/SQL
 * in the browser via lib/db-browser.ts. Both use PGlite (Postgres compiled to WebAssembly).
 */
import fs from "node:fs";
import path from "node:path";
export { nowIso } from "./time";

export interface DB {
  query<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<T[]>;
  exec(sql: string): Promise<void>;
  kind: "pglite" | "pglite-browser";
}

const ROOT = process.cwd();
export const readSql = (name: string) => fs.readFileSync(path.join(ROOT, "db", name), "utf8");

export async function seedIfEmpty(db: DB, load: (name: string) => Promise<string> | string) {
  const r = await db.query<{ n: number }>("SELECT count(*)::int AS n FROM information_schema.tables WHERE table_name = 'att_event'");
  if (Number(r[0]?.n ?? 0) === 0) {
    await db.exec(await load("schema.sql"));
    await db.exec(await load("seed.sql"));
  }
}

export async function createPgliteDb(dataDir?: string): Promise<DB> {
  const { PGlite } = await import("@electric-sql/pglite");
  if (dataDir) fs.mkdirSync(dataDir, { recursive: true });
  const pg = dataDir ? new PGlite(dataDir) : new PGlite();
  await pg.waitReady;
  const db: DB = {
    kind: "pglite",
    async query<T>(sql: string, params: unknown[] = []) {
      return (await pg.query(sql, params as never[])).rows as T[];
    },
    async exec(sql: string) {
      await pg.exec(sql);
    },
  };
  await seedIfEmpty(db, readSql);
  return db;
}

const g = globalThis as unknown as { __gcDb?: Promise<DB> };
export function getDb(): Promise<DB> {
  if (!g.__gcDb) {
    g.__gcDb = createPgliteDb(process.env.PGLITE_DIR || path.join(ROOT, ".data", "pglite"));
    g.__gcDb.catch(() => (g.__gcDb = undefined));
  }
  return g.__gcDb;
}
export function setDb(db: DB) {
  g.__gcDb = Promise.resolve(db);
}
export async function resetDb(db: DB) {
  await db.exec(readSql("schema.sql"));
  await db.exec(readSql("seed.sql"));
}
