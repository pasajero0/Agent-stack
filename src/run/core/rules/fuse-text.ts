/**
 * The text of a fuse (AC-35). Pure text helper.
 */
import type { Fuse } from "../types/types.js";

export function fuseText(f: Fuse): string {
  if (f === "off") return "off";
  return "calls" in f ? `calls ${f.calls}` : `usd ${f.usd}`;
}
