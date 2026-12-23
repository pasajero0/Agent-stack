/** story1 AC-1 to AC-3: the story file of the switchboard: the key of the index, the shape, the rules, the line of the command. */
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterAll, afterEach, describe, expect, it } from "vitest";
import { defaultFiles } from "../../src/claude/switchboard-default.js";
import { loadBoard } from "../../src/switchboard/load.js";
import { board, cleanProjects, copy, project, ROLES, snapshot, type Json } from "../runner/fixtures.js";
import { ID, runLine } from "../runner/gate-fixtures.js";
import { put as putFile, repo, writes } from "../runner/cycle-fixtures.js";
import { launch, resume } from "../runner/resume-fixtures.js";

afterEach(cleanProjects);

const GOOD: Json = { after: ["plan"], atEnd: ["test"], end: "story-end", fix: "task", fixes: 1 };

const WORKFLOWS: Json = {
  task: {
    attempts: 2,
    steps: [
      { step: "code", role: "implementer" },
      { step: "checks", run: ["test", "task-verify"], onRed: "code" },
      { step: "commit" },
    ],
  },
  plan: { steps: [{ step: "write", role: "implementer" }, { step: "commit" }] },
  "story-end": { steps: [{ step: "review", role: "code-reviewer" }, { step: "checks", run: ["test"] }] },
};

const INDEX: Json = { workflows: "./workflows.json", roles: "./roles.json", story: "./story.json" };

function put(dir: string, rel: string, text: string): void {
  mkdirSync(dirname(join(dir, ".agents/switchboard", rel)), { recursive: true });
  writeFileSync(join(dir, ".agents/switchboard", rel), text);
}

interface Over {
  workflows?: Json;
  roles?: Json;
  index?: Json;
  gates?: Json;
  commands?: Json;
  /** No `.claude/gates.json` at all. */
  noGates?: boolean;
}

/** A project with the story file `story` (JSON data, or text written as is, or null for no file). */
function withStory(story: Json | string | null, over: Over = {}): string {
  const dir = project({
    workflows: over.workflows ?? WORKFLOWS,
    roles: over.roles ?? ROLES,
    index: over.index ?? INDEX,
    ...(over.noGates === true ? { gates: null } : over.commands === undefined ? {} : { gates: { commands: over.commands } }),
  });
  if (story !== null) put(dir, "story.json", typeof story === "string" ? story : JSON.stringify(story, null, 2));
  if (over.gates !== undefined) {
    put(dir, "gates.json", JSON.stringify(over.gates));
    put(dir, "switchboard.json", JSON.stringify({ ...(over.index ?? INDEX), gates: "./gates.json" }));
  }
  return dir;
}

const mine = (changes: Json): Json => ({ ...GOOD, ...changes });

