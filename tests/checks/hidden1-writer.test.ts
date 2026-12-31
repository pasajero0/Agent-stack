/** hidden1 AC-1, AC-2, AC-3, AC-4, AC-11, AC-12, AC-14: the writer part of the step `hidden`: the base copy, the call of acceptance-writer, the store. */
import { existsSync, mkdirSync, readFileSync, readdirSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, sep } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { headSha } from "../../src/adapters/git/git.js";
import { runWorkflow } from "../../src/runner/cycle.js";
import { hiddenSettings } from "../../src/switchboard/run-config.js";
import type { Answer, CallInfo, RoleAnswer, RoleRequest } from "../../src/runner/types.js";
import { spawnSync } from "../child-env.js";
import { git, put } from "../runner/cycle-fixtures.js";
import { cleanProjects } from "../runner/fixtures.js";
import { cleanFakes, deps, fake } from "../runner/role-fixtures.js";
import { PLAN, SPEC, cleanHomes, copiesLeft, exits, hiddenProject, type HiddenProject } from "./hidden-fixtures.js";

afterEach(() => {
  cleanProjects();
  cleanFakes();
  cleanHomes();
});

const NO_CHECK = "hidden: no hidden check was written";

/** What the fake `callRoleIn` was asked: where, and the request. */
interface Called {
  projectDir: string;
  callsDir: string;
  request: RoleRequest;
}

interface Play {
  /** Files written into `<projectDir>/<hidden.dir>`. */
  files?: Record<string, string>;
  /** Files written into the project, outside `hidden.dir`: relative path to text. */
  outside?: Record<string, string>;
  /** Files written into `callsDir`. */
  calls?: Record<string, string>;
  answer?: RoleAnswer;
  /** Runs inside the call, with the project folder of the call. */
  during?: (projectDir: string) => void;
  throws?: boolean;
}

function writeAt(root: string, files: Record<string, string>): void {
  for (const [rel, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, rel)), { recursive: true });
    writeFileSync(join(root, rel), text);
  }
}

/** The in-process fake of `callRoleIn`: it logs each call, and plays `play`. */
function writer(p: HiddenProject, play: Play = {}): { seen: Called[]; callRoleIn: (projectDir: string, callsDir: string) => (request: RoleRequest) => Promise<RoleAnswer> } {
  const seen: Called[] = [];
  const dir = hiddenSettings(p.dir).dir;
  const callRoleIn = (projectDir: string, callsDir: string) => async (request: RoleRequest): Promise<RoleAnswer> => {
    seen.push({ projectDir, callsDir, request });
    play.during?.(projectDir);
    if (play.throws === true) throw new Error("the fake broke");
    writeAt(join(projectDir, dir), play.files ?? {});
    writeAt(projectDir, play.outside ?? {});
    writeAt(callsDir, play.calls ?? {});
    return play.answer ?? { kind: "ok", report: "done" };
  };
  return { seen, callRoleIn };
}

/** The end run, with the fake `callRoleIn` and the review base `base` (default: HEAD now). */
async function runEndWith(p: HiddenProject, w: ReturnType<typeof writer>, base: string = headSha(p.dir)): Promise<Answer> {
  const f = fake([]);
  return runWorkflow(
    { projectDir: p.dir, workflow: "story-end", task: { id: "r-20261230-110000", text: "end", verify: "" }, reviewBase: base, story: { plan: PLAN, spec: SPEC } },
    { ...deps(p.dir, f.env), hiddenHome: p.home, callRoleIn: w.callRoleIn },
  );
}

const stopOf = (a: Answer): Extract<Answer, { kind: "stop" }> => {
  if (a.kind !== "stop") throw new Error(`expected a stop, got ${a.kind}`);
  return a;
};

/** The end of the answer: the name of its stop, or its kind. */
const endName = (a: Answer): string => (a.kind === "stop" ? a.name : a.kind);

/** Every file under `root` (no `.git`), with `/`. */
function walk(root: string, rel = ""): string[] {
  return readdirSync(join(root, rel), { withFileTypes: true })
    .filter((e) => e.name !== ".git")
    .flatMap((e) => (e.isDirectory() ? walk(root, rel === "" ? e.name : `${rel}/${e.name}`) : e.isFile() ? [rel === "" ? e.name : `${rel}/${e.name}`] : []));
}

const info = (costUsd: number): CallInfo => ({ model: "opus", effort: null, turns: 1, calls: 1, costUsd, tools: {}, skillCalls: 0, denials: 0, tokens: null, warnings: [] });

