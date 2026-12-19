/** Test data for the gates of the runner: a repo with gated workflows, runs that write a journal, and a hand-made journal. */
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { runWorkflow } from "../../src/runner/cycle.js";
import { WORKFLOW_RUNS_DIR } from "../../src/journal/run-folder.js";
import type { Answer, RoleRequest } from "../../src/runner/types.js";
import { git, ok, put, quiet, repo, writes, type Play } from "./cycle-fixtures.js";
import type { Json } from "./fixtures.js";

const CODE_STEPS: Json[] = [
  { step: "code", role: "implementer" },
  { step: "checks", run: ["test"], onRed: "code" },
  { step: "commit", onRed: "code" },
];

/** A workflow with no commit step: its run ends `done` with no commit. */
const NO_COMMIT_STEPS: Json[] = [{ step: "code", role: "implementer" }, { step: "checks", run: ["test"] }];

export const GATED_WORKFLOWS: Json = {
  spec: { attempts: 2, steps: CODE_STEPS },
  design: { attempts: 2, steps: CODE_STEPS },
  plan: { attempts: 2, steps: CODE_STEPS },
  build: { attempts: 2, steps: CODE_STEPS },
  bare: { steps: NO_COMMIT_STEPS },
};

export const ID = "r-20261216-100000";
export const ID2 = "r-20261216-110000";
export const ID3 = "r-20261216-120000";

/** The index with a `gates` key, and the gates file, written into the switchboard of `dir`. */
export function writeGates(dir: string, gates: Json | string): void {
  put(dir, ".agents/switchboard/switchboard.json", JSON.stringify({ workflows: "./workflows.json", roles: "./roles.json", gates: "./gates.json" }));
  put(dir, ".agents/switchboard/gates.json", typeof gates === "string" ? gates : JSON.stringify(gates, null, 2));
}

/** A temp repo with the gated workflows and the given gates. */
export function gatedRepo(gates: Json = { plan: { after: ["spec"] } }): string {
  const dir = repo({ workflows: GATED_WORKFLOWS });
  writeGates(dir, gates);
  return dir;
}

export interface Line {
  answer: Answer;
  calls: RoleRequest[];
  journal: string;
}

/** One run of a workflow with a journal, as `agent-stack start task` makes it; the writer writes `work.txt` with the text of the run. */
export async function runLine(dir: string, workflow: string, id: string, over: { after?: string; plays?: Play[] } = {}): Promise<Line> {
  const calls: RoleRequest[] = [];
  const left = [...(over.plays ?? [writes(dir, `good ${id}\n`)])];
  const journal = join(dir, WORKFLOW_RUNS_DIR, id, "journal.jsonl");
  const answer = await runWorkflow(
    { projectDir: dir, workflow, task: { id, text: "Write the work file", verify: "" }, journal, ...(over.after === undefined ? {} : { after: over.after }) },
    {
      ...quiet(),
      callRole: async (call) => {
        calls.push(call);
        return (await left.shift()?.(call)) ?? ok;
      },
    },
  );
  return { answer, calls, journal };
}

/** A commit of one file; returns its sha. */
export function commitFile(dir: string, rel: string, text: string): string {
  put(dir, rel, text);
  git(dir, "add", "-A");
  git(dir, "commit", "-q", "-m", `docs: ${rel}`);
  return git(dir, "rev-parse", "HEAD");
}

/** A journal written by hand: one step line per commit, and the answer line. */
export function handJournal(
  dir: string,
  id: string,
  o: { workflow?: string; kind?: string; commits?: string[]; questions?: string[]; noAnswer?: boolean; noWorkflow?: boolean } = {},
): void {
  const commits = o.commits ?? [];
  const steps = commits.map((c, i) => ({ type: "step", task: id, workflow: o.workflow ?? "spec", step: `s${i}`, outcome: "ok", commit: c, warnings: [] }));
  const asked = (o.questions ?? []).map((q) => `question for a human: ${q}`);
  const first = steps[0];
  if (first !== undefined) first.warnings = asked;
  const answer = { type: "answer", task: id, ...(o.noWorkflow === true ? {} : { workflow: o.workflow ?? "spec" }), kind: o.kind ?? "done", commit: commits.at(-1) ?? null, steps: steps.length, warnings: asked };
  const lines = o.noAnswer === true ? steps : [...steps, answer];
  const file = join(dir, WORKFLOW_RUNS_DIR, id, "journal.jsonl");
  mkdirSync(join(file, ".."), { recursive: true });
  writeFileSync(file, lines.map((l) => JSON.stringify(l)).join("\n") + "\n");
}