describe("story1 AC-1: the story file is read and checked", () => {
  it("story1 AC-1: a good story file is accepted, and the board holds it", () => {
    const dir = withStory(GOOD);
    const loaded = loadBoard(dir);
    expect(loaded.mistakes).toEqual([]);
    expect(loaded.board?.story).toEqual(GOOD);
    expect(loaded.board?.files.story).toBe("story.json");
  });

  it("story1 AC-1: with no key `story` the board is valid, has no story, and `start` works as before", async () => {
    const dir = project();
    const loaded = loadBoard(dir);
    expect(loaded.mistakes).toEqual([]);
    expect(loaded.board?.story).toBeNull();
    expect((await board(dir)).code).toBe(0);
    const started = await runLine(repo({ workflows: { spec: { attempts: 2, steps: [{ step: "code", role: "implementer" }, { step: "commit" }] } } }), "spec", ID);
    expect(started.answer.kind).toBe("done");
    expect(started.calls.length).toBeGreaterThan(0);
  });

  it("story1 AC-1: the key names a file that is missing: one line", async () => {
    const r = await board(withStory(null));
    expect(r.code).toBe(1);
    expect(r.lines).toEqual(['switchboard.json: story: "./story.json" does not exist; write the file, or change the path']);
  });

  it("story1 AC-1: a story file that is not JSON: one line", async () => {
    const r = await board(withStory("{ nope"));
    expect(r.code).toBe(1);
    expect(r.lines).toHaveLength(1);
    expect(r.text).toContain("story.json: not valid JSON");
  });

  it("story1 AC-1: a story file that is a list: one line", async () => {
    const r = await board(withStory("[1, 2]"));
    expect(r.code).toBe(1);
    expect(r.lines).toEqual(["story.json: must be an object"]);
  });

  it.each([
    ["fixes 1.5", mine({ fixes: 1.5 }), "story.json: fixes: must be a whole number"],
    ["fixes -1", mine({ fixes: -1 }), "story.json: fixes: must be 0 or more"],
    ["fixes as text", mine({ fixes: "1" }), "story.json: fixes: must be a whole number"],
    ["an empty after", mine({ after: [] }), "story.json: after: must hold at least 1 item(s)"],
    ["after as text", mine({ after: "plan" }), "story.json: after: must be a list"],
    ["atEnd with a number", mine({ atEnd: [1] }), "story.json: atEnd[0]: must be text"],
    ["end as a list", mine({ end: ["story-end"] }), "story.json: end: must be text"],
  ])("story1 AC-1: %s is one mistake line with the file and the key", async (_what, story, line) => {
    const r = await board(withStory(story));
    expect(r.code).toBe(1);
    expect(r.lines).toEqual([line]);
  });

  it("story1 AC-1: an unknown key is one mistake line with the file, the key and what to write", async () => {
    const r = await board(withStory(mine({ extra: 1, fixs: 1 })));
    expect(r.code).toBe(1);
    expect(r.lines).toHaveLength(2);
    expect(r.lines.every((l) => l.startsWith("story.json: unknown key"))).toBe(true);
    expect(r.text).toContain('unknown key "extra"');
    expect(r.text).toContain('unknown key "fixs"; ');
  });

  it.each(["after", "atEnd", "end", "fix", "fixes"])("story1 AC-1: a missing key `%s` is named, with what to write", async (key) => {
    const { [key]: _gone, ...rest } = GOOD;
    const r = await board(withStory(rest));
    expect(r.code).toBe(1);
    expect(r.lines).toEqual([`story.json: missing key "${key}"; write it`]);
  });

  it("story1 AC-1: fixes 0 and an empty atEnd are allowed", async () => {
    const r = await board(withStory(mine({ fixes: 0, atEnd: [] })));
    expect(r.code, r.text).toBe(0);
  });

  it("story1 AC-1: a story file that the index does not name is a lone file", async () => {
    const dir = project({ workflows: WORKFLOWS });
    put(dir, "story.json", JSON.stringify(GOOD));
    const r = await board(dir);
    expect(r.code).toBe(1);
    expect(r.text).toContain('"story.json" lies in the folder and the index does not name it');
  });

  it("story1 AC-1: a story key that names the roles file is refused", async () => {
    const r = await board(withStory(GOOD, { index: { ...INDEX, story: "./roles.json" } }));
    expect(r.code).toBe(1);
    expect(r.text).toContain("name the same file");
  });

  it("story1 AC-1: a mistake in the story file refuses `start`, with no call of a role", async () => {
    const dir = repo({ workflows: { spec: { attempts: 2, steps: [{ step: "code", role: "implementer" }, { step: "commit" }] } } });
    put(dir, "switchboard.json", JSON.stringify(INDEX));
    put(dir, "story.json", JSON.stringify(mine({ fixes: -1 })));
    const r = await runLine(dir, "spec", ID);
    expect(r.answer.kind).toBe("refused");
    expect(r.calls).toHaveLength(0);
    expect(JSON.stringify(r.answer)).toContain("story.json: fixes: must be 0 or more");
  });
});

describe("story1 AC-1: resume", () => {
  it("story1 AC-1: `resume` of a stopped run is refused when the story file has a mistake", async () => {
    const dir = repo();
    const bad = { implementer: [writes(dir, "bad\n"), writes(dir, "bad\n")] };
    const first = await launch(dir, bad);
    expect(first.answer.kind).toBe("stop");
    put(dir, "switchboard.json", JSON.stringify(INDEX));
    put(dir, "story.json", JSON.stringify(mine({ fixes: -1, after: ["task"], end: "task" })));
    const r = await resume(dir, {});
    expect(r.code).toBe(1);
    expect(r.text).toContain("story.json: fixes: must be 0 or more");
    expect(r.calls).toHaveLength(0);
  });
});

