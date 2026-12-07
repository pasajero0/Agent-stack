import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
// @ts-expect-error plain .mjs script without types
import { fileDurations, main } from "../../scripts/test-durations.mjs";

interface FileRow {
  file: string;
  seconds: number;
  tests: number;
  share: number;
}
interface Result {
  stdout: string;
  stderr: string;
  code: number;
}

const text = readFileSync(new URL("../fixtures/test-durations.json", import.meta.url), "utf8");
const report = JSON.parse(text) as unknown;
const rows = (r: unknown): FileRow[] => fileDurations(r, "/repo") as FileRow[];

// A fake run: it records the project and returns the fixture, so vitest never starts.
function run(argv: string[], result: { report: string | null; code: number } = { report: text, code: 0 }) {
  const projects: string[] = [];
  const r = main(argv, (project: string) => {
    projects.push(project);
    return result;
  }, "/repo") as Result;
  return { ...r, projects };
}
const lines = (stdout: string) => stdout.trimEnd().split("\n");

describe("test-durations fileDurations", () => {
  it("sorts the files by duration, longest first", () => {
    expect(rows(report).map((r) => [r.file, r.seconds, r.tests])).toEqual([
      ["tests/hooks/long.test.ts", 6, 3],
      ["tests/e2e/middle.test.ts", 3, 2],
      ["tests/run/short.test.ts", 1, 1],
    ]);
  });

  it("gives each file its share of the total time", () => {
    expect(rows(report).map((r) => r.share)).toEqual([0.6, 0.3, 0.1]);
  });

  it("gives a share of 0 when the total time is 0", () => {
    const empty = { testResults: [{ name: "/repo/a.test.ts", startTime: 5, endTime: 5, assertionResults: [] }] };
    expect(rows(empty)).toEqual([{ file: "a.test.ts", seconds: 0, tests: 0, share: 0 }]);
  });
});

describe("test-durations main", () => {
  it("runs the slow project by default and prints one line a file", () => {
    const r = run([]);
    expect(r.projects).toEqual(["slow"]);
    expect(r.code).toBe(0);
    const out = lines(r.stdout);
    expect(out).toHaveLength(4);
    expect(out[0]).toMatch(/seconds\s+tests\s+share\s+file/);
    expect(out[1]).toMatch(/^\s*6\.00\s+3\s+60\.0%\s+tests\/hooks\/long\.test\.ts$/);
  });

  it("takes the project as an argument", () => {
    expect(run(["fast"]).projects).toEqual(["fast"]);
  });

  it("--top N prints the first N files, with the share of the whole total", () => {
    const out = lines(run(["--top", "1"]).stdout);
    expect(out).toHaveLength(2);
    expect(out[1]).toMatch(/60\.0%\s+tests\/hooks\/long\.test\.ts$/);
  });

  it("ignores the `--` that pnpm may pass through", () => {
    expect(run(["--", "fast", "--top", "1"]).projects).toEqual(["fast"]);
  });

  it.each([[["--top"]], [["--top", "0"]], [["--top", "x"]], [["--nope"]], [["fast", "slow"]]])(
    "refuses %j without a run",
    (argv) => {
      const r = run(argv);
      expect(r.code).toBe(2);
      expect(r.stderr).toContain("test-durations:");
      expect(r.projects).toEqual([]);
    },
  );

  it("prints the table and keeps the exit code when tests fail", () => {
    const r = run([], { report: text, code: 1 });
    expect(r.code).toBe(1);
    expect(lines(r.stdout)).toHaveLength(4);
  });

  it("fails when vitest writes no report", () => {
    const r = run([], { report: null, code: 1 });
    expect(r.code).toBe(2);
    expect(r.stdout).toBe("");
    expect(r.stderr).toContain("no report");
  });
});
