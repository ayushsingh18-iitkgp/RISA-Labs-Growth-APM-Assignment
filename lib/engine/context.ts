/**
 * Request context: a MONITORING snapshot (as of the selected date, no future rows) and a
 * PLANNING snapshot (the last completed edition = all data) used only by the next-edition
 * forecast, scenarios and allocator. Both are loaded live from the database on every request.
 */
import type { DB } from "../db";
import { loadSnapshot, type Snapshot } from "./snapshot";

export interface Ctx {
  db: DB;
  s: Snapshot; // monitoring (as-of)
  plan: Snapshot; // planning (full history)
}

export async function getContext(db: DB, asOf?: string | null): Promise<Ctx> {
  const s = await loadSnapshot(db, asOf);
  const plan = s.asOf >= s.dataEnd ? s : await loadSnapshot(db, null);
  return { db, s, plan };
}
