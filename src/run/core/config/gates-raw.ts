/** The one raw read of `.claude/gates.json` in the driver: builds the path once, reads and parses, never throws. */
import { readFileSync } from "node:fs";
import { join } from "node:path";

type GatesRaw = { ok: true; value: unknown; path: string } | { ok: false; why: string; path: string };

/** `why` is the message of the read or parse error; each caller keeps its own reaction (throw or default). */
export function readGatesRaw(projectDir: string): GatesRaw {
  const path = join(projectDir, ".claude", "gates.json");
  try {
    return { ok: true, value: JSON.parse(readFileSync(path, "utf8")), path };
  } catch (e) {
    return { ok: false, why: e instanceof Error ? e.message : String(e), path };
  }
}
