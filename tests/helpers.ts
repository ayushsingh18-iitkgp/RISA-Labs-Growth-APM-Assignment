import fs from "node:fs";
import path from "node:path";
import { afterAll } from "vitest";
import { createPgliteDb, setDb, type DB } from "../lib/db";
import { getContext } from "../lib/engine/context";
import { handleCopilot, type ConvState } from "../lib/copilot";

export async function freshDb(): Promise<DB> {
  const db = await createPgliteDb(); // in-memory, seeded from db/schema.sql + db/seed.sql
  setDb(db);
  return db;
}
export const ctx = (db: DB, asOf?: string) => getContext(db, asOf ?? null);
export async function ask(db: DB, q: string, state: ConvState = {}, asOf?: string) {
  return handleCopilot(await ctx(db, asOf), q, [], state);
}

type Rec = { id: string; test: string; input: string; expected: string; actual: string; pass: boolean };
const records: Rec[] = [];
export function record(r: Rec) {
  records.push(r);
}
export function flushRecords(file: string) {
  afterAll(() => {
    const dir = path.join(process.cwd(), "test-artifacts");
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, `${file}.json`), JSON.stringify(records, null, 2));
  });
}