describe("story1 AC-2: the rules of the story file", () => {
  const said = async (dir: string): Promise<string> => {
    const r = await board(dir);
    expect(r.code, r.text).toBe(1);
    return r.text;
  };

  it("story1 AC-2: a good story file passes the rules", async () => {
    const r = await board(withStory(GOOD));
    expect(r.code, r.text).toBe(0);
  });

  it.each(["after", "end", "fix"])("story1 AC-2: a name in `%s` that is not a workflow", async (key) => {
    const value = key === "after" ? ["ghost"] : "ghost";
    const text = await said(withStory(mine({ [key]: value })));
    expect(text).toContain(`story.json: ${key}: "ghost" is not a workflow of workflows.json; it has: task, plan, story-end; fix the name`);
  });

  it("story1 AC-2: a workflow of `after` with no commit step", async () => {
    const workflows = { ...copy(WORKFLOWS), bare: { steps: [{ step: "write", role: "implementer" }] } };
    const text = await said(withStory(mine({ after: ["plan", "bare"] }), { workflows }));
    expect(text).toContain('story.json: after: the workflow "bare" has no commit step, so the work of a task is never committed; name a workflow with a commit step');
    expect(text).not.toContain('after: "plan"');
  });

  it("story1 AC-2: the workflow `fix` with no commit step", async () => {
    const workflows = copy(WORKFLOWS);
    workflows["task"].steps = workflows["task"].steps.filter((s: Json) => s.step !== "commit");
    const text = await said(withStory(GOOD, { workflows }));
    expect(text).toContain('story.json: fix: the workflow "task" has no commit step, so the work of a task is never committed; name a workflow that can run a task of a story, or change this one');
  });

  it("story1 AC-2: the workflow `fix` with no step that runs task-verify", async () => {
    const workflows = copy(WORKFLOWS);
    workflows["task"].steps[1].run = ["test"];
    const text = await said(withStory(GOOD, { workflows }));
    expect(text).toContain('story.json: fix: the workflow "task" does not run task-verify, so the Verify of a task would never run; name a workflow that can run a task of a story, or change this one');
  });

  it.each(["end", "fix"])("story1 AC-2: the workflow `%s` that has a gate", async (key) => {
    const name = key === "end" ? "story-end" : "task";
    const text = await said(withStory(GOOD, { gates: { [name]: { after: ["plan"] } } }));
    const fault = `the workflow "${name}" has a gate in gates.json (after plan), and a story starts it with no accepted run`;
    expect(text).toContain(`story.json: ${key}: ${fault}; ${key === "end" ? "remove the gate" : "name a workflow that can run a task of a story, or change this one"}`);
  });

  it("story1 AC-2: the workflow `end` with a commit step", async () => {
    const workflows = copy(WORKFLOWS);
    workflows["story-end"].steps.push({ step: "commit" });
    const text = await said(withStory(GOOD, { workflows }));
    expect(text).toContain('story.json: end: "story-end" has a commit step; an end run makes no commit; remove the step');
  });

  it("story1 AC-2: the workflow `end` with a step that runs task-verify", async () => {
    const workflows = copy(WORKFLOWS);
    workflows["story-end"].steps[1].run = ["test", "task-verify"];
    const text = await said(withStory(GOOD, { workflows }));
    expect(text).toContain('story.json: end: "story-end" step "checks" runs "task-verify"; an end run has no verify; remove it from the step');
  });

  it("story1 AC-2: the workflow `end` with a step that runs generate", async () => {
    const workflows = copy(WORKFLOWS);
    workflows["story-end"].steps[1].run = ["generate", "test"];
    const text = await said(withStory(GOOD, { workflows }));
    expect(text).toContain('story.json: end: "story-end" step "checks" runs "generate"; an end run writes no file; remove it from the step');
  });

  it("story1 AC-2: the workflow `end` with a step whose role may write", async () => {
    const workflows = copy(WORKFLOWS);
    workflows["story-end"].steps[0].role = "implementer";
    const text = await said(withStory(GOOD, { workflows }));
    expect(text).toContain('story.json: end: "story-end" step "review" has the role "implementer", which may write; an end run writes no file; use a role with an empty writes list');
  });

  it("story1 AC-2: a role with an empty writes list is no writer, a role with writes is", async () => {
    const roles = { ...copy(ROLES), docs: { agent: "claude-code", model: "sonnet", writes: ["docs"] } };
    const workflows = copy(WORKFLOWS);
    workflows["story-end"].steps[0].role = "docs";
    const text = await said(withStory(GOOD, { workflows, roles }));
    expect(text).toContain('step "review" has the role "docs", which may write');
  });

  it("story1 AC-2: a name in `atEnd` that is not a command of gates.json", async () => {
    const text = await said(withStory(mine({ atEnd: ["ghost"] }), { commands: { test: "t", lint: "l" } }));
    expect(text).toContain('story.json: atEnd: "ghost" is not a command of gates.json; it has: test, lint; write a name from there');
  });

  describe("gates.json that cannot be read", () => {
    /** No workflow runs a command, so only the story file needs gates.json. */
    const NO_RUN: Json = {
      task: { steps: [{ step: "code", role: "implementer" }, { step: "checks", run: ["task-verify"] }, { step: "commit" }] },
      plan: { steps: [{ step: "write", role: "implementer" }, { step: "commit" }] },
      "story-end": { steps: [{ step: "review", role: "code-reviewer" }] },
    };

    it("story1 AC-2: `atEnd` names a command and gates.json is missing: a mistake", async () => {
      const text = await said(withStory(GOOD, { workflows: NO_RUN, noGates: true }));
      expect(text).toContain("gates.json: the file is missing; the \"run\" names and the names in atEnd of story.json are checked against its \"commands\"");
    });

    it("story1 AC-2: `atEnd` names a command and gates.json is not JSON: a mistake", async () => {
      const dir = withStory(GOOD, { workflows: NO_RUN });
      putFile(dir, ".claude/gates.json", "{ nope");
      const text = await said(dir);
      expect(text).toContain("gates.json: it cannot be read");
    });

    it("story1 AC-2: an empty `atEnd` needs no gates.json", async () => {
      const r = await board(withStory(mine({ atEnd: [] }), { workflows: NO_RUN, noGates: true }));
      expect(r.code, r.text).toBe(0);
    });
  });

  it("story1 AC-2: a name in `atEnd` whose command is empty", async () => {
    const text = await said(withStory(mine({ atEnd: ["lint"] }), { commands: { test: "t", lint: "  " } }));
    expect(text).toContain('story.json: atEnd: "lint" is empty in gates.json; write the command there, or remove the name');
  });

  it.each(["task-verify", "norms", "plan-check"])("story1 AC-2: the built-in name `%s` in `atEnd`", async (name) => {
    const text = await said(withStory(mine({ atEnd: [name] })));
    expect(text).toContain(`story.json: atEnd: "${name}" is a built-in name, not a command of gates.json; remove it`);
  });

  it.each(["after", "atEnd"])("story1 AC-2: a name twice in `%s`", async (key) => {
    const value = key === "after" ? ["plan", "plan"] : ["test", "test"];
    const text = await said(withStory(mine({ [key]: value })));
    expect(text).toContain(`story.json: ${key}: "${value[0]}" is there twice; keep one`);
  });

  it("story1 AC-2: with no `end` workflow the other rules still run, and each mistake is one line", async () => {
    const r = await board(withStory(mine({ end: "ghost", atEnd: ["ghost"] })));
    expect(r.code).toBe(1);
    expect(r.lines.filter((l) => l.startsWith("story.json:"))).toHaveLength(2);
  });

  it("story1 AC-2: the rules only read: the folder is as it was", async () => {
    const dir = withStory(mine({ fixes: -1 }));
    const before = snapshot(dir);
    await board(dir);
    expect(snapshot(dir)).toEqual(before);
  });
});

