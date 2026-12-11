/** The run mark `AGENT_STACK_OWNER` (stop1 AC-1, AC-23). Spec: docs/specs/stop1/SPEC.md, "The run mark". */
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { cleanupProjects, write } from "../hooks/fixture.js";
import { startRun } from "../../src/run/flows/runner/index.js";
import { ownerValue } from "../../src/run/adapters/process/leftovers.js";
import { DESC, impl, makeFakeExecutable, repo, text } from "./engine-fixture.js";

const RUN = "r-20261128-031500";
const tok = (n: number): string => `r-20261101-0000${String(n).padStart(2, "0")}:${100 + n}`;

const savedOwner = process.env["AGENT_STACK_OWNER"];

beforeAll(makeFakeExecutable);
afterEach(() => {
  if (savedOwner === undefined) delete process.env["AGENT_STACK_OWNER"];
  else process.env["AGENT_STACK_OWNER"] = savedOwner;
  cleanupProjects();
});

describe("ownerValue: the value of the run mark", () => {
  it("stop1 AC-1: with nothing inherited the value is the own token <run id>:<pid>", () => {
    expect(ownerValue(undefined, RUN, 4242)).toBe(`${RUN}:4242`);
    expect(ownerValue("", RUN, 4242)).toBe(`${RUN}:4242`);
  });

  it("stop1 AC-1: the valid inherited tokens come first, in their order, then the own token, joined by ,", () => {
    expect(ownerValue(`${tok(1)},${tok(2)}`, RUN, 4242)).toBe(`${tok(1)},${tok(2)},${RUN}:4242`);
  });

  it("stop1 AC-23: parts that are not mark tokens are dropped", () => {
    const inherited = [
      "junk",
      tok(1),
      "",
      "check:42",
      "r-20261101-000000:0",
      "r-2026110-000000:5",
      ` ${tok(2)}`,
      "r-20261101-000000:7 FOO=1",
      tok(3),
    ].join(",");
    expect(ownerValue(inherited, RUN, 4242)).toBe(`${tok(1)},${tok(3)},${RUN}:4242`);
  });

  it("stop1 AC-23: with 7 inherited tokens all 7 stay and the own token makes 8", () => {
    const seven = [1, 2, 3, 4, 5, 6, 7].map(tok);
    expect(ownerValue(seven.join(","), RUN, 4242)).toBe([...seven, `${RUN}:4242`].join(","));
  });

  it("stop1 AC-23: with 8 or more inherited tokens the last 7 stay and the own token is added (8 in all)", () => {
    for (const n of [8, 12]) {
      const all = Array.from({ length: n }, (_, i) => tok(i + 1));
      const value = ownerValue(all.join(","), RUN, 4242).split(",");
      expect(value).toHaveLength(8);
      expect(value).toEqual([...all.slice(-7), `${RUN}:4242`]);
    }
  });

  it("stop1 AC-23: invalid parts do not count toward the 8", () => {
    const eight = Array.from({ length: 8 }, (_, i) => tok(i + 1));
    const mixed = eight.flatMap((t) => [t, "junk"]).join(",");
    expect(ownerValue(mixed, RUN, 4242)).toBe([...eight.slice(-7), `${RUN}:4242`].join(","));
  });
});

describe("the driver puts the run mark on every call and check", () => {
  it("stop1 AC-1: a check and a fake claude's exec both get AGENT_STACK_OWNER ending in the own token; AGENT_STACK_RUN stays as today", async () => {
    const inherited = "r-20200101-000000:77";
    process.env["AGENT_STACK_OWNER"] = `${savedOwner ? `${savedOwner},` : ""}not-a-token,${inherited}`;
    // Both the check and the fake claude run in the project folder; .git/ keeps the files out of the diff.
    // allow1: the $ and the redirects into .git/ live in a script file; its command is in the default allow list.
    const r = repo({ test: "bash .git/check.sh" });
    write(r.dir, ".git/check.sh", `printf %s "$AGENT_STACK_OWNER" > .git/check-owner.txt; printf %s "\${AGENT_STACK_RUN-unset}" > .git/check-run.txt\n`);
    r.script([
      impl({
        writes: { "README.md": "# demo\nfixed\n" },
        exec: `printf %s "$AGENT_STACK_OWNER" > .git/call-owner.txt`,
      }),
    ]);
    const code = await startRun({ ...r.opts({ gate: ["a"] }), mode: "task", description: DESC });
    expect(code, text(r)).toBe(0);
    const run = r.run();
    const own = `${run.id}:${process.pid}`;
    const checkRun = join(r.dir, ".git", "check-run.txt");

    for (const file of [join(r.dir, ".git", "check-owner.txt"), join(r.dir, ".git", "call-owner.txt")]) {
      const value = readFileSync(file, "utf8");
      const parts = value.split(",");
      expect(parts[parts.length - 1], file).toBe(own);
      expect(value, file).toMatch(new RegExp(`(^|,)${inherited},${own}$`));
      expect(value, file).not.toContain("not-a-token");
    }

    // AGENT_STACK_RUN: every call gets it; the project's test command does not get this run's id.
    expect(r.logged()[0]?.env.AGENT_STACK_RUN).toBe(run.id);
    const checkRunValue = readFileSync(checkRun, "utf8");
    expect(checkRunValue).not.toBe(run.id);
    expect(checkRunValue).toBe(process.env["AGENT_STACK_RUN"] ?? "unset");
  });
});
