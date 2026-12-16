/**
 * `agent-stack accept <run-id> [--yes]`: a human accepts a finished run of the line; the mark `.agents/accepted/<run-id>.json` lets a
 * gated pipeline start with `--after <run-id>`. It prints what the run made, then asks `Type yes:` (a terminal) or needs `--yes` (no
 * terminal). It refuses inside Claude Code. Exit codes: 0 accepted (or already), 1 refused or not accepted.
 */
import { createInterface } from "node:readline/promises";
import { prepareAccept, writeMark } from "../line/task-cycle/accept.js";
import { outOf } from "../utils/out-of.js";

export interface AcceptIo {
  /** `--yes`: the human has read what the run made; needed when there is no terminal. */
  yes?: boolean;
  projectDir?: string;
  out?: (line: string) => void;
  /** The environment the check of `CLAUDECODE` reads; tests give their own. */
  env?: Record<string, string | undefined>;
  /** Is stdin a terminal; tests say. */
  tty?: boolean;
  /** Asks the human one question and gives the answer; tests give their own. */
  ask?: (question: string) => Promise<string>;
}

async function askHuman(question: string): Promise<string> {
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  try {
    return await rl.question(question);
  } finally {
    rl.close();
  }
}

/** The yes of the human: `--yes`, or the word `yes` typed at a terminal. A line says why not, when it is not given. */
async function agreed(id: string, io: AcceptIo, out: (line: string) => void): Promise<boolean> {
  if (io.yes === true) return true;
  if ((io.tty ?? process.stdin.isTTY) !== true) {
    out(`refused: there is no terminal to ask in; read the lines above, then run: agent-stack accept ${id} --yes`);
    return false;
  }
  const answer = await (io.ask ?? askHuman)(`Accept run ${id}? Type yes: `);
  if (answer.trim() !== "yes") out(`not accepted: run ${id}; nothing is written`);
  return answer.trim() === "yes";
}

export async function acceptCommand(runId: string, io: AcceptIo = {}): Promise<0 | 1> {
  const out = outOf(io);
  try {
    const dir = io.projectDir ?? process.cwd();
    const found = prepareAccept(dir, runId, io.env ?? process.env);
    for (const l of found.lines) out(l);
    if (found.kind !== "ready") return found.kind === "already" ? 0 : 1;
    if (!(await agreed(runId, io, out))) return 1;
    out(`mark: ${writeMark(dir, found.mark)}`);
    return 0;
  } catch (e) {
    out(`error: ${e instanceof Error ? e.message : String(e)}`);
    return 1;
  }
}
