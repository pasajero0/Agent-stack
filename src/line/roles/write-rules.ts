/** The lines of a writer's prompt about what it may write; task-cycle checks the same rules after the call. */
import type { WriteWord } from "../switchboard/words.js";

const MAY: Record<WriteWord, string> = {
  code: "source code and all other files that are not tests or documentation",
  "new-tests": "new test files",
  docs: "documentation (*.md files and everything under docs/)",
};

/** The start of task-cycle refuses a word that is not in MAY, so every word of a running role is here. */
export function writeRules(writes: string[], testGlobs: string[], writesCode = true): string[] {
  const may = Object.entries(MAY).filter(([word]) => writes.includes(word)).map(([, text]) => text);
  const mayLine = `You may write: ${may.join("; ")}. A file of another kind stops the task.`;
  // A role that writes only documentation has no tests to protect and no config to change.
  if (!writesCode) return [mayLine];
  const marks = testGlobs.length === 0
    ? "No pattern marks test files in this project."
    : `These patterns mark test files: ${testGlobs.join(", ")}. Helpers under these patterns count as tests too.`;
  return [
    mayLine,
    "An old test file is a test file that exists at the start of the task. Never change, move or delete an old test file; write new tests into a new file.",
    marks,
    "If an old test contradicts the task, change nothing in it: answer TEST_CONFLICT.",
    "A change of scripts, dependencies or check configs stops the task. Do not make it: report the need in your answer instead.",
  ];
}
