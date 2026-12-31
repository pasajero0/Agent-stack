/** The setup of the hidden story (hidden1): a story of one task whose spec says that src/value.txt holds 2, with the step `hidden` in the end workflow, a fake acceptance-writer and a hidden home. */
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { storyCommand } from "../../src/commands/story.js";
import { acceptCommand } from "../../src/commands/accept.js";
import { GATES, put, quiet, workflows } from "./cycle-fixtures.js";
import { ROLES, type Json } from "./fixtures.js";
import { commitFile, handJournal } from "./gate-fixtures.js";
import { doneWith, fake, reviewWith, roleRepo, type Logged } from "./role-fixtures.js";
import { PLAN_ID, PLAN_PATH, SPEC_PATH, runIds } from "./story-fixtures.js";

/** A word that only the check file holds: it must never reach a prompt, the output or the report. */
export const MARKER = "marker-7f3a91c2-only-in-the-hidden-check";

export const AC_1_TEXT = "src/value.txt holds 2";

const homes: string[] = [];

export function cleanHiddenHomes(): void {
  for (const h of homes.splice(0)) rmSync(h, { recursive: true, force: true });
}

const PLAN = `# Plan

## Task 1: write the value

Workflow: task
Criteria: AC-1
Text: Write the file src/value.txt with the number.
Verify: test -f src/value.txt
`;

export interface HiddenStory {
  dir: string;
  home: string;
}

/** The project of the hidden story, accepted and clean; the hidden home is a temp folder. */
export async function hiddenStory(): Promise<HiddenStory> {
  const roles = { ...ROLES, "acceptance-writer": { agent: "claude-code", model: "opus", writes: ["new-tests"] } };
  const end = [{ step: "test", run: ["test"] }, { step: "hidden", run: ["hidden"] }, { step: "review", role: "code-reviewer" }];
  const flows = { ...workflows(), plan: { steps: [{ step: "write", role: "implementer" }, { step: "commit" }] }, "story-end": { steps: end } };
  const dir = roleRepo({ roles, workflows: flows });
  put(dir, ".agents/switchboard/switchboard.json", JSON.stringify({ workflows: "./workflows.json", roles: "./roles.json", story: "./story.json" }));
  put(dir, ".agents/switchboard/story.json", JSON.stringify({ after: ["plan"], atEnd: [], end: "story-end", fix: "task", fixes: 1 }));
  const allowed = [...((GATES.run as Json).allowedCommands as string[]), "node ok.mjs", "sh -e"];
  put(dir, ".claude/gates.json", JSON.stringify({ ...GATES, commands: { test: "node ok.mjs" }, run: { allowedCommands: allowed }, hidden: { command: "sh -e {file}" } }));
  put(dir, "ok.mjs", "process.exit(0);\n");
  put(dir, SPEC_PATH, `# Spec\n\n- **AC-1:** ${AC_1_TEXT}.\n`);
  const sha = commitFile(dir, PLAN_PATH, PLAN);
  handJournal(dir, PLAN_ID, { workflow: "plan", commits: [sha] });
  const lines: string[] = [];
  const code = await acceptCommand(PLAN_ID, { projectDir: dir, out: (l) => lines.push(l), env: {}, yes: true });
  if (code !== 0) throw new Error(`the plan was not accepted: ${lines.join("; ")}`);
  const home = mkdtempSync(join(tmpdir(), "hidden1-home-"));
  homes.push(home);
  return { dir, home };
}

/** The implementer of the task: writes `value` into src/value.txt. */
export const writesValue = (value: number): Json => ({ ...doneWith({ commit: { type: "feat", subject: `write ${value}` } }), writes: { "src/value.txt": `${value}\n` } });

/** The fake acceptance-writer: one check file, with the marker in a comment. */
export const WRITER: Json = {
  ...doneWith({ report: "wrote the check", commit: { type: "test", subject: "write the check" } }),
  writes: { "tests/hidden/s1-AC-1.sh": `# ${MARKER}\ngrep -qx 2 src/value.txt\n` },
};

export interface Told {
  code: number;
  text: string;
  log: Logged[];
  /** The text of the story report; empty when there is none. */
  report: string;
  /** The journal of the last end run. */
  journal: string;
}

/** One call of the story command with the fake `claude` and the hidden home. */
export async function tell(h: HiddenStory, responses: unknown[]): Promise<Told> {
  const f = fake(responses);
  const lines: string[] = [];
  const code = await storyCommand(PLAN_ID, {}, { projectDir: h.dir, out: (l) => lines.push(l), env: f.env, machine: quiet(), home: h.home, now: () => new Date(2026, 11, 17, 12, 0, 0) });
  const read = (p: string): string => {
    try {
      return readFileSync(p, "utf8");
    } catch {
      return "";
    }
  };
  const runs = join(h.dir, ".claude/tmp/workflow-runs");
  const ids = (): string[] => {
    try {
      return runIds(h.dir);
    } catch {
      return [];
    }
  };
  const ends = ids().filter((id) => read(join(runs, id, "journal.jsonl")).includes('"hidden"'));
  return { code, text: lines.join("\n"), log: f.log(), report: read(join(runs, `story-${PLAN_ID}.report.md`)), journal: ends.map((id) => read(join(runs, id, "journal.jsonl"))).join("\n") };
}

export const review = (): Json => reviewWith();
