"use client";
/** Front-end entry to the app API: runs lib/api-core.ts in the browser against the embedded database. */
import { callApi, ApiError } from "./api-core";
import { getBrowserDb, loadSql } from "./db-browser";

export function geminiSettings() {
  try {
    return { key: localStorage.getItem("gc_gemini_key") || null, model: localStorage.getItem("gc_gemini_model") || null };
  } catch {
    return { key: null, model: null };
  }
}

export async function api(method: string, pathWithQuery: string, body?: unknown): Promise<any> {
  const db = await getBrowserDb();
  const g = geminiSettings();
  try {
    return await callApi({ db, loadSql, geminiKey: g.key, geminiModel: g.model }, method, pathWithQuery, body);
  } catch (e: any) {
    throw new Error(e instanceof ApiError ? e.message : String(e?.message ?? e));
  }
}
