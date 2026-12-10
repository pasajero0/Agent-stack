/** Prompt builders for the driver's planning roles (scout, clarify, spec, plan). Spec: docs/specs/v04/SPEC.md, "Role prompts". */
import type { AnswerRecord } from "./types.js";
import { PLANNER_WORKER, loadSkill, loadSkillRules, mapSection, sectionWorkers } from "./prompt-load.js";

/** The scout prompt (scout1 Contract, AC-3): the only role whose rules live in the prompt; there is no scout skill. */
export function scoutPrompt(p: { description: string }): string {
  return [
    "# Role: scout",
    "",
    "The driver has started a task run. You only read the repository: you must not edit files, run commands, or do the task.",
    "",
    "Task description:",
    p.description,
    "",
    "- List the places that the next roles (clarify, then spec, then plan) should read first for this task: specs, the code the task changes, its tests, and the docs that define its words.",
    "- At most 30 entries, the most important first. Each entry has one line of why.",
    '- `path` is relative to the repository root. Give `lines` as "<first>-<last>" (or one number) when only part of a file matters; leave it out for a whole file or a folder.',
  ].join("\n");
}

export function clarifyPrompt(projectDir: string, p: { description: string; used: string[]; map?: readonly string[] }): string {
  const rules = loadSkillRules(projectDir, "grill", "the task described below", {
    re: /^## Under the driver[ \t]*$/m,
    what: '"## Under the driver" section',
  });
  return [
    "# Role: clarify",
    "",
    "The driver has created the run. You only read the code and ask; you must not edit files, write a spec or a plan, run commands, commit or branch.",
    "",
    "Rules (.claude/skills/grill/SKILL.md); follow 'Under the driver':",
    "",
    rules,
    "",
    "Task description:",
    p.description,
    ...mapSection(p.map),
    "",
    "- A stage id is letters then digits, like A1, and is not one already in use.",
    `- Ids already in use: ${p.used.length > 0 ? p.used.join(", ") : "none"}.`,
  ].join("\n");
}

export function specPrompt(
  projectDir: string,
  p: { stage: string; title: string; description: string; answers: AnswerRecord[]; map?: readonly string[]; budget?: { size: string; lines: number; criteria: number }; stageFolder?: string }
): string {
  const skill = loadSkill(projectDir, "spec", `${p.stage} ${p.title}`);
  const budget =
    p.budget === undefined
      ? []
      : [
          `Size budget: the human confirmed size ${p.budget.size}; the spec has at most ${p.budget.lines} lines and ${p.budget.criteria} criteria. Cut first: what an earlier spec or the glossary already says (link to it); a local term used once; extra criteria (one criterion per behaviour, edge cases as sub-points); a section that only restates the task. The budget is soft: if you go over it, write one line \`Over budget: <why>\` in the spec and in your summary. The driver does not refuse a spec for size; the human sees the counts and your line.`,
          "",
        ];
  const review =
    p.stageFolder === undefined
      ? []
      : [
          "",
          `Under the driver, the step Review of the skill above is one fixed loop: excerpts once, full pass, point fixes, full pass again; at most 3 full passes (count them in words: full pass 1 of 3). Collect the code and doc excerpts the spec stands on, each with its path and line numbers, before you write; you and the spec-reviewer read the excerpts, not the code. The driver writes the review files from your answer, so write nothing under .claude/. Return in your answer: the excerpts, the number of full passes, and the findings: \`Full passes: N\`, then one line per finding: \`- <critical|warning|suggestion> | <open|closed> | <section> | <line> | <what is wrong>\`; after a point check, update the open or closed mark of each finding. The spec-reviewer cannot write files and has no memory: give it the excerpts and the current findings in each prompt. The driver reads your answer for the spec-approve card: if you do not return them, the card shows no review. Fix only the lines of the open critical findings, with Edit, never by writing the file again. After the third full pass an open critical finding is not fixed again: the driver shows it to the human on the spec-approve card. Warnings and suggestions never start a new pass.`,
        ];
  const answers = p.answers
    .filter((a) => a.group !== "minor")
    .map((a) => `Q: ${a.question}\nA: ${a.answer}`)
    .join("\n\n");
  const minors = p.answers.filter((a) => a.group === "minor");
  const minorBlock =
    minors.length === 0
      ? []
      : [
          "",
          "Minor answers (these are the grill too; each is the recommendation unless the human changed it):",
          ...minors.map((a, i) => `- m${i + 1}: ${a.question} — ${a.answer} (${a.changed === true ? "changed by the human" : "recommended"})`),
          "",
          "Look at each minor answer again after the main answers: a main answer can change it. In the spec, list every minor decision you took under the heading `### Minor decisions` inside `## Decisions`, one line each, in the order m1, m2, …; write `(overridden)` after each one you decided otherwise than its answer above, with the reason.",
        ];
  return [
    "# Role: spec",
    "",
    "The driver has set up the branch and asked the grill questions. You must not commit, branch, push, write code or write a plan.",
    "",
    "Task: write a full spec; the branch exists; do not commit, branch or push.",
    "",
    // By title, never by number: a step added to the skill must not shift which one is skipped (hotfix 0.4.4).
    "Skip the step **Hand over** of the skill: the driver commits the spec and stops for the human's approval. Do not ask about committing, merging or handing over.",
    "",
    "The driver checks your `## Terms` with `trace --terms` after you: a word the project shares goes into the glossary in this change, and a word for this spec only is marked `(local)`.",
    "",
    ...budget,
    "Description:",
    p.description,
    "",
    "Main answers (these are the grill; the human answered each):",
    answers || "(none)",
    ...minorBlock,
    ...mapSection(p.map),
    "",
    "The /spec skill follows.",
    "",
    skill,
    // Last, after the skill: the answers stay near the top of the prompt and the map stays right before the skill.
    ...review,
  ].join("\n");
}