describe("story1 AC-3: the line of the story", () => {
  it("story1 AC-3: one line for the story: after, what a task leaves out, end, fix, fixes", async () => {
    const r = await board(withStory(GOOD));
    expect(r.code, r.text).toBe(0);
    expect(r.lines.filter((l) => l.startsWith("story:"))).toEqual(["story: after plan; a task leaves out test; end story-end; fix task; fixes 1"]);
  });

  it("story1 AC-3: several names are joined, and an empty atEnd says nothing is left out", async () => {
    const dir = withStory(mine({ after: ["plan", "task"], atEnd: ["test", "lint"], fixes: 0 }), { commands: { test: "t", lint: "l" } });
    expect((await board(dir)).lines).toContain("story: after plan, task; a task leaves out test, lint; end story-end; fix task; fixes 0");
    const none = withStory(mine({ atEnd: [] }));
    expect((await board(none)).lines).toContain("story: after plan; a task leaves out nothing; end story-end; fix task; fixes 1");
  });

  it("story1 AC-3: with no story key there is no story line", async () => {
    const r = await board(project());
    expect(r.lines.some((l) => l.startsWith("story"))).toBe(false);
  });

  it("story1 AC-3: the diagram does not draw the story", async () => {
    const dir = withStory(GOOD);
    const plain = (await board(project({ workflows: WORKFLOWS }), true)).text;
    expect((await board(dir, true)).text).toBe(plain);
  });
});

