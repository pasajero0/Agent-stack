/** Brief 17, part D: Bash inside the sandbox cannot write the acceptance marks. */
import { describe, expect, it } from "vitest";
import { buildSandboxBlock, HARNESS_WRITE_PATHS } from "../../src/claude/sandbox.js";
import { EXPECTED_HARNESS_WRITE_PATHS } from "./harness-paths.js";

describe("sandbox: the acceptance marks are closed to Bash", () => {
  it("the harness write paths are the expected list, which holds ./.agents/accepted", () => {
    expect([...HARNESS_WRITE_PATHS]).toEqual([...EXPECTED_HARNESS_WRITE_PATHS]);
    expect(EXPECTED_HARNESS_WRITE_PATHS).toContain("./.agents/accepted");
  });

  it("denyWrite of the built block holds it, beside the switchboard", () => {
    const deny = buildSandboxBlock(["a.com"]).filesystem.denyWrite as string[];
    expect(deny).toEqual([...EXPECTED_HARNESS_WRITE_PATHS]);
  });
});
