/** Test data for `agent-stack story`: a temp repo with an accepted plan of two tasks, the fake `claude`, and the calls of the command. */
import { existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { acceptCommand } from "../../src/commands/accept.js";
import { resumeCommand, type ResumeOptions } from "../../src/commands/resume.js";
import { storyCommand, type StoryOptions } from "../../src/commands/story.js";
import { commitFile, handJournal } from "./gate-fixtures.js";
import { git, put, quiet, workflows } from "./cycle-fixtures.js";
import type { Json } from "./fixtures.js";
import { until } from "./resume-more-fixtures.js";
import { doneWith, fake, reviewWith, roleRepo, type Logged } from "./role-fixtures.js";

export const PLAN_ID = "r-20261217-090000";
export const PLAN_PATH = "docs/specs/s1/PLAN.md";
export const SPEC_PATH = "docs/specs/s1/SPEC.md";

const flows = (endSteps: Json[], more: Json): Json => ({
  ...workflows(),
  plan: { steps: [{ step: "write", role: "implementer" }, { step: "commit" }] },
  "story-end": { steps: endSteps },
  ...more,
});

/** The end of the default switchboard: a review, then the full tests. */
const END_STEPS: Json[] = [{ step: "review", role: "code-reviewer" }, { step: "checks", run: ["test"] }];

const taskBlock = (n: number, workflow = "task"): string =>
  `## Task ${n}: change number ${n}\n\nWorkflow: ${workflow}\nCriteria: AC-${n}\nText: Write the file t${n}.txt with the word good.\nVerify: test -f t${n}.txt\n`;

export const planText = (tasks = 2): string => `# Plan\n\n${Array.from({ length: tasks }, (_, i) => taskBlock(i + 1)).join("\n")}`;

export interface Setup {
  atEnd?: string[];
  /** The workflow of the fix runs (default `task`). */
  fix?: string;
  fixes?: number;
  end?: Json[];
  plan?: string;
  /** More workflows, and the gates file of the switchboard (`gates` key of the index). */
  workflows?: Json;
  gates?: Json;
}

/** A repo with the switchboard of a story and a plan run that a human accepted; the tree is clean on feat/x. */
export async function storyRepo(over: Setup = {}): Promise<string> {
  const dir = roleRepo({ workflows: flows(over.end ?? END_STEPS, over.workflows ?? {}) });
  const gates = over.gates === undefined ? {} : { gates: "./gates.json" };
  put(dir, ".agents/switchboard/switchboard.json", JSON.stringify({ workflows: "./workflows.json", roles: "./roles.json", story: "./story.json", ...gates }));
  if (over.gates !== undefined) put(dir, ".agents/switchboard/gates.json", JSON.stringify(over.gates));
  put(dir, ".agents/switchboard/story.json", JSON.stringify({ after: ["plan"], atEnd: over.atEnd ?? ["test"], end: "story-end", fix: over.fix ?? "task", fixes: over.fixes ?? 1 }));
  put(dir, SPEC_PATH, "# Spec\n\n- **AC-1:** one.\n- **AC-2:** two.\n");
  const sha = commitFile(dir, PLAN_PATH, over.plan ?? planText());
  handJournal(dir, PLAN_ID, { workflow: "plan", commits: [sha] });
  const lines: string[] = [];
  const code = await acceptCommand(PLAN_ID, { projectDir: dir, out: (l) => lines.push(l), env: {}, yes: true });
  if (code !== 0) throw new Error(`the plan was not accepted: ${lines.join("; ")}`);
  return dir;
}

/** What the fake answers for the writer of one task: it writes its own file. */
export const writesFile = (n: number, over: Json = {}): Json => ({ ...doneWith({ commit: { type: "feat", subject: `change ${n}` }, ...over }), writes: { [`t${n}.txt`]: "good\n", "work.txt": "good\n" } });

/** The answers of a task that goes to a commit: the writer, then the reader. */
export const task = (n: number): Json[] => [writesFile(n), reviewWith()];

export interface Called {
  code: number;
  lines: string[];
  text: string;
  log: Logged[];
}

type StoryIoOver = { signal?: AbortSignal; now?: () => Date; machine?: ReturnType<typeof quiet>; /** Aborts this controller when the fake `claude` has its first call: a signal that depends on the fact, not on the time. */ abortAtFirstCall?: AbortController };

/** One call of `agent-stack story`, with the fake `claude` answering in the order of `responses`. */
export async function story(dir: string, responses: unknown[], options: StoryOptions = {}, io: StoryIoOver = {}, id = PLAN_ID): Promise<Called> {
  const f = fake(responses);
  const lines: string[] = [];
  const { abortAtFirstCall, ...given } = io;
  if (abortAtFirstCall !== undefined) void until(() => f.log().length > 0).then(() => abortAtFirstCall.abort());
  const code = await storyCommand(id, options, { projectDir: dir, out: (l) => lines.push(l), env: f.env, machine: quiet(), now: () => new Date(2026, 11, 17, 12, 0, 0), ...given, ...(abortAtFirstCall === undefined ? {} : { signal: abortAtFirstCall.signal }) });
  return { code, lines, text: lines.join("\n"), log: f.log() };
}

/** One call of `agent-stack resume <id> --comment ...` with the same fake. */
export async function resumeRun(dir: string, id: string, responses: unknown[], options: ResumeOptions = { allowTest: [] }): Promise<Called> {
  const f = fake(responses);
  const lines: string[] = [];
  const code = await resumeCommand(id, { allowTest: [], ...options }, { projectDir: dir, out: (l) => lines.push(l), env: f.env, machine: quiet(), human: { CLAUDECODE: undefined }, tty: false });
  return { code, lines, text: lines.join("\n"), log: f.log() };
}

const storyStatePath = (dir: string, plan: string): string => join(dir, ".claude/tmp/workflow-runs", `story-${plan}.json`);

/** The story state as JSON. */
export const stateOf = (dir: string, plan = PLAN_ID): Json => JSON.parse(readFileSync(storyStatePath(dir, plan), "utf8")) as Json;

export const saveState = (dir: string, state: Json, plan = PLAN_ID): void => writeFileSync(storyStatePath(dir, plan), JSON.stringify(state, null, 2));

/** The ids of the runs of the story, in order. */
export const runIds = (dir: string): string[] => (stateOf(dir).runs as { id: string }[]).map((r) => r.id);

export const runState = (dir: string, id: string): Json => JSON.parse(readFileSync(join(dir, ".claude/tmp/workflow-runs", id, "state.json"), "utf8")) as Json;

export const saveRunState = (dir: string, id: string, state: Json): void => writeFileSync(join(dir, ".claude/tmp/workflow-runs", id, "state.json"), JSON.stringify(state, null, 2));

/** The names of the commands that the journal of a run says ran. */
export function commandsOf(dir: string, id: string): string[] {
  const lines = readFileSync(join(dir, ".claude/tmp/workflow-runs", id, "journal.jsonl"), "utf8").trim().split("\n").map((l) => JSON.parse(l) as Json);
  return lines.flatMap((l) => ((l.commands ?? []) as { name: string }[]).map((c) => c.name));
}

export const folders = (dir: string): string[] => (existsSync(join(dir, ".claude/tmp/workflow-runs")) ? readdirSync(join(dir, ".claude/tmp/workflow-runs")).sort() : []);

export const subjects = (dir: string): string[] => git(dir, "log", "--format=%s").split("\n");
