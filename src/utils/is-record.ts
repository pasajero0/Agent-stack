/** A plain object: not null, not an array. The one `isRecord` of the code base. */
export function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}
