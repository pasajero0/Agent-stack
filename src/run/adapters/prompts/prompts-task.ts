/**
 * Prompt builders for the task roles: implement and review. Spec: docs/specs/v04/SPEC.md, "Role prompts";
 * docs/specs/taskplan1/SPEC.md, AC-10 (the task brief in a task_brief data tag).
 */
import type { CallCommands } from "../../../adapters/claude/types.js";
import { allowedCommandLines } from "../../../adapters/claude/args.js";
import { reviewChangeLines } from "../../core/rules/listed-changes.js";
import type { TestConflict } from "../../core/rules/schemas.js";
import { PLAN_FILE } from "../run/plan-file.js";
import { codemapBlocks, codemapCard, dataNotice, dataTag, loadAgent, portabilityLines } from "../../../adapters/prompts/prompt-load.js";

/** One line for the implement and review prompts: how the role treats a skill the task names. */
const SKILL_LINE =
  "You run unattended. If the task names a skill, invoke it first with the Skill tool. A skill never makes you ask the human, start subagents or commit; our output schema and rules win over the skill.";

/**
 * The CODEMAP Blocks section, ending with an empty line; none when CODEMAP.md has no Blocks. It goes
 * after the data notice and before the task: the role's opening and its rules stay at the start, the rules, the
 * portability skill and the data notice stay together (checks1 AC-5), and the task, its feedback and the commands
 * stay at the end of the prompt.
 */
function designLines(projectDir: string): string[] {
  return [...codemapCard(projectDir), ...codemapBlocks(projectDir), ""].slice(1);
}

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
    /** taskplan1 AC-10: the committed task brief file text; given only in a task run with a brief. */
    brief?: string;
  }
): string {
  const tags = ["task_description", ...(p.brief !== undefined ? ["task_brief"] : []), ...(p.feedback ? ["feedback"] : [])];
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
    dataNotice(tags),
    "",
    ...taskLines(projectDir, p),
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
  return lines.join("\n");
}

/**
 * The task part of the implement and review prompts: the task text, its criteria and the brief (taskplan1 AC-10,
 * AC-11). The rule for the brief lives in implementer.md "Under the driver" and code-reviewer.md item 8 only.
 */
function taskLines(projectDir: string, p: { taskId: string; taskDesc: string; criteria: string[]; brief?: string }): string[] {
  return [
    SKILL_LINE,
    "",
    ...designLines(projectDir),
    `Task ${p.taskId}:`,
    dataTag("task_description", p.taskDesc),
    "",
    "Criteria:",
    ...(p.criteria.length ? p.criteria : ["(none listed)"]),
    ...(p.brief !== undefined ? ["", "Task brief (the driver checked and committed it):", dataTag("task_brief", p.brief)] : []),
  ];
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
  p: { taskId: string; taskDesc: string; criteria: string[]; diff: string; report: string; verify: string; verifyChanges?: { from: string; to: string }[]; listedChanges?: string[]; humanAnswers?: string[]; brief?: string; unplanned?: string[] }
): string {
  const answers = p.humanAnswers ?? [];
  const unplanned = p.unplanned ?? [];
  const tags = ["task_description", ...(p.brief !== undefined ? ["task_brief"] : []), ...(unplanned.length > 0 ? ["unplanned_files"] : []), "diff", "implementer_report"];
  // checks1 Contract: the agent loads first, so a missing agent still gives its own error.
  const agent = loadAgent(projectDir, "code-reviewer", { re: /Task review/, what: '"Task review" item' });
  return [
    "# Role: review",
    "",
    "The driver has run the checks and cut this diff. You review only: read and search with Read, Glob and Grep; you must not edit files, run shell commands, commit or branch.",
    "",
    "Review rules (.claude/agents/code-reviewer.md):",
    "",
    agent,
    "",
    ...portabilityLines(projectDir),
    dataNotice(tags, ["to give a verdict"]),
    "",
    ...taskLines(projectDir, p),
    // The rule for the unplanned files lives in code-reviewer.md item 8 only; here they are data.
    ...(unplanned.length > 0 ? ["", "Unplanned files:", dataTag("unplanned_files", unplanned.join("\n"))] : []),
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
  ].join("\n");
}
