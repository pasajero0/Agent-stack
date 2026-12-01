/**
 * The machine and tool versions a run started with, for `run.json` `env`. Spec: checks1, AC-3, AC-4.
 */
import { execFileSync } from "node:child_process";
import { platform, release } from "node:os";
import { toolVersion } from "../claude/update-plan.js";

export interface RunEnv {
  platform: string;
  release: string;
  node: string;
  agentStack: string;
  /** First line of `claude --version`, or null when it cannot be read. */
  claude: string | null;
}

/** Never throws: a failing `claude --version` gives `claude: null` (AC-4). */
export function runEnv(extra?: NodeJS.ProcessEnv, timeoutMs = 5000): RunEnv {
  const bin = extra?.["AGENT_STACK_CLAUDE"] ?? process.env["AGENT_STACK_CLAUDE"] ?? "claude";
  let claude: string | null = null;
  try {
    const out = execFileSync(bin, ["--version"], {
      encoding: "utf8",
      timeout: timeoutMs,
      killSignal: "SIGKILL",
      stdio: ["ignore", "pipe", "ignore"],
      env: { ...process.env, ...extra },
    });
    const first = (out.split("\n")[0] ?? "").trim();
    claude = first === "" ? null : first;
  } catch {
    claude = null;
  }
  return { platform: platform(), release: release(), node: process.version, agentStack: toolVersion(), claude };
}
