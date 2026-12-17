/** The gates file of the switchboard: the key of the index, the schema, the rules, the diagram and the copy (brief 17, part A). */
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { board, cleanProjects, project, snapshot, type Json } from "./fixtures.js";
import { GATED_WORKFLOWS, gatedRepo, ID, runLine, writeGates } from "./gate-fixtures.js";
import { put, repo } from "./cycle-fixtures.js";

afterEach(cleanProjects);

/** A project whose index names `gates.json` and whose gates file has the given content. */
function withGates(gates: Json | string, over: { index?: Json; workflows?: Json } = {}): string {
  const dir = project({ workflows: over.workflows ?? GATED_WORKFLOWS });
  writeGates(dir, gates);
  if (over.index !== undefined) put(dir, ".agents/switchboard/switchboard.json", JSON.stringify(over.index));
  return dir;
}

describe("gates file: the index key (A1)", () => {
  it("A1: a good gates file is accepted, and the line of the workflow shows the gate", async () => {
    const r = await board(withGates({ plan: { after: ["spec"] } }));
    expect(r.code, r.text).toBe(0);
    expect(r.lines).toContain("plan (after: spec): code → checks → commit");
  });

  it("A1: the diagram shows the gate in the title of the workflow", async () => {
    const r = await board(withGates({ plan: { after: ["spec", "design"] } }), true);
    expect(r.code, r.text).toBe(0);
    expect(r.text).toContain("plan (after: spec, design)");
    expect(r.text).not.toContain("spec (after");
  });

  it("A1: without the key there are no gates, and the lines are as before", async () => {
    const dir = project({ workflows: GATED_WORKFLOWS });
    const r = await board(dir);
    expect(r.code, r.text).toBe(0);
    expect(r.text).not.toContain("after:");
  });

  it("A1: a gates key that names a missing file is a mistake", async () => {
    const dir = project({ workflows: GATED_WORKFLOWS, index: { workflows: "./workflows.json", roles: "./roles.json", gates: "./nope.json" } });
    const r = await board(dir);
    expect(r.code).toBe(1);
    expect(r.text).toContain('gates: "./nope.json" does not exist');
  });

  it("A1: a gates file the index does not name is a lone file", async () => {
    const dir = project({ workflows: GATED_WORKFLOWS });
    put(dir, ".agents/switchboard/gates.json", "{}");
    const r = await board(dir);
    expect(r.code).toBe(1);
    expect(r.text).toContain('"gates.json" lies in the folder and the index does not name it');
  });

  it("A1: the gates key may not name the roles file", async () => {
    const dir = withGates({}, { index: { workflows: "./workflows.json", roles: "./roles.json", gates: "./roles.json" } });
    const r = await board(dir);
    expect(r.code).toBe(1);
    expect(r.text).toContain("name the same file");
  });

  it("A1: a gates key with a path that leaves the folder is a mistake", async () => {
    const dir = withGates({}, { index: { workflows: "./workflows.json", roles: "./roles.json", gates: "../gates.json" } });
    const r = await board(dir);
    expect(r.code).toBe(1);
    expect(r.text).toContain('gates: "../gates.json" is not allowed');
  });

  it("A1: an index with an unknown key still names it", async () => {
    const dir = withGates({}, { index: { workflows: "./workflows.json", roles: "./roles.json", gate: "./gates.json" } });
    const r = await board(dir);
    expect(r.code).toBe(1);
    expect(r.text).toContain('unknown key "gate"');
  });

  it("A1: the command only reads: the folder is as it was", async () => {
    const dir = withGates({ plan: { after: ["spec"] } });
    const before = snapshot(dir);
    await board(dir);
    expect(snapshot(dir)).toEqual(before);
  });
});

