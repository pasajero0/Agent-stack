/** The commands of `.claude/gates.json` of a project, as the file has them. */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { isRecord } from "../utils/is-record.js";

/** The `commands` of `.claude/gates.json` in the project; none when the file cannot be read. */
export function commandsOf(projectDir: string): Record<string, unknown> {
  try {
    const gates: unknown = JSON.parse(readFileSync(join(projectDir, ".claude", "gates.json"), "utf-8"));
    return isRecord(gates) && isRecord(gates["commands"]) ? gates["commands"] : {};
  } catch {
    return {};
  }
}
