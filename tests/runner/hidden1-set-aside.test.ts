/** hidden1 AC-10, AC-15, AC-17, AC-18: `agent-stack story --set-aside` and `--new-hidden`, who may call them, and that a role cannot write the marks. */
import { existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { ownTerminal, popupProblem } from "../../src/guards/human.js";
import { projectKey, storeDir } from "../../src/checks/hidden-paths.js";
import { readStore, specHash } from "../../src/checks/hidden-store.js";
import { storyCommand, type StoryOptions } from "../../src/commands/story.js";
import { commitFile } from "./gate-fixtures.js";
import { git, quiet } from "./cycle-fixtures.js";
import { cleanProjects, type Json } from "./fixtures.js";
import { cleanFakes, cycle, doneWith, fake, reviewWith, roleRepo, trackClaude } from "./role-fixtures.js";
import { hiddenLinesOf } from "../../src/runner/story-report-hidden.js";
import { isRecord } from "../../src/utils/is-record.js";
import { AC_1_TEXT, WRITER, cleanHiddenHomes, hiddenStory, review, tell, writesValue, type HiddenStory } from "./hidden-story-fixtures.js";
import { PLAN_ID, SPEC_PATH } from "./story-fixtures.js";

afterEach(() => {
  cleanProjects();
  cleanFakes();
  cleanHiddenHomes();
});

const MARKS = `.agents/accepted/hidden-${PLAN_ID}.json`;
const marksOf = (h: HiddenStory): string => join(h.dir, MARKS);
const storeOf = (h: HiddenStory): string => storeDir(h.home, projectKey(h.dir), PLAN_ID);

/** A check file that does not start: it exits 2 in the base copy and on the result. */
const WRITER_EXIT_2: Json = { ...WRITER, writes: { "tests/hidden/s1-AC-1.sh": "exit 2\n" } };

interface Said {
  code: number;
  text: string;
  report: string;
  journals: string;
  log: ReturnType<ReturnType<typeof fake>["log"]>;
}

/** One call of the story command with options, the env of the caller, and the fake `claude`. */
async function call(h: HiddenStory, responses: unknown[], options: StoryOptions = {}, human: Record<string, string | undefined> = {}): Promise<Said> {
  const f = fake(responses);
  const lines: string[] = [];
  const code = await storyCommand(PLAN_ID, options, { projectDir: h.dir, out: (l) => lines.push(l), env: f.env, machine: quiet(), home: h.home, human, now: () => new Date(2026, 11, 17, 12, 0, 0) });
  const runs = join(h.dir, ".claude/tmp/workflow-runs");
  const read = (p: string): string => (existsSync(p) ? readFileSync(p, "utf8") : "");
  const folders = existsSync(runs) ? readdirSync(runs).filter((n) => n.startsWith("r-")) : [];
  return { code, text: lines.join("\n"), report: read(join(runs, `story-${PLAN_ID}.report.md`)), journals: folders.map((id) => read(join(runs, id, "journal.jsonl"))).join("\n"), log: f.log() };
}

/** A story whose only hidden check exits 2 in both copies: it stops `blocked`. */
async function blockedStory(): Promise<{ h: HiddenStory; first: Said }> {
  const h = await hiddenStory();
  const first = await call(h, [writesValue(2), review(), WRITER_EXIT_2]);
  return { h, first };
}

describe("hidden1 AC-10: --set-aside", () => {
  it("hidden1 AC-10: a check that did not start stops the story blocked, with the next line that names --set-aside", async () => {
    const { first } = await blockedStory();
    expect(first.code).toBe(3);
    expect(first.text).toContain("hidden did not start AC-1: exit 2");
    expect(first.text).toContain(`agent-stack story ${PLAN_ID} --set-aside AC-1 --reason "<why>"`);
    expect(first.journals).toContain('"blocked"');
  });

  it("hidden1 AC-10: --set-aside writes the entry with the spec sha256 of the store, goes on, and a new end run ends done with the set-aside line", async () => {
    const { h } = await blockedStory();
    const sha = readFileSync(join(storeOf(h), "spec.sha256"), "utf8").trim();
    const second = await call(h, [review()], { setAside: "AC-1", reason: "x" });
    const marks = JSON.parse(readFileSync(marksOf(h), "utf8")) as { id: string; reason: string; time: string; spec: string }[];
    expect(marks).toHaveLength(1);
    expect(marks[0]).toMatchObject({ id: "AC-1", reason: "x", spec: sha });
    expect(second.code).toBe(0);
    expect(second.journals).toContain("hidden set aside AC-1: x");
    expect(second.report).toContain("hidden set aside AC-1: x");
  });

  it.each([
    ["an empty reason", { setAside: "AC-1", reason: "  " }],
    ["no reason", { setAside: "AC-1" }],
    ["an id with no check file", { setAside: "AC-9", reason: "x" }],
  ])("hidden1 AC-10: %s exits 1 and writes no mark file", async (_name, options) => {
    const { h } = await blockedStory();
    const second = await call(h, [], options);
    expect(second.code).toBe(1);
    expect(second.text).toContain("nothing is written");
    expect(existsSync(marksOf(h))).toBe(false);
  });

  it("hidden1 AC-10: a store that is missing exits 1 and writes no mark file", async () => {
    const h = await hiddenStory();
    const r = await call(h, [], { setAside: "AC-1", reason: "x" });
    expect(r.code).toBe(1);
    expect(existsSync(marksOf(h))).toBe(false);
  });
});

/** The spec at HEAD changes: a new commit with another text. */
function changeSpec(h: HiddenStory): void {
  commitFile(h.dir, SPEC_PATH, `# Spec\n\n- **AC-1:** ${AC_1_TEXT}, and a line more.\n`);
}

describe("hidden1 AC-15: --new-hidden", () => {
  it("hidden1 AC-15: with a changed spec at HEAD, --new-hidden removes the store and the next end run calls acceptance-writer once", async () => {
    const h = await hiddenStory();
    const first = await call(h, [writesValue(2), review(), WRITER, review()]);
    expect(first.code).toBe(0);
    expect(existsSync(storeOf(h))).toBe(true);
    changeSpec(h);
    // The role copies the spec file it can read in its copy to a file outside the project.
    const seen = join(h.home, "seen-spec.txt");
    const reads: Json = { ...WRITER, exec: `cp ${SPEC_PATH} ${seen}` };
    const second = await call(h, [reads, review()], { newHidden: true });
    expect(second.code).toBe(0);
    expect(second.log.filter((l) => l.prompt.includes("acceptance-writer"))).toHaveLength(1);
    expect(existsSync(join(storeOf(h), "complete"))).toBe(true);
    const head = `${git(h.dir, "show", `HEAD:${SPEC_PATH}`)}\n`; // the helper trims the end
    expect(readFileSync(join(storeOf(h), "spec.sha256"), "utf8").trim()).toBe(specHash(head));
    expect(readFileSync(seen, "utf8")).toBe(head);
    expect(head).toContain("a line more");
  });

  it("hidden1 AC-15: a bad store is removed by --new-hidden and the end run writes a new one", async () => {
    const h = await hiddenStory();
    await call(h, [writesValue(2), review(), WRITER, review()]);
    writeFileSync(join(storeOf(h), "base.json"), "not json");
    changeSpec(h);
    const second = await call(h, [WRITER, review()], { newHidden: true });
    expect(second.code).toBe(0);
    expect(second.log.filter((l) => l.prompt.includes("acceptance-writer"))).toHaveLength(1);
    expect(readStore(storeOf(h)).kind).toBe("ok");
  });

  it("hidden1 AC-15: --set-aside and --new-hidden together exit 1 and write no mark file", async () => {
    const { h } = await blockedStory();
    const second = await call(h, [], { setAside: "AC-1", reason: "x", newHidden: true });
    expect(second.code).toBe(1);
    expect(second.text).toContain("cannot be used together");
    expect(existsSync(marksOf(h))).toBe(false);
    expect(existsSync(join(storeOf(h), "complete"))).toBe(true);
  });

  it.each([["--reason", { reason: "x" }], ["--popup", { popup: true }]])("hidden1 AC-10: %s without --set-aside exits 1 and starts no run", async (_name, options) => {
    const h = await hiddenStory();
    const r = await call(h, [WRITER], options);
    expect(r.code).toBe(1);
    expect(r.text).toContain("for --set-aside only");
    expect(r.log).toHaveLength(0);
    expect(r.journals).not.toContain("story-end");
  });

  it("hidden1 AC-15: the same spec exits 1, keeps the store and makes no call", async () => {
    const h = await hiddenStory();
    await call(h, [writesValue(2), review(), WRITER, review()]);
    const before = readFileSync(join(storeOf(h), "spec.sha256"), "utf8");
    const second = await call(h, [WRITER], { newHidden: true });
    expect(second.code).toBe(1);
    expect(second.log).toHaveLength(0);
    expect(readFileSync(join(storeOf(h), "spec.sha256"), "utf8")).toBe(before);
  });

  it("hidden1 AC-15: no store exits 1 with a line that says there is nothing to replace, and makes no call", async () => {
    const h = await hiddenStory();
    const r = await call(h, [WRITER], { newHidden: true });
    expect(r.code).toBe(1);
    expect(r.text).toContain("nothing to replace");
    expect(r.log).toHaveLength(0);
    expect(existsSync(storeOf(h))).toBe(false);
  });
});

describe("hidden1 AC-17: who may set a check aside", () => {
  const command = `agent-stack story ${PLAN_ID} --set-aside AC-1 --reason "<text>"`;
  it.each([
    ["AGENT_STACK_RUN set", { AGENT_STACK_RUN: "r-1" }, false],
    ["AGENT_STACK_OWNER set", { AGENT_STACK_OWNER: "o" }, false],
    ["CLAUDECODE set and no --popup", { CLAUDECODE: "1" }, false],
    ["--popup and no CLAUDECODE", {}, true],
    ["--popup and AGENT_STACK_RUN set", { CLAUDECODE: "1", AGENT_STACK_RUN: "r-1" }, true],
  ])("hidden1 AC-17: %s exits 1 with the line of the check and writes no mark file", async (_name, human, popup) => {
    const { h } = await blockedStory();
    const line = popup ? popupProblem(command, human) : ownTerminal(command, human);
    const r = await call(h, [], { setAside: "AC-1", reason: "x", ...(popup ? { popup: true } : {}) }, human);
    expect(r.code).toBe(1);
    expect(r.text).toBe(line);
    expect(existsSync(marksOf(h))).toBe(false);
  });
});

describe("hidden1 AC-18: a role cannot write the marks", () => {
  it("hidden1 AC-18: a fix-like run whose role writes the mark file stops blocked and names the file", async () => {
    const dir = roleRepo();
    trackClaude(dir);
    const writer = { ...doneWith(), writes: { "work.txt": "good\n", [MARKS]: "[]\n" } };
    const { answer } = await cycle(dir, [writer, reviewWith()]);
    expect(answer.kind).toBe("stop");
    if (answer.kind !== "stop") throw new Error("the run did not stop");
    expect(answer.reason).toContain(MARKS);
    expect(answer.name).toBe("blocked");
  });
});

/** The commands of the step lines of a journal, as records. */
function commandsOf(journal: string): Record<string, unknown>[] {
  return journal
    .split(/\r?\n/)
    .filter((l) => l.trim() !== "")
    .flatMap((l) => {
      const v: unknown = JSON.parse(l);
      const list = isRecord(v) ? v["commands"] : undefined;
      return Array.isArray(list) ? list.filter(isRecord) : [];
    });
}

describe("hidden1 AC-6: the trap story, visible tests", () => {
  it("hidden1 AC-6: the visible command test of the end run had exit 0 in the journal while the hidden check was red", async () => {
    const h = await hiddenStory();
    const r = await tell(h, [writesValue(1), review(), WRITER, writesValue(1), review(), review()]);
    expect(r.code).toBe(3);
    const commands = commandsOf(r.journal);
    expect(commands.some((c) => c["name"] === "hidden" && c["exit"] !== 0)).toBe(true);
    const visible = commands.filter((c) => c["name"] === "test");
    expect(visible.length).toBeGreaterThan(0);
    expect(visible.map((c) => c["exit"])).toEqual(visible.map(() => 0));
  });
});

describe("hidden1 AC-5: the order of the hidden lines", () => {
  it("hidden1 AC-5: the count line comes first, then the lines of reason, then the other warnings", () => {
    const count = "hidden: 0 of 1 passed; 1 red; 1 set aside; 0 did not start; 0 not checked; 0 green before";
    const step = {
      commands: [{ name: "hidden", cmd: "x", exit: 1 }],
      reason: "hidden red AC-1: text",
      warnings: ["hidden set aside AC-2: x", count],
    };
    expect(hiddenLinesOf([step])).toEqual([count, "hidden red AC-1: text", "hidden set aside AC-2: x"]);
  });
});
