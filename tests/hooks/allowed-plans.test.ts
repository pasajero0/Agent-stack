import { afterAll, describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { spawnSync } from "../child-env.js";
import { cleanupProjects, deployHarness, patchGates } from "./fixture.js";

afterAll(cleanupProjects);

interface Fixture {
  list: string[];
  stop1: string[];
  grill1: string[];
  watch1: string[];
}

const fixture = JSON.parse(
  readFileSync(new URL("../fixtures/allow1-verifies.json", import.meta.url), "utf-8"),
) as Fixture;

/** Run the deployed `allowed` under the fixture's list; the matcher is not changed to fit. */
function allowedUnder(dir: string, command: string): { code: number | null; out: string; err: string } {
  const r = spawnSync("/bin/bash", [join(dir, ".claude/bin/allowed"), command], { cwd: dir, encoding: "utf-8" });
  return { code: r.status, out: r.stdout, err: r.stderr };
}

describe("allowed: the Contract's table for the verifies of three plans (allow1 AC-14)", () => {
  it("allow1 AC-14: 34 verifies and a 13-entry list; exactly 32 allowed, stop1 T14 and grill1 T10 refused", () => {
    expect(fixture.list).toHaveLength(13);
    expect(fixture.stop1).toHaveLength(14);
    expect(fixture.grill1).toHaveLength(10);
    expect(fixture.watch1).toHaveLength(10);

    const dir = deployHarness();
    const gates = JSON.parse(readFileSync(join(dir, ".claude/gates.json"), "utf-8")) as { run?: Record<string, unknown> };
    patchGates(dir, { run: { ...(gates.run ?? {}), allowedCommands: fixture.list } });

    const stop14 = fixture.stop1[13]!;
    const grill10 = fixture.grill1[9]!;
    const expected = new Map<string, string>([
      [stop14, "refused: not on the list: awk 'END{exit NR>400}' src/run/adapters/process/leftovers.ts\n"],
      [grill10, `refused: command substitution: ${grill10}\n`],
    ]);

    const all = [...fixture.stop1, ...fixture.grill1, ...fixture.watch1];
    expect(all).toHaveLength(34);

    let allowed = 0;
    for (const command of all) {
      const r = allowedUnder(dir, command);
      const line = expected.get(command);
      if (line === undefined) {
        expect(r.code, `${command}\n${r.out}${r.err}`).toBe(0);
        expect(r.out).toBe("");
        allowed++;
      } else {
        expect(r.code, `${command}\n${r.out}${r.err}`).toBe(1);
        expect(r.out).toBe(line);
      }
    }
    expect(allowed).toBe(32);
  }, 120_000);
});
