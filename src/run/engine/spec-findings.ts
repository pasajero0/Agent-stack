/**
 * The spec review findings file `<stage folder>/spec-findings.md` and what the gate:spec-approve card shows of it.
 * Spec: docs/specs/v04/SPEC.md, "Gate card" (spec-approve). The loop itself is in templates/claude/skills/spec/SKILL.md.
 * Form: `Full passes: N` and one line per finding: `- <critical|warning|suggestion> | <open|closed> | <section> | <line> | <what is wrong>`.
 */
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { SpecOutput } from "../schemas.js";
import { stageTmp } from "./plan-file.js";

/** The most full passes the spec step makes. */
export const MAX_FULL_PASSES = 3;

export type Severity = "critical" | "warning" | "suggestion";

export interface SpecFinding {
  severity: Severity;
  open: boolean;
  section: string;
  line: string;
  text: string;
}

export interface SpecFindings {
  passes: number;
  findings: SpecFinding[];
}

/** The m1 cleaning of a finding text: drop control characters (keep tab, LF, VT, FF, CR), fold each whitespace run to one space, trim. */
export function cleanFindingText(s: string): string {
  return s
    .replace(/[\u0000-\u0008\u000E-\u001F\u007F-\u009F]/gu, "")
    .replace(/\s+/gu, " ")
    .trim();
}

const LINE = /^- (critical|warning|suggestion) \| (open|closed) \| ([^|]*)\| ([^|]*)\| (.*)$/;

/** Parses the findings text; a line that is not in the form is ignored. */
export function parseFindings(md: string): SpecFindings {
  const passes = Number(/^Full passes:[ \t]*(\d+)/m.exec(md)?.[1] ?? "0");
  const findings: SpecFinding[] = [];
  for (const l of md.split("\n")) {
    const m = LINE.exec(l.trim());
    if (m === null) continue;
    findings.push({ severity: m[1] as Severity, open: m[2] === "open", section: (m[3] ?? "").trim(), line: (m[4] ?? "").trim(), text: (m[5] ?? "").trim() });
  }
  return { passes, findings };
}

/** The findings file of a stage, or null when the spec role wrote none. */
export function readFindings(projectDir: string, stage: string): SpecFindings | null {
  const file = join(projectDir, stageTmp(stage), "spec-findings.md");
  return existsSync(file) ? parseFindings(readFileSync(file, "utf8")) : null;
}

/** The review files of the spec role in the stage folder; an earlier spec attempt must not reach the card. */
export const REVIEW_FILES = ["spec-findings.md", "spec-excerpts.md"] as const;

/** Removes the review files of an earlier spec attempt; the driver calls it before each spec role call. */
export function clearReviewFiles(projectDir: string, stage: string): void {
  for (const f of REVIEW_FILES) rmSync(join(projectDir, stageTmp(stage), f), { force: true });
}

/** Writes the findings in the form of LINE: `Full passes: N`, then one line per finding; every field is cleaned (m1), `|` in section and line becomes `/`. */
export function formatFindings(f: SpecFindings): string {
  const lines = [`Full passes: ${f.passes}`];
  for (const x of f.findings) {
    const section = cleanFindingText(x.section.replace(/\|/g, "/"));
    const line = cleanFindingText(x.line.replace(/\|/g, "/"));
    lines.push(`- ${x.severity} | ${x.open ? "open" : "closed"} | ${section} | ${line} | ${cleanFindingText(x.text)}`);
  }
  return `${lines.join("\n")}\n`;
}

/** Writes the review files from an accepted spec answer: first removes both, then writes from the answer. */
export function writeReviewFiles(projectDir: string, stage: string, answer: SpecOutput): void {
  clearReviewFiles(projectDir, stage);
  const dir = join(projectDir, stageTmp(stage));
  mkdirSync(dir, { recursive: true });
  if (answer.fullPasses >= 1) {
    const findings = answer.findings.map((x) => ({ severity: x.severity, open: x.status === "open", section: x.section, line: x.line, text: x.text }));
    writeFileSync(join(dir, "spec-findings.md"), formatFindings({ passes: answer.fullPasses, findings }));
  }
  if (answer.excerpts.trim() !== "") writeFileSync(join(dir, "spec-excerpts.md"), answer.excerpts);
}

/** The card lines: the count of full passes, the open red findings, the warnings, the count of suggestions. */
export function findingsFacts(f: SpecFindings, folder = ".claude/tmp/<stage>"): { facts: string[]; whole: string[] } {
  const facts = [`review: full pass ${f.passes} of ${MAX_FULL_PASSES}`];
  const whole: string[] = [];
  const red = f.findings.filter((x) => x.severity === "critical" && x.open);
  if (red.length > 0) {
    whole.push(
      `NOT CLEAN — the author and the reviewer did not close these ${red.length} red (critical) findings:\n${red
        .map((x) => `  - ${x.section}, line ${x.line}: ${x.text}`)
        .join("\n")}`
    );
  }
  const warnings = f.findings.filter((x) => x.severity === "warning");
  if (warnings.length > 0) {
    whole.push(`warnings (fix after the release of this stage):\n${warnings.map((x) => `  - ${x.section}, line ${x.line}: ${x.text}`).join("\n")}`);
  }
  const suggestions = f.findings.filter((x) => x.severity === "suggestion").length;
  if (suggestions > 0) facts.push(`suggestions: ${suggestions} (all are in spec-findings.md in the stage folder ${folder}/)`);
  return { facts, whole };
}
