/** `agent-stack accept <run-id>`: reads the journal of a finished run, shows what it made, and writes the acceptance mark of a human. */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { git } from "../adapters/git/git.js";
import { isRunId } from "../shared/run-id.js";
import { isRecord } from "../utils/is-record.js";
import { loadRunnerConfig } from "../switchboard/run-config.js";
import { operatorCovers } from "../guards/operator-yes.js";
import type { YesBy } from "../shared/yes-by.js";
import { notAHuman, ownTerminal, popupProblem } from "../guards/human.js";
import { QUESTION_PREFIX } from "../journal/journal.js";
import { isReviewNote } from "../switchboard/words.js";
import { ACCEPTED_DIR, markPath, readMark, resolveCommit, type Mark } from "../guards/acceptance-mark.js";
import { WORKFLOW_RUNS_DIR } from "../journal/run-folder.js";

/** What the journal of a run says: the answer line, and each step line. */
interface Read {
  answer: Record<string, unknown> | null;
  steps: Record<string, unknown>[];
}

function readJournal(file: string): Read {
  const lines = readFileSync(file, "utf8").split("\n").filter((l) => l.trim() !== "");
  const parsed = lines.flatMap((l) => {
    try {
      const v: unknown = JSON.parse(l);
      return isRecord(v) ? [v] : [];
    } catch {
      return [];
    }
  });
  const answers = parsed.filter((l) => l.type === "answer");
  return { answer: answers.at(-1) ?? null, steps: parsed.filter((l) => l.type === "step") };
}

const textsOf = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);

/** The commits of the steps in order, each once; the last commit of the answer when no step line has one. */
function commitsOf(read: Read): string[] {
  const made = read.steps.flatMap((s) => (typeof s.commit === "string" ? [s.commit] : []));
  const last = read.answer?.commit;
  const all = made.length === 0 && typeof last === "string" ? [last] : made;
  return [...new Set(all)];
}

/** The notes of the last answer line that are questions: still open, so the card shows their texts. */
const openQuestions = (read: Read): string[] => [...new Set(textsOf(read.answer?.warnings).filter((w) => w.startsWith(QUESTION_PREFIX)))];

/** What a step line has of one kind, and the last answer line has not: it came before the answer of a human (`--comment`). */
function before(read: Read, kind: (w: string) => boolean): number {
  const last = textsOf(read.answer?.warnings);
  return new Set(read.steps.flatMap((l) => textsOf(l.warnings)).filter((w) => kind(w) && !last.includes(w))).size;
}

/**
 * The questions of the run for a human: the open ones in full. A question or a review note that only a step line has came before
 * the last answer of a human: one line with the numbers and the journal, so nothing is lost and the card does not show it as open.
 */
function questionsOf(read: Read, id: string): string[] {
  const asked = before(read, (w) => w.startsWith(QUESTION_PREFIX));
  const notes = before(read, isReviewNote);
  const parts = [...(asked === 0 ? [] : [`${asked} ${asked === 1 ? "question" : "questions"}`]), ...(notes === 0 ? [] : [`${notes} review ${notes === 1 ? "note" : "notes"}`])];
  const line = `${parts.join(" and ")} came before the last answer of a human; see ${WORKFLOW_RUNS_DIR}/${id}/journal.jsonl`;
  return [...openQuestions(read), ...(parts.length === 0 ? [] : [line])];
}

/** What the run said about itself, as `start` printed it: `NO GUARANTEES` first, then each warning of the answer line that is no question (the questions are shown on their own). */
function warningsOf(read: Read): string[] {
  const warnings = textsOf(read.answer?.warnings).filter((w) => !w.startsWith(QUESTION_PREFIX));
  return [...(read.answer?.guaranteed === false ? ["NO GUARANTEES"] : []), ...warnings.map((w) => `warning: ${w}`)];
}

/** The files each commit changed, in the order of the commits, each once. Null with a reason when git cannot say. */
function filesOf(dir: string, commits: string[]): { files: string[] } | { why: string } {
  const files = new Set<string>();
  for (const c of commits) {
    // `-z --no-renames`: the names are the real names, not C-quoted, and a rename is a delete and an add.
    const r = git(dir, ["diff", "--name-only", "--no-renames", "-z", `${c}^`, c]);
    if (!r.ok) return { why: `git cannot list the files of commit ${c.slice(0, 7)} (${r.stderr.trim()}); nothing is accepted` };
    for (const f of r.stdout.split("\0")) if (f !== "") files.add(f);
  }
  return { files: [...files] };
}

