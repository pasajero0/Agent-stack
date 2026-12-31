/** A temp git project for the tests of the step `evidence`: a spec, a PLAN.md beside it, the end workflow, and a `show.mjs` that leaves a mark when it runs. */
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { headSha } from "../../src/adapters/git/git.js";
import { projectKey } from "../../src/checks/hidden-paths.js";
import { runWorkflow } from "../../src/runner/cycle.js";
import type { Answer, StepRecord, StepLine } from "../../src/runner/types.js";
import { GATES, git, put, workflows } from "../runner/cycle-fixtures.js";
import { ROLES, type Json } from "../runner/fixtures.js";
import { deps, fake, roleRepo } from "../runner/role-fixtures.js";

const PLAN = "r-20261230-100000";
const SPEC = "docs/specs/ev2/SPEC.md";
export const PLAN_FILE = "docs/specs/ev2/PLAN.md";
const TASK = "## Task 1: change\nWorkflow: task\nCriteria: AC-1\nText: do it\nVerify: pnpm vitest run tests/a.test.ts\n";

const marks: string[] = [];

export function cleanMarks(): void {
  for (const m of marks.splice(0)) rmSync(m, { recursive: true, force: true });
}

export interface EvidenceProject {
  dir: string;
  /** The file `show.mjs` writes when it runs; it is outside the project. */
  mark: string;
  /** The folder of the journal and the evidence file of the run. */
  runDir: string;
}

/** `show`: the text of the Show line (null: the plan has none); `plan: false`: PLAN.md is not committed; `build`: `commands.build`; `allowed`: the allow list (default `node show.mjs`); `workflows`: replaces the workflows. */
export function evidenceProject(over: { show?: string | null; plan?: boolean; build?: string; allowed?: string[]; workflows?: Json } = {}): EvidenceProject {
  const flows = over.workflows ?? { ...workflows(), plan: { steps: [{ step: "write", role: "implementer" }, { step: "commit" }] }, "story-end": { steps: [{ step: "evidence", run: ["evidence"] }] } };
  const dir = roleRepo({ roles: ROLES, workflows: flows });
  const home = mkdtempSync(join(tmpdir(), "evidence1-mark-"));
  marks.push(home);
  const mark = join(home, "mark");
  put(dir, ".agents/switchboard/switchboard.json", JSON.stringify({ workflows: "./workflows.json", roles: "./roles.json", story: "./story.json" }));
  put(dir, ".agents/switchboard/story.json", JSON.stringify({ after: ["plan"], atEnd: [], end: "story-end", fix: "task", fixes: 1 }));
  const allowed = [...((GATES.run as Json).allowedCommands as string[]), ...(over.allowed ?? ["node show.mjs"])];
  const commands = { ...(GATES.commands as Json), ...(over.build === undefined ? {} : { build: over.build }) };
  put(dir, ".claude/gates.json", JSON.stringify({ ...GATES, commands, run: { allowedCommands: allowed } }));
  put(dir, "show.mjs", `import { writeFileSync } from "node:fs";\nwriteFileSync(${JSON.stringify(mark)}, "ran");\n`);
  put(dir, SPEC, "# Spec\n\n- **AC-1:** one.\n");
  if (over.plan !== false) put(dir, PLAN_FILE, `# Plan\n\n${over.show === null ? "" : `${over.show ?? "Show: node show.mjs"}\n\n`}${TASK}`);
  git(dir, "add", "-A");
  git(dir, "commit", "-q", "-m", "docs: the spec and the plan");
  const runDir = join(dir, ".claude", "tmp", "workflow-runs", "r-20261230-110000");
  mkdirSync(runDir, { recursive: true });
  return { dir, mark, runDir };
}

export interface EvidenceRun {
  answer: Answer;
  steps: StepRecord[];
  lines: StepLine[];
  /** The text of the evidence file, or null when there is none. */
  file: string | null;
}

/** The end run of the story with the step `evidence`; `story: false` leaves the facts of a story out; `responses` are the fake answers of the roles; `signal` aborts the run. */
export async function runEvidence(p: EvidenceProject, over: { story?: boolean; responses?: unknown[]; signal?: AbortSignal } = {}): Promise<EvidenceRun> {
  const f = fake(over.responses ?? []);
  const journal = join(p.runDir, "journal.jsonl");
  const answer = await runWorkflow(
    {
      projectDir: p.dir,
      workflow: "story-end",
      task: { id: "r-20261230-110000", text: "end", verify: "" },
      reviewBase: headSha(p.dir),
      ...(over.story === false ? {} : { story: { plan: PLAN, spec: SPEC } }),
      journal,
      ...(over.signal === undefined ? {} : { signal: over.signal }),
    },
    deps(p.dir, f.env),
  );
  const lines = existsSync(journal)
    ? readFileSync(journal, "utf8").split("\n").filter((l) => l.trim() !== "").map((l) => JSON.parse(l) as { type: string }).filter((l): l is StepLine => l.type === "step")
    : [];
  const file = join(p.runDir, "evidence.md");
  return { answer, steps: answer.kind === "refused" ? [] : answer.steps, lines, file: existsSync(file) ? readFileSync(file, "utf8") : null };
}

/** The folders of the real run of the project that are left in `os.tmpdir()` (the prefix of the copy of Task 3). */
export function copiesLeft(p: EvidenceProject): string[] {
  const prefix = `agent-stack-evidence-${projectKey(p.dir)}-`;
  return readdirSync(tmpdir()).filter((n) => n.startsWith(prefix));
}
