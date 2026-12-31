/** The step `evidence` of an end run: the Show command of the plan, run once in a temp copy at HEAD. */
import { dirname, join, posix } from "node:path";
import { git } from "../adapters/git/git.js";
import { fresh, noted } from "../guards/writes.js";
import type { Run, StepResult } from "../runner/types.js";
import { loadRunnerConfig } from "../switchboard/run-config.js";
import { BUILD, EVIDENCE } from "../switchboard/words.js";
import { writeAtomic } from "../utils/write-atomic.js";
import { refusal } from "./commands.js";
import { EVIDENCE_FILE, noneText } from "./evidence-text.js";
import { showLine } from "./plan-show.js";

const blocked = (reason: string): StepResult => ({ outcome: "blocked", reason });

/** No real run: the file says why, and the record says `none`, so the story report does not list the step as not run. */
function noRun(run: Run, journal: string, line: string, warnings: string[]): StepResult {
  writeAtomic(join(dirname(journal), EVIDENCE_FILE), noneText(line));
  return { outcome: "ok", commands: [{ name: EVIDENCE, cmd: "none", exit: 0 }], ...noted(fresh(run, warnings)) };
}

/** Why the allow list refuses `commands.build` (when set) or the Show command; null when it refuses none. */
function refusedCommand(dir: string, show: string): string | null {
  const build = loadRunnerConfig(dir).commands[BUILD];
  for (const cmd of [...(build === undefined ? [] : [build]), show]) {
    const why = refusal(dir, cmd);
    if (why !== null) return why;
  }
  return null;
}

export async function evidenceStep(run: Run, _stepName: string): Promise<StepResult> {
  const { story, journal, projectDir: dir } = run.job;
  if (story === undefined || journal === undefined) {
    return blocked(`evidence: the step runs only in the end run of a story; start it with agent-stack story <plan-run-id>`);
  }
  const planPath = posix.join(posix.dirname(story.spec.replace(/\\/g, "/")), "PLAN.md");
  const plan = git(dir, ["show", `HEAD:${planPath}`]);
  if (!plan.ok) return blocked(`evidence: the plan ${planPath} cannot be read at HEAD: ${plan.stderr.trim()}`);
  const shown = showLine(plan.stdout);
  if (shown.kind === "bad") return blocked(`evidence: ${shown.problems[0] ?? "the Show line is not valid"}`);
  if (shown.kind === "missing") {
    return noRun(run, journal, "none — the plan names no Show line", [`evidence: no real run: ${planPath} has no Show line`]);
  }
  if (shown.kind === "none") return noRun(run, journal, `none — the plan says: ${shown.reason}`, []);
  const refused = refusedCommand(dir, shown.command);
  if (refused !== null) return blocked(`evidence: ${refused}`);
  return blocked("evidence: the real run is not built yet");
}
