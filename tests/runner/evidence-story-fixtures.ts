/** The setup of the evidence story (evidence1): a story of one task with the line `Show: node show.mjs` and the step `evidence` in the end workflow. */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { storyCommand } from "../../src/commands/story.js";
import { acceptCommand } from "../../src/commands/accept.js";
import { GATES, put, quiet, workflows } from "./cycle-fixtures.js";
import { ROLES, type Json } from "./fixtures.js";
import { commitFile, handJournal } from "./gate-fixtures.js";
import { doneWith, fake, reviewWith, roleRepo, type Logged } from "./role-fixtures.js";
import { PLAN_ID, PLAN_PATH, SPEC_PATH, runIds } from "./story-fixtures.js";

const PLAN = `# Plan

Show: node show.mjs

## Task 1: write the value

Workflow: task
Criteria: AC-1
Text: Write the file src/value.txt with the number.
Verify: test -f src/value.txt
`;

/** The Show command: exits 0 when `src/value.txt` holds 2, and 1 otherwise. */
const SHOW = `import { readFileSync } from "node:fs";
let value = "";
try {
  value = readFileSync("src/value.txt", "utf8").trim();
} catch {}
process.exit(value === "2" ? 0 : 1);
`;

/** The end workflow of the story: the tests, the real run, the review. */
export async function evidenceStory(): Promise<string> {
  const end = [{ step: "test", run: ["test"] }, { step: "evidence", run: ["evidence"] }, { step: "review", role: "code-reviewer" }];
  const flows = { ...workflows(), plan: { steps: [{ step: "write", role: "implementer" }, { step: "commit" }] }, "story-end": { steps: end } };
  const dir = roleRepo({ roles: ROLES, workflows: flows });
  put(dir, ".agents/switchboard/switchboard.json", JSON.stringify({ workflows: "./workflows.json", roles: "./roles.json", story: "./story.json" }));
  put(dir, ".agents/switchboard/story.json", JSON.stringify({ after: ["plan"], atEnd: [], end: "story-end", fix: "task", fixes: 1 }));
  const allowed = [...((GATES.run as Json).allowedCommands as string[]), "node ok.mjs", "node show.mjs"];
  put(dir, ".claude/gates.json", JSON.stringify({ ...GATES, commands: { test: "node ok.mjs" }, run: { allowedCommands: allowed } }));
  put(dir, "ok.mjs", "process.exit(0);\n");
  put(dir, "show.mjs", SHOW);
  put(dir, SPEC_PATH, "# Spec\n\n- **AC-1:** src/value.txt holds 2.\n");
  const sha = commitFile(dir, PLAN_PATH, PLAN);
  handJournal(dir, PLAN_ID, { workflow: "plan", commits: [sha] });
  const lines: string[] = [];
  const code = await acceptCommand(PLAN_ID, { projectDir: dir, out: (l) => lines.push(l), env: {}, yes: true });
  if (code !== 0) throw new Error(`the plan was not accepted: ${lines.join("; ")}`);
  return dir;
}

/** The implementer of the task: writes `value` into src/value.txt. */
export const writesValue = (value: number): Json => ({ ...doneWith({ commit: { type: "feat", subject: `write ${value}` } }), writes: { "src/value.txt": `${value}\n` } });

export const review = (): Json => reviewWith();

export interface Told {
  code: number;
  log: Logged[];
  /** The text of the story report; empty when there is none. */
  report: string;
  /** The ids of the runs of the story, in order. */
  runs: string[];
}

/** One call of the story command with the fake `claude`. */
export async function tell(dir: string, responses: unknown[]): Promise<Told> {
  const f = fake(responses);
  const code = await storyCommand(PLAN_ID, {}, { projectDir: dir, out: () => undefined, env: f.env, machine: quiet(), now: () => new Date(2026, 11, 17, 12, 0, 0) });
  let report = "";
  try {
    report = readFileSync(join(dir, ".claude/tmp/workflow-runs", `story-${PLAN_ID}.report.md`), "utf8");
  } catch {
    report = "";
  }
  return { code, log: f.log(), report, runs: runIds(dir) };
}
