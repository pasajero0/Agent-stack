import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { cleanupProjects, write } from "../hooks/fixture.js";
import { resumeRun, startRun } from "../../src/run/flows/runner/index.js";
import { fixComment } from "../../src/run/blocks/gate/common.js";
import { fixId, fixNumber, isFixId, isReservedId, TASK_ID } from "../../src/run/core/rules/task-ids.js";
import { normaliseHeader } from "../../src/run/adapters/git/git.js";
import { writeRun } from "../../src/run/core/run-file/store.js";
import type { RunFile } from "../../src/run/core/types/types.js";
import { DESC, impl, makeFakeExecutable, quickRepo, text } from "./engine-fixture.js";

beforeAll(makeFakeExecutable);
afterEach(() => cleanupProjects());

describe("ADR 0015 D2: driver task ids", () => {
  it("ADR 0015 D2: new ids are task-1 and fix-N", () => {
    expect(TASK_ID).toBe("task-1");
    expect(fixId(2)).toBe("fix-2");
  });

  it("ADR 0015 D2: a fix is fix-N or the old F<N>, nothing else", () => {
    for (const id of ["fix-1", "fix-12", "F1", "F12"]) expect(isFixId(id), id).toBe(true);
    for (const id of ["task-1", "Q1", "T1", "F", "fix-", "fix1", "F-1", "xfix-1", "fix-1a"]) expect(isFixId(id), id).toBe(false);
    expect(fixNumber("fix-12")).toBe(12);
    expect(fixNumber("F3")).toBe(3);
  });

  it("ADR 0015 D2: task-1, fix-N, Q1 and F<N> are reserved; plan ids stay free", () => {
    for (const id of ["task-1", "Q1", "fix-1", "F1"]) expect(isReservedId(id), id).toBe(true);
    for (const id of ["T1", "T2", "task-2", "subtask-1"]) expect(isReservedId(id), id).toBe(false);
  });

  it("ADR 0015 D2: the comment of a fix is found by its number, in both forms", () => {
    const run = {
      gates: [
        { gate: "gate:accept", decision: "reject", comment: "first" },
        { gate: "gate:measure", decision: "fix", comment: "second" },
      ],
    } as unknown as RunFile; // fixComment reads only the gate records
    expect(fixComment(run, "fix-2")).toBe("second");
    expect(fixComment(run, "F1")).toBe("first");
  });

  it("ADR 0015 D2: a commit subject that repeats the stage and a dashed id is cleaned", () => {
    expect(normaliseHeader("fix", "A3", "A3 task-1: mend it")).toBe("fix(a3): mend it");
    expect(normaliseHeader("fix", "A3", "A3 fix-2: mend it")).toBe("fix(a3): mend it");
    expect(normaliseHeader("fix", "A3", "A3 T2: mend it")).toBe("fix(a3): mend it");
  });

  it("ADR 0015 D2: an old run waiting at base-check keeps its task id Q1", async () => {
    const r = quickRepo({ test: "test -f .git/ok" });
    r.script([impl({ writes: { "README.md": "# demo\nfixed\n" } })]);
    expect(await startRun({ ...r.opts(), mode: "task", description: DESC })).toBe(1);
    const old = r.run();
    expect(old.next).toBe("base-check");
    expect(old.tasks[0]?.id).toBe("task-1");
    old.tasks[0]!.id = "Q1";
    writeRun(r.dir, old);
    write(r.dir, ".git/ok", "");
    expect(await resumeRun({ ...r.opts({ gate: ["a"] }) }), text(r)).toBe(0);
    expect(r.run().tasks.map((t) => t.id)).toEqual(["Q1"]);
    expect(text(r)).toContain("implement:Q1");
  });
});