describe("hidden1 AC-1: the base copy", () => {
  it("hidden1 AC-1: the role is called once in a base copy with one commit, no remote, no alternates and nothing newer than the review base", async () => {
    const p = hiddenProject();
    const base = headSha(p.dir);
    put(p.dir, "later.txt", "later\n");
    git(p.dir, "add", "-A");
    git(p.dir, "commit", "-q", "-m", "chore: later");
    const later = headSha(p.dir);
    expect(later).not.toBe(base);
    const facts: Record<string, string | number | boolean> = {};
    const w = writer(p, {
      files: { "h1-AC-1.sh": exits(1) },
      during: (copy) => {
        const run = (...args: string[]) => spawnSync("git", args, { cwd: copy, encoding: "utf8" });
        facts["underTmp"] = realpathSync(copy).startsWith(realpathSync(tmpdir()) + sep);
        facts["commits"] = run("rev-list", "--count", "HEAD").stdout.trim();
        facts["remotes"] = run("remote").stdout.trim();
        facts["alternates"] = existsSync(join(copy, ".git", "objects", "info", "alternates"));
        facts["hasLater"] = run("cat-file", "-e", later).status === 0;
        facts["head"] = run("rev-parse", "HEAD").stdout.trim();
        facts["laterFile"] = existsSync(join(copy, "later.txt"));
      },
    });
    await runEndWith(p, w, base);
    expect(w.seen).toHaveLength(1);
    expect(facts).toMatchObject({ underTmp: true, commits: "1", remotes: "", alternates: false, hasLater: false, laterFile: false });
    expect(w.seen[0]!.projectDir).not.toBe(p.dir);
    expect(w.seen[0]!.request.base).toBe(facts["head"]);
    expect(w.seen[0]!.request.name).toBe("acceptance-writer");
    expect(copiesLeft(p)).toEqual([]);
  });
});

describe("hidden1 AC-2: what the role makes stays in the store", () => {
  it("hidden1 AC-2: no file of the real project holds a marker of a check, its output or the call record, and only files under hidden.dir are kept", async () => {
    const p = hiddenProject();
    const [a, b, c] = ["MARK-CHECK-7f3a", "MARK-OUTPUT-91bc", "MARK-CALLS-5d20"];
    const w = writer(p, {
      files: { "h1-AC-1.sh": `# ${a}\necho ${b}\nexit 1\n` },
      outside: { "stray.txt": "outside\n" },
      calls: { "1-acceptance-writer.json": c },
    });
    await runEndWith(p, w);
    const text = walk(p.dir).map((f) => readFileSync(join(p.dir, f), "utf8")).join("\n");
    for (const m of [a, b, c]) expect(text).not.toContain(m);
    expect(w.seen[0]!.callsDir).toBe(join(p.store, "calls"));
    expect(readFileSync(join(p.store, "kept", "h1-AC-1.sh"), "utf8")).toContain(a);
    expect(readFileSync(join(p.store, "output", "base", "h1-AC-1.sh.txt"), "utf8")).toContain(b);
    expect(readFileSync(join(p.store, "calls", "1-acceptance-writer.json"), "utf8")).toBe(c);
    expect(existsSync(join(p.store, "kept", "stray.txt"))).toBe(false);
    expect(readdirSync(join(p.store, "kept"))).toEqual(["h1-AC-1.sh"]);
  });
});

describe("hidden1 AC-3: the checks run in the base copy", () => {
  it("hidden1 AC-3: a check that exits 0 in the base copy gives a green before line, and base.json holds the exit code of each file", async () => {
    const p = hiddenProject();
    const w = writer(p, { files: { "h1-AC-1.sh": exits(0), "h1-AC-2.sh": exits(1), "helper.sh": exits(5) } });
    const a = await runEndWith(p, w);
    const stop = stopOf(a);
    expect(stop.warnings).toContain("hidden green before AC-1");
    expect(stop.warnings).not.toContain("hidden green before AC-2");
    expect(JSON.parse(readFileSync(join(p.store, "base.json"), "utf8"))).toEqual({ "h1-AC-1.sh": 0, "h1-AC-2.sh": 1 });
    expect(existsSync(join(p.store, "output", "base", "h1-AC-2.sh.txt"))).toBe(true);
    expect(existsSync(join(p.store, "complete"))).toBe(true);
  });
});

