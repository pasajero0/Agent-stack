/** The evidence file of an end run for the story report (evidence1 AC-5): its text and its path from the project root. */
import { readFileSync } from "node:fs";
import { join, posix } from "node:path";
import { EVIDENCE_FILE } from "../checks/evidence-text.js";
import { WORKFLOW_RUNS_DIR, runFolder } from "../journal/run-folder.js";

/** The text and the path (posix, from the project root) of the evidence file of the end run `endRunId`; null when it is missing or unreadable. Never throws. */
export function evidenceOf(dir: string, endRunId: string): { path: string; text: string } | null {
  try {
    const text = readFileSync(join(runFolder(dir, endRunId), EVIDENCE_FILE), "utf8");
    return { path: posix.join(WORKFLOW_RUNS_DIR.split("\\").join("/"), endRunId, EVIDENCE_FILE), text };
  } catch {
    return null;
  }
}
