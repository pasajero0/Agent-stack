/**
 * The calls of the allow list (allow1, ADR-0002): `.claude/bin/allowed`, the one matcher, with spawnSync (no shell,
 * a 10 s limit). No matching rule lives here. Spec: docs/specs/allow1/SPEC.md; AC-4, AC-5, AC-7.
 */
import { spawnSync } from "node:child_process";
import { join } from "node:path";

const ALLOWED_SCRIPT = ".claude/bin/allowed";
const ALLOWED_TIMEOUT_MS = 10_000;

/** One check: allowed; refused with its refusal line (`why` = `<reason>: <text>`); or the check itself failed. */
type AllowCheck = { kind: "allowed" } | { kind: "refused"; line: string; why: string } | { kind: "failed"; why: string };

type AllowList = { kind: "list"; entries: string[] } | { kind: "failed"; why: string };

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
