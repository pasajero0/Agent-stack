/** Brief 19: the default switchboard has `plan-check` in the plan pipeline and `norms` in task-cycle, and the installer keeps both. */
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { defaultFiles } from "../../src/claude/switchboard-default.js";

const DEFAULT = join(import.meta.dirname, "..", "..", "templates", "switchboard", "default");

type Steps = { step: string; run?: string[]; role?: string; onRed?: string }[];
const stepsOf = (p: unknown, name: string): Steps => (p as Record<string, { steps: Steps }>)[name]!.steps;
const original = (): unknown => JSON.parse(readFileSync(join(DEFAULT, "pipelines.json"), "utf-8"));

const made: string[] = [];
afterAll(() => {
  for (const d of made.splice(0)) rmSync(d, { recursive: true, force: true });
});

/** The pipelines that the installer writes for the commands of a project. */
function installed(commands: Record<string, unknown>): unknown {
  const dir = mkdtempSync(join(tmpdir(), "plan-norms-default-"));
  made.push(dir);
  mkdirSync(dir, { recursive: true });
  for (const n of ["switchboard.json", "pipelines.json", "roles.json", "gates.json"]) writeFileSync(join(dir, n), readFileSync(join(DEFAULT, n)));
  const file = defaultFiles(commands, dir).find((f) => f.path.endsWith("/pipelines.json"))!;
  return JSON.parse(file.content);
}

describe("brief 19: the default pipelines", () => {
  it("plan: write, plan-check (back to write), review, commit", () => {
    expect(stepsOf(original(), "plan")).toEqual([
      { step: "write", role: "plan-writer" },
      { step: "plan-check", run: ["plan-check"], onRed: "write" },
      { step: "review", role: "plan-reviewer", onRed: "write" },
      { step: "commit" },
    ]);
  });

  it("task-cycle: norms comes after checks and before review, and has no onRed", () => {
    const names = stepsOf(original(), "task-cycle").map((s) => s.step);
    expect(names.indexOf("norms")).toBe(names.indexOf("checks") + 1);
    expect(names.indexOf("review")).toBe(names.indexOf("norms") + 1);
    expect(stepsOf(original(), "task-cycle")[names.indexOf("norms")]).toEqual({ step: "norms", run: ["norms"] });
  });

  it("docs and epic do not change", () => {
    expect(stepsOf(original(), "docs").map((s) => s.step)).toEqual(["write", "checks", "review", "commit"]);
    expect(stepsOf(original(), "epic")).toEqual([
      { step: "split", role: "plan-writer" },
      { step: "review", role: "plan-reviewer", onRed: "split" },
      { step: "commit" },
    ]);
  });
});

describe("brief 19: the installer keeps the built-in names", () => {
  it("with no command at all, plan-check and norms stay, as task-verify does", () => {
    const out = installed({});
    expect(stepsOf(out, "plan")[1]).toEqual({ step: "plan-check", run: ["plan-check"], onRed: "write" });
    expect(stepsOf(out, "task-cycle").some((s) => s.step === "norms" && s.run?.[0] === "norms")).toBe(true);
  });
});
