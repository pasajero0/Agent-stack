/** driverout1 task 8: the cases of tests/run/scout-routing.test.ts about the kept routing check and the one source of routes. */
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { checkRouting } from "../../src/shared/routing-check.js";

const ROOT = join(__dirname, "..", "..");
const DEFAULT_ROUTING = JSON.parse(readFileSync(join(ROOT, "templates", "claude", "_routing.json"), "utf8")) as Record<string, unknown>;
const clone = (): Record<string, unknown> => JSON.parse(JSON.stringify(DEFAULT_ROUTING)) as Record<string, unknown>;

const MISSING = "gates.json routing.scout is missing. Run agent-stack update to add it (CHANGELOG: Upgrading from 0.4.7).";
const HINT = '"<model>·<effort>"';
const bad = (got: string): string =>
  `gates.json routing.scout must be ${HINT} (model opus, sonnet or haiku; effort low, medium, high, xhigh or max); got ${got}.`;

describe("routing.scout", () => {
  it("scout1 AC-8: a missing scout gives the update line", () => {
    const g = clone();
    delete g["scout"];
    expect(checkRouting(g)).toEqual([MISSING]);
    expect(checkRouting(g, "x")).toEqual([MISSING.replace("agent-stack", "x")]);
  });

  it("scout1 AC-8: a bad scout value gives the route pattern line", () => {
    const g = clone();
    g["scout"] = "haiku-low";
    expect(checkRouting(g)).toEqual([bad('"haiku-low"')]);
  });

  it("scout1 AC-8: scout is checked right after risky, before unknown keys", () => {
    const g = clone();
    delete g["scout"];
    delete g["risky"];
    g["zzz"] = 1;
    expect(checkRouting(g)).toEqual([
      `gates.json routing.risky is missing. Add it as ${HINT}.`,
      MISSING,
      'gates.json routing."zzz" is not a routing key; remove it.',
    ]);
  });

  it("scout1 AC-8: scout is a known top-level key", () => {
    expect(checkRouting(clone())).toEqual([]);
  });
});

describe("routing tiers", () => {
  it("driverout1 AC-5: an unknown key inside a tier is a problem", () => {
    const g = clone();
    (g["S"] as Record<string, unknown>)["zzz"] = "opus·low";
    expect(checkRouting(g)).toEqual([expect.stringContaining('routing.S."zzz"')]);
  });
});

describe("one source of the default routing", () => {
  it("scout1 AC-27: no file under src/ has a route value", () => {
    const hits: string[] = [];
    const walk = (dir: string): void => {
      for (const e of readdirSync(dir, { withFileTypes: true })) {
        const p = join(dir, e.name);
        if (e.isDirectory()) walk(p);
        else if (/(opus|sonnet|haiku)·/.test(readFileSync(p, "utf8"))) hits.push(p);
      }
    };
    walk(join(ROOT, "src"));
    expect(hits).toEqual([]);
  });
});
