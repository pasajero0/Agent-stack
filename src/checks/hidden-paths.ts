/** Where the hidden check keeps things: the project key, the store folders of a story, and the owner of a copy folder. */
import { createHash } from "node:crypto";
import { realpathSync } from "node:fs";
import { join } from "node:path";

/** The first 12 hex characters of the sha256 of `realpath` of the project folder. */
export function projectKey(dir: string): string {
  let real = dir;
  try {
    real = realpathSync(dir);
  } catch {
    // A folder that is not there keeps its own text.
  }
  return createHash("sha256").update(real).digest("hex").slice(0, 12);
}

/** `<home>/.agent-stack/hidden/<key>`: the stores of all plan runs of one project. */
export const storeRoot = (home: string, key: string): string => join(home, ".agent-stack", "hidden", key);

/** `<storeRoot>/<plan>`: the store of one plan run. */
export const storeDir = (home: string, key: string, plan: string): string => join(storeRoot(home, key), plan);

/** `agent-stack-hidden-<key>-<plan-run-id>-<pid>-<6 random characters>`. */
const COPY_NAME = /^agent-stack-hidden-([0-9a-f]{12})-(r-\d{8}-\d{6})-(\d+)-[A-Za-z0-9]{6}$/;

/** The prefix of a copy folder name: `agent-stack-hidden-<key>-<plan-run-id>-<pid>-`; `mkdtemp` adds the 6 random characters. */
export const copyPrefix = (key: string, plan: string, pid: number): string => `agent-stack-hidden-${key}-${plan}-${pid}-`;

/** The project key, the plan run id and the pid of a copy folder name; null for any other name. */
export function copyOwner(name: string): { key: string; plan: string; pid: number } | null {
  const m = COPY_NAME.exec(name);
  if (m === null) return null;
  return { key: m[1]!, plan: m[2]!, pid: Number(m[3]) };
}
