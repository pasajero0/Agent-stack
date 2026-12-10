import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { execFileSync } from "../child-env.js";
import { createHash } from "node:crypto";
import {
  existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, statSync, symlinkSync,
  writeFileSync,
} from "node:fs";
import { join, relative } from "node:path";
import { tmpdir } from "node:os";
import { archiveRuns, type ArchiveIo } from "../../src/run/reports/metrics/archive.js";

// Secret-shaped strings are built by joining parts, so this file holds no real token shape.
const j = (...parts: string[]): string => parts.join("");
const API_KEY = j("sk", "-ant-", "a".repeat(30));
const GH_TOKEN = j("gh", "p_", "B".repeat(36));
const PRIVATE_KEY = j("-----", "BEGIN RSA ", "PRIVATE KEY-----");
const EMAIL = j("a.person", "@", "mailhost.org");
const HOME = "/Users/someone-fixture";

let dir: string;
let outside: string;
let scratch: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "metrics-archive-"));
  outside = mkdtempSync(join(tmpdir(), "metrics-archive-out-"));
  scratch = mkdtempSync(join(tmpdir(), "metrics-archive-tmp-"));
});
afterEach(() => {
  for (const d of [dir, outside, scratch]) rmSync(d, { recursive: true, force: true });
});

const runs = (): string => join(dir, ".claude", "tmp", "runs");
const archiveDir = (): string => join(dir, "docs", "metrics", "runs");
const target = (v: string): string => join(archiveDir(), `runs-${v}.tgz`);
const shownTarget = (v: string): string => `docs/metrics/runs/runs-${v}.tgz`;
const A = "r-20261120-101500";
const B = "r-20261121-083000";

function runFile(id: string, over: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id, description: "d", mode: "story", specFlow: "merge", specApproved: null, status: "finished",
    next: "gate:accept", returnTo: null, limitReason: null, proposal: null, stage: "s1", stagePrefill: null,
    size: null, branch: "b", baseCommit: null, tasks: [], createdBranches: [], gates: [], answers: [],
    humanDecisions: [], costUsd: 0.5, costUnknownCalls: 0, calls: 1, fuse: "off", card: null,
    steps: [{ step: "implement:T1", start: "2026-11-20T10:15:00.000Z", end: "2026-11-20T10:20:00.000Z" }],
    estimateSec: null, ...over,
  };
}

function putRun(id: string, files: Record<string, string> = {}, over: Record<string, unknown> = {}): void {
  const d = join(runs(), id);
  mkdirSync(join(d, "calls"), { recursive: true });
  writeFileSync(join(d, "run.json"), JSON.stringify({ ...runFile(id, over), names: "jira" }));
  for (const [name, text] of Object.entries(files)) {
    mkdirSync(join(d, name, ".."), { recursive: true });
    writeFileSync(join(d, name), text);
  }
}

/** A live run: status running and a lock that names it with this (alive) process. */
function putLive(id: string): void {
  putRun(id, {}, { status: "running", next: "implement:T1", steps: [{ step: "implement:T1", start: "2026-11-21T08:30:00.000Z", end: null }] });
  writeFileSync(join(runs(), "lock"), JSON.stringify({ id, pid: process.pid }));
}

/** An earlier archive `runs-<v>.tgz` that holds `runs/<id>/run.json` for each id. */
function putEarlier(v: string, ids: string[]): void {
  const src = mkdtempSync(join(outside, "earlier-"));
  for (const id of ids) {
    mkdirSync(join(src, "runs", id), { recursive: true });
    writeFileSync(join(src, "runs", id, "run.json"), "{}");
  }
  mkdirSync(archiveDir(), { recursive: true });
  execFileSync("tar", ["-czf", target(v), "-C", src, "runs"], { env: { ...process.env, COPYFILE_DISABLE: "1" } });
}

async function archive(version: string, extra: Partial<ArchiveIo> = {}): Promise<{ code: number; out: string[] }> {
  const out: string[] = [];
  const code = await archiveRuns(version, { projectDir: dir, out: (l) => out.push(l), tmpRoot: scratch, home: HOME, ...extra });
  return { code, out };
}

