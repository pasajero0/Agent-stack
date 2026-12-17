import { chmodSync, existsSync, linkSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { statsCommand } from "../../src/commands/stats.js";

let dir: string;
let outDir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "runstats1-paths-"));
  outDir = mkdtempSync(join(tmpdir(), "runstats1-paths-out-"));
  const d = join(dir, RUNS, "r-20261203-100000");
  mkdirSync(d, { recursive: true });
  writeFileSync(join(d, "journal.jsonl"), `${STEP}\n`);
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
  rmSync(outDir, { recursive: true, force: true });
});

const RUNS = join(".claude", "tmp", "workflow-runs");
const STEP = JSON.stringify({ type: "step", time: "2026-12-03T10:00:00.000Z", workflow: "task", step: "code", attempt: 1, seconds: 5, outcome: "ok", role: null, model: null, commit: null, cost: null, calls: null });

async function run(csv: string): Promise<{ code: number; out: string[] }> {
  const out: string[] = [];
  const code = await statsCommand({ csv }, { projectDir: dir, out: (l) => out.push(l) });
  return { code, out };
}
const runsFolder = (): string[] => readdirSync(join(dir, RUNS)).sort();

describe("runstats1 csv paths", () => {
  it("runstats1 AC-10: a symlinked folder that leads into the runs folder is refused", async () => {
    const link = join(outDir, "link");
    symlinkSync(join(dir, RUNS), link);
    const { code, out } = await run(join(link, "x.csv"));
    expect(code).toBe(1);
    expect(out.some((l) => l.startsWith("error: csv not written: "))).toBe(true);
    expect(runsFolder()).toEqual(["r-20261203-100000"]);
  });

  it("runstats1 AC-10: a symlinked file that does not exist yet and leads into the runs folder is refused", async () => {
    const link = join(outDir, "dangling.csv");
    symlinkSync(join(dir, RUNS, "new.csv"), link);
    const { code, out } = await run(link);
    expect(code).toBe(1);
    expect(out.some((l) => l.startsWith("error: csv not written: "))).toBe(true);
    expect(existsSync(join(dir, RUNS, "new.csv"))).toBe(false);
  });

  it("runstats1 AC-10: a symlinked file that exists is refused, and the journal keeps its bytes", async () => {
    const journalFile = join(dir, RUNS, "r-20261203-100000", "journal.jsonl");
    const link = join(outDir, "to-journal.csv");
    symlinkSync(journalFile, link);
    const { code } = await run(link);
    expect(code).toBe(1);
    expect(readFileSync(journalFile, "utf8")).toBe(`${STEP}\n`);
  });

  it("runstats1 AC-10: a symlink to a file outside the runs folder is refused too, and the older file stays", async () => {
    const real = join(outDir, "real.csv");
    writeFileSync(real, "old\n");
    const link = join(outDir, "link.csv");
    symlinkSync(real, link);
    const { code, out } = await run(link);
    expect(code).toBe(1);
    expect(out.some((l) => l.includes("symbolic link"))).toBe(true);
    expect(readFileSync(real, "utf8")).toBe("old\n");
  });

  it("runstats1 AC-10: another case of the name is the runs folder on a disk that ignores case, another folder on a disk that keeps case apart", async () => {
    const other = join(dir, ".claude", "tmp", "WORKFLOW-RUNS");
    const ignoresCase = existsSync(other);
    if (!ignoresCase) mkdirSync(other);
    const { code } = await run(join(other, "x.csv"));
    if (ignoresCase) {
      expect(code).toBe(1);
      expect(runsFolder()).toEqual(["r-20261203-100000"]);
    } else {
      expect(code).toBe(0);
      expect(existsSync(join(other, "x.csv"))).toBe(true);
      expect(runsFolder()).toEqual(["r-20261203-100000"]);
    }
  });

  it("runstats1 AC-10: a deeper folder of the runs folder is refused", async () => {
    const { code } = await run(join(dir, RUNS, "r-20261203-100000", "x.csv"));
    expect(code).toBe(1);
    expect(readdirSync(join(dir, RUNS, "r-20261203-100000"))).toEqual(["journal.jsonl"]);
  });

  it("runstats1 AC-10: a rename onto a folder fails and leaves no temp file; a good write replaces the older file", async () => {
    const file = join(outDir, "ok.csv");
    writeFileSync(file, "old\n");
    expect((await run(file)).code).toBe(0);
    expect(readFileSync(file, "utf8")).toMatch(/^run,workflow,end/);
    const folderAsTarget = join(outDir, "adir");
    mkdirSync(folderAsTarget);
    const bad = await run(folderAsTarget);
    expect(bad.code).toBe(1);
    expect(readdirSync(outDir).sort()).toEqual(["adir", "ok.csv"]);
  });

  it("runstats1 AC-10: the file is written through a temp file and a rename, never straight into the target (a hard link keeps its bytes)", async () => {
    const journalFile = join(dir, RUNS, "r-20261203-100000", "journal.jsonl");
    const hard = join(outDir, "h.csv");
    linkSync(journalFile, hard);
    const { code } = await run(hard);
    expect(code).toBe(0);
    expect(readFileSync(journalFile, "utf8")).toBe(`${STEP}\n`);
    expect(readFileSync(hard, "utf8")).toMatch(/^run,workflow,end/);
  });

  it("runstats1 AC-10: an older file keeps its mode", async () => {
    const file = join(outDir, "m.csv");
    writeFileSync(file, "old\n");
    chmodSync(file, 0o600);
    expect((await run(file)).code).toBe(0);
    expect(statSync(file).mode & 0o777).toBe(0o600);
  });

  it.skipIf(process.getuid?.() === 0)("runstats1 AC-10: an older file that this user may not write is refused and stays as it is", async () => {
    const file = join(outDir, "ro.csv");
    writeFileSync(file, "old\n");
    chmodSync(file, 0o444);
    const { code, out } = await run(file);
    expect(code).toBe(1);
    expect(out.some((l) => l.startsWith("error: csv not written: ") && l.includes("cannot be written"))).toBe(true);
    expect(readFileSync(file, "utf8")).toBe("old\n");
    expect(statSync(file).mode & 0o777).toBe(0o444);
    expect(readdirSync(outDir).sort()).toEqual(["ro.csv"]);
  });
});
