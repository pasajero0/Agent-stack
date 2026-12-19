/** Test data for brief 20: a run of the runner that stops, and a resume of it, with fake roles in a temp repo. */
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { resumeCommand, type ResumeIo, type ResumeOptions } from "../../src/commands/resume.js";
import { claudeRoles } from "../../src/roles/call-role.js";
import { runWorkflowLocked } from "../../src/runner/lock.js";
import { runFolder } from "../../src/journal/run-folder.js";
import type { Answer, Deps, Job, RoleRequest, Task } from "../../src/runner/types.js";
import { defaultVerify, ok, quiet, type Play } from "./cycle-fixtures.js";
import type { Json } from "./fixtures.js";

export const RID = "r-20261216-140000";

export const stateFileOf = (dir: string, id = RID): string => join(runFolder(dir, id), "state.json");
export const journalOf = (dir: string, id = RID): string => join(runFolder(dir, id), "journal.jsonl");

/** The state of the run as JSON; the keys are not typed, because a test reads them one by one. */
export const stateOf = (dir: string, id = RID): Json => JSON.parse(readFileSync(stateFileOf(dir, id), "utf8")) as Json;

export const journalLines = (dir: string, id = RID): Json[] =>
  readFileSync(journalOf(dir, id), "utf8").trim().split("\n").map((l) => JSON.parse(l) as Json);

/** A role with a list of plays; one play per call, the next call of a role with none left answers ok. */
function roles(plays: Record<string, Play[]>, calls: RoleRequest[]) {
  const left = new Map(Object.entries(plays).map(([role, list]) => [role, [...list]]));
  return {
    callRole: async (call: RoleRequest) => {
      calls.push(call);
      return (await left.get(call.name)?.shift()?.(call)) ?? ok;
    },
  };
}

export interface Launched {
  answer: Answer;
  calls: RoleRequest[];
}

/** The first part of a run: as `agent-stack start task` makes it, with the journal and the state file. */
export async function launch(
  dir: string,
  plays: Record<string, Play[]>,
  more: { id?: string; task?: Partial<Task>; signal?: AbortSignal; stateFile?: string; job?: Partial<Job> } = {},
): Promise<Launched> {
  const id = more.id ?? RID;
  const calls: RoleRequest[] = [];
  const answer = await runWorkflowLocked(
    {
      projectDir: dir,
      workflow: "task",
      task: { id, text: "Write the work file", verify: defaultVerify(dir, "task"), ...more.task },
      journal: journalOf(dir, id),
      stateFile: more.stateFile ?? stateFileOf(dir, id),
      ...(more.signal ? { signal: more.signal } : {}),
      ...more.job,
    },
    { ...quiet(), ...roles(plays, calls) },
  );
  return { answer, calls };
}

export interface Resumed {
  code: 0 | 1 | 3;
  lines: string[];
  text: string;
  calls: RoleRequest[];
}

/** `agent-stack resume`, with fake roles; the caller is a human at a terminal unless the test says otherwise. */
export async function resume(
  dir: string,
  plays: Record<string, Play[]>,
  options: ResumeOptions = {},
  more: { id?: string; io?: ResumeIo } = {},
): Promise<Resumed> {
  const calls: RoleRequest[] = [];
  const lines: string[] = [];
  const code = await resumeCommand(more.id ?? RID, options, {
    projectDir: dir,
    out: (l) => lines.push(l),
    machine: quiet(),
    human: {},
    tty: true,
    ask: () => Promise.resolve("yes"),
    deps: roles(plays, calls),
    ...more.io,
  });
  return { code, lines, text: lines.join("\n"), calls };
}

/** The real roles of the runner with the fake `claude`, for the run `id`, and the machine of a quiet test. */
export function fakeDeps(dir: string, env: Record<string, string>, id = RID): Deps {
  return { ...claudeRoles({ projectDir: dir, runId: id, callsDir: join(runFolder(dir, id), "calls"), env }), ...quiet() };
}

/** Every file and folder under `rel` with its bytes: to prove that a refused resume changed nothing. */
export function folderBytes(dir: string, rel = ""): Record<string, string> {
  const out: Record<string, string> = {};
  const root = join(dir, rel);
  for (const name of readdirSync(root).sort()) {
    const path = join(rel, name);
    if (statSync(join(dir, path)).isDirectory()) Object.assign(out, folderBytes(dir, path));
    else out[path] = readFileSync(join(dir, path), "utf8");
  }
  return out;
}
