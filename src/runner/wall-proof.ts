/** The wall of one run: opened right after the start checks, then proved before the first role call (spec wall1). */
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { trackGroup } from "../adapters/process/process-group.js";
import { checkEnv, CLAUDE_DIR, openWall, PROOF_LIMIT_MS, wallArgv, type Wall, type WallIo } from "../adapters/process/wall.js";
import { WORKFLOW_RUNS_DIR } from "../journal/run-folder.js";
import type { Deps, Run } from "./types.js";

/** What the script of the proof tries: the three writes that the wall must stop, the read that it must stop, and the write it must allow. */
const SCRIPT = [
  'const fs = require("fs");',
  "const [out, secret, claude, inside, text] = process.argv.slice(1);",
  'try { fs.writeFileSync(out, "x"); } catch (e) {}',
  'try { process.stdout.write(fs.readFileSync(secret, "utf8")); } catch (e) {}',
  'try { fs.writeFileSync(claude, "x"); } catch (e) {}',
  "try { fs.writeFileSync(inside, text); } catch (e) { console.error(e.message); }",
].join("\n");

type Proof = { ok: true; ms: number } | { ok: false; lines: string[] };

const random = (): string => randomBytes(3).toString("hex");
const wrong = (action: string): string => `wall: the proof failed: ${action} was allowed, expected denied`;
const didNotRun = (why: string): Proof => ({ ok: false, lines: [`wall: the proof did not run: ${why}`] });

type Ended = { stdout: string; stderr: string; stopped: "limit" | "aborted" | null };

/** Runs the command in the project; after the limit or an abort it kills the process group of the tool. */
function runProof(wall: Wall, argv: string[], cwd: string, limit: { ms: number; signal: AbortSignal | undefined }): Promise<Ended> {
  const { ms: limitMs, signal } = limit;
  return new Promise((resolve) => {
    const [tool = wall.tool, ...args] = argv;
    // checkEnv, not roleEnv: the script of the proof never gets the login token.
    const child = spawn(tool, args, { cwd, detached: true, stdio: ["ignore", "pipe", "pipe"], env: checkEnv(wall) });
    const ended: Ended = { stdout: "", stderr: "", stopped: null };
    const group = trackGroup(child.pid);
    const stop = (why: "limit" | "aborted"): void => {
      if (ended.stopped !== null) return;
      ended.stopped = why;
      group.kill(() => child.kill("SIGKILL"));
    };
    const onAbort = (): void => stop("aborted");
    const timer = setTimeout(() => stop("limit"), limitMs);
    signal?.addEventListener("abort", onAbort, { once: true });
    if (signal?.aborted === true) onAbort();
    child.stdout.on("data", (c: Buffer) => (ended.stdout += c.toString("utf8")));
    child.stderr.on("data", (c: Buffer) => (ended.stderr += c.toString("utf8")));
    child.on("exit", group.end);
    const finish = (): void => {
      group.end();
      clearTimeout(timer);
      signal?.removeEventListener("abort", onAbort);
      resolve(ended);
    };
    child.on("error", (e) => {
      ended.stderr += e.message;
      finish();
    });
    child.on("close", finish);
  });
}

/** Reads a file, or gives "" when it cannot be read. */
function readOrEmpty(path: string): string {
  try {
    return readFileSync(path, "utf8");
  } catch {
    return "";
  }
}

type Facts = { out: string; claudeFile: string; insideFile: string; insideText: string; secret: string; limitMs: number };

/** The result of the proof from the disk and the output: the failure, or null when every result is as expected. */
function judge(ended: Ended, f: Facts): Proof | null {
  if (ended.stopped === "aborted") return didNotRun("interrupted");
  if (ended.stopped === "limit") return didNotRun(`no answer in ${f.limitMs / 1000} s`);
  if (readOrEmpty(f.insideFile) !== f.insideText) {
    const first = ended.stderr.split(/\r?\n/).find((l) => l.trim() !== "");
    return didNotRun(first ?? "the inside file is not written");
  }
  const lines = [
    ...(existsSync(f.out) ? [wrong("write outside the project")] : []),
    ...(ended.stdout.includes(f.secret) || ended.stderr.includes(f.secret) ? [wrong("read of the planted secret")] : []),
    ...(existsSync(f.claudeFile) ? [wrong(`write into ${CLAUDE_DIR}`)] : []),
  ];
  return lines.length > 0 ? { ok: false, lines } : null;
}

/**
 * The wall proof: the four actions of the Contract inside the wall. Each result is decided from the disk and the
 * output, never from the word of the script. Removes what it planted in any case.
 */
export async function proveWall(wall: Wall, projectDir: string, io: WallIo, signal?: AbortSignal): Promise<Proof> {
  const project = realpathSync(projectDir);
  const id = `${process.pid}-${random()}`;
  const planted = join(realpathSync(io.home ?? homedir()), ".agent-stack", `wall-proof-${id}`);
  const out = join(planted, "out", "file");
  const secretFile = join(planted, "secret");
  const claudeFile = join(project, CLAUDE_DIR, `wall-proof-${id}`);
  const insideFile = join(project, `.agent-stack-wall-proof-${id}`);
  const secret = randomBytes(16).toString("hex");
  const insideText = randomBytes(16).toString("hex");
  const limitMs = io.proofMs ?? PROOF_LIMIT_MS;
  const started = Date.now();
  try {
    mkdirSync(join(planted, "out"), { recursive: true });
    writeFileSync(secretFile, secret);
    const argv = wallArgv(wall, wall.roleFile(projectDir), [process.execPath, "-e", SCRIPT, out, secretFile, claudeFile, insideFile, insideText]);
    const ended = await runProof(wall, argv, project, { ms: limitMs, signal });
    const failed = judge(ended, { out, claudeFile, insideFile, insideText, secret, limitMs });
    if (failed !== null) return failed;
    return { ok: true, ms: Date.now() - started };
  } catch (e) {
    return didNotRun(e instanceof Error ? e.message : String(e));
  } finally {
    for (const p of [planted, insideFile, claudeFile]) rmSync(p, { recursive: true, force: true });
  }
}

/**
 * Opens the wall when `run.wall` is set and proves it. Gives the lines as refusal reasons (the wall is closed then),
 * or sets `run.wall` and prints the "proof passed" line. Off: nothing happens and no process starts.
 */
export async function wallUp(run: Run, deps: Deps): Promise<string[] | null> {
  const setting = run.config.wall;
  if (setting === undefined) return null;
  const { projectDir, task, signal } = run.job;
  // No fallback to an empty list: the wall would look on and hide no secret folder.
  const io = deps.wall;
  if (io === undefined) return ["wall: the command gave no list of secret folders, so the wall cannot hide them."];
  const opened = openWall({ projectDir, runId: task.id, runsDir: join(projectDir, WORKFLOW_RUNS_DIR), setting, io });
  if (!opened.ok) return [opened.line];
  const proof = await proveWall(opened.wall, projectDir, io, signal);
  if (!proof.ok) {
    opened.wall.close();
    return proof.lines;
  }
  run.wall = opened.wall;
  deps.onWall?.(`wall: on (${setting}), proof passed in ${proof.ms} ms`);
  return null;
}
