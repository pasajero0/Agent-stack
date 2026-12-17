/**
 * Helpers of the tests of `scripts/eval.mjs --runner`: a tasks folder with `runner` objects, and a copy of the eval
 * script whose `bin/cli.mjs` is a stub that writes the run folders and the exit code that a test names. No claude.
 */
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { copyEvalScript, tempDir } from "./helpers.js";

export type Json = Record<string, unknown>;

/** A task of the eval with a `runner` object; `over` changes the task, `runner` the object (null: no object). */
export function addRunnerTask(dir: string, id: string, over: { task?: Json; runner?: Json | null; files?: Record<string, string> } = {}): void {
  const fixture = join(dir, id, "fixture");
  mkdirSync(fixture, { recursive: true });
  for (const [path, text] of Object.entries(over.files ?? { "a.txt": "a\n" })) writeFileSync(join(fixture, path), text);
  const runner = over.runner === undefined ? { expect: "done" } : over.runner;
  const task = {
    mode: "task",
    description: "Change the a file",
    fixture: "fixture",
    check: "true",
    expect: "finished",
    ...(runner === null ? {} : { runner }),
    ...over.task,
  };
  writeFileSync(join(dir, id, "task.json"), JSON.stringify(task));
}

/** A tasks folder with the given ids, each a task with a `runner` object. */
export function runnerTasks(ids: string[] = ["t1"], over: Parameters<typeof addRunnerTask>[2] = {}): string {
  const dir = tempDir();
  for (const id of ids) addRunnerTask(dir, id, over);
  return dir;
}

const STUB = `import { appendFileSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
const a = process.argv.slice(2);
if (process.env.STUB_LOG) appendFileSync(process.env.STUB_LOG, JSON.stringify(a) + "\\n");
if (a[0] === "generate") {
  mkdirSync(".agents/switchboard", { recursive: true });
  writeFileSync(".agents/switchboard/switchboard.json", "{}");
  process.exit(0);
}
for (const f of JSON.parse(process.env.STUB_FOLDERS ?? "[]")) {
  const dir = join(".claude", "tmp", "workflow-runs", f.id);
  mkdirSync(dir, { recursive: true });
  if (f.journal !== null) writeFileSync(join(dir, "journal.jsonl"), f.journal);
}
if (process.env.STUB_HANG) {
  // The try that a signal must stop: say where it runs, then wait.
  writeFileSync(process.env.STUB_HANG, process.pid + " " + process.cwd());
  setInterval(() => {}, 1000);
} else {
  process.stdout.write(process.env.STUB_STDOUT ?? "");
  process.exit(Number(process.env.STUB_EXIT ?? 0));
}
`;

/** A copy of the eval script in a fake repo root; STUB_FOLDERS, STUB_EXIT, STUB_STDOUT, STUB_LOG and STUB_HANG tell the stub what to do. */
export function stubRoot(): string {
  const root = tempDir();
  for (const d of ["bin", "dist"]) mkdirSync(join(root, d));
  const script = copyEvalScript(root);
  writeFileSync(join(root, "dist", "index.js"), "");
  writeFileSync(join(root, "package.json"), JSON.stringify({ version: "0.0.0" }));
  writeFileSync(join(root, "bin", "cli.mjs"), STUB);
  return script;
}

/** The env of one try of the stub: the run folders it writes, its exit code and its first output. */
export function stubEnv(folders: { id: string; journal: string | null }[], exit: number, stdout = ""): Record<string, string> {
  const log = join(mkdtempSync(join(tempDir(), "stub-")), "log");
  return { STUB_FOLDERS: JSON.stringify(folders), STUB_EXIT: String(exit), STUB_STDOUT: stdout, STUB_LOG: log };
}

/** A step line of the journal; a role step has one call and a cost unless `over` says otherwise. */
export function stepLine(role: string | null, over: Json = {}): Json {
  return { type: "step", step: role ?? "commit", attempt: 1, role, calls: role === null ? null : 1, cost: role === null ? null : 0.1, outcome: "ok", ...over };
}

/** The answer line of the journal. */
export const answerLine = (kind: string, over: Json = {}): Json => ({ type: "answer", kind, ...over });

/** The text of a journal file from its lines; a string is a line as it is, so a test can write a broken one. */
export const journalOf = (...lines: (Json | string)[]): string => lines.map((l) => (typeof l === "string" ? l : JSON.stringify(l))).join("\n") + "\n";

/** A journal of a run that ends done after one writer and one reviewer. */
export const doneJournal = (): string => journalOf(stepLine("implementer"), stepLine("code-reviewer"), stepLine(null), answerLine("done", { commit: "abc" }));

/** A journal of a run that stops with `name` after one writer. */
export const stopJournal = (name: string): string => journalOf(stepLine("implementer", { outcome: "old-test" }), answerLine("stop", { name }));
