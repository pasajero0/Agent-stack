/** A temp project for the tests of the step `hidden`: git, a spec of three criteria, an end workflow with the step, and a complete hidden store under a temp home. */
import { mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { headSha } from "../../src/adapters/git/git.js";
import { copyPrefix, projectKey, storeDir } from "../../src/checks/hidden-paths.js";
import { specHash } from "../../src/checks/hidden-store.js";
import { runWorkflow } from "../../src/runner/cycle.js";
import type { Answer } from "../../src/runner/types.js";
import { GATES, git, put, workflows } from "../runner/cycle-fixtures.js";
import { ROLES, type Json } from "../runner/fixtures.js";
import { deps, fake, roleRepo } from "../runner/role-fixtures.js";

export const PLAN = "r-20261230-100000";
export const SPEC = "docs/specs/h1/SPEC.md";
const SPEC_TEXT = "# Spec\n\n- **AC-1:** one.\n- **AC-2:** two.\n- **AC-3:** three.\n";

/** The one entry of the allow list that lets `hidden.command` run: a lone `sh` is no valid entry of `.claude/bin/allowed`, so the command is `sh -e {file}`. */
const COMMAND = "sh -e {file}";

const homes: string[] = [];

export function cleanHomes(): void {
  for (const h of homes.splice(0)) rmSync(h, { recursive: true, force: true });
}

export interface HiddenProject {
  dir: string;
  home: string;
  /** The folder of the hidden store of the story. */
  store: string;
}

/** `command`: the value of `hidden.command` (default `COMMAND`); `role: false` leaves the role `acceptance-writer` out of roles.json. */
export function hiddenProject(over: { command?: string; role?: boolean } = {}): HiddenProject {
  const roles: Json = { ...ROLES, ...(over.role === false ? {} : { "acceptance-writer": { agent: "claude-code", model: "opus", writes: ["new-tests"] } }) };
  const dir = roleRepo({ roles, workflows: { ...workflows(), plan: { steps: [{ step: "write", role: "implementer" }, { step: "commit" }] }, "story-end": { steps: [{ step: "hidden", run: ["hidden"] }] } } });
  put(dir, ".agents/switchboard/switchboard.json", JSON.stringify({ workflows: "./workflows.json", roles: "./roles.json", story: "./story.json" }));
  put(dir, ".agents/switchboard/story.json", JSON.stringify({ after: ["plan"], atEnd: ["test"], end: "story-end", fix: "task", fixes: 1 }));
  const allowed = [...((GATES.run as Json).allowedCommands as string[]), "sh -e"];
  put(dir, ".claude/gates.json", JSON.stringify({ ...GATES, run: { allowedCommands: allowed }, hidden: { command: over.command ?? COMMAND } }));
  put(dir, SPEC, SPEC_TEXT);
  git(dir, "add", "-A");
  git(dir, "commit", "-q", "-m", "docs: the spec");
  const home = mkdtempSync(join(tmpdir(), "hidden1-home-"));
  homes.push(home);
  return { dir, home, store: storeDir(home, projectKey(dir), PLAN) };
}

export interface StoreFiles {
  /** The kept check files: path relative to `hidden.dir`, to its text. */
  files: Record<string, string>;
  /** The end of each file in the base copy. */
  base?: Record<string, number | string>;
  notes?: Record<string, string>;
  /** The `spec.sha256` of the store; default the hash of `SPEC_TEXT`. */
  sha?: string;
}

/** A complete hidden store of the story. */
export function completeStore(p: HiddenProject, o: StoreFiles): void {
  const put2 = (rel: string, text: string): void => {
    mkdirSync(dirname(join(p.store, rel)), { recursive: true });
    writeFileSync(join(p.store, rel), text);
  };
  for (const [rel, text] of Object.entries(o.files)) put2(`checks/${rel}`, text);
  put2("spec.sha256", `${o.sha ?? specHash(SPEC_TEXT)}\n`);
  put2("base.json", JSON.stringify(o.base ?? {}));
  put2("notes.json", JSON.stringify(o.notes ?? {}));
  put2("complete", "");
}

/** A check file that exits with `code`. */
export const exits = (code: number): string => `exit ${code}\n`;

/** The end run of the story: the workflow `story-end` with the facts of a story, a fake `claude` that nobody calls, and the hidden home of the project. */
export async function runEnd(p: HiddenProject, over: { story?: boolean } = {}): Promise<Answer> {
  const f = fake([]);
  return runWorkflow(
    {
      projectDir: p.dir,
      workflow: "story-end",
      task: { id: "r-20261230-110000", text: "end", verify: "" },
      reviewBase: headSha(p.dir),
      ...(over.story === false ? {} : { story: { plan: PLAN, spec: SPEC } }),
    },
    { ...deps(p.dir, f.env), hiddenHome: p.home },
  );
}

/** The copy folders of the project that the step left in `os.tmpdir()`. */
export function copiesLeft(p: HiddenProject): string[] {
  const prefix = copyPrefix(projectKey(p.dir), PLAN, process.pid);
  return readdirSync(tmpdir()).filter((n) => n.startsWith(prefix));
}