describe("gates file: the shape (A2)", () => {
  it.each([
    ["an empty `after`", { plan: { after: [] } }, "must hold at least 1 item(s)"],
    ["no `after`", { plan: {} }, 'missing key "after"'],
    ["another key", { plan: { after: ["spec"], when: "x" } }, 'unknown key "when"'],
    ["`after` that is not a list", { plan: { after: "spec" } }, "must be a list"],
    ["an empty name in `after`", { plan: { after: [""] } }, "must not be empty"],
    ["a gate that is not an object", { plan: ["spec"] }, "must be an object"],
  ])("A2: %s is a mistake of gates.json", async (_what, gates, line) => {
    const r = await board(withGates(gates));
    expect(r.code).toBe(1);
    expect(r.text).toContain(`gates.json: plan`);
    expect(r.text).toContain(line);
  });

  it("A2: a gates file that is not JSON is a mistake that says so", async () => {
    const r = await board(withGates("{ nope"));
    expect(r.code).toBe(1);
    expect(r.text).toContain("gates.json: not valid JSON");
  });
});

describe("gates file: the rules (A3)", () => {
  it("A3: a key that is not a workflow refuses every start, and says what to fix", async () => {
    const dir = gatedRepo({ nothing: { after: ["spec"] } });
    const r = await board(dir);
    expect(r.code).toBe(1);
    expect(r.text).toContain('gates.json: nothing: is not a workflow');
    expect(r.text).toContain("spec");
    const started = await runLine(dir, "spec", ID);
    expect(started.answer.kind).toBe("refused");
    expect(started.calls).toHaveLength(0);
  });

  it("A3: a name in `after` that is not a workflow is a mistake", async () => {
    const r = await board(withGates({ plan: { after: ["spec", "ghost"] } }));
    expect(r.code).toBe(1);
    expect(r.text).toContain('gates.json: plan.after: "ghost" is not a workflow');
  });

  it("A3: a workflow in its own `after` is a mistake", async () => {
    const r = await board(withGates({ plan: { after: ["plan"] } }));
    expect(r.code).toBe(1);
    expect(r.text).toContain("gates.json: plan.after: names the workflow itself");
  });

  it("A3: a cycle through two gates is one mistake", async () => {
    const r = await board(withGates({ plan: { after: ["spec"] }, spec: { after: ["plan"] } }));
    expect(r.code).toBe(1);
    expect(r.lines.filter((l) => l.includes("cycle"))).toHaveLength(1);
    expect(r.text).toMatch(/cycle: (plan → spec → plan|spec → plan → spec)/);
  });

  it("A3: a cycle through three gates is a mistake", async () => {
    const r = await board(withGates({ plan: { after: ["spec"] }, spec: { after: ["design"] }, design: { after: ["plan"] } }));
    expect(r.code).toBe(1);
    expect(r.text).toContain("cycle");
  });

  it("A3: a chain with no cycle passes", async () => {
    const r = await board(withGates({ plan: { after: ["spec"] }, build: { after: ["plan", "design"] } }));
    expect(r.code, r.text).toBe(0);
  });

  it("A3: two gates that wait for the same workflow are not a cycle", async () => {
    const r = await board(withGates({ plan: { after: ["spec"] }, design: { after: ["spec"] } }));
    expect(r.code, r.text).toBe(0);
  });

});

describe("gates file: the copy of a run (A1)", () => {
  it("A1: the copy of the switchboard of a run holds the gates file, and the hash covers it", async () => {
    const dir = gatedRepo({ plan: { after: ["spec"] } });
    const first = await runLine(dir, "spec", ID);
    expect(first.answer.kind).toBe("done");
    const copied = join(dir, ".claude/tmp/workflow-runs", ID, "switchboard", "gates.json");
    expect(existsSync(copied)).toBe(true);
    expect(readFileSync(copied, "utf8")).toBe(readFileSync(join(dir, ".agents/switchboard/gates.json"), "utf8"));
    const hashA = first.answer.kind === "done" ? first.answer.switchboard : null;
    const other = gatedRepo({ plan: { after: ["design"] } });
    const second = await runLine(other, "spec", ID);
    const hashB = second.answer.kind === "done" ? second.answer.switchboard : null;
    expect(hashA).not.toBeNull();
    expect(hashA).not.toBe(hashB);
  });

  it("A1: without a gates key the copy has no gates file", async () => {
    const dir = repo({ workflows: GATED_WORKFLOWS });
    const run = await runLine(dir, "spec", ID);
    expect(run.answer.kind).toBe("done");
    expect(existsSync(join(dir, ".claude/tmp/workflow-runs", ID, "switchboard", "gates.json"))).toBe(false);
  });
});
