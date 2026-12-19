/** Defect 189: the writer prompt names tests the way `.claude/bin/trace` finds them (brief 17, part E). */
import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it } from "vitest";
import { cleanProjects, ROLES, type Json } from "../runner/fixtures.js";
import { asRole, cleanFakes, deps, doneWith, fake, request, roleRepo } from "../runner/role-fixtures.js";

afterEach(() => {
  cleanProjects();
  cleanFakes();
});

const TRACE = readFileSync(new URL("../../templates/claude/bin/trace", import.meta.url), "utf8");

/** The pattern trace greps for in test files, with `stage_re` set to a stage id; read from the script itself. */
function tracePattern(stage: string): RegExp {
  const found = /grep -Eo -- "\$\{stage_re\}(.+?)" "\$f"/.exec(TRACE);
  if (found === null) throw new Error("the grep of templates/claude/bin/trace was not found");
  return new RegExp(`${stage}${found[1]}`);
}

async function writerPromptText(): Promise<string> {
  const dir = roleRepo({ roles: ROLES });
  const f = fake([doneWith()]);
  await deps(dir, f.env).callRole(request(dir, "implementer", asRole(ROLES.implementer as Json)));
  return f.log()[0]!.prompt;
}

describe("the writer prompt names tests as trace finds them (defect 189)", () => {
  it("the example of the prompt is a test name that trace counts", async () => {
    const prompt = await writerPromptText();
    const example = /`((\w+) AC-\d+): \.\.\.`/.exec(prompt);
    expect(example, "the prompt must show an example like `settings1 AC-6: ...`").not.toBeNull();
    expect(tracePattern(example![2]!).test(example![1]!)).toBe(true);
  });

  it("the prompt gives the form `<stage> AC-<n>: <behaviour>` and says to use the stage id of the spec", async () => {
    const prompt = await writerPromptText();
    expect(prompt).toContain("`<stage> AC-<n>: <behaviour>`");
    expect(prompt).toContain("stage id of the spec");
    expect(prompt).toContain("Never invent an id.");
  });

  it("the old form (`AC-6: ...` with no stage) is not what the prompt asks for", async () => {
    const prompt = await writerPromptText();
    expect(prompt).not.toContain("put them into the names of the tests that prove them");
  });

  it("TEST_CONFLICT still names the criterion by its id or the sentence of the task", async () => {
    expect(await writerPromptText()).toContain("In TEST_CONFLICT the criterion is the id, or the sentence of the task.");
  });
});
