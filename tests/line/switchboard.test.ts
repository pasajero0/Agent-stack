import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { board, cleanProjects, copy, cycle, PIPELINES, project, ROLES, snapshot } from "./fixtures.js";

afterEach(cleanProjects);

describe("switchboard check", () => {
  it("L1 AC-10: the drafts pass and give the step line", async () => {
    const r = await board(project());
    expect(r.code).toBe(0);
    expect(r.lines).toEqual(["task-cycle: code → generate → checks → review → related → commit"]);
  });

  it("L1 AC-1: an unknown key is named with the place and a hint", async () => {
    const p = copy(PIPELINES);
    cycle(p).steps[2].onred = "code";
    const r = await board(project({ pipelines: p }));
    expect(r.code).toBe(1);
    expect(r.text).toContain('pipelines.json: task-cycle.steps[2]: unknown key "onred"; did you mean "onRed"?');
  });

  it("L1 AC-1: a missing key and a wrong type are named", async () => {
    const p = copy(PIPELINES);
    delete cycle(p).steps[1].step;
    cycle(p).attempts = "two";
    const roles = copy(ROLES);
    delete roles.implementer.model;
    const r = await board(project({ pipelines: p, roles }));
    expect(r.code).toBe(1);
    expect(r.text).toContain('pipelines.json: task-cycle.steps[1]: missing key "step"');
    expect(r.text).toContain("pipelines.json: task-cycle.attempts: must be a whole number");
    expect(r.text).toContain('roles.json: implementer: missing key "model"');
  });

  it("L1 AC-2: a step with both role and run is refused", async () => {
    const p = copy(PIPELINES);
    cycle(p).steps[3].run = ["test"];
    const r = await board(project({ pipelines: p }));
    expect(r.code).toBe(1);
    expect(r.text).toContain('pipelines.json: task-cycle.steps[3]: step "review" has both role and run; keep one');
  });

  it("L1 AC-2: a step with neither role nor run must be commit", async () => {
    const p = copy(PIPELINES);
    cycle(p).steps.splice(5, 0, { step: "idle" });
    const r = await board(project({ pipelines: p }));
    expect(r.code).toBe(1);
    expect(r.text).toContain('step "idle" has neither role nor run');
  });

  it("L1 AC-3: a step name twice is refused", async () => {
    const p = copy(PIPELINES);
    cycle(p).steps[4].step = "checks";
    const r = await board(project({ pipelines: p }));
    expect(r.code).toBe(1);
    expect(r.text).toContain('pipelines.json: task-cycle.steps[4]: step "checks" is there twice');
  });

  it("L1 AC-4: an unknown role lists the roles", async () => {
    const p = copy(PIPELINES);
    cycle(p).steps[3].role = "reviewer";
    const r = await board(project({ pipelines: p }));
    expect(r.code).toBe(1);
    expect(r.text).toContain(
      'step "review" uses the role "reviewer"; roles.json has: implementer, code-reviewer',
    );
  });

  it("L1 AC-5: onRed must name an earlier step", async () => {
    const p = copy(PIPELINES);
    cycle(p).steps[2].onRed = "review";
    cycle(p).steps[3].onRed = "nowhere";
    const r = await board(project({ pipelines: p }));
    expect(r.code).toBe(1);
    expect(r.text).toContain('step "checks" goes back to "review", which comes later');
    expect(r.text).toContain('step "review" goes back to "nowhere", which is not a step of this pipeline');
  });

  it("L1 AC-6: onRed needs attempts", async () => {
    const p = copy(PIPELINES);
    delete cycle(p).attempts;
    const r = await board(project({ pipelines: p }));
    expect(r.code).toBe(1);
    expect(r.text).toContain('pipelines.json: task-cycle: goes back on red but has no "attempts"');
  });

  it("L1 AC-6: attempts must be a whole number from 1", async () => {
    const p = copy(PIPELINES);
    cycle(p).attempts = 0;
    const r = await board(project({ pipelines: p }));
    expect(r.code).toBe(1);
    expect(r.text).toContain("pipelines.json: task-cycle.attempts: must be 1 or more");
  });

  it("L1 AC-7: a run name must be a command of gates.json or task-verify", async () => {
    const p = copy(PIPELINES);
    cycle(p).steps[2].run = ["tests", "task-verify"];
    const r = await board(project({ pipelines: p }));
    expect(r.code).toBe(1);
    expect(r.text).toContain('step "checks" has run "tests", which is not in gates.json → commands');
    expect(r.text).not.toContain('run "task-verify"');
  });

  it("L1 AC-7: with no gates.json one line says so", async () => {
    const r = await board(project({ gates: null }));
    expect(r.code).toBe(1);
    expect(r.lines.filter((l) => l.startsWith("gates.json:"))).toHaveLength(1);
    expect(r.text).toContain("gates.json: the file is missing");
    expect(r.text).toContain("write .claude/gates.json");
    expect(r.text).not.toContain("which is not in gates.json");
  });

  it("L1 AC-8: an unknown stop is named with a hint", async () => {
    const p = copy(PIPELINES);
    cycle(p).stops["attempt-used"] = cycle(p).stops["attempts-used"];
    delete cycle(p).stops["attempts-used"];
    const r = await board(project({ pipelines: p }));
    expect(r.code).toBe(1);
    expect(r.text).toContain('pipelines.json: task-cycle.stops: unknown stop "attempt-used"; did you mean "attempts-used"?');
  });

  it("L1 AC-8: budget is an unknown stop, because task-cycle cannot raise it", async () => {
    const p = copy(PIPELINES);
    cycle(p).stops.budget = "Go on?";
    const r = await board(project({ pipelines: p }));
    expect(r.code).toBe(1);
    expect(r.text).toContain('unknown stop "budget"; allowed: attempts-used, old-test, blocked');
  });

  it("L1 AC-7: a command that is neither a text nor a list of texts is named", async () => {
    const r = await board(project({ gates: { commands: { test: "x", lint: ["x", 1], related: "x", generate: ["x"] } } }));
    expect(r.code).toBe(1);
    expect(r.lines).toEqual(["gates.json: commands.lint must be a text or a list of texts"]);
  });

  it("L1 AC-9: two mistakes at once are both printed", async () => {
    const p = copy(PIPELINES);
    cycle(p).steps[3].role = "reviewer";
    cycle(p).steps[4].step = "checks";
    cycle(p).stops.oops = "x";
    const r = await board(project({ pipelines: p }));
    expect(r.code).toBe(1);
    expect(r.lines).toHaveLength(3);
    expect(r.text).toContain('uses the role "reviewer"');
    expect(r.text).toContain('step "checks" is there twice');
    expect(r.text).toContain('unknown stop "oops"');
  });

  it("L1 AC-11: a missing file and a file that is not JSON are named", async () => {
    const r = await board(project({ pipelines: null, roles: "{ nope" }));
    expect(r.code).toBe(1);
    expect(r.text).toContain("pipelines.json: the file is missing; write .agents/switchboard/pipelines.json");
    expect(r.text).toContain("roles.json: not valid JSON");
  });

  it("L1 AC-12: a step that writes code with no run after it is a loud line, exit 0", async () => {
    const p = copy(PIPELINES);
    cycle(p).steps = [{ step: "code", role: "implementer" }, { step: "commit" }];
    delete cycle(p).attempts;
    const r = await board(project({ pipelines: p }));
    expect(r.code).toBe(0);
    expect(r.text).toContain('no check after "code": this pipeline has no guarantees');
  });

  it("L1 AC-13: the command changes nothing in the project folder", async () => {
    const dir = project();
    const before = snapshot(dir);
    await board(dir);
    await board(dir, true);
    expect(snapshot(dir)).toEqual(before);
  });

  it("L1 AC-24: generate alone is no check after code", async () => {
    const p = copy(PIPELINES);
    cycle(p).steps = [{ step: "code", role: "implementer" }, { step: "generate", run: ["generate"] }, { step: "commit" }];
    delete cycle(p).attempts;
    const r = await board(project({ pipelines: p }));
    expect(r.code).toBe(0);
    expect(r.text).toContain('no check after "code"');
  });

  it("L1 AC-25: a top-level $schema text is allowed in both files", async () => {
    const p = { $schema: "./pipelines.schema.json", ...copy(PIPELINES) };
    const roles = { $schema: "./roles.schema.json", ...copy(ROLES) };
    const r = await board(project({ pipelines: p, roles }));
    expect(r.code).toBe(0);
    expect(r.lines).toEqual(["task-cycle: code → generate → checks → review → related → commit"]);
  });

  it("L1 AC-26: a file with no pipeline or no role is a mistake", async () => {
    const r = await board(project({ pipelines: {}, roles: { $schema: "x" } }));
    expect(r.code).toBe(1);
    expect(r.text).toContain("pipelines.json: the file names no pipeline; write one");
    expect(r.text).toContain("roles.json: the file names no role; write one");
  });

  it("L1 AC-28: a file that holds only null is a mistake", async () => {
    const p = await board(project({ pipelines: "null" }));
    expect(p.code).toBe(1);
    expect(p.text).toContain("pipelines.json: must be an object");
    const r = await board(project({ roles: "null" }));
    expect(r.code).toBe(1);
    expect(r.text).toContain("roles.json: must be an object");
  });

  it("L1 AC-29: a run or role of the wrong type gives only the shape line", async () => {
    const p = copy(PIPELINES);
    cycle(p).steps[2].run = "test";
    cycle(p).steps[3].role = 5;
    const r = await board(project({ pipelines: p }));
    expect(r.code).toBe(1);
    expect(r.lines).toEqual([
      "pipelines.json: task-cycle.steps[2].run: must be a list",
      "pipelines.json: task-cycle.steps[3].role: must be text",
    ]);
  });

  it("L1 AC-30: a gates.json that cannot be read shows the real error", async () => {
    const dir = project({ gates: null });
    mkdirSync(join(dir, ".claude", "gates.json"), { recursive: true });
    const r = await board(dir);
    expect(r.code).toBe(1);
    expect(r.text).toContain("gates.json: ");
    expect(r.text).toContain("EISDIR");
    expect(r.text).not.toContain("not valid JSON");
  });

  it("L1 AC-31: a gates.json without commands gives one line in all", async () => {
    for (const gates of [{}, { commands: {} }]) {
      const r = await board(project({ gates }));
      expect(r.code).toBe(1);
      expect(r.lines).toHaveLength(1);
      expect(r.text).toContain("gates.json: ");
    }
  });

  it("L1 AC-32: a wrong role name with no role in roles.json says none", async () => {
    const r = await board(project({ roles: { $schema: "x" } }));
    expect(r.text).toContain('uses the role "implementer"; roles.json has: none');
  });

  it("L1 AC-33: attempts 1 with an arrow back is a warning, exit 0", async () => {
    const p = copy(PIPELINES);
    cycle(p).attempts = 1;
    const r = await board(project({ pipelines: p }));
    expect(r.code).toBe(0);
    expect(r.text).toContain('warning: pipelines.json: task-cycle: attempts is 1, so the arrow back from "generate" can never be used');
  });
});
