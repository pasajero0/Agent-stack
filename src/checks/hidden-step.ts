/** The step `hidden` of an end run: runs the checks of a complete hidden store on the result, and decides by their exit codes, never by a role. */
import { homedir } from "node:os";
import { git } from "../adapters/git/git.js";
import { fresh, noted } from "../guards/writes.js";
import type { CallInfo, Deps, Job, Run, StepResult } from "../runner/types.js";
import { hiddenSettings, plantedSettings, type HiddenSettings } from "../switchboard/run-config.js";
import { ACCEPTANCE_WRITER, HIDDEN } from "../switchboard/words.js";
import { refusal } from "./commands.js";
import { hiddenLines } from "./hidden-lines.js";
import { readMarks, type SetAside } from "./hidden-marks.js";
import { criteriaOf, judge, mapFiles, type Criterion } from "./hidden-map.js";
import { projectKey, storeDir } from "./hidden-paths.js";
import { fillCommand, runOnResult } from "./hidden-result.js";
import { readStore, specHash, type Store } from "./hidden-store.js";
import { NO_CHECK, writeStore } from "./hidden-writer.js";

const blocked = (reason: string): StepResult => ({ outcome: "blocked", reason });

const NO_STORE = "hidden: the hidden store of this story is not complete after the writer part";
const NO_ROLE_CALL = `hidden: the runner has no role call for the step "${HIDDEN}"`;

type Story = NonNullable<Job["story"]>;

/** AC-13: what must be set before anything is made; null when it is. */
function missing(run: Run, command: string): string | null {
  if (command.trim() === "" || !command.includes("{file}")) {
    return `hidden: hidden.command in .claude/gates.json must be a command with {file} (for example pnpm vitest run {file}); write it, or remove the step "${HIDDEN}" of the workflow`;
  }
  if (!run.roles.has(ACCEPTANCE_WRITER)) return `hidden: ${run.boardFiles.roles} has no role "${ACCEPTANCE_WRITER}"; add it, or remove the step "${HIDDEN}" of the workflow`;
  return null;
}

/** Everything the run on the result needs, once the gates are passed. */
interface Ready {
  store: Store;
  criteria: Criterion[];
  files: { file: string; ids: string[] }[];
  marks: SetAside[];
}

/** What every part of the step needs: the run, the story, the settings and the project key. */
interface Ctx {
  run: Run;
  story: Story;
  settings: HiddenSettings;
  key: string;
}

/** The complete store whose spec is the spec at HEAD, with its criteria, its files and its set-aside entries; or the stop. */
function ready(ctx: Ctx, store: Store): StepResult | Ready {
  const { run, story, settings } = ctx;
  const dir = run.job.projectDir;
  const spec = git(dir, ["show", `HEAD:${story.spec}`]);
  if (!spec.ok) return blocked(`hidden: the spec ${story.spec} cannot be read at HEAD: ${spec.stderr.trim()}`);
  if (specHash(spec.stdout) !== store.sha) {
    return blocked(`hidden: the spec ${story.spec} changed since the hidden checks were written; write new ones: agent-stack story ${story.plan} --new-hidden`);
  }
  const criteria = criteriaOf(spec.stdout);
  const files = mapFiles(store.files, criteria.map((c) => c.id));
  if (files.length === 0) return blocked(NO_CHECK);
  const marks = readMarks(dir, story.plan);
  if ("why" in marks) return blocked(`hidden: ${marks.why}`);
  // A.8: the filled command is checked against the allow list of the real project before the first run.
  for (const m of files) {
    const refused = refusal(dir, fillCommand(settings, m.file));
    if (refused !== null) return blocked(`hidden: ${refused}`);
  }
  return { store, criteria, files, marks: marks.entries };
}

/** The complete store of the story: the stored one, or the one the writer part makes first (with the call it made); or the stop. */
async function storeOf(ctx: Ctx, stepName: string, deps: Deps): Promise<StepResult | { store: Store; call?: CallInfo; called?: true }> {
  const { run, story, settings, key } = ctx;
  const where = storeDir(deps.hiddenHome ?? homedir(), key, story.plan);
  let read = readStore(where);
  let call: CallInfo | undefined;
  let called = false;
  if (read.kind === "none") {
    if (deps.callRoleIn === undefined) return blocked(NO_ROLE_CALL);
    const written = await writeStore({ run, stepName, store: where, settings, prepare: plantedSettings(run.job.projectDir).prepare, key, story, callRoleIn: deps.callRoleIn });
    if ("stop" in written) return written.stop;
    call = written.call;
    called = true;
    read = readStore(where);
  }
  if (read.kind !== "ok") return { outcome: "blocked", reason: read.kind === "bad" ? `hidden: ${read.why}` : NO_STORE, role: ACCEPTANCE_WRITER, ...(call === undefined ? {} : { call }) };
  return { store: read.store, ...(called ? { called } : {}), ...(call === undefined ? {} : { call }) };
}

/** The step `hidden`: the writer part when there is no complete store, then the run of the stored files on the result. */
export async function hiddenStep(run: Run, stepName: string, deps: Deps): Promise<StepResult> {
  const settings = hiddenSettings(run.job.projectDir);
  const why = missing(run, settings.command);
  if (why !== null) return blocked(why);
  const { story } = run.job;
  if (story === undefined) return blocked(`hidden: the step "${stepName}" runs only in the end run of a story; start it with agent-stack story <plan-run-id>`);
  const ctx = { run, story, settings, key: projectKey(run.job.projectDir) };
  const got = await storeOf(ctx, stepName, deps);
  if ("outcome" in got) return got;
  const result = await onResult(ctx, got.store);
  return { ...result, ...(got.called === true ? { role: ACCEPTANCE_WRITER } : {}), ...(got.call === undefined ? {} : { call: got.call }) };
}

/** The stored files run on the result, and the outcome decided by their exit codes. */
async function onResult(ctx: Ctx, stored: Store): Promise<StepResult> {
  const { run, story, settings, key } = ctx;
  const got = ready(ctx, stored);
  if ("outcome" in got) return got;
  const { store, criteria, files } = got;
  const ran = await runOnResult({ run, store, settings, prepare: plantedSettings(run.job.projectDir).prepare, key, plan: story.plan, files: files.map((m) => m.file) });
  if ("stop" in ran) return ran.stop;
  const mine = got.marks.filter((e) => e.spec === store.sha);
  const judged = judge({ criteria, files, ends: ran.ends, base: store.base, setAside: new Set(mine.map((e) => e.id)) });
  const lines = hiddenLines(judged, store.notes, Object.fromEntries(mine.map((e) => [e.id, e.reason])), story.plan);
  const { counts } = judged;
  const outcome = counts.didNotStart > 0 ? "blocked" : counts.red > 0 ? "red" : "ok";
  const commands = [{ name: HIDDEN, cmd: HIDDEN, exit: outcome === "ok" ? 0 : 1 }];
  const notes = noted(fresh(run, lines.warnings));
  return outcome === "ok" ? { outcome, commands, ...notes } : { outcome, reason: lines.reason.join("\n"), commands, ...notes };
}
