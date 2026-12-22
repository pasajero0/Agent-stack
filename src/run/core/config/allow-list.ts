/**
 * The driver's side of the allow list (allow1, ADR-0002): it calls `.claude/bin/allowed`, the one matcher, with
 * spawnSync (no shell, a 10 s limit). No matching rule lives here. Spec: docs/specs/allow1/SPEC.md, Contract "The
 * driver"; AC-4, AC-5, AC-7.
 */
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { isRecord } from "../../../utils/is-record.js";
import { RunError } from "../../../shared/errors.js";
import { readGatesRaw } from "./gates-raw.js";
import { commandName } from "../../../shared/command.js";
import { plansStory } from "./modes.js";
import type { Mode } from "../types/types.js";
import type { RunConfig } from "../types/types-modules.js";

const ALLOWED_SCRIPT = ".claude/bin/allowed";
const ALLOWED_TIMEOUT_MS = 10_000;

/** One check: allowed; refused with its refusal line (`why` = `<reason>: <text>`); or the check itself failed. */
export type AllowCheck = { kind: "allowed" } | { kind: "refused"; line: string; why: string } | { kind: "failed"; why: string };

export type AllowList = { kind: "list"; entries: string[] } | { kind: "failed"; why: string };

type Spawned = { ok: true; status: number; stdout: string; stderr: string } | { ok: false; why: string };

const firstLine = (s: string): string => s.split("\n").find((l) => l.trim() !== "")?.trim() ?? "";

function spawnAllowed(projectDir: string, arg: string, timeoutMs: number): Spawned {
  const r = spawnSync(join(projectDir, ALLOWED_SCRIPT), [arg], {
    cwd: projectDir,
    encoding: "utf8",
    timeout: timeoutMs,
    killSignal: "SIGKILL",
    stdio: ["ignore", "pipe", "pipe"],
  });
  const code = r.error && "code" in r.error ? r.error.code : undefined;
  if (code === "ETIMEDOUT") return { ok: false, why: `${ALLOWED_SCRIPT} ran over ${timeoutMs / 1000} s` };
  if (r.error) return { ok: false, why: `${ALLOWED_SCRIPT} did not start (${r.error.message})` };
  if (r.status === null) return { ok: false, why: `${ALLOWED_SCRIPT} was stopped by ${r.signal ?? "a signal"}` };
  return { ok: true, status: r.status, stdout: r.stdout, stderr: r.stderr };
}

/** The why of exit 2 (its stderr line) or of another exit code. */
function badExit(s: { status: number; stderr: string }): string {
  const line = firstLine(s.stderr);
  if (s.status === 2 && line !== "") return line;
  return `${ALLOWED_SCRIPT} exited ${s.status}${line !== "" ? ` (${line})` : ""}`;
}

/** `allowed <cmd>`: exit 0 allowed, 1 refused with one `refused: …` line, anything else a failed check. */
export function checkAllowed(projectDir: string, cmd: string, timeoutMs: number = ALLOWED_TIMEOUT_MS): AllowCheck {
  const s = spawnAllowed(projectDir, cmd, timeoutMs);
  if (!s.ok) return { kind: "failed", why: s.why };
  if (s.status === 0) return { kind: "allowed" };
  const line = firstLine(s.stdout);
  if (s.status === 1 && line.startsWith("refused: ")) return { kind: "refused", line, why: line.slice("refused: ".length) };
  return { kind: "failed", why: badExit(s) };
}

/** `allowed --list`: the effective list, one entry per line. */
export function allowedList(projectDir: string, timeoutMs: number = ALLOWED_TIMEOUT_MS): AllowList {
  const s = spawnAllowed(projectDir, "--list", timeoutMs);
  if (!s.ok) return { kind: "failed", why: s.why };
  if (s.status !== 0) return { kind: "failed", why: badExit(s) };
  return { kind: "list", entries: s.stdout.split("\n").filter((l) => l !== "") };
}

/** A control character (0-31, 127) shows as `?`, as in the refusal line. */
const shown = (ch: string): string => {
  const c = ch.codePointAt(0) ?? 0;
  return c < 32 || c === 127 ? "?" : ch;
};

/** A command as the messages show it: trimmed, each control character as `?`, cut to 500 characters with `…`. */
export function cleanCommand(cmd: string): string {
  const chars = Array.from(cmd.trim(), shown);
  return chars.length > 500 ? `${chars.slice(0, 500).join("")}…` : chars.join("");
}

/** The check-failed message; a running run names its resume hint as `then` (AC-5). */
export const checkFailed = (why: string, then = "run again"): string => `The allow list check failed: ${why}. Fix it, then ${then}.`;

/** Where the effective list comes from: the setting in gates.json, or the default when it is absent (AC-4). */
export function listSource(projectDir: string): "setting" | "default" {
  const raw = readGatesRaw(projectDir);
  if (!raw.ok) return "default";
  const gates = raw.value;
  return isRecord(gates) && isRecord(gates.run) && gates.run.allowedCommands !== undefined ? "setting" : "default";
}

/** The driver's own commands, checked at the start of a task run. */
const DRIVER_COMMANDS = [".claude/bin/verify subtask-1", ".claude/bin/trace --terms x"] as const;

/** `{file}` as the start check fills it (m8). */
const withFile = (cmd: string): string => cmd.split("{file}").join("'./f'");

/**
 * AC-7: at the start of `run task`, `run plan`, `run story` and `--resume`, right after loadRunConfig. The script must
 * exist; then each non-empty config command (lint and testFile with `'./f'` for `{file}`) and, in story and plan mode,
 * the driver's commands. A refusal, a missing script or a failed check is a RunError (exit 1); nothing of the run is written.
 */
export function requireAllowedAtStart(projectDir: string, cfg: RunConfig, mode: Mode): void {
  if (!existsSync(join(projectDir, ALLOWED_SCRIPT))) {
    throw new RunError(`The harness has no ${ALLOWED_SCRIPT}: run ${commandName()} update, then commit .claude/.`, 1);
  }
  const items: { what: string; cmd: string; checked: string }[] = [];
  const config: [string, string | undefined][] = [
    ["commands.test", cfg.commands.test],
    ["commands.lint", cfg.commands.lint],
    ["commands.testFile", cfg.commands.testFile],
    ["commands.related", cfg.commands.related],
    // The full check runs at gate:measure of a story run only, so it does not refuse a task run.
    ["commands.full", plansStory(mode) ? cfg.commands.full : undefined],
  ];
  for (const g of cfg.commands.generate ?? []) config.push(["commands.generate", g]);
  for (const [what, cmd] of config) if (cmd !== undefined && cmd.trim() !== "") items.push({ what, cmd, checked: withFile(cmd).split("{files}").join("'./f'") });
  if (plansStory(mode)) for (const cmd of DRIVER_COMMANDS) items.push({ what: "the driver's command", cmd, checked: cmd });
  for (const it of items) {
    const r = checkAllowed(projectDir, it.checked);
    if (r.kind === "allowed") continue;
    if (r.kind === "failed") throw new RunError(checkFailed(r.why), 1);
    const list = allowedList(projectDir);
    if (list.kind === "failed") throw new RunError(checkFailed(list.why), 1);
    const allowed = list.entries.length > 0 ? list.entries.join(" · ") : "(none)";
    throw new RunError(
      `gates.json ${it.what} is refused by the allow list (${r.why}): ${cleanCommand(it.cmd)}. ` +
        `Add an entry to run.allowedCommands in .claude/gates.json, or change the command. Allowed: ${allowed}`,
      1
    );
  }
}
