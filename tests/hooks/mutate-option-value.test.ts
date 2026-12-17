/**
 * Brief 23b item 6: a package manager option with a value before the program (`pnpm -C . exec agent-stack update`) does not hide
 * a command that only a human runs. The list of such options is the one the install check of guard-bash reads.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { bash, cleanupProjects, deployHarness, runHook, write } from "./fixture.js";

let dir: string;
beforeAll(() => {
  dir = deployHarness();
  write(dir, "package.json", JSON.stringify({ name: "@pasajero_0/agent-stack" }));
});
afterAll(cleanupProjects);

const cmd = (c: string) => runHook(dir, "guard-bash.sh", bash(c));

describe("guard-bash: an option with a value before agent-stack", () => {
  it.each([
    "pnpm -C . exec agent-stack update",
    "pnpm --filter x exec agent-stack sync",
    "pnpm --dir packages/a exec agent-stack generate",
    "npx -p @pasajero_0/agent-stack agent-stack accept x",
    "yarn --cwd . agent-stack accept x",
    "pnpm --prefix sub exec agent-stack init",
    "pnpm -C . dlx agent-stack accept x",
  ])("blocks %s", (c) => {
    const r = cmd(c);
    expect(r.code, r.stderr).toBe(2);
    expect(r.stderr).toContain("only a human runs this, in their own terminal");
  });

  it.each(["pnpm -C . exec agent-stack update --dry-run", 'pnpm -C . exec agent-stack start task "x"', "pnpm -C . exec echo agent-stack update", "pnpm -C . test"])(
    "passes %s",
    (c) => {
      const r = cmd(c);
      expect(r.code, r.stderr).toBe(0);
    },
  );

  it("keeps one list of options with a value, read by the install check and by this one", () => {
    const text = readFileSync(join(import.meta.dirname, "../../templates/claude/hooks/guard-bash.sh"), "utf-8");
    expect(text.match(/--workspace/g)?.length).toBe(1);
  });
});
