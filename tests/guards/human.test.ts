/** Brief 23b item I: the refusal of a command of a human names the variable that is set, and what to do. */
import { describe, expect, it } from "vitest";
import { notAHuman, ownTerminal } from "../../src/guards/human.js";

describe("item I: why this is no human", () => {
  it.each(["CLAUDECODE", "AGENT_STACK_OWNER", "AGENT_STACK_RUN"])("%s: the text names it and says to open a new terminal", (name) => {
    const env = { [name]: "1" };
    expect(notAHuman(env)).toBe(true);
    const text = ownTerminal("agent-stack accept r-20261216-100000", env);
    expect(text).toContain(`${name} is set here`);
    expect(text).toContain("open a new terminal");
    expect(text).toContain("agent-stack accept r-20261216-100000");
  });

  it("an empty variable and no variable are a human", () => {
    expect(notAHuman({ CLAUDECODE: "", AGENT_STACK_OWNER: undefined })).toBe(false);
  });
});