describe("story1 AC-4: the line for a command that was filled later", () => {
  const LATE = 'switchboard: the command "test" in gates.json is filled, and the default story file leaves it to the end; it is not in atEnd of story.json, so each task of a story runs it — to leave it to the end, add "test" to atEnd of story.json and to a step of the workflow "story-end"';

  it("story1 AC-4: `test` is filled and not in `atEnd`: one line, no mistake", async () => {
    const r = await board(withStory(mine({ atEnd: [] })));
    expect(r.code, r.text).toBe(0);
    expect(r.lines.filter((l) => l.includes("each task of a story runs it"))).toEqual([LATE]);
  });

  it("story1 AC-4: the line is there also when a workflow runs `test`, and it stays until `test` is in `atEnd`", async () => {
    const dir = withStory(mine({ atEnd: [] }));
    expect((await board(dir)).lines).toContain(LATE);
    put(dir, "story.json", JSON.stringify(GOOD));
    expect((await board(dir)).lines.some((l) => l.includes("each task of a story runs it"))).toBe(false);
  });

  it("story1 AC-4: no line when the command is empty, or when the board has no story file", async () => {
    expect((await board(withStory(mine({ atEnd: [] }), { commands: { test: " ", lint: "l" } }))).lines.some((l) => l.includes("each task"))).toBe(false);
    expect((await board(project())).lines.some((l) => l.includes("each task"))).toBe(false);
  });
});

describe("story1 AC-2: the default switchboard", () => {
  const made: string[] = [];
  afterAll(() => {
    for (const d of made.splice(0)) rmSync(d, { recursive: true, force: true });
  });

  /** A project that holds the files of `defaultFiles` for these commands, and a gates.json with them. */
  function installed(commands: Record<string, unknown>): string {
    const dir = mkdtempSync(join(tmpdir(), "story-default-"));
    made.push(dir);
    for (const f of defaultFiles(commands)) {
      mkdirSync(dirname(join(dir, f.path)), { recursive: true });
      writeFileSync(join(dir, f.path), f.content);
    }
    mkdirSync(join(dir, ".claude"), { recursive: true });
    writeFileSync(join(dir, ".claude/gates.json"), JSON.stringify({ commands }));
    return dir;
  }

  it("story1 AC-2: the default switchboard has no mistake and no warning", async () => {
    const dir = installed({ test: "t", lint: "l {file}", generate: ["g"], related: "r {files}" });
    const loaded = loadBoard(dir);
    expect(loaded.mistakes).toEqual([]);
    expect(loaded.board?.story).toEqual({ ...GOOD, limitUsd: 40 });
    const r = await board(dir);
    expect(r.code, r.text).toBe(0);
    expect(r.text).not.toContain("warning");
    expect(r.lines).toContain("story: after plan; a task leaves out test; end story-end; fix task; fixes 1");
    expect(existsSync(join(dir, ".agents/switchboard/story.json"))).toBe(true);
  });

  it("story1 AC-2: the default with no test command has no mistake and no warning either", async () => {
    const dir = installed({ lint: "l" });
    const r = await board(dir);
    expect(r.code, r.text).toBe(0);
    expect(r.text).not.toContain("warning");
    expect(readFileSync(join(dir, ".agents/switchboard/story.json"), "utf-8")).toContain('"atEnd": []');
  });
});