/** Why this run cannot be accepted; null when it can. */
function problem(id: string, read: Read | null): string | null {
  if (read === null) return `run ${id} is unknown: there is no journal in ${join(WORKFLOW_RUNS_DIR, id)}`;
  const kind = read.answer?.kind;
  if (kind !== "done") return `run ${id} is not done (its answer is ${typeof kind === "string" ? kind : "missing"}); only a done run can be accepted`;
  const name = read.answer?.workflow;
  if (typeof name !== "string" || name === "") return `run ${id} names no workflow in its answer (a run from before 0.7.0); nothing is accepted`;
  return commitsOf(read).length === 0 ? `run ${id} made no commit; there is nothing to accept` : null;
}

/** Why the caller is no human for `accept`: with `--popup` the operator chat passes; else only a terminal of a human. */
function humanProblem(id: string, env: Record<string, string | undefined>, popup: boolean): string | null {
  const command = `agent-stack accept ${id}`;
  if (popup) return popupProblem(command, env);
  return notAHuman(env) ? ownTerminal(command, env) : null;
}

/** `env` is the environment of the caller: the mark must come from a human at a terminal, never from inside Claude Code. */
export function prepareAccept(dir: string, id: string, env: Record<string, string | undefined>, popup = false): Prepared {
  const wrong = humanProblem(id, env, popup);
  if (wrong !== null) return refused(wrong);
  // Only a `--popup` call reads the settings; a bad list is refused here, also for a run that is already accepted (the RunError is the refusal).
  const list = popup ? loadRunnerConfig(dir).operatorAnswers : undefined;
  const file = join(dir, WORKFLOW_RUNS_DIR, id, "journal.jsonl");
  const read = isRunId(id) && existsSync(file) ? readJournal(file) : null;
  const why = problem(id, read);
  if (why !== null || read === null) return refused(why ?? `run ${id} is unknown`);
  // A mark that cannot be read, or is not a mark of this run, is replaced; a good one is left as it is.
  if ("mark" in readMark(dir, id)) return { kind: "already", lines: [`run ${id} is already accepted: ${ACCEPTED_DIR}/${id}.json; nothing is changed`] };
  return prepared(dir, id, read, yesBy(popup, list, read));
}

/** How the yes comes: `operator` when the list covers this accept (a run with no guarantees is never covered), `popup` for another `--popup` call, else `terminal`. */
function yesBy(popup: boolean, list: readonly string[] | undefined, read: Read): YesBy {
  if (!popup) return "terminal";
  return operatorCovers(list, { accept: { guaranteed: read.answer?.guaranteed !== false } }) ? "operator" : "popup";
}

/** What `agent-stack accept` found, before anything is written: a refusal, a mark that is already there, or what a yes would accept. */
export type Prepared = { kind: "refused" | "already"; lines: string[] } | { kind: "ready"; lines: string[]; mark: Mark; by: YesBy };

const refused = (line: string): Prepared => ({ kind: "refused", lines: [line] });

/** The commits of the run as full shas; a word that is no commit (the journal can be forged) never reaches another git command. */
function resolveAll(dir: string, id: string, read: Read): { commits: string[] } | { why: string } {
  const resolved = commitsOf(read).map((c) => ({ c, full: resolveCommit(dir, c) }));
  const bad = resolved.find((r) => r.full === null);
  if (bad !== undefined) return { why: `run ${id} names "${bad.c.slice(0, 40)}" as a commit, and it is not a commit of this repository; nothing is accepted` };
  return { commits: resolved.map((r) => r.full ?? "") };
}

/** What a yes would accept: the mark to write and the lines that show it. Nothing is written here. */
function prepared(dir: string, id: string, read: Read, by: YesBy): Prepared {
  const found = resolveAll(dir, id, read);
  if ("why" in found) return refused(found.why);
  const { commits } = found;
  const changed = filesOf(dir, commits);
  if ("why" in changed) return refused(changed.why);
  const workflow = typeof read.answer?.workflow === "string" ? read.answer.workflow : "";
  const mark: Mark = { run: id, workflow, commits, files: changed.files, time: new Date().toISOString() };
  const lines = [
    `accept run ${id}`,
    `workflow: ${workflow}`,
    ...commits.map((c) => `commit: ${c}`),
    ...changed.files.map((f) => `file: ${f}`),
    ...warningsOf(read),
    ...questionsOf(read, id),
  ];
  return { kind: "ready", lines, mark, by };
}

/** Writes the mark, after the yes of a human; a bad mark of the same run is replaced. Returns the path shown to the human. */
export function writeMark(dir: string, mark: Mark): string {
  mkdirSync(join(dir, ACCEPTED_DIR), { recursive: true });
  writeFileSync(markPath(dir, mark.run), JSON.stringify(mark, null, 2) + "\n");
  return `${ACCEPTED_DIR}/${mark.run}.json`;
}
