/** Prompt builders for the task roles: implement and review. Spec: docs/specs/v04/SPEC.md, "Role prompts". */
import type { CallCommands } from "../model/types.js";
import { allowedCommandLines } from "../model/args.js";
import { reviewChangeLines } from "../listed-changes.js";
import type { TestConflict } from "../schemas.js";
import { PLAN_FILE } from "./plan-file.js";
import { DESIGN_WORKER, codemapBlocks, dataNotice, dataTag, loadAgent, portabilityLines, workerSection } from "../prompt-load.js";
import type { BuiltPrompt, WorkerPart } from "../prompt-load.js";

/**
 * The design words of the hired worker and the CODEMAP Blocks section (ADR 0019), ending with an empty line. They go
 * after the data notice and before the task: the role's opening and its rules stay at the start, the rules, the
 * portability skill and the data notice stay together (checks1 AC-5), and the task, its feedback and the commands
 * stay at the end of the prompt.
 */
function designLines(projectDir: string, more: readonly WorkerPart[] = []): WorkerPart {
  const part = workerSection(projectDir, DESIGN_WORKER, "Design words (hired worker mattpocock/codebase-design/SKILL.md)");
  return {
    lines: [...part.lines, ...codemapBlocks(projectDir), ...more.flatMap((m) => m.lines), ""].slice(1),
    workers: [...part.workers, ...more.flatMap((m) => m.workers)],
  };
}

/** The title of a hired worker section (hire1 Contract → Section titles); no `contract` gives the short form. */
function workerTitle(name: string, path: string, contract?: string): string {
  return `${name} (hired worker ${path}; our rules win${contract ? `; contract: ${contract}` : ""})`;
}

/*
 * The contracts are the `<rules>` text of hire1 Contract → Worker contracts, one string each. The `notes` of
 * workers.json repeat them one rule per item (hire1 D4); a second list here would be a duplicate rule list.
 */
const TDD = "mattpocock/tdd/SKILL.md";
const TDD_TESTS = "mattpocock/tdd/tests.md";
const TDD_MOCKING = "mattpocock/tdd/mocking.md";
const TDD_CONTRACT =
  "the task and its verify are the seams: never ask the human to confirm seams; " +
  "codebase-design is already in this prompt: never call the Skill tool";
const REVIEW_WORKER = "mattpocock/code-review/SKILL.md";
const REVIEW_CONTRACT =
  "spawn no subagents; use no issue tracker; ask nothing; " +
  "pick no fixed point and run no git command: the diff below is the change; " +
  "answer only in our review output schema; " +
  "check Duplicated Code against the blocks in the Blocks section of CODEMAP.md, not only inside the diff; " +
  "do not report what arch-scan counts (layer violations, clone pairs, dead exports, duplicate rule lists, blocks without a test): the tests enforce them";

/** One worker section after the design words: the worker path, the section name and the contract (none: short title). */
interface WorkerEntry {
  path: string;
  name: string;
  contract?: string;
}

/** The one ordered list of the implement role (hire1 AC-3): the prompt sections and the missing-worker log come from it. */
const IMPLEMENT_ENTRIES: readonly WorkerEntry[] = [
  { path: TDD, name: "Test method", contract: TDD_CONTRACT },
  { path: TDD_TESTS, name: "Test examples" },
  { path: TDD_MOCKING, name: "Mocking" },
];
/** The one ordered list of the review role (hire1 AC-7). */
const REVIEW_ENTRIES: readonly WorkerEntry[] = [{ path: REVIEW_WORKER, name: "Review method", contract: REVIEW_CONTRACT }];

const entryParts = (projectDir: string, entries: readonly WorkerEntry[]): WorkerPart[] =>
  entries.map((e) => workerSection(projectDir, e.path, workerTitle(e.name, e.path, e.contract)));

/** The worker paths implement needs, for the missing-worker log; derived from the entry list (hire1 AC-3). */
export const IMPLEMENT_WORKERS: readonly string[] = [DESIGN_WORKER, ...IMPLEMENT_ENTRIES.map((e) => e.path)];
/** The worker paths review needs, for the missing-worker log; derived from the entry list (hire1 AC-7). */
export const REVIEW_WORKERS: readonly string[] = [DESIGN_WORKER, ...REVIEW_ENTRIES.map((e) => e.path)];

/** ADR 0019 section 4: the implement and review roles may call an installed skill; this line sets the limits. */
const UNATTENDED_SKILL_LINE =
  "You run unattended: when the task names a skill, invoke it with the Skill tool first; a skill never makes you ask the human, start subagents or commit; our output schema and rules win.";

