/** A temp git project with agent files, and the fake `claude` of tests/run, for the tests of the roles of the line. */
import { mkdtempSync, readFileSync, existsSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { headSha } from "../../src/run/adapters/git/git.js";
import { claudeRoles } from "../../src/line/roles/call-role.js";
import { taskCycle } from "../../src/line/task-cycle/cycle.js";
import type { Answer, Deps, RoleRequest, Task } from "../../src/line/task-cycle/types.js";
import type { Role } from "../../src/line/switchboard/types.js";
import { defaultVerify, git, put, quiet, repo } from "./cycle-fixtures.js";
import { ROLES, type Json } from "./fixtures.js";

const FAKE = fileURLToPath(new URL("../run/fake-claude.mjs", import.meta.url));

const aside: string[] = [];

/** The fake `claude` with its responses in order; the file of the log is `log`. */
export function fake(responses: unknown[]): { env: Record<string, string>; log: () => Logged[] } {
  const folder = mkdtempSync(join(tmpdir(), "line-fake-"));
  aside.push(folder);
  const script = join(folder, "script.json");
  const log = join(folder, "log.jsonl");
  writeFileSync(script, JSON.stringify(responses));
  return {
    env: { AGENT_STACK_CLAUDE: FAKE, FAKE_CLAUDE_SCRIPT: script, FAKE_CLAUDE_LOG: log, AGENT_STACK_OUTER_SANDBOX: "0" },
    log: () => (existsSync(log) ? readFileSync(log, "utf8").trim().split("\n").map((l) => JSON.parse(l) as Logged) : []),
  };
}

export interface Logged {
  argv: string[];
  env: Record<string, string | null>;
  prompt: string;
}

export function cleanFakes(): void {
  for (const d of aside.splice(0)) rmSync(d, { recursive: true, force: true });
}

export const valueAfter = (argv: string[], flag: string): string | undefined => {
  const i = argv.indexOf(flag);
  return i >= 0 ? argv[i + 1] : undefined;
};

const AGENT = (name: string): string => `---\nname: ${name}\ntools: Read\n---\nRules of ${name}.\n\n## Under the driver\n\nAnswer in the schema.\n`;

/** The temp repo of cycle-fixtures with the agent files of the roles and the portability skill; `roles` replaces roles.json. */
export function roleRepo(more: { roles?: Json; pipelines?: Json; skills?: string[]; agents?: string[] } = {}): string {
  const dir = repo(more.pipelines === undefined ? {} : { pipelines: more.pipelines });
  const roles = more.roles ?? ROLES;
  put(dir, ".agents/switchboard/roles.json", JSON.stringify(roles));
  for (const name of more.agents ?? Object.keys(roles)) put(dir, `.claude/agents/${name}.md`, AGENT(name));
  put(dir, ".claude/skills/portability/SKILL.md", "---\nname: portability\n---\n## Known differences\n\nNone.\n");
  for (const s of more.skills ?? []) put(dir, `.claude/skills/${s}/SKILL.md`, `Skill ${s}.\n`);
  return dir;
}

/** The repo does not ignore `.claude/`: everything there is committed, the tree is clean, and `.claude/tmp` is not ignored by git. */
export function trackClaude(dir: string): void {
  put(dir, ".gitignore", ".agents/\n");
  git(dir, "add", "-A");
  git(dir, "commit", "-q", "-m", "chore: track .claude");
}

const task = (over: Partial<Task> = {}): Task => ({ id: "t1", text: "Write the work file", verify: "grep -q good work.txt", ...over });

export const request = (dir: string, name: string, role: Role, over: Partial<RoleRequest> = {}): RoleRequest => ({
  name,
  step: "code",
  role,
  task: task(),
  attempt: 1,
  feedback: null,
  base: headSha(dir),
  ran: [],
  afterWriter: true,
  ...over,
});

export const asRole = (r: Json): Role => r as Role;

/** What the fake answers for a writer: it writes the file, and it says DONE. */
export const doneWith = (over: Json = {}): Json => ({
  writes: { "work.txt": "good\n" },
  output: { status: "DONE", report: "wrote work.txt", commit: { type: "feat", subject: "add the work" }, needsHumanDecision: [], ...over },
});

/** What the fake answers for a reader. */
export const reviewWith = (over: Json = {}): Json => ({
  output: { spec: "pass", quality: "pass", verifyProves: true, findings: [], ...over },
});

export function deps(dir: string, env: Record<string, string>): Deps {
  return { ...claudeRoles({ projectDir: dir, runId: "r-20261215-120000", callsDir: join(dir, ".claude", "tmp", "line-runs", "r-20261215-120000", "calls"), env }), ...quiet() };
}

/** The whole cycle with the fake `claude`. */
export async function cycle(
  dir: string,
  responses: unknown[],
  more: { journal?: boolean; signal?: AbortSignal; journalFile?: string } = {},
): Promise<{ answer: Answer; journal: Json[]; log: Logged[]; journalFile: string }> {
  const f = fake(responses);
  const journalFile = more.journalFile ?? join(dir, ".claude", "tmp", "line-runs", "r-20261215-120000", "journal.jsonl");
  const answer = await taskCycle(
    {
      projectDir: dir,
      pipeline: "task-cycle",
      task: task({ verify: defaultVerify(dir, "task-cycle") }),
      ...(more.journal === false ? {} : { journal: journalFile }),
      ...(more.signal ? { signal: more.signal } : {}),
    },
    deps(dir, f.env),
  );
  const journal = existsSync(journalFile) ? readFileSync(journalFile, "utf8").trim().split("\n").map((l) => JSON.parse(l) as Json) : [];
  return { answer, journal, log: f.log(), journalFile };
}
