import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { mkdirSync, readFileSync, writeFileSync, rmSync, mkdtempSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { loadRunConfig, parseFuse } from "../../src/run/core/config/config.js";
import { RunError } from "../../src/run/core/rules/errors.js";
import { DEFAULT_STAGE_PATTERN } from "../../src/shared/stage-pattern.js";

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "agent-stack-runcfg-"));
  mkdirSync(join(dir, ".claude"), { recursive: true });
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

/** The default routing, read from the template the harness deploys (effort1). */
const ROUTING: unknown = JSON.parse(readFileSync(join(__dirname, "..", "..", "templates", "claude", "_routing.json"), "utf8"));

/** Writes gates.json; an object gains the default routing unless it sets its own. */
const writeGates = (g: unknown) => {
  const withRouting = typeof g === "object" && g !== null && !Array.isArray(g) ? { routing: ROUTING, ...g } : g;
  writeFileSync(join(dir, ".claude", "gates.json"), JSON.stringify(withRouting));
};

/** Loads the config and returns the RunError it throws; fails the test if it throws nothing else. */
function refusal(label: string): RunError {
  let err: unknown;
  try {
    loadRunConfig(dir);
  } catch (e) {
    err = e;
  }
  expect(err, label).toBeInstanceOf(RunError);
  if (!(err instanceof RunError)) throw new Error(`${label}: no RunError`);
  expect(err.exitCode, label).toBe(1);
  return err;
}

const DEFAULTS = {
  maxTurns: 60,
  fuse: { calls: 40 },
  stepTimeoutMin: 30,
  checkTimeoutMin: 15,
  checkSilentMin: 0,
  quietTimeoutMin: 5,
  smallReviewLines: 120,
  attempts: 2,
  reviewSkip: null,
  loadWarn: 20,
  maxLoad: 40,
  loadResume: 20,
  awakeAtGateMin: 20,
  commands: { test: "", lint: "" },
  lintMatch: [],
  testGlobs: [],
  specsDir: "docs/specs",
  adrDir: "docs/adr",
  baseBranch: "main",
  specFlow: "merge",
  stagePattern: DEFAULT_STAGE_PATTERN,
  glossary: "docs/GLOSSARY.md",
  routing: ROUTING,
};