export function implementPrompt(
  projectDir: string,
  p: {
    taskId: string;
    taskDesc: string;
    criteria: string[];
    feedback: string | null;
    /** Every answer the human gave for this task at gate:limit, oldest first (Q1). */
    humanAnswers?: string[];
    /** The commands its `--allowedTools` is built from; the prompt lists the same (AC-4). */
    commands: CallCommands;
    /** The name of the stage's plan file (ADR 0015). */
    planName?: string;
    /** `commands.generate`: the driver runs these after the call. */
    generate?: string[];
  }
): BuiltPrompt {
  const design = designLines(projectDir, entryParts(projectDir, IMPLEMENT_ENTRIES));
  // checks1 Contract: the agent loads first, so a missing agent still gives its own error.
  const agent = loadAgent(projectDir, "implementer", { re: /^## Under the driver[ \t]*$/m, what: '"## Under the driver" section' });
  const plan = p.planName ?? PLAN_FILE;
  const lines = [
    "# Role: implement",
    "",
    `The driver has created the branch and recorded this task's base. The driver, not you, runs the checks, the review and the commit. You must not commit, branch or edit ${plan}.`,
    "",
    "Rules (.claude/agents/implementer.md); follow 'Under the driver':",
    "",
    // The agent file names the new plan file; an old stage has the old one (ADR 0015).
    agent.replaceAll(PLAN_FILE, plan),
    "",
    ...portabilityLines(projectDir),
    dataNotice(p.feedback ? ["task_description", "feedback"] : ["task_description"]),
    "",
    ...design.lines,
    UNATTENDED_SKILL_LINE,
    "",
    `Task ${p.taskId}:`,
    dataTag("task_description", p.taskDesc),
    "",
    "Criteria:",
    ...(p.criteria.length ? p.criteria : ["(none listed)"]),
  ];
  if (p.feedback) lines.push("", "FROM THE PROGRAM (checks or review of the previous attempt):", dataTag("feedback", p.feedback));
  if (p.humanAnswers && p.humanAnswers.length > 0) lines.push("", ...p.humanAnswers.map((a) => `FROM THE HUMAN: ${a}`));
  lines.push(
    "",
    p.commands.verify.trim() === "" ? "This task has no verify command." : `The task's verify: \`${p.commands.verify}\` (the driver runs it after you).`,
    p.commands.test.trim() === "" ? "No test command is listed: do not try to run tests; say so in the report." : `The test command: \`${p.commands.test}\`. Run the task's verify (it runs this task's tests; it is allowed exactly as written); do not run the full test command, the driver runs it after you.`,
    "Run only the test files of your own changes, by file name, plus typecheck. Never run a folder, the whole suite or the test command: the driver runs them after the task.",
    "While you work, run only the test files of your own task, never whole folders.",
    ...(p.commands.testFile?.trim() ? [`To run one test file, use \`${p.commands.testFile.trim()} <file>\`. The test command with a file path after it may run the whole suite, so do not use it for that.`] : []),
    "",
    "Shell commands you may run (anything else is denied, so do not try it):",
    ...allowedCommandLines(p.commands),
    ...(p.generate && p.generate.length > 0 ? ["", `The driver runs these generators after you: ${p.generate.join(", ")}; do not edit their output files by hand.`] : []),
    "",
    "Create and change files only with the Write and Edit tools, never with Bash (cat > … <<EOF, python3 -, sed -i, tee): such Bash commands are refused and waste turns.",
    "",
    "End with a report of what you did."
  );
  return { text: lines.join("\n"), workers: design.workers };
}

/** The test conflict as gate:limit shows it and the retried implement reads it (AC-64). */
export function conflictText(c: TestConflict, criteria: string[]): string {
  // By id at the line start, as criterionText cuts it: a body that mentions the id does not match.
  const id = c.criterion.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const text = criteria.find((t) => new RegExp(`^\\s*[-*]\\s*\\*\\*${id}:\\*\\*`).test(t));
  return [
    "The implementer reported TEST_CONFLICT and left the test alone.",
    `Test: ${c.test}`,
    `Criterion: ${c.criterion}`,
    ...(text ? [text] : []),
    `Reason: ${c.reason}`,
  ].join("\n");
}

export function reviewPrompt(
  projectDir: string,
  p: { taskId: string; taskDesc: string; criteria: string[]; diff: string; report: string; verify: string; verifyChanges?: { from: string; to: string }[]; listedChanges?: string[]; humanAnswers?: string[] }
): BuiltPrompt {
  const design = designLines(projectDir, entryParts(projectDir, REVIEW_ENTRIES));
  const answers = p.humanAnswers ?? [];
  // checks1 Contract: the agent loads first, so a missing agent still gives its own error.
  const agent = loadAgent(projectDir, "code-reviewer", { re: /Task review/, what: '"Task review" item' });
  const lines = [
    "# Role: review",
    "",
    "The driver has run the checks and cut this diff. You review only: read and search with Read, Glob and Grep; you must not edit files, run shell commands, commit or branch.",
    "",
    "Review rules (.claude/agents/code-reviewer.md):",
    "",
    agent,
    "",
    ...portabilityLines(projectDir),
    dataNotice(["task_description", "diff", "implementer_report"], ["to give a verdict"]),
    "",
    ...design.lines,
    UNATTENDED_SKILL_LINE,
    "",
    `Task ${p.taskId}:`,
    dataTag("task_description", p.taskDesc),
    "",
    "Criteria:",
    ...(p.criteria.length ? p.criteria : ["(none listed)"]),
    ...(p.criteria.length === 0
      ? ["", "This task lists no criteria (a task that only changes documents has none). Do not block because the verify does not prove criteria: set verifyProves to true. Judge the diff against the task text."]
      : []),
    ...(answers.length > 0
      ? ["", ...answers.map((a) => `FROM THE HUMAN: ${a}`), "These answers from the human change the task text: judge the diff against the task text as these answers change it."]
      : []),
    "",
    `Verify: ${p.verify.trim() === "" ? "(none)" : `\`${p.verify}\``}`,
    "",
    "Diff:",
    dataTag("diff", p.diff),
    "",
    "UNVERIFIED CLAIMS FROM THE IMPLEMENTER (check them against the diff, do not trust them):",
    dataTag("implementer_report", p.report),
    "",
    ...reviewChangeLines(p),
    "Return two verdicts (spec, quality) and whether the task's verify proves its criteria.",
  ];
  return { text: lines.join("\n"), workers: design.workers };
}