describe("hidden1 AC-4: nothing is left behind", () => {
  it.each([
    ["a red check", { files: { "h1-AC-1.sh": exits(1) } }],
    ["a stop of the role", { answer: { kind: "blocked", reason: "no" } as RoleAnswer }],
    ["an error thrown by the role call", { throws: true }],
  ] as [string, Play][])("hidden1 AC-4: after %s, the real project is unchanged and no copy folder is left", async (_name, play) => {
    const p = hiddenProject();
    const before = git(p.dir, "status", "--porcelain");
    await runEndWith(p, writer(p, play));
    expect(git(p.dir, "status", "--porcelain")).toBe(before);
    expect(copiesLeft(p)).toEqual([]);
  });
});

describe("hidden1 AC-11: a complete store is used again", () => {
  it("hidden1 AC-11: a second run with the same home runs the stored files on the new result, with no second call and an unchanged base.json", async () => {
    const p = hiddenProject();
    const test = "test -f ok.txt\n";
    const w = writer(p, { files: { "h1-AC-1.sh": test, "h1-AC-2.sh": test, "h1-AC-3.sh": test } });
    const first = await runEndWith(p, w);
    expect(stopOf(first).red).toBe(true);
    const base = readFileSync(join(p.store, "base.json"), "utf8");
    put(p.dir, "ok.txt", "ok\n");
    git(p.dir, "add", "-A");
    git(p.dir, "commit", "-q", "-m", "feat: ok");
    const second = await runEndWith(p, w);
    expect(second.kind).toBe("done");
    expect(w.seen).toHaveLength(1);
    expect(readFileSync(join(p.store, "base.json"), "utf8")).toBe(base);
    expect(existsSync(join(p.store, "output", "r-20261230-110000", "h1-AC-1.sh.txt"))).toBe(true);
    expect(copiesLeft(p)).toEqual([]);
  });
});

describe("hidden1 AC-12: a role call that does not end ok", () => {
  it.each([["cost-limit"], ["blocked"], ["aborted"]] as const)("hidden1 AC-12: an answer %s keeps no complete, ends the run with that stop, keeps the call, and a second run calls the role again", async (kind) => {
    const p = hiddenProject();
    const w = writer(p, { files: { "h1-AC-1.sh": exits(1) }, answer: { kind, reason: `the role said ${kind}`, call: info(0.5) } });
    const first = await runEndWith(p, w);
    expect(endName(first)).toBe(kind);
    if (first.kind === "stop") {
      if (kind === "blocked") {
        expect(first.reason).toMatch(/^hidden: acceptance-writer stopped \(blocked\); its text is in /);
        expect(first.reason).not.toContain(`the role said ${kind}`);
      } else expect(first.reason).toContain(`the role said ${kind}`);
    }
    if (first.kind !== "refused") expect(first.steps.at(-1)?.call?.costUsd).toBe(0.5);
    expect(existsSync(join(p.store, "complete"))).toBe(false);
    await runEndWith(p, w);
    expect(w.seen).toHaveLength(2);
    expect(existsSync(join(p.store, "complete"))).toBe(false);
    expect(copiesLeft(p)).toEqual([]);
  });
});

describe("hidden1 AC-14: no hidden check can be written", () => {
  it("hidden1 AC-14: a spec with no criterion line stops the run blocked before the copy and the call", async () => {
    const p = hiddenProject();
    put(p.dir, SPEC, "# Spec\n\nNo criterion here.\n");
    git(p.dir, "add", "-A");
    git(p.dir, "commit", "-q", "-m", "docs: no criterion");
    const w = writer(p, { files: { "h1-AC-1.sh": exits(1) } });
    const stop = stopOf(await runEndWith(p, w));
    expect(stop.name).toBe("blocked");
    expect(stop.reason).toBe(NO_CHECK);
    expect(w.seen).toHaveLength(0);
    expect(existsSync(join(p.store, "complete"))).toBe(false);
    expect(copiesLeft(p)).toEqual([]);
  });

  it("hidden1 AC-14: a role that writes no check file for any criterion stops the run blocked, and no complete is kept", async () => {
    const p = hiddenProject();
    const w = writer(p, { files: { "helper.sh": exits(0) } });
    const stop = stopOf(await runEndWith(p, w));
    expect(stop.name).toBe("blocked");
    expect(stop.reason).toBe(NO_CHECK);
    expect(w.seen).toHaveLength(1);
    expect(existsSync(join(p.store, "complete"))).toBe(false);
    expect(copiesLeft(p)).toEqual([]);
  });
});
