/**
 * Q1, defect 122: in this package's own repository the task checks run `pnpm build` first when dist/ is older than
 * src/, so the tests that start bin/cli.mjs check the code of the run. `pnpm` is a fake here.
 */
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { chmodSync, existsSync, readFileSync, utimesSync } from "node:fs";
import { delimiter, join } from "node:path";
import { cleanupProjects, git, write } from "../hooks/fixture.js";
import { startRun } from "../../src/run/flows/runner/index.js";
import { DESC, impl, makeFakeExecutable, repo, text, type Repo } from "./engine-fixture.js";

const PATH_BEFORE = process.env["PATH"];

beforeAll(makeFakeExecutable);
afterEach(() => {
  process.env["PATH"] = PATH_BEFORE;
  cleanupProjects();
});

const OWN = "@pasajero_0/agent-stack";
const LOG = ".git/checks.log";
const TEST = "bash .git/test.sh";
const BUILD = "pnpm build";
const OLD = 1000;
/** Far in the future: newer than any source file the run writes. */
const NEW = 4_000_000_000;

/** A repo with a built dist/; the fake pnpm logs its call, and while .git/red-build exists it removes dist and fails. */
function built(name: string, distSec: number): Repo {
  const r = repo({ test: TEST, run: { allowedCommands: ["true", TEST, BUILD, ".claude/bin/health", ".claude/bin/trace"] } });
  write(r.dir, "package.json", JSON.stringify({ name }));
  write(r.dir, ".gitignore", "dist/\n");
  write(r.dir, "src/old.ts", "export {};\n");
  write(r.dir, "dist/index.js", "");
  utimesSync(join(r.dir, "src/old.ts"), OLD + 1, OLD + 1);
  utimesSync(join(r.dir, "dist/index.js"), distSec, distSec);
  write(r.dir, ".git/test.sh", `echo test >> ${LOG}\n`);
  write(
    r.dir,
    ".git/bin/pnpm",
    `#!/usr/bin/env bash\necho "pnpm $*" >> ${LOG}\nif [ -f .git/red-build ]; then rm -rf dist; echo boom; exit 1; fi\nmkdir -p dist\ntouch dist/index.js\n`
  );
  chmodSync(join(r.dir, ".git/bin/pnpm"), 0o755);
  process.env["PATH"] = `${join(r.dir, ".git/bin")}${delimiter}${PATH_BEFORE ?? ""}`;
  git(r.dir, "add", "-A");
  git(r.dir, "commit", "-q", "-m", "chore: package");
  return r;
}

const log = (r: Repo): string[] => {
  const file = join(r.dir, LOG);
  return existsSync(file) ? readFileSync(file, "utf8").trim().split("\n") : [];
};

const start = (r: Repo, gate: string): Promise<number> => startRun({ ...r.opts({ gate: [gate] }), mode: "task", description: DESC });

/** The commands that ran; the empty lint command of the fixture is skipped. */
const checksOf = (r: Repo): string[] | undefined => r.run().tasks[0]?.checks.filter((c) => !c.skipped).map((c) => c.cmd);

describe("Q1: the task checks build this package first when dist is old", () => {
  it("Q1: in this package with an old dist the checks run the build first and record it", async () => {
    const r = built(OWN, OLD);
    r.script([impl({ writes: { "src/a.ts": "export {};\n" } })]);
    expect(await start(r, "a"), text(r)).toBe(0);
    // The base check, then the task checks: the build, then the test command.
    expect(log(r).slice(0, 3), text(r)).toEqual(["test", BUILD, "test"]);
    expect(checksOf(r)).toEqual([BUILD, TEST]);
    expect(r.out).toContain(`check 1/2 · ${BUILD}`);
  });

  it("Q1: in another repository with an old dist the checks do not build", async () => {
    const r = built("some-app", OLD);
    r.script([impl({ writes: { "src/a.ts": "export {};\n" } })]);
    expect(await start(r, "a"), text(r)).toBe(0);
    expect(log(r), text(r)).not.toContain(BUILD);
    expect(checksOf(r)).toEqual([TEST]);
  });

  it("Q1: in this package with a dist newer than src the checks do not build", async () => {
    const r = built(OWN, NEW);
    r.script([impl({ writes: { "src/a.ts": "export {};\n" } })]);
    expect(await start(r, "a"), text(r)).toBe(0);
    expect(log(r), text(r)).not.toContain(BUILD);
    expect(checksOf(r)).toEqual([TEST]);
  });

  it("Q1: a red build is a red check, and the next attempt builds again although the build left no dist", async () => {
    const r = built(OWN, OLD);
    r.script([
      impl({ writes: { "src/a.ts": "export {};\n", ".git/red-build": "" } }),
      impl({ model: "opus", writes: { "src/a.ts": "export const a = 1;\n" } }),
    ]);
    // Both attempts are red; gate:limit (attempts) then waits, and `c` cancels the run there.
    expect(await start(r, "c"), text(r)).toBe(0);
    expect(r.run().next).toBe("gate:limit");
    // Per attempt the build and its rerun; the test command ran only as the base check.
    expect(log(r), text(r)).toEqual(["test", BUILD, BUILD, BUILD, BUILD]);
    expect(checksOf(r)).toEqual([BUILD]);
    expect(r.out).toContain(`check 2/2: not run · ${TEST}`);
    expect(r.logged()[2]?.prompt).toContain(`Check failed: \`${BUILD}\` exited 1.`);
  });
});