describe("loadRunConfig", () => {
  it("fills the run defaults when gates.json has no run key", () => {
    writeGates({
      baseBranch: "main",
      specsDir: "docs/specs",
      adrDir: "docs/adr",
      stagePattern: "^([A-Za-z]+[0-9]+)",
      commands: { test: "pnpm test", lint: "" },
      lintMatch: ["*.ts"],
    });
    expect(loadRunConfig(dir)).toMatchObject({
      ...DEFAULTS,
      commands: { test: "pnpm test", lint: "" },
      lintMatch: ["*.ts"],
      stagePattern: "^([A-Za-z]+[0-9]+)",
    });
  });

  it("normalises specsDir and adrDir: no leading ./, no trailing /", () => {
    writeGates({ specsDir: "./docs/specs/", adrDir: "docs/adr//" });
    expect(loadRunConfig(dir)).toMatchObject({ specsDir: "docs/specs", adrDir: "docs/adr" });
  });

  it("v04 AC-8: glossary defaults to docs/GLOSSARY.md, takes a path from gates.json, and \"\" means none", () => {
    writeGates({});
    expect(loadRunConfig(dir).glossary).toBe("docs/GLOSSARY.md");
    writeGates({ glossary: "./handbook/words.md" });
    expect(loadRunConfig(dir).glossary).toBe("handbook/words.md");
    writeGates({ glossary: "" });
    expect(loadRunConfig(dir).glossary).toBe("");
  });

  it("v04 AC-66: testGlobs comes from gates.json, empty when absent", () => {
    writeGates({ testGlobs: ["*.test.*", "tests/*"] });
    expect(loadRunConfig(dir).testGlobs).toEqual(["*.test.*", "tests/*"]);
    writeGates({});
    expect(loadRunConfig(dir).testGlobs).toEqual([]);
  });

  it("treats run: null as no run key", () => {
    writeGates({ run: null });
    expect(loadRunConfig(dir)).toEqual(DEFAULTS);
  });

  it("fills defaults for every missing optional gates key", () => {
    writeGates({});
    expect(loadRunConfig(dir)).toEqual(DEFAULTS);
  });

  it("returns a fresh default fuse on every call", () => {
    writeGates({});
    const a = loadRunConfig(dir);
    const b = loadRunConfig(dir);
    expect(a.fuse).toEqual({ calls: 40 });
    expect(a.fuse).not.toBe(b.fuse);
  });

  it("takes run overrides, fractional timeouts and the usd and off fuses", () => {
    writeGates({ run: { maxTurns: 10, stepTimeoutMin: 0.5, checkTimeoutMin: 0.25, fuse: { usd: 2.5 } } });
    const c = loadRunConfig(dir);
    expect(c.maxTurns).toBe(10);
    expect(c.stepTimeoutMin).toBe(0.5);
    expect(c.checkTimeoutMin).toBe(0.25);
    expect(c.fuse).toEqual({ usd: 2.5 });
    writeGates({ run: { fuse: "off" } });
    expect(loadRunConfig(dir).fuse).toBe("off");
  });

  it("refuses an invalid fuse with exit code 1", () => {
    for (const fuse of [{ calls: 0 }, { usd: -1 }, "on", 5, { calls: 1, usd: 1 }, {}, null, { calls: "3" }, { calls: 1.5 }]) {
      writeGates({ run: { fuse } });
      expect(refusal(JSON.stringify(fuse)).message).toContain("run.fuse");
    }
  });

  it("ADR 0015 D4: reads run.smallReviewLines, falls back to the old run.quickReviewLines, and the new key wins", () => {
    writeGates({ run: { smallReviewLines: 50 } });
    expect(loadRunConfig(dir).smallReviewLines).toBe(50);
    writeGates({ run: { quickReviewLines: 80 } });
    expect(loadRunConfig(dir).smallReviewLines).toBe(80);
    writeGates({ run: { quickReviewLines: 80, smallReviewLines: 50 } });
    expect(loadRunConfig(dir).smallReviewLines).toBe(50);
  });

  it("refuses a non-integer or non-positive maxTurns, smallReviewLines and the old quickReviewLines", () => {
    for (const key of ["maxTurns", "smallReviewLines", "quickReviewLines"]) {
      for (const v of [0, -3, 2.5, "60", null, true]) {
        writeGates({ run: { [key]: v } });
        expect(refusal(`${key}=${JSON.stringify(v)}`).message).toContain(`run.${key}`);
      }
    }
  });

  it("refuses a non-positive timeout", () => {
    for (const key of ["stepTimeoutMin", "checkTimeoutMin"]) {
      for (const v of [0, -0.5, "30", null]) {
        writeGates({ run: { [key]: v } });
        expect(refusal(`${key}=${JSON.stringify(v)}`).message).toContain(`run.${key}`);
      }
    }
  });

  it("refuses a present key of the wrong type and names it", () => {
    const cases: [unknown, string][] = [
      [{ commands: { test: 5 } }, "commands.test"],
      [{ commands: { lint: false } }, "commands.lint"],
      [{ commands: "pnpm test" }, "commands"],
      [{ lintMatch: "*.ts" }, "lintMatch"],
      [{ lintMatch: ["*.ts", 3] }, "lintMatch"],
      [{ specsDir: 1 }, "specsDir"],
      [{ adrDir: null }, "adrDir"],
      [{ baseBranch: [] }, "baseBranch"],
      [{ stagePattern: {} }, "stagePattern"],
      [{ run: [] }, "run"],
      [{ run: "x" }, "run"],
    ];
    for (const [gates, key] of cases) {
      writeGates(gates);
      expect(refusal(JSON.stringify(gates)).message).toContain(key);
    }
  });

  it("cycle1 AC-10: run.attempts that is not a whole number >= 1 is refused, naming the key and the value", () => {
    for (const v of [0, 1.5, "2"]) {
      writeGates({ run: { attempts: v } });
      const msg = refusal(`attempts=${JSON.stringify(v)}`).message;
      expect(msg).toContain("run.attempts");
      expect(msg).toContain(JSON.stringify(v));
    }
  });

  it("cycle1 AC-10: run.attempts and run.reviewSkip take valid values", () => {
    writeGates({ run: { attempts: 3, reviewSkip: { paths: ["docs/", "*.md"], maxLines: 40 } } });
    const c = loadRunConfig(dir);
    expect(c.attempts).toBe(3);
    expect(c.reviewSkip).toEqual({ paths: ["docs/", "*.md"], maxLines: 40 });
  });

  it("cycle1 AC-10: run.reviewSkip that is not exactly {paths: string[], maxLines: whole >= 1} is refused, naming the key and the value", () => {
    const bad: unknown[] = [
      { maxLines: 10 },
      { paths: ["docs/"], maxLines: 10, extra: true },
      { paths: ["docs/", 3], maxLines: 10 },
      { paths: "docs/", maxLines: 10 },
      { paths: ["docs/"], maxLines: 0 },
      { paths: ["docs/"], maxLines: 1.5 },
      { paths: ["docs/"] },
      "docs/",
      [],
      null,
    ];
    for (const v of bad) {
      writeGates({ run: { reviewSkip: v } });
      const msg = refusal(`reviewSkip=${JSON.stringify(v)}`).message;
      expect(msg).toContain("run.reviewSkip");
      expect(msg).toContain(JSON.stringify(v));
    }
  });

  it("cycle1 AC-12: a gates.json with neither key gives attempts 2 and reviewSkip null", () => {
    writeGates({ run: { maxTurns: 10 } });
    const c = loadRunConfig(dir);
    expect(c.attempts).toBe(2);
    expect(c.reviewSkip).toBeNull();
  });

  it("refuses a missing or malformed gates.json with exit code 1", () => {
    refusal("missing");
    writeFileSync(join(dir, ".claude", "gates.json"), "{nope");
    refusal("malformed");
    writeGates([1, 2]);
    refusal("array");
  });
});

describe("parseFuse", () => {
  it("accepts the three forms and returns null for anything else", () => {
    expect(parseFuse({ calls: 3 })).toEqual({ calls: 3 });
    expect(parseFuse({ usd: 0.5 })).toEqual({ usd: 0.5 });
    expect(parseFuse("off")).toBe("off");
    for (const v of [{ calls: 2.5 }, { usd: 0 }, { calls: 1, x: 1 }, undefined, Number.NaN, { usd: Infinity }]) {
      expect(parseFuse(v), String(v)).toBeNull();
    }
  });
});
