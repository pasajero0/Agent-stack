/**
 * The plan prompt of a task run: the architecture card, the task description, the allow list and the brief rules. It
 * holds no /plan skill text, because that skill tells the role to write story tasks. The brief rules live here only.
 * Spec: docs/specs/taskplan1/SPEC.md, Contract "Prompts", AC-5.
 */
import { MAX_BRIEF_FILES, MAX_BRIEF_GOAL, NEW_THING_KINDS } from "../../core/config/lists.js";
import { COMPLEXITIES, TIERS } from "../../../shared/routing-check.js";
import { codemapCard, dataNotice, dataTag } from "../../../adapters/prompts/prompt-load.js";

const or = (items: readonly string[]): string => `${items.slice(0, -1).join(", ")} or ${items[items.length - 1] ?? ""}`;

/** The brief rules (taskplan1 Contract "Plan role output"). */
const BRIEF_RULES: readonly string[] = [
  "Return `tasks` as [] and the task brief in `brief`. The driver checks the brief. If a check fails, the driver calls you once more with the problems.",
  `- goal: what the task changes, one line of 1 to ${MAX_BRIEF_GOAL} characters.`,
  `- tier: ${or(TIERS)}; complexity: ${or(COMPLEXITIES)}. They are the size of the change.`,
  `- files: 1 to ${MAX_BRIEF_FILES} repo-relative paths that the task changes or adds, tests included. Name each path once. No absolute path, no .. segment, nothing under .git/ or .claude/.`,
  `- newThings: each new thing the task adds, with its kind (${or(NEW_THING_KINDS)}), its name, the folder it goes in and the list it extends ("none" when it extends no list). Put each new thing in the folder the architecture card names, and extend the list the card names. Return [] when the task adds no new thing.`,
  "- verify: one check command from the allowed check commands. It runs this task's tests and can fail. Nothing in it may keep it from failing (such as || true).",
  "- Every text field is one line, with no backtick, no |, no < and no >.",
  "If you cannot plan without a human decision, leave `brief` out and put your questions in needsHumanDecision.",
];

export function briefPrompt(projectDir: string, p: { description: string; allowed: readonly string[] }): string {
  return [
    "# Role: plan (task brief)",
    "",
    "You write the task brief of one task run, before implement. You change no files and you do not commit: the driver writes the brief file and commits it.",
    "",
    dataNotice(["task_description"]),
    ...codemapCard(projectDir),
    "",
    "The task:",
    dataTag("task_description", p.description),
    "",
    "The allowed check commands (`.claude/bin/allowed --list`, the allow list): write the verify from these commands only; no $, no backslash.",
    ...(p.allowed.length > 0 ? p.allowed.map((e) => `- ${e}`) : ["(none)"]),
    "",
    "The brief rules:",
    ...BRIEF_RULES,
  ].join("\n");
}