const list = (file: string): string[] => execFileSync("tar", ["-tzf", file], { encoding: "utf8" }).split("\n").filter((l) => l !== "");
const member = (file: string, path: string): string => execFileSync("tar", ["-xzOf", file, path], { encoding: "utf8" });

/** Every file and folder under `root`, with a hash and mtime for files; `[]` when `root` is missing. */
function hashes(root: string): string[] {
  if (!existsSync(root)) return [];
  const lines: string[] = [];
  const walk = (d: string): void => {
    for (const name of readdirSync(d).sort()) {
      const p = join(d, name);
      const s = statSync(p);
      if (s.isDirectory()) {
        lines.push(`${relative(root, p)}/`);
        walk(p);
      } else lines.push(`${relative(root, p)} ${createHash("sha256").update(readFileSync(p)).digest("hex")} ${s.mtimeMs}`);
    }
  };
  walk(root);
  return lines;
}

/** A tar stand-in: logs its args and COPYFILE_DISABLE, answers `--version` with `version`, then runs `body`. */
function fakeTar(version: string, body: string): { path: string; log: string } {
  const path = join(outside, "fake-tar");
  const log = join(outside, "fake-tar.log");
  writeFileSync(
    path,
    [
      "#!/bin/sh",
      `if [ "$1" = "--version" ]; then echo "${version}"; exit 0; fi`,
      `echo "COPYFILE_DISABLE=$COPYFILE_DISABLE $*" >> "${log}"`,
      body,
      "",
    ].join("\n"),
    { mode: 0o755 },
  );
  return { path, log };
}

/** Writes "half" into the file after -czf, then exits with `code`. */
const writePartialThenExit = (code: number): string =>
  [
    'while [ $# -gt 0 ]; do',
    '  if [ "$1" = "-czf" ]; then shift; echo half > "$1"; fi',
    "  shift",
    "done",
    `exit ${code}`,
  ].join("\n");

/** Each refusal: nothing under docs/metrics/runs changed and no clean copy left. */
function expectNothingWritten(before: string[]): void {
  expect(hashes(archiveDir())).toEqual(before);
  expect(readdirSync(scratch)).toEqual([]);
}