export function planPrompt(
  projectDir: string,
  p: {
    stage: string;
    title: string;
    comment?: string | null;
    map?: readonly string[];
    /** The effective allow list (`.claude/bin/allowed --list`), allow1 AC-13. */
    allowed?: readonly string[];
    /** The rejected plan's refusals, `<id>: <reason>: <text>` (allow1 AC-9). */
    refused?: readonly string[];
    /** replan1 AC-4: the done sub-tasks, the deferred ids and the `criteria:` line of the change. */
    replan?: { done: readonly { id: string; ac: readonly string[]; desc: string; verify: string }[]; deferred: readonly string[]; criteria: string };
    /** ADR 0019: the planning method section of the hired planner (`plannerSection`), placed after the skill. */
    planner?: readonly string[];
  }
): { text: string; workers: string[] } {
  const skill = loadSkill(projectDir, "plan", `${p.stage} ${p.title}`);
  const lines = [
    "# Role: plan",
    "",
    "The human has approved the spec and the branch exists. You must not run verify, commit or implement, and you change no files.",
    "",
    "The spec is approved and the branch exists: skip the precondition and step 1; do not run verify, commit or implement.",
    "",
    "Do not make a task whose only work is to run every check: the driver runs every verify again before the accept gate. A verify that calls `.claude/bin/trace` must name its stage; a verify must not call `.claude/bin/health`.",
    "",
    "A task's verify runs only that task's own test files, never a whole folder or the full suite: the driver runs the wide suites itself at the final check and measure.",
    "",
  ];
  if (p.allowed) {
    lines.push(
      "The allowed check commands (`.claude/bin/allowed --list`, the allow list): write every verify from these commands only; no $, no backslash. The plan gate refuses a plan with any other verify.",
      ...(p.allowed.length > 0 ? p.allowed.map((e) => `- ${e}`) : ["(none)"]),
      ""
    );
  }
  if (p.replan) {
    const r = p.replan;
    lines.push(
      "This is a replan. The done sub-tasks are read-only: do not return them and do not reuse their ids.",
      ...(r.done.length > 0 ? r.done.map((t) => `${t.id} [${t.ac.join(", ")}] done: ${t.desc}; verify: ${t.verify}`) : ["(no done sub-task)"]),
      `Deferred sub-tasks (kept; do not return them and do not reuse their ids): ${r.deferred.length > 0 ? r.deferred.join(", ") : "none"}`,
      `The spec changed since the old plan: ${r.criteria}`,
      "Return only new sub-tasks. Put every added or changed criterion into the ac of a new sub-task.",
      ""
    );
  }
  // ADR 0015 D2: the ids line goes before the subtasks.json line, so that line stays right before the map section.
  lines.push("Sub-task ids are subtask-1, subtask-2 and so on, in order.");
  lines.push("Do not write subtasks.json: return the tasks in your output (`tasks`); the program writes the file.");
  if (p.comment) lines.push("", "The human rejected the previous plan. Their comment:", p.comment);
  if (p.refused && p.refused.length > 0) lines.push(`Refused by the allow list: ${p.refused.join("; ")}`);
  lines.push(...mapSection(p.map), "", "The /plan skill follows.", "", skill);
  lines.push(...(p.planner ?? []));
  // Q1: after the skill, so the map stays right before the skill (as the spec prompt keeps its review block last).
  lines.push(
    "",
    "A task that only changes documents (Markdown, comments, no behaviour) lists no acceptance criteria: leave its `ac` empty. Its verify checks the text, for example with grep."
  );
  return { text: lines.join("\n"), workers: sectionWorkers(PLANNER_WORKER, p.planner ?? []) };
}

/** The criterion line `- **AC-n:**` and its continuation lines, up to the next criterion or heading. Empty if absent. */
export function criterionText(specMd: string, acId: string): string {
  const lines = specMd.split(/\r?\n/);
  const start = lines.findIndex((l) => l.replace(/^\s*[-*]\s*\*\*/, "").startsWith(`${acId}:`) && /^\s*[-*]\s*\*\*/.test(l));
  if (start < 0) return "";
  const out = [lines[start]];
  for (let i = start + 1; i < lines.length; i++) {
    const l = lines[i];
    if (/^#{1,6}\s/.test(l) || /^\s*[-*]\s*\*\*AC-\d+/.test(l)) break;
    out.push(l);
  }
  while (out.length > 1 && out[out.length - 1].trim() === "") out.pop();
  return out.join("\n");
}

const RISK_WORDS = [
  "security",
  "auth",
  "authentication",
  "authorization",
  "permission",
  "password",
  "token",
  "secret",
  "payment",
  "money",
  "billing",
  "migration",
  "concurrency",
  "race",
  "lock",
];
const RISK_RE = new RegExp(`\\b(?:${RISK_WORDS.join("|")})\\b`, "i");

export function isRisky(text: string): boolean {
  return RISK_RE.test(text);
}
