/** Brief 11, point 5: a run keeps a copy of the switchboard it ran with, and the answer line has the hash of it. */
import { createHash } from "node:crypto";
import { existsSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { startCommand } from "../../src/commands/start.js";
import { git, play, put, quiet, repo, workflows, writes } from "../runner/cycle-fixtures.js";
import { cleanProjects } from "../runner/fixtures.js";
import { cleanFakes, doneWith, fake, reviewWith, roleRepo } from "../runner/role-fixtures.js";

afterEach(() => {
  cleanProjects();
  cleanFakes();
});

const BOARD = ".agents/switchboard";
const RUN = ".claude/tmp/workflow-runs/t1";
const FOLDER = `${RUN}/switchboard`;

describe("the copy of the switchboard in the run folder", () => {
  it("5: the copy has the index, the two files it names, and the commands of gates.json as commands.json", async () => {
    const dir = repo();
    const { answer } = await play(dir, { implementer: [writes(dir)] });
    expect(answer.kind).toBe("done");
    expect(readdirSync(join(dir, FOLDER)).sort()).toEqual(["roles.json", "switchboard.json", "workflows.json"]);
    for (const f of ["switchboard.json", "workflows.json", "roles.json"]) {
      expect(readFileSync(join(dir, FOLDER, f), "utf8")).toBe(readFileSync(join(dir, BOARD, f), "utf8"));
    }
    const commands = JSON.parse(readFileSync(join(dir, RUN, "commands.json"), "utf8")) as Record<string, string[]>;
    expect(commands["test"]).toEqual(["sh good.sh"]);
    expect(commands["generate"]).toEqual(["sh mark.sh gen-1", "sh mark.sh gen-2"]);
  });

  it("5: the copy is there before the first step", async () => {
    const dir = repo();
    let seen: boolean | null = null;
    await play(dir, {
      implementer: [
        (call) => {
          seen = existsSync(join(dir, FOLDER, "roles.json"));
          return writes(dir)(call);
        },
      ],
    });
    expect(seen).toBe(true);
  });

  it("5: a file the index names by another name is copied under that name", async () => {
    const dir = repo();
    // The fixture names ./workflows.json; the copy keeps the name the index uses.
    const { answer } = await play(dir, { implementer: [writes(dir)] });
    expect(answer.kind).toBe("done");
    expect(JSON.parse(readFileSync(join(dir, FOLDER, "switchboard.json"), "utf8"))).toEqual({ workflows: "./workflows.json", roles: "./roles.json" });
  });

  it("5: the answer has the sha256 of the files, the same for the same settings, and another when a file changes", async () => {
    const hashes: string[] = [];
    for (const change of [false, false, true]) {
      const dir = repo();
      if (change) put(dir, `${BOARD}/roles.json`, readFileSync(join(dir, BOARD, "roles.json"), "utf8").replace("medium", "high"));
      const { answer } = await play(dir, { implementer: [writes(dir)] });
      if (answer.kind === "refused") throw new Error(answer.reasons.join(";"));
      expect(answer.switchboard).toMatch(/^[0-9a-f]{64}$/);
      hashes.push(answer.switchboard ?? "");
    }
    expect(hashes[0]).toBe(hashes[1]);
    expect(hashes[2]).not.toBe(hashes[0]);
  });

  it("story1 AC-1: the copy and the hash hold the story file when the index names one", async () => {
    const story = JSON.stringify({ after: ["plan"], atEnd: [], end: "story-end", fix: "task", fixes: 0 });
    const flows = { ...workflows(), plan: { steps: [{ step: "write", role: "implementer" }, { step: "commit" }] }, "story-end": { steps: [{ step: "review", role: "code-reviewer" }] } };
    const hashes: string[] = [];
    for (const text of [story, story, story.replace('"fixes":0', '"fixes":2')]) {
      const dir = repo({ workflows: flows });
      put(dir, `${BOARD}/switchboard.json`, JSON.stringify({ workflows: "./workflows.json", roles: "./roles.json", story: "./story.json" }));
      put(dir, `${BOARD}/story.json`, text);
      const { answer } = await play(dir, { implementer: [writes(dir)] });
      if (answer.kind === "refused") throw new Error(answer.reasons.join(";"));
      expect(readdirSync(join(dir, FOLDER)).sort()).toEqual(["roles.json", "story.json", "switchboard.json", "workflows.json"]);
      expect(readFileSync(join(dir, FOLDER, "story.json"), "utf8")).toBe(text);
      const sha = createHash("sha256");
      for (const f of ["switchboard/switchboard.json", "switchboard/workflows.json", "switchboard/roles.json", "switchboard/story.json", "commands.json"]) {
        sha.update(`${f}\0`).update(readFileSync(join(dir, RUN, f))).update("\0");
      }
      expect(answer.switchboard).toBe(sha.digest("hex"));
      hashes.push(answer.switchboard ?? "");
    }
    expect(hashes[0]).toBe(hashes[1]);
    expect(hashes[2]).not.toBe(hashes[0]);
  });

  it("5: the hash changes when only the commands of gates.json change", async () => {
    const a = repo();
    const b = repo();
    put(b, ".claude/gates.json", readFileSync(join(b, ".claude/gates.json"), "utf8").replace("sh good.sh", "sh good.sh "));
    const first = await play(a, { implementer: [writes(a)] });
    const second = await play(b, { implementer: [writes(b)] });
    if (first.answer.kind === "refused" || second.answer.kind === "refused") throw new Error("refused");
    expect(first.answer.switchboard).not.toBe(second.answer.switchboard);
  });

  it("5: the hash is of the files in a fixed order: it is the sha256 of name and content of each file", async () => {
    const dir = repo();
    const { answer } = await play(dir, { implementer: [writes(dir)] });
    if (answer.kind === "refused") throw new Error("refused");
    const sha = createHash("sha256");
    for (const f of ["switchboard/switchboard.json", "switchboard/workflows.json", "switchboard/roles.json", "commands.json"]) {
      sha.update(`${f}\0`).update(readFileSync(join(dir, RUN, f))).update("\0");
    }
    expect(answer.switchboard).toBe(sha.digest("hex"));
  });

  it("6: an index that names ./commands.json as the workflows file loses no file", async () => {
    const dir = repo();
    put(dir, `${BOARD}/switchboard.json`, JSON.stringify({ workflows: "./commands.json", roles: "./roles.json" }));
    put(dir, `${BOARD}/commands.json`, readFileSync(join(dir, BOARD, "workflows.json"), "utf8"));
    rmSync(join(dir, BOARD, "workflows.json"));
    const { answer } = await play(dir, { implementer: [writes(dir)] });
    expect(answer.kind).toBe("done");
    expect(readFileSync(join(dir, FOLDER, "commands.json"), "utf8")).toBe(readFileSync(join(dir, BOARD, "commands.json"), "utf8"));
    expect((JSON.parse(readFileSync(join(dir, RUN, "commands.json"), "utf8")) as Record<string, unknown>)["test"]).toEqual(["sh good.sh"]);
  });

  it("5: a copy that cannot be written is a warning, and the run goes on", async () => {
    const dir = repo();
    // A file where the folder of the copy must be.
    put(dir, FOLDER, "in the way\n");
    const { answer, calls } = await play(dir, { implementer: [writes(dir)] });
    expect(calls.length).toBeGreaterThan(0);
    expect(answer.kind).toBe("done");
    if (answer.kind === "refused") throw new Error("refused");
    expect(answer.warnings.some((w) => w.startsWith("the copy of the switchboard could not be written"))).toBe(true);
    expect(answer.switchboard).toMatch(/^[0-9a-f]{64}$/);
  });

  it("5: a refused start writes no copy", async () => {
    const dir = repo();
    git(dir, "checkout", "-q", "main");
    const { answer } = await play(dir, { implementer: [writes(dir)] });
    expect(answer.kind).toBe("refused");
    expect(existsSync(join(dir, ".claude/tmp/workflow-runs/t1"))).toBe(false);
  });

  it("5: the command keeps the copy in the folder of the run, and the answer line of the journal has the hash; no new text in the journal", async () => {
    const dir = roleRepo();
    const f = fake([doneWith(), reviewWith()]);
    const lines: string[] = [];
    await startCommand("task", "Write the work file", { verify: "grep -q good work.txt" }, { projectDir: dir, out: (l) => lines.push(l), env: f.env, machine: quiet() });
    const journal = /journal: (\S+)/.exec(lines.join("\n"))?.[1] ?? "";
    const folder = join(dir, journal, "..");
    expect(existsSync(join(folder, "switchboard", "workflows.json"))).toBe(true);
    const all = readFileSync(join(dir, journal), "utf8").trim().split("\n").map((l) => JSON.parse(l) as Record<string, unknown>);
    expect(all.at(-1)?.["switchboard"]).toMatch(/^[0-9a-f]{64}$/);
    expect(all.slice(0, -1).every((l) => !("switchboard" in l))).toBe(true);
  });
});
