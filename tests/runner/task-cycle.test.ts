import { readdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  GATES, STEPS, commits, committedFiles, git, log, ok, pipelines, play, put, repo, trail, writes,
} from "./cycle-fixtures.js";
import { ROLES, cleanProjects, copy, type Json } from "./fixtures.js";

afterEach(cleanProjects);

describe("task-cycle: the path", () => {
  it("1: the steps run in the order of the file, and one commit holds only the files of the task", async () => {
    const steps = [
      { step: "code", role: "implementer" },
      { step: "generate", run: ["generate"], onRed: "code" },
      { step: "checks", run: ["test", "lint", "task-verify"], onRed: "code" },
      { step: "review", role: "code-reviewer", onRed: "code" },
      { step: "commit" },
    ];
    const dir = repo({ pipelines: pipelines(steps) });
    const { answer, calls } = await play(dir, {
      implementer: [(c) => {
        put(dir, "src/new.ts", "export {};\n");
        git(dir, "rm", "-q", "old.txt");
        return writes(dir)(c);
      }],
    });
    expect(trail(answer)).toEqual(["code#1 ok", "generate#1 ok", "checks#1 ok", "review#1 ok", "commit#1 ok"]);
    expect(log(dir)).toEqual(["gen-1", "gen-2", "good", "lint"]);
    // The role removed old.txt: the program put it back, so the commit does not hold the deletion, and the answer says so.
    expect(answer).toMatchObject({
      kind: "done",
      commit: git(dir, "rev-parse", "HEAD"),
      warnings: ['the role "implementer" deleted old.txt: the file was put back; to delete it, a human does it at the end'],
    });
    expect(commits(dir)).toBe(2);
    expect(committedFiles(dir)).toEqual(["src/new.ts", "work.txt"]);
    expect(git(dir, "log", "-1", "--format=%s")).toBe("feat(task): add the work");
    expect(git(dir, "status", "--porcelain")).toBe("");
    expect(calls.map((c) => c.name)).toEqual(["implementer", "code-reviewer"]);
    expect(calls[0]).toMatchObject({ attempt: 1, feedback: null, role: ROLES.implementer, task: { id: "t1" } });
  });

  it("1: with no type and subject from a role the header is a default from the task", async () => {
    const dir = repo();
    await play(dir, { implementer: [writes(dir, "good\n", ok)] });
    expect(git(dir, "log", "-1", "--format=%s")).toBe("chore(task): write the work file");
  });

  it("1: an empty verify is skipped and the record says so", async () => {
    const dir = repo();
    const { answer } = await play(dir, { implementer: [writes(dir)] }, { task: { verify: " " } });
    expect(answer.kind === "done" && answer.steps[1]?.commands).toEqual([
      { name: "test", cmd: "sh good.sh", exit: 0 },
      { name: "task-verify", cmd: "", exit: null },
    ]);
  });

  /** The commands that ran for `name` after a role wrote `files`. */
  async function commandsFor(name: string, files: Record<string, string>): Promise<string[]> {
    const steps = [{ step: "code", role: "implementer" }, { step: "x", run: [name], onRed: "code" }, { step: "commit" }];
    const dir = repo({ pipelines: pipelines(steps) });
    const { answer } = await play(dir, {
      implementer: [(c) => {
        for (const [rel, text] of Object.entries(files)) put(dir, rel, text);
        return writes(dir)(c);
      }],
    });
    expect(answer.kind).toBe("done");
    const ran = answer.kind === "done" ? (answer.steps[1]?.commands ?? []).filter((c) => c.exit !== null).map((c) => c.cmd) : [];
    // Each command wrote one line, so the records are what really ran.
    expect(log(dir)).toHaveLength(ran.length);
    return ran;
  }

  it("1: {file} gives one command per changed file that matches", async () => {
    expect(await commandsFor("each", { "a b.ts": "1\n", "a.test.ts": "1\n" })).toEqual(["sh mark.sh './a b.ts'", "sh mark.sh './a.test.ts'"]);
    expect(await commandsFor("each", {})).toEqual([]);
  });

  it("1: {files} gets the test files that import a changed source file directly", async () => {
    const files = { "a b.ts": "1\n", "a.test.ts": 'import "./a b.js";\n', "other.test.ts": 'import "./other.js";\n' };
    expect(await commandsFor("related", files)).toEqual(["sh mark.sh './a.test.ts'"]);
  });

  it("1: {files} is skipped when no test file imports a changed source file", async () => {
    expect(await commandsFor("related", { "a b.ts": "1\n", "a.test.ts": "1\n" })).toEqual([]);
  });

  it("1: {files} gets the changed source files when their imports cannot be read", async () => {
    expect(await commandsFor("related", { "a.py": "1\n", "a.test.ts": "1\n" })).toEqual(["sh mark.sh './a.py'"]);
  });

  it("1: {files} is split when the command is too long for the allow list", async () => {
    const tests = Array.from({ length: 60 }, (_, i) => `${"long-name-".repeat(7)}${i}.test.ts`);
    const ran = await commandsFor("related", { "a.ts": "1\n", ...Object.fromEntries(tests.map((t) => [t, 'import "./a.js";\n'])) });
    expect(ran.length).toBeGreaterThan(1);
    expect(ran.join(" ").match(/\.test\.ts/g)).toHaveLength(60);
  });

  it("2: a red command goes back with the failing text, then green and one commit", async () => {
    const dir = repo();
    const { answer, calls } = await play(dir, { implementer: [writes(dir, "bad\n"), writes(dir)] });
    expect(trail(answer)).toEqual(["code#1 ok", "checks#1 red", "code#2 ok", "checks#2 ok", "review#2 ok", "commit#2 ok"]);
    expect(calls[1]).toMatchObject({ name: "implementer", attempt: 2 });
    expect(calls[1]?.feedback).toContain("sh good.sh");
    expect(calls[1]?.feedback).toContain("FAIL work.txt is not good");
    // The text is for the role the task went back to; the next role judges the new work.
    expect(calls[2]).toMatchObject({ name: "code-reviewer", attempt: 2, feedback: null });
    expect(commits(dir)).toBe(2);
    // The first red command ends the step: the verify after it did not run.
    expect(answer.kind === "done" && answer.steps[1]?.commands?.map((c) => c.name)).toEqual(["test"]);
  });

  it("2: a red role goes back with its reason", async () => {
    const dir = repo();
    const { answer, calls } = await play(dir, {
      implementer: [writes(dir), writes(dir, "good, better\n")],
      "code-reviewer": [() => ({ kind: "red", reason: "work.txt:1 is thin" })],
    });
    expect(answer.kind).toBe("done");
    expect(calls[2]).toMatchObject({ name: "implementer", attempt: 2, feedback: "work.txt:1 is thin" });
  });

  it("3: no attempt left stops, and the reason says the attempts and the red step", async () => {
    const dir = repo();
    const { answer } = await play(dir, {
      implementer: [writes(dir, "bad\n"), writes(dir)],
      "code-reviewer": [() => ({ kind: "red", reason: "still thin" })],
    });
    expect(answer).toMatchObject({ kind: "stop", name: "attempts-used", questions: [], reason: expect.stringContaining("still thin") });
    expect(answer.kind === "stop" && answer.reason).toMatch(/2 attempts.*"review"/);
    expect(trail(answer).at(-1)).toBe("review#2 red");
    expect(commits(dir)).toBe(1);
  });

  it("3: with one attempt a red step stops at once, with no question", async () => {
    const dir = repo({ pipelines: pipelines(STEPS, { attempts: 1 }) });
    const { answer } = await play(dir, { implementer: [writes(dir, "bad\n")] });
    expect(answer).toMatchObject({ kind: "stop", name: "attempts-used", questions: [] });
    expect(commits(dir)).toBe(1);
  });

  const swapped = [STEPS[0]!, STEPS[2]!, STEPS[1]!, STEPS[3]!];
  const renamed: Json[] = [
    { step: "eins", role: "implementer" },
    { step: "zwei", run: ["test", "task-verify"], onRed: "eins" },
    { step: "drei", role: "code-reviewer", onRed: "eins" },
    { step: "commit", onRed: "eins" },
  ];
  it.each<[string, Json[]]>([
    ["a step removed", STEPS.filter((s) => s.step !== "review")],
    ["a step added", [...STEPS.slice(0, 3), { step: "extra", run: ["lint"], onRed: "code" }, STEPS[3]!]],
    ["two steps swapped", swapped],
    ["every step except the reserved commit renamed", renamed],
  ])("4: the records follow the file: %s", async (_what, steps) => {
    const dir = repo({ pipelines: pipelines(steps) });
    const names = steps.map((s) => String(s.step));
    const { answer } = await play(dir, { implementer: [writes(dir)] });
    expect(answer.kind).toBe("done");
    expect(trail(answer)).toEqual(names.map((n) => `${n}#1 ok`));
    expect(commits(dir)).toBe(2);
  });

  it("4: the renamed steps also go back by the file", async () => {
    const dir = repo({ pipelines: pipelines(renamed) });
    const { answer } = await play(dir, { implementer: [writes(dir, "bad\n"), writes(dir)] });
    expect(trail(answer)).toEqual(["eins#1 ok", "zwei#1 red", "eins#2 ok", "zwei#2 ok", "drei#2 ok", "commit#2 ok"]);
  });

  it("4: no step name of the real file is in the code of task-cycle", () => {
    for (const dir of ["runner", "guards", "checks", "journal"]) {
      const folder = join(import.meta.dirname, "../../src", dir);
      for (const f of readdirSync(folder)) {
        const text = readFileSync(join(folder, f), "utf8");
        expect(text, `${dir}/${f}`).not.toMatch(/["'`](code|checks|review|related|generate)["'`]/);
      }
    }
  });

  it("4: a file with no commit step ends done, with no commit and a warning", async () => {
    const dir = repo({ pipelines: pipelines(STEPS.slice(0, 3)) });
    const { answer } = await play(dir, { implementer: [writes(dir)] });
    expect(answer).toMatchObject({ kind: "done", commit: null });
    expect(answer.kind === "done" && answer.warnings.join()).toContain("work.txt");
    expect(commits(dir)).toBe(1);
  });

  it("4: the warnings of the switchboard are in the answer", async () => {
    const dir = repo({ pipelines: pipelines([STEPS[0]!, STEPS[3]!]) });
    const { answer } = await play(dir, { implementer: [writes(dir)] });
    expect(answer.kind === "done" && answer.warnings.join()).toContain("no guarantees");
  });

  it.each(["blocked", "old-test"] as const)("5: the answer %s stops at once", async (kind) => {
    const dir = repo();
    const { answer, calls } = await play(dir, { implementer: [() => ({ kind, reason: "I need a key", questions: ["which key?"] })] });
    expect(answer).toMatchObject({ kind: "stop", name: kind, questions: ["which key?"], reason: "I need a key", warnings: [] });
    expect(trail(answer)).toEqual([`code#1 ${kind}`]);
    expect(calls).toHaveLength(1);
    expect(log(dir)).toEqual([]);
    expect(commits(dir)).toBe(1);
  });

  it("5: the questions of a step that did not stop, and of a done task, stay warnings", async () => {
    const dir = repo();
    const asked = { kind: "ok", questions: ["which port?"], commit: { type: "feat", subject: "add the work" } } as const;
    const { answer } = await play(dir, { implementer: [writes(dir, "good\n", asked)] });
    expect(answer.kind).toBe("done");
    expect(answer.warnings).toContain("question for a human: which port?");
  });

  it("5: the questions of a role are in the stop when the program stops after its answer", async () => {
    const dir = repo();
    const { answer } = await play(dir, {
      implementer: [
        () => {
          put(dir, ".claude/settings.json", "{}");
          return { kind: "ok", questions: ["why this change?"] };
        },
      ],
    });
    expect(answer).toMatchObject({ kind: "stop", name: "blocked", questions: ["why this change?"] });
    expect(answer.warnings).not.toContain("question for a human: why this change?");
  });

  it("5: an early step asks, a later step stops: the early question is a warning, not in the questions", async () => {
    const dir = repo({ pipelines: pipelines(STEPS, { attempts: 1 }) });
    const { answer } = await play(dir, { implementer: [writes(dir, "bad\n", { kind: "ok", questions: ["which port?"] })] });
    expect(answer).toMatchObject({ kind: "stop", name: "attempts-used", questions: [] });
    expect(answer.warnings).toContain("question for a human: which port?");
  });

  it("5: an aborted run keeps the questions of its last step as warnings", async () => {
    const dir = repo();
    const ctl = new AbortController();
    const { answer } = await play(
      dir,
      { implementer: [() => { ctl.abort(); return { kind: "ok", questions: ["which port?"] }; }] },
      { signal: ctl.signal },
    );
    expect(answer.kind).toBe("aborted");
    expect(answer.warnings).toContain("question for a human: which port?");
  });

  it("5: when the checks after a role throw, the stop keeps its questions and its call", async () => {
    const dir = repo();
    const { answer } = await play(dir, {
      implementer: [
        () => {
          writeFileSync(join(dir, ".git", "HEAD"), "garbage\n");
          return { kind: "ok", questions: ["which port?"] };
        },
      ],
    });
    expect(answer).toMatchObject({ kind: "stop", name: "blocked", questions: ["which port?"] });
    expect(answer.kind === "stop" && answer.reason).toMatch(/cannot be read|an error in the step/);
  });

  it("5: the messages of the writes rules name the roles file of the index", async () => {
    const dir = repo();
    renameSync(join(dir, ".agents/switchboard/roles.json"), join(dir, ".agents/switchboard/people.json"));
    put(dir, ".agents/switchboard/switchboard.json", JSON.stringify({ pipelines: "./pipelines.json", roles: "./people.json" }));
    const { answer } = await play(dir, {
      implementer: [writes(dir)],
      "code-reviewer": [() => { put(dir, "x.txt", "x\n"); return { kind: "ok" }; }],
    });
    expect(answer.kind === "stop" && answer.reason).toContain("(people.json)");
  });

  it("5: a role call that throws stops blocked with the error", async () => {
    const dir = repo();
    const { answer } = await play(dir, { implementer: [() => Promise.reject(new Error("no network"))] });
    expect(answer).toMatchObject({ kind: "stop", name: "blocked" });
    expect(answer.kind === "stop" && answer.reason).toContain("no network");
  });

  it("6: red with no onRed stops blocked", async () => {
    const steps = copy({ s: STEPS }).s as Json[];
    delete steps[1]!.onRed;
    const dir = repo({ pipelines: pipelines(steps) });
    const { answer } = await play(dir, { implementer: [writes(dir, "bad\n")] });
    expect(answer).toMatchObject({ kind: "stop", name: "blocked", questions: [] });
    expect(answer.kind === "stop" && answer.reason).toContain("FAIL work.txt is not good");
    expect(trail(answer)).toEqual(["code#1 ok", "checks#1 red"]);
  });

  it("6: nothing changed stops blocked at the commit", async () => {
    const dir = repo({ pipelines: pipelines([STEPS[0]!, STEPS[3]!]), gates: GATES });
    const { answer } = await play(dir, {});
    expect(answer).toMatchObject({ kind: "stop", name: "blocked" });
    expect(answer.kind === "stop" && answer.reason).toContain("nothing to commit");
    expect(commits(dir)).toBe(1);
  });
});
