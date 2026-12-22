/** driverout1 task 1: run ids, the pid check and the lock have homes outside the driver, and a refused lock names no command of it. */
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import { ending } from "../../src/commands/line-output.js";
import { runWorkflowLocked } from "../../src/runner/lock.js";
import type { Answer } from "../../src/runner/types.js";
import { FIXTURE_TEXTS, runImports } from "../helpers/run-imports.js";
import { repo, quiet, ok } from "../runner/cycle-fixtures.js";
import { cleanProjects } from "../runner/fixtures.js";

const REPO = fileURLToPath(new URL("../..", import.meta.url));
const ID = "r-20261222-130000";
const OTHER = "r-20261201-100000";
const DEAD = 2 ** 22 + 12345; // above pid_max on macOS and Linux: never a live process

const temps: string[] = [];
afterEach(() => {
  cleanProjects();
  for (const d of temps.splice(0)) rmSync(d, { recursive: true, force: true });
});

function put(root: string, file: string, text: string): void {
  mkdirSync(dirname(join(root, file)), { recursive: true });
  writeFileSync(join(root, file), text);
}

const LOCK = ".claude/tmp/runs/lock";
const lockText = (pid: number): string => JSON.stringify({ id: OTHER, pid });

const CASES: [string, string, string | null][] = [
  ["a live run of the runner", lockText(process.pid), `.claude/tmp/workflow-runs/${OTHER}/run.json`],
  ["an unreadable lock", "this is not a lock", null],
  ["a lock of a 0.7.2 driver, live pid", lockText(process.pid), `.claude/tmp/runs/${OTHER}/run.json`],
  ["a lock of a 0.7.2 driver, dead pid", lockText(DEAD), `.claude/tmp/runs/${OTHER}/run.json`],
];

/** The answer of a start against this lock, and the bytes of the lock after it. */
async function refusal(text: string, runFile: string | null): Promise<{ answer: Answer; after: string; dir: string }> {
  const dir = repo();
  if (runFile !== null) put(dir, runFile, JSON.stringify({ id: OTHER, branch: "feat/x", status: "running" }));
  put(dir, LOCK, text);
  const job = { projectDir: dir, workflow: "task", task: { id: ID, text: "Write the work file", verify: "true" } };
  const answer = await runWorkflowLocked(job, { ...quiet(), callRole: () => Promise.resolve(ok) });
  return { answer, after: readFileSync(join(dir, LOCK), "utf8"), dir };
}

const reasonsOf = (a: Answer): string[] => (a.kind === "refused" ? a.reasons : []);

describe("driverout1: run ids, the pid check and the lock", () => {
  it("driverout1 AC-3: no file outside the driver takes run ids, the pid check or the lock from src/run", () => {
    const paths = readdirSync(join(REPO, "src"))
      .filter((n) => n !== "run")
      .map((n) => `src/${n}`);
    expect(runImports(paths).filter((l) => l.endsWith("/run-file/store.js"))).toEqual([]);
  });

  it("driverout1 AC-3: runImports skips only the named fixture texts", () => {
    const root = mkdtempSync(join(tmpdir(), "run-imports-"));
    temps.push(root);
    put(
      root,
      "tests/arch/old-scanners.test.ts",
      [`const a = 'import { x } from "../run/y.js";';`, `import { s } from "../run/store.js";`, `vi.mock("../../src/run/a.js");`, `await vi.importActual<typeof x>("../../src/run/b.js");`, `new URL("../../src/run/c.js", import.meta.url);`, `await import("../../src/run/d.js");`, `import type { T } from "../../src/run/e.js";`, `import { r } from "../../src/runner/lock.js";`].join("\n"),
    );
    put(root, "tests/fixtures/f.ts", `import { x } from "../run/y.js";\n`);
    const at = (line: number, specifier: string): string => `tests/arch/old-scanners.test.ts:${line}: ${specifier}`;
    expect(runImports(["tests"], root)).toEqual([
      at(2, "../run/store.js"),
      at(3, "../../src/run/a.js"),
      at(4, "../../src/run/b.js"),
      at(5, "../../src/run/c.js"),
      at(6, "../../src/run/d.js"),
      at(7, "../../src/run/e.js"),
    ]);
    expect(() => runImports(["tests/gone"], root)).toThrow();
    // Each allowed specifier is still in its file, so the list cannot keep an entry that nothing needs.
    for (const [file, { specifiers }] of Object.entries(FIXTURE_TEXTS)) {
      const text = readFileSync(join(REPO, file), "utf8");
      expect(specifiers.filter((s) => !text.includes(`"${s}"`)), file).toEqual([]);
    }
  });

  it("driverout1 AC-9: a live run of the runner, an unreadable lock, and a lock of a 0.7.2 driver (live and dead pid) are each refused with exit 1, and the lock keeps its bytes", async () => {
    for (const [name, text, runFile] of CASES) {
      const { answer, after, dir } = await refusal(text, runFile);
      expect(answer.kind, name).toBe("refused");
      expect(ending(answer, "journal", ID).code, name).toBe(1);
      expect(after, name).toBe(text);
      expect(reasonsOf(answer), name).toHaveLength(2);
      expect(reasonsOf(answer).join("\n"), name).toContain(LOCK);
      expect(() => readFileSync(join(dir, ".claude", "tmp", "workflow-runs", ID, "run.json")), name).toThrow();
    }
  });

  it("driverout1 AC-9: no refusal names a command that src/cli.ts does not define", async () => {
    // `run` is the command of the driver: the removal takes it out of src/cli.ts, so it does not count.
    const defined = [...readFileSync(join(REPO, "src/cli.ts"), "utf8").matchAll(/\.command\("([a-z-]+)/g)].map((m) => m[1]).filter((c) => c !== "run");
    for (const [name, text, runFile] of CASES) {
      const lines = reasonsOf((await refusal(text, runFile)).answer).join("\n");
      // "agent-stack works in this repository" is prose, not a command.
      const named = [...lines.matchAll(/agent-stack ([a-z][a-z-]*)/g)].map((m) => m[1]!).filter((w) => w !== "works");
      expect(named.filter((c) => !defined.includes(c)), name).toEqual([]);
    }
  });
});
