/** Event-local (Asia/Kolkata) ISO text, matching the source timestamps. */
export function nowIso(): string {
  return new Date(Date.now() + 5.5 * 3600 * 1000).toISOString().slice(0, 19);
}
