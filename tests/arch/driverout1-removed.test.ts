/** driverout1 Task 11: the driver left the package: its paths, its test group, its two commands and its tables. */
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { metricsCommand } from "../../src/commands/metrics.js";
import { buildCli, removeBuild } from "../built-cli.js";
import { execFileSync, spawnSync } from "../child-env.js";

const REPO = fileURLToPath(new URL("../..", import.meta.url));

let built: { dir: string; bin: string };
let tmp = "";

beforeAll(() => {
  built = buildCli("driverout1-removed-");
}, 120_000);
afterAll(() => removeBuild(built?.dir));
afterEach(() => {
  if (tmp) rmSync(tmp, { recursive: true, force: true });
  tmp = "";
});

const temp = (): string => (tmp = mkdtempSync(join(tmpdir(), "driverout1-removed-")));
const cli = (cwd: string, ...args: string[]) => spawnSync(process.execPath, [built.bin, ...args], { cwd, encoding: "utf8", timeout: 30_000 });

describe("driverout1 Task 11: the driver left the package", () => {
  it("driverout1 AC-2: the seven paths of the driver are not in the tree", () => {
    const paths = [
      "src/run",
      "tests/run",
      "src/commands/run.ts",
      "src/commands/metrics-end.ts",
      "src/utils/driver-targets.ts",
      "templates/claude/skills/drive",
      "templates/claude/bin/run-status",
    ];
    expect(paths.filter((p) => existsSync(join(REPO, p)))).toEqual([]);
  });

  it("driverout1 AC-2: there is no vitest project procs, no script test:procs and no CI step that runs it", async () => {
    const url = new URL("../../vitest.config.ts", import.meta.url).href;
    const config = ((await import(url)) as { default: { test: { projects: { test: { name: string } }[] } } }).default;
    expect(config.test.projects.map((p) => p.test.name)).toEqual(["fast", "slow"]);
    const pkg = JSON.parse(readFileSync(join(REPO, "package.json"), "utf8")) as { scripts: Record<string, string> };
    expect(Object.keys(pkg.scripts)).not.toContain("test:procs");
    expect(readFileSync(join(REPO, ".github/workflows/ci.yml"), "utf8")).not.toMatch(/test:procs|--project[ =]procs/);
  });

  it("driverout1 AC-8: agent-stack run and agent-stack metrics archive end with exit 1, an error of commander on stderr and no new file", () => {
    const dir = temp();
    const cases: [string[], RegExp][] = [
      [["run", "task", "a change"], /^error: unknown command 'run'/],
      [["metrics", "archive", "0.7.2"], /^error: too many arguments for 'metrics'/],
    ];
    for (const [args, error] of cases) {
      const res = cli(dir, ...args);
      expect(res.status, args.join(" ")).toBe(1);
      expect(res.stderr, args.join(" ")).toMatch(error);
      expect(readdirSync(dir), args.join(" ")).toEqual([]);
    }
  }, 60_000);

  it("driverout1 AC-8: --help lists no run", () => {
    const res = cli(temp(), "--help");
    expect(res.status).toBe(0);
    expect(res.stdout).toMatch(/^ {2}start\b/m);
    expect(res.stdout).not.toMatch(/^ {2}run\b/m);
  });

  it("driverout1 AC-8: tsup cleans its output folder before a build", () => {
    const stale = join(built.dir, "dist", "stale.js");
    writeFileSync(stale, "// src/run/ of an old build\n");
    execFileSync("pnpm", ["exec", "tsup", "--out-dir", dirname(stale)], { cwd: REPO, stdio: "pipe" });
    expect(existsSync(join(dirname(stale), "index.js"))).toBe(true);
    expect(existsSync(stale)).toBe(false);
  }, 120_000);

  it("driverout1 AC-6: metrics writes only three files and leaves the bytes of the six driver tables", async () => {
    const dir = temp();
    const folder = join(dir, "docs", "metrics");
    const old = ["runs.csv", "steps.csv", "stops.csv", "gates.csv", "calls.csv", "tasks.csv"];
    mkdirSync(folder, { recursive: true });
    for (const name of old) writeFileSync(join(folder, name), `format,${name}\r\n1,kept`);
    const out: string[] = [];
    expect(await metricsCommand({}, { projectDir: dir, out: (l) => out.push(l) })).toBe(0);
    const three = ["evals.csv", "defects.csv", "health.csv"];
    expect(out).toEqual(three.map((f) => `wrote ${join("docs", "metrics", f)} (0 rows)`));
    expect(readdirSync(folder).sort()).toEqual([...old, ...three].sort());
    for (const name of old) expect(readFileSync(join(folder, name), "utf8"), name).toBe(`format,${name}\r\n1,kept`);
  });
});
