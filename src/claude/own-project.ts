/** Is the project agent-stack itself? As `pkg_is_ours` of guard-bash: the `name` of its package.json. */

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { isRecord } from "../utils/is-record.js";

const OURS = /^(@[^/]+\/)?agent-stack$/;

/** True when `<dir>/package.json` is a JSON object whose `name` is agent-stack. A missing or broken file: false. */
export function isAgentStackProject(dir: string): boolean {
  try {
    const pkg: unknown = JSON.parse(readFileSync(join(dir, "package.json"), "utf-8"));
    return isRecord(pkg) && typeof pkg.name === "string" && OURS.test(pkg.name);
  } catch {
    return false;
  }
}