describe("agent-stack metrics archive", () => {
  it("metrics1 AC-5: packs the new run folders into runs-<version>.tgz with one top folder runs/, prints the wrote line, exit 0", async () => {
    putRun(A, { "progress.log": "line 1\n", "calls/1-implement.json": "{}" });
    putRun(B);
    const r = await archive("0.6.3");
    expect(r).toEqual({ code: 0, out: [`wrote ${shownTarget("0.6.3")} (2 run folders)`] });
    expect(readdirSync(archiveDir())).toEqual(["runs-0.6.3.tgz"]);
    const entries = list(target("0.6.3"));
    expect(entries.every((e) => e === "runs/" || e.startsWith("runs/"))).toBe(true);
    expect(entries).toEqual(expect.arrayContaining([
      `runs/${A}/run.json`, `runs/${A}/progress.log`, `runs/${A}/calls/1-implement.json`, `runs/${B}/run.json`,
    ]));
    expect(member(target("0.6.3"), `runs/${A}/progress.log`)).toBe("line 1\n");
    expect(readdirSync(scratch)).toEqual([]);
  });

  it("metrics1 AC-5: replaces the repo, temp and home paths (given and realpath) in every file, in that order", async () => {
    const real = realpathSync(dir);
    const text = [
      `cd ${dir}/src && ls ${real}/tests`,
      `log ${tmpdir()}/x.log and /private/tmp/a and /tmp/b`,
      `cfg ${HOME}/.claude/settings.json`,
      "keep .claude/tmp/runs",
      "",
    ].join("\n");
    putRun(A, { "progress.log": text, "calls/1-implement.json": JSON.stringify({ cwd: dir }) });
    const r = await archive("0.6.3");
    expect(r.code).toBe(0);
    expect(member(target("0.6.3"), `runs/${A}/progress.log`)).toBe(
      ["cd <repo>/src && ls <repo>/tests", "log <tmp>/x.log and <tmp>/a and <tmp>/b", "cfg ~/.claude/settings.json", "keep .claude/tmp/runs", ""].join("\n"),
    );
    expect(member(target("0.6.3"), `runs/${A}/calls/1-implement.json`)).toBe('{"cwd":"<repo>"}');
  });

  it("metrics1 AC-5: a run folder that an earlier archive holds is not packed again", async () => {
    putEarlier("0.6.1", [A]);
    putRun(A);
    putRun(B);
    const r = await archive("0.6.2");
    expect(r).toEqual({ code: 0, out: [`wrote ${shownTarget("0.6.2")} (1 run folders)`] });
    const entries = list(target("0.6.2"));
    expect(entries.some((e) => e.includes(B))).toBe(true);
    expect(entries.some((e) => e.includes(A))).toBe(false);
  });

  it("metrics1 AC-5: entries that are not run ids (the lock, other names) are skipped without a line", async () => {
    putRun(A);
    mkdirSync(join(runs(), "not-a-run"));
    writeFileSync(join(runs(), "not-a-run", "x"), "x");
    writeFileSync(join(runs(), "notes.txt"), "n");
    writeFileSync(join(runs(), "lock"), JSON.stringify({ id: A, pid: process.pid }));
    const r = await archive("0.6.3");
    expect(r).toEqual({ code: 0, out: [`wrote ${shownTarget("0.6.3")} (1 run folders)`] });
    const entries = list(target("0.6.3"));
    expect(entries.some((e) => /not-a-run|notes\.txt|lock/.test(e))).toBe(false);
  });

  it("metrics1 AC-5: every entry has owner 0 and group 0, and no macOS ._ entry (tar -tvzf)", async () => {
    putRun(A, { "progress.log": "x\n" });
    expect((await archive("1.2.3-rc.1")).code).toBe(0);
    const lines = execFileSync("tar", ["-tvzf", target("1.2.3-rc.1")], { encoding: "utf8" }).split("\n").filter((l) => l !== "");
    expect(lines.length).toBeGreaterThan(0);
    for (const line of lines) {
      const f = line.trim().split(/\s+/);
      // bsdtar: mode links owner group size …; GNU tar: mode owner/group size …
      const [owner, group] = (f[1] as string).includes("/") ? (f[1] as string).split("/") : [f[2], f[3]];
      expect(owner).toBe("0");
      expect(group).toBe("0");
      expect(f.at(-1)?.split("/").some((part) => part.startsWith("._"))).toBe(false);
    }
  });

  it("metrics1 AC-5: tar writes runs-<version>.tgz.partial with the bsdtar owner flags, then it is renamed", async () => {
    putRun(A);
    // The fake writes the partial file itself: the real tar of a Linux runner is GNU tar and refuses bsdtar flags.
    const fake = fakeTar("bsdtar 3.5.3 - libarchive 3.5.3", writePartialThenExit(0));
    const r = await archive("0.6.3", { tar: fake.path });
    expect(r.code).toBe(0);
    const log = readFileSync(fake.log, "utf8");
    expect(log).toContain("COPYFILE_DISABLE=1 --uid 0 --gid 0 --uname  --gname  -czf ");
    expect(log).toContain(`-czf ${target("0.6.3")}.partial `);
    expect(readdirSync(archiveDir())).toEqual(["runs-0.6.3.tgz"]);
  });

  it("metrics1 AC-5: when tar --version names GNU tar, the GNU owner flags are used", async () => {
    putRun(A);
    const fake = fakeTar("tar (GNU tar) 1.34", writePartialThenExit(0));
    const r = await archive("0.6.3", { tar: fake.path });
    expect(r.code).toBe(0);
    expect(readFileSync(fake.log, "utf8")).toContain("--owner=0 --group=0 --numeric-owner -czf ");
    expect(readdirSync(archiveDir())).toEqual(["runs-0.6.3.tgz"]);
  });

  it("metrics1 AC-9: hits print one line each, sorted by path then line, never the text; no archive, no clean copy, exit 1", async () => {
    const before = hashes(archiveDir());
    const padding = (n: number): string[] => Array.from({ length: n }, (_, i) => `ok ${i}`);
    putRun(A, {
      "calls/1-implement.json": ["{", `"k": "${API_KEY}"`, "}"].join("\n"),
      "progress.log": [PRIVATE_KEY, "ok", `mail ${EMAIL}`, "ok", `${HOME}_old/x`, ...padding(4), `token ${GH_TOKEN}`].join("\n"),
    });
    putRun(B, { "z.log": `${EMAIL} test@example.com` });
    const r = await archive("0.6.3");
    expect(r.code).toBe(1);
    expect(r.out).toEqual([
      `archive refused: ${A}/calls/1-implement.json:2: api key`,
      `archive refused: ${A}/progress.log:1: private key`,
      `archive refused: ${A}/progress.log:3: e-mail`,
      `archive refused: ${A}/progress.log:5: home path`,
      `archive refused: ${A}/progress.log:10: github token`,
      `archive refused: ${B}/z.log:1: e-mail`,
      "no archive written",
    ]);
    const all = r.out.join("\n");
    for (const secret of [API_KEY, GH_TOKEN, PRIVATE_KEY, EMAIL, HOME]) expect(all).not.toContain(secret);
    expectNothingWritten(before);
  });

  it("metrics1 AC-9: the reserved test domains and service addresses are not hits", async () => {
    putRun(A, { "progress.log": "test@example.com eval@example.invalid noreply@anthropic.com git@github.com\n" });
    expect((await archive("0.6.3")).code).toBe(0);
  });

  it("metrics1 AC-10: a version that does not match m5 is refused before any path is built (../x)", async () => {
    putRun(A);
    for (const v of ["../x", "1.2", "1.2.3-", "1.2.3/../../x", "v1.2.3", ""]) {
      const r = await archive(v);
      expect(r).toEqual({ code: 1, out: ["version must look like 1.2.3 or 1.2.3-rc.1", "no archive written"] });
    }
    expect(existsSync(join(dir, "docs"))).toBe(false);
    expect(readdirSync(dir)).toEqual([".claude"]);
    expect(readdirSync(scratch)).toEqual([]);
  });

  it("metrics1 AC-10: an existing target is never overwritten", async () => {
    putRun(A);
    mkdirSync(archiveDir(), { recursive: true });
    writeFileSync(target("0.6.3"), "old");
    const before = hashes(archiveDir());
    const r = await archive("0.6.3");
    expect(r).toEqual({ code: 1, out: [`${shownTarget("0.6.3")} exists; choose another version`, "no archive written"] });
    expectNothingWritten(before);
  });

  it("metrics1 AC-10: a live run refuses the archive", async () => {
    putRun(A);
    putLive(B);
    const r = await archive("0.6.3");
    expect(r).toEqual({ code: 1, out: [`run ${B} is live; archive it when it ends`, "no archive written"] });
    expectNothingWritten([]);
  });

  it("metrics1 AC-10: an earlier archive that tar cannot list refuses the archive", async () => {
    putRun(A);
    mkdirSync(archiveDir(), { recursive: true });
    writeFileSync(target("0.6.1"), "not a tgz");
    const before = hashes(archiveDir());
    const r = await archive("0.6.3");
    expect(r).toEqual({ code: 1, out: [`cannot list ${shownTarget("0.6.1")}`, "no archive written"] });
    expectNothingWritten(before);
  });

  it("metrics1 AC-10: no runs folder -> no new runs to archive", async () => {
    const r = await archive("0.6.3");
    expect(r).toEqual({ code: 1, out: ["no new runs to archive", "no archive written"] });
    expectNothingWritten([]);
  });

  it("metrics1 AC-10: no new run folder (all held, or only other names) -> no new runs to archive", async () => {
    putEarlier("0.6.1", [A]);
    putRun(A);
    mkdirSync(join(runs(), "not-a-run"));
    const before = hashes(archiveDir());
    const r = await archive("0.6.3");
    expect(r).toEqual({ code: 1, out: ["no new runs to archive", "no archive written"] });
    expectNothingWritten(before);
  });

  it("metrics1 AC-10: a symlink in a new run folder is not a file or folder", async () => {
    putRun(A);
    symlinkSync("/etc/hosts", join(runs(), A, "link"));
    const r = await archive("0.6.3");
    expect(r).toEqual({ code: 1, out: [`${A}/link: not a file or folder`, "no archive written"] });
    expectNothingWritten([]);
  });

  it("metrics1 AC-10: a run folder that is a symlink is not a file or folder", async () => {
    const elsewhere = join(outside, "run");
    mkdirSync(elsewhere);
    writeFileSync(join(elsewhere, "run.json"), "{}");
    mkdirSync(runs(), { recursive: true });
    symlinkSync(elsewhere, join(runs(), A));
    const r = await archive("0.6.3");
    expect(r).toEqual({ code: 1, out: [`${A}: not a file or folder`, "no archive written"] });
    expectNothingWritten([]);
  });

  it("metrics1 AC-10: the checks run in order (version, target, live, earlier archive, new runs)", async () => {
    putLive(B);
    mkdirSync(archiveDir(), { recursive: true });
    writeFileSync(target("0.6.3"), "old");
    writeFileSync(target("0.6.1"), "not a tgz");
    expect((await archive("../x")).out[0]).toBe("version must look like 1.2.3 or 1.2.3-rc.1");
    expect((await archive("0.6.3")).out[0]).toBe(`${shownTarget("0.6.3")} exists; choose another version`);
    expect((await archive("0.6.4")).out[0]).toBe(`run ${B} is live; archive it when it ends`);
    rmSync(join(runs(), "lock"));
    rmSync(join(runs(), B), { recursive: true });
    expect((await archive("0.6.4")).out[0]).toBe(`cannot list ${shownTarget("0.6.1")}`);
    rmSync(target("0.6.1"));
    rmSync(target("0.6.3"));
    expect((await archive("0.6.4")).out[0]).toBe("no new runs to archive");
    expect(readdirSync(scratch)).toEqual([]);
  });

  it("metrics1 AC-10: tar fails -> 'tar failed: exit <code>', the .partial file is removed", async () => {
    putRun(A);
    const fake = fakeTar("bsdtar 3.5.3 - libarchive 3.5.3", writePartialThenExit(3));
    const r = await archive("0.6.3", { tar: fake.path });
    expect(r).toEqual({ code: 1, out: ["tar failed: exit 3", "no archive written"] });
    expect(readFileSync(fake.log, "utf8")).toContain(".partial");
    expect(existsSync(`${target("0.6.3")}.partial`)).toBe(false);
    expectNothingWritten([]);
  });

  it("metrics1 AC-14: archive changes no file under .claude/tmp/runs, on success and on refusal", async () => {
    putRun(A, { "progress.log": `cd ${dir}/src\n`, "calls/1-implement.json": "{}" });
    mkdirSync(join(runs(), "not-a-run"));
    const before = hashes(runs());
    expect((await archive("0.6.3")).code).toBe(0);
    expect(hashes(runs())).toEqual(before);

    putRun(B, { "progress.log": `key ${API_KEY}\n` });
    const withB = hashes(runs());
    expect((await archive("0.6.4")).code).toBe(1);
    expect(hashes(runs())).toEqual(withB);

    putLive("r-20261122-090000");
    const withLive = hashes(runs());
    expect((await archive("0.6.5")).code).toBe(1);
    expect(hashes(runs())).toEqual(withLive);
  });

  it("metrics1 NFR: 50 run folders with 10 call files of about 20 KB are archived in under 10 s", async () => {
    const call = (n: number): string => JSON.stringify({ argv: ["claude"], cwd: dir, n, pad: "x".repeat(20_000) });
    for (let i = 0; i < 50; i++) {
      const id = `r-20261120-10${String(i).padStart(4, "0")}`;
      const files: Record<string, string> = {};
      for (let n = 1; n <= 10; n++) files[`calls/${n}-implement.json`] = call(n);
      putRun(id, files);
    }
    const start = Date.now();
    const r = await archive("0.6.3");
    expect(r).toEqual({ code: 0, out: [`wrote ${shownTarget("0.6.3")} (50 run folders)`] });
    expect(Date.now() - start).toBeLessThan(10_000);
  }, 60_000);
});
