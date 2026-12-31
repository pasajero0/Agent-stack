import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { popupYes } from "../../src/commands/resume-popup.js";
import type { ResumeOptions } from "../../src/runner/resume-checks.js";

describe("popupYes advice when the program runs from the bin folder of the project", () => {
  const saved = process.argv;

  beforeEach(() => {
    // commandName keeps its result once per process: set argv before the first call.
    process.argv = [saved[0] ?? "node", join(process.cwd(), "bin", "cli.mjs"), ...saved.slice(2)];
  });
  afterEach(() => {
    process.argv = saved;
  });

  it("advises a command that starts with agent-stack and holds no node command", () => {
    const options = { allowTest: [] } as unknown as ResumeOptions;
    const out = popupYes({ id: "run-1", options }, ["a.md"]);
    expect(out).not.toBeNull();
    expect(out).toHaveLength(1);
    const line = (out ?? [""])[0] ?? "";
    const advised = line.slice(line.indexOf("run: ") + 5);
    expect(advised.startsWith("agent-stack resume")).toBe(true);
    expect(advised.endsWith("--popup")).toBe(true);
    expect(advised).not.toMatch(/\bnode\b/);
  });
});
