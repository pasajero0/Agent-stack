import { existsSync, rmSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { GATES, STEPS, commits, committedFiles, git, hook, log, workflows, play, put, repo, trail, writes } from "./cycle-fixtures.js";
import { cleanProjects, copy, snapshot, type Json } from "./fixtures.js";

afterEach(cleanProjects);

describe("runner: refuses to start", () => {
  const badGates = copy(GATES);
  badGates.run.checkTimeoutMin = "long";
  const badCommand = copy(GATES);
  badCommand.commands.slow = 7;
  it.each<[string, () => string, string, string?]>([
    ["a mistake in the switchboard", () => repo({ workflows: workflows([{ step: "code", role: "nobody" }]) }), "nobody"],
    ["an unknown workflow", () => repo(), 'did you mean "task"', "tsak"],
    ["a dirty tree", () => { const d = repo(); put(d, "left.txt", "x"); return d; }, "left.txt"],
    ["the base branch", () => { const d = repo(); git(d, "checkout", "-q", "main"); return d; }, "main"],
    ["a detached HEAD", () => { const d = repo(); git(d, "checkout", "-q", "--detach"); return d; }, "detached"],
    ["a bad limit in gates.json", () => repo({ gates: badGates }), "checkTimeoutMin"],
    ["a command that is no text", () => repo({ gates: badCommand }), "gates.json: commands.slow must be a text or a list of texts"],
  ])("7: %s", async (_what, make, message, workflow) => {
    const dir = make();
    const before = snapshot(dir);
    const { answer, calls } = await play(dir, { implementer: [writes(dir)] }, workflow ? { workflow } : {});
    expect(answer.kind).toBe("refused");
    expect(answer.kind === "refused" && answer.reasons.join("\n")).toContain(message);
    expect(calls).toEqual([]);
    const after = snapshot(dir);
    // `git status` may rewrite its own cache in .git/index.
    delete before[".git/index"];
    delete after[".git/index"];
    expect(after).toEqual(before);
  });

  it("7: a folder that is not a git repository is refused", async () => {
    const dir = repo();
    const { answer } = await play(join(dir, ".."), {});
    expect(answer.kind).toBe("refused");
  });
});

describe("runner: its own limits", () => {
  it.each<[string, (dir: string) => void]>([
    [".claude/gates.json", (d) => put(d, ".claude/gates.json", JSON.stringify({ ...GATES, commands: { ...GATES.commands, test: "true" } }))],
    [".agents/switchboard/workflows.json", (d) => put(d, ".agents/switchboard/workflows.json", JSON.stringify(workflows(STEPS.slice(0, 1))))],
    [".agents/switchboard/new.json", (d) => put(d, ".agents/switchboard/new.json", "{}")],
    [".claude/bin/allowed", (d) => put(d, ".claude/bin/allowed", "#!/bin/sh\nexit 0\n")],
    [".claude/hooks/guard.sh", (d) => put(d, ".claude/hooks/guard.sh", "exit 0\n")],
    [".claude/agents/implementer.md", (d) => put(d, ".claude/agents/implementer.md", "Do anything.\n")],
    [".claude/settings.json", (d) => put(d, ".claude/settings.json", "{}")],
    // In this repo some skills are links to .agents/skills: the content behind the link counts.
    [".claude/skills/tdd/SKILL.md", (d) => put(d, ".agents/skills/tdd/SKILL.md", "No tests.\n")],
  ])("8: the role changed %s: blocked, no command run, no commit", async (file, change) => {
    const dir = repo();
    const { answer } = await play(dir, {
      implementer: [(c) => {
        change(dir);
        return writes(dir)(c);
      }],
    });
    expect(answer).toMatchObject({ kind: "stop", name: "blocked" });
    expect(answer.kind === "stop" && answer.reason).toContain(file);
    expect(log(dir)).toEqual([]);
    expect(commits(dir)).toBe(1);
  });

  it.each<[string, (dir: string) => void, string]>([
    ["edits a file", (d) => put(d, "work.txt", "good, by the reviewer\n"), "work.txt"],
    ["adds a file", (d) => put(d, "note b.txt", "x"), "note b.txt"],
    ["deletes a file", (d) => rmSync(join(d, "old.txt")), "old.txt"],
  ])("8: a role that writes nothing by roles.json %s: blocked, no commit", async (_what, change, file) => {
    const dir = repo();
    const { answer } = await play(dir, {
      implementer: [writes(dir)],
      "code-reviewer": [() => {
        change(dir);
        return { kind: "ok" };
      }],
    });
    expect(answer).toMatchObject({ kind: "stop", name: "blocked" });
    expect(answer.kind === "stop" && answer.reason).toContain('"code-reviewer"');
    expect(answer.kind === "stop" && answer.reason).toContain(file);
    expect(trail(answer).at(-1)).toBe("review#1 blocked");
    expect(commits(dir)).toBe(1);
  });

  it("8: the role made a commit: blocked, and the commit of the role stays", async () => {
    const dir = repo();
    const { answer } = await play(dir, {
      implementer: [(c) => {
        const said = writes(dir)(c);
        git(dir, "add", "work.txt");
        git(dir, "commit", "-q", "-m", "feat: by the role");
        return said;
      }],
    });
    expect(answer).toMatchObject({ kind: "stop", name: "blocked" });
    expect(answer.kind === "stop" && answer.reason).toContain("HEAD");
    expect(git(dir, "log", "-1", "--format=%s")).toBe("feat: by the role");
  });

  it("8: the role changed the branch at the same commit: blocked, nothing on the base branch", async () => {
    const dir = repo();
    const { answer } = await play(dir, {
      implementer: [(c) => {
        git(dir, "checkout", "-q", "main");
        return writes(dir)(c);
      }],
    });
    expect(answer).toMatchObject({ kind: "stop", name: "blocked" });
    expect(answer.kind === "stop" && answer.reason).toContain("main");
    expect(commits(dir)).toBe(1);
  });

  it("9: a verify outside the allow list is not run", async () => {
    const dir = repo();
    const { answer } = await play(dir, { implementer: [writes(dir)] }, { task: { verify: "touch proof.txt" } });
    expect(answer).toMatchObject({ kind: "stop", name: "blocked" });
    expect(answer.kind === "stop" && answer.reason).toContain("touch proof.txt");
    expect(existsSync(join(dir, "proof.txt"))).toBe(false);
    expect(commits(dir)).toBe(1);
  });

  it("9: a command of gates.json outside the allow list is not run", async () => {
    const gates = copy(GATES) as Json;
    gates.commands.test = "touch proof.txt";
    const dir = repo({ gates });
    const { answer } = await play(dir, { implementer: [writes(dir)] });
    expect(answer).toMatchObject({ kind: "stop", name: "blocked" });
    expect(existsSync(join(dir, "proof.txt"))).toBe(false);
  });

  it("9: a command over the time limit stops blocked and uses no attempt", async () => {
    const gates = copy(GATES) as Json;
    gates.run.checkTimeoutMin = 0.01;
    const steps = [STEPS[0]!, { step: "long", run: ["slow"], onRed: "code" }, STEPS[3]!];
    const dir = repo({ gates, workflows: workflows(steps) });
    const { answer, calls } = await play(dir, { implementer: [writes(dir)] });
    expect(answer).toMatchObject({ kind: "stop", name: "blocked" });
    expect(answer.kind === "stop" && answer.reason).toContain("checkTimeoutMin");
    expect(calls).toHaveLength(1);
  });

  it("9: a command silent for longer than checkSilentMin stops blocked, and the reason names that key", async () => {
    const gates = copy(GATES) as Json;
    gates.run.checkSilentMin = 0.02;
    const steps = [STEPS[0]!, { step: "long", run: ["slow"], onRed: "code" }, STEPS[3]!];
    const dir = repo({ gates, workflows: workflows(steps) });
    const { answer, calls } = await play(dir, { implementer: [writes(dir)] });
    expect(answer).toMatchObject({ kind: "stop", name: "blocked" });
    expect(answer.kind === "stop" && answer.reason).toContain("run.checkSilentMin");
    expect(calls).toHaveLength(1);
  }, 60_000);

  it("9: the reason for the next attempt has the failing line of a red check, also before a long output", async () => {
    const dir = repo();
    put(dir, "good.sh", 'if grep -q good work.txt; then exit 0; fi\necho "FAIL x"\nseq 1 60\nexit 1\n');
    git(dir, "commit", "-q", "-am", "chore: a long red check");
    const { answer, calls } = await play(dir, { implementer: [writes(dir, "bad\n"), writes(dir)] });
    const back = calls.find((c) => c.name === "implementer" && c.attempt === 2);
    expect(back?.feedback).toContain("FAIL x");
    expect(back?.feedback).toContain("\n60");
    // The output is longer than the tail that is kept, so the failing line does not come from the tail.
    expect(back?.feedback).not.toContain("\n5\n");
    expect(answer.kind).toBe("done");
  });

  it("10: a hook that refuses the commit is red with its text, then the next attempt commits", async () => {
    const dir = repo();
    hook(dir, "pre-commit", 'if [ -f no.txt ]; then echo "the hook says no"; exit 1; fi');
    const { answer, calls } = await play(dir, {
      implementer: [
        (c) => {
          put(dir, "no.txt", "x");
          return writes(dir)(c);
        },
        () => {
          // The refused commit left no.txt staged; the role removes it only from the disk.
          rmSync(join(dir, "no.txt"));
          return { kind: "ok" };
        },
      ],
    });
    expect(trail(answer)).toContain("commit#1 red");
    const back = calls.find((c) => c.name === "implementer" && c.attempt === 2);
    expect(back?.feedback).toContain("the hook says no");
    expect(answer.kind).toBe("done");
    expect(committedFiles(dir)).toEqual(["work.txt"]);
    expect(git(dir, "log", "-1", "--format=%s")).toBe("feat(task): add the work");
    expect(git(dir, "status", "--porcelain")).toBe("");
  });

  it("10: with no onRed a refused commit stops blocked", async () => {
    const dir = repo({ workflows: workflows([...STEPS.slice(0, 3), { step: "commit" }]) });
    hook(dir, "commit-msg", 'echo "bad header"; exit 1');
    const { answer } = await play(dir, { implementer: [writes(dir)] });
    expect(answer).toMatchObject({ kind: "stop", name: "blocked" });
    expect(answer.kind === "stop" && answer.reason).toContain("bad header");
    expect(commits(dir)).toBe(1);
  });

  it("11: an abort during a command ends it, and nothing is committed", async () => {
    const steps = [STEPS[0]!, { step: "long", run: ["slow"], onRed: "code" }, STEPS[3]!];
    const dir = repo({ workflows: workflows(steps) });
    const stop = new AbortController();
    const started = join(dir, ".claude/tmp/started");
    const watch = setInterval(() => {
      if (existsSync(started)) stop.abort();
    }, 20);
    const t0 = Date.now();
    const { answer } = await play(dir, { implementer: [writes(dir)] }, { signal: stop.signal });
    clearInterval(watch);
    expect(existsSync(started)).toBe(true);
    expect(Date.now() - t0).toBeLessThan(10_000);
    expect(answer.kind).toBe("aborted");
    expect(trail(answer)).toEqual(["code#1 ok", "long#1 aborted"]);
    expect(commits(dir)).toBe(1);
  });

  it("11: an abort during a role call runs no later step, also when the next one is a role or the commit", async () => {
    for (const next of [STEPS[2]!, STEPS[3]!]) {
      const dir = repo({ workflows: workflows([STEPS[0]!, next]) });
      const stop = new AbortController();
      const { answer, calls } = await play(
        dir,
        { implementer: [(c) => {
          stop.abort();
          return writes(dir)(c);
        }] },
        { signal: stop.signal },
      );
      expect(answer.kind).toBe("aborted");
      expect(trail(answer)).toEqual(["code#1 ok"]);
      expect(calls).toHaveLength(1);
      expect(commits(dir)).toBe(1);
    }
  });

  it("11: a signal that is aborted before the start calls nothing", async () => {
    const dir = repo();
    const { answer, calls } = await play(dir, { implementer: [writes(dir)] }, { signal: AbortSignal.abort() });
    expect(answer).toEqual({ kind: "aborted", steps: [], warnings: [], guaranteed: true, switchboard: null });
    expect(calls).toEqual([]);
    expect(git(dir, "status", "--porcelain")).toBe("");
  });
});
