/** The valve of the load guard (Q1): a vitest check runs with two workers; gates.json is not changed. */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { isRecord } from "../../../utils/is-record.js";

const VITEST = /(^|[\s;&|(])vitest(?=\s|$)/;
const HAS_WORKERS = /--(?:max-?workers|pool-options\.\S*|no-file-parallelism)\b/i;

const PNPM_SCRIPT = /^\s*pnpm\s+(?:run\s+)?([A-Za-z0-9_][\w:.-]*)((?:\s+[^\s;&|]+)*)\s*$/;
const SCRIPT_VITEST = /^\s*vitest(?:\s|$)/;
const SHELL_JOIN = /[;&|\n\r]/;

/** The script text of `name` in `<dir>/package.json`, or null when the file or the script is missing or unreadable. */
function scriptText(dir: string, name: string): string | null {
  try {
    const pkg: unknown = JSON.parse(readFileSync(join(dir, "package.json"), "utf8"));
    if (!isRecord(pkg) || !isRecord(pkg.scripts)) return null;
    const s = pkg.scripts[name];
    return typeof s === "string" ? s : null;
  } catch {
    return null;
  }
}

/**
 * `cmd` with ` --maxWorkers=2` after the first `vitest` word; unchanged when it has no vitest or sets the workers itself.
 * With `projectDir`, `pnpm <script>` or `pnpm run <script>` whose script is one vitest command gets the flag at its end.
 */
export function valveCommand(cmd: string, projectDir?: string): string {
  if (HAS_WORKERS.test(cmd)) return cmd;
  if (VITEST.test(cmd)) return cmd.replace(VITEST, (m) => `${m} --maxWorkers=2`);
  if (projectDir === undefined) return cmd;
  const m = PNPM_SCRIPT.exec(cmd);
  if (m === null || m[1] === undefined) return cmd;
  const script = scriptText(projectDir, m[1]);
  if (script === null || SHELL_JOIN.test(script) || !SCRIPT_VITEST.test(script) || HAS_WORKERS.test(script)) return cmd;
  return `${cmd.trimEnd()} --maxWorkers=2`;
}
