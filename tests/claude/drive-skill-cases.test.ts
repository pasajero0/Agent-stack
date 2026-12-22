/**
 * The cases that read the skill `drive` or `.claude/bin/run-status` in test files that stay (driverout1 Task 9).
 * Task 11 deletes this file together with the skill and the bin file.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, describe, expect, it } from "vitest";
import { buildHarnessFiles } from "../../src/claude/harness.js";
import { spawnSync } from "../child-env.js";
import { cleanupProjects, deployHarness, git, TS_PARAMS, write } from "../hooks/fixture.js";
import { checkLinks, expectOne } from "./link-check.js";

afterAll(cleanupProjects);

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const read = (p: string): string => readFileSync(join(repoRoot, p), "utf8");
const flat = (s: string): string => s.replace(/\s+/g, " ");
const flatSkill = (): string => flat(read("templates/claude/skills/drive/SKILL.md"));
const rule6 = (): string => {
  const s = flatSkill();
  const i = s.indexOf("6. **");
  expect(i, "rule 6").toBeGreaterThan(-1);
  const end = s.indexOf("## The command", i);
  return s.slice(i, end < 0 ? undefined : end);
};

const byPath = (p: string) => buildHarnessFiles(TS_PARAMS).find((f) => f.path === p);

describe("buildHarnessFiles", () => {
  it("v04 AC-75: ships the drive skill for the operator chat with each instruction the spec lists", () => {
    const f = byPath(".claude/skills/drive/SKILL.md");
    expect(f).toBeDefined();
    expect(f!.content).toMatch(/^---\ndescription: /);
    const t = f!.content.replace(/\s+/g, " ");
    expect(t).toContain("in the background");
    expect(t).toContain("--status --json");
    expect(t).toContain("--resume <id> --answer");
    expect(t).toContain('Enter (accept the default) is `--answer ""`');
    expect(t).toContain("say which word you sent");
    expect(t).toContain("Do no step's work yourself");
    expect(t).toContain("Do not run `agent-stack update`");
    expect(t).toContain("Never merge, push or open a pull request yourself");
    expect(t).toContain("Never run the driver inside a Monitor command");
    expect(t).toContain("Show the spec short");
    expect(t).toContain("A later fix is a new run");
    expect(t).toContain("not translated");
    expect(t).toContain("language.chat");
    expect(t).toMatch(/report in the chat language: what was done, the commits .* the cost from the run/);
  });
});

describe("the route of a task in the /drive skill", () => {
  it("effort1 AC-22: the /drive skill shows the route in the start line", () => {
    const drive = read("templates/claude/skills/drive/SKILL.md");
    expect(drive).toContain('"implement:subtask-1 started (sonnet · low)"');
    expect(drive).toContain("its route");
    expect(drive).not.toContain("its model");
  });
});

describe("checks1 skill and agent files", () => {
  it("checks1 AC-1: the link check follows m8", () => {
    // template.md does not exist next to drive/SKILL.md
    const file = "templates/claude/skills/s/SKILL.md";
    const root = join(repoRoot, "templates/claude");
    expectOne(checkLinks(file, "[t](template.md)", join(root, "skills", "drive")), file, "a relative link points to an existing file");
  });
});

describe("defer1 docs", () => {
  it("defer1 AC-15: drive skill says how the chat passes d, e, a and r", () => {
    const text = flat(read("templates/claude/skills/drive/SKILL.md"));
    for (const k of ["`d <reason>`", "`e <command>`", "`a <reason>`", "`r`"]) expect(text, k).toContain(k);
  });
});

describe("grill1 docs", () => {
  it("grill1 AC-23: CHANGELOG, README and the /drive skill name the minor questions", () => {
    expect(read("templates/claude/skills/drive/SKILL.md")).toContain("m<n>");
  });
});

describe("Q1 HITL marker", () => {
  it("Q1 AC-1: the skill holds the one-line run status form", () => {
    expect(flatSkill()).toContain("<stage or task> · <done>/<all> tasks · $<cost> · <step> · HITL: no");
  });

  it("Q1 AC-2: the skill holds the HITL: yes first-line form", () => {
    expect(flatSkill()).toContain("**HITL: yes** — <one question the human can answer with a letter or yes/no>");
  });

  it("Q1 AC-3: the skill says nothing else tells whether the human is needed", () => {
    expect(flatSkill()).toContain("Nothing else in a message says whether the human is needed");
  });

  it("Q1 AC-4: gate keys, commands, ids and glossary words stay in language.terms", () => {
    expect(flatSkill()).toContain("language.terms");
  });
});

describe("checks1 run mode docs", () => {
  it("checks1 AC-6: rule 6 tells the operator to write the mode line before the first status line", () => {
    const r = rule6();
    expect(r).toContain("Run mode: human in the loop (docs/GLOSSARY.md → Run modes)");
    expect(r).toContain("Run mode: human on the loop (docs/GLOSSARY.md → Run modes)");
    expect(r).toContain("Before the first status line of the run");
    expect(r).toContain("The Owner picks the mode when they start /drive");
  });

  it("checks1 AC-6: rule 6 is apart from rule 5", () => {
    const s = flatSkill();
    expect(s.indexOf("5. **Say in one fixed form")).toBeLessThan(s.indexOf("6. **"));
    expect(s.indexOf("6. **")).toBeLessThan(s.indexOf("## The command"));
  });

  it("checks1 AC-6: a mode switch in the middle of a run gets a new mode line", () => {
    const r = rule6();
    expect(r).toContain("Owner's words switch the mode in the middle of a run");
    expect(r).toContain("writes the new mode line before its next status line");
  });

  it("checks1 AC-6: the skill names both modes and neither autonomy word", () => {
    const s = flatSkill().toLowerCase();
    expect(rule6()).toContain("human in the loop");
    expect(rule6()).toContain("human on the loop");
    expect(s).not.toContain("semi-autonomous");
    expect(s).not.toContain("fully autonomous");
  });

  it("checks1 AC-6: rule 2 has the sentence from Decisions", () => {
    expect(flatSkill()).toContain(
      "In human on the loop, the Owner chose this mode at the start; the operator still never merges, pushes or opens a PR.",
    );
  });

  it("checks1 AC-8: the skill says the default is human in the loop", () => {
    const r = rule6();
    expect(r).toContain("human in the loop is the default");
    expect(r).toContain("If the Owner names no mode");
  });

  it("checks1 AC-8: the operator never switches mode on its own", () => {
    expect(rule6()).toContain("The operator never switches mode on its own");
  });
});

const ID = "r-20261215-130000";
const LIVE = process.pid;
const DEAD = 2 ** 22 + 12345; // above pid_max on macOS and Linux: never a live process
const BRANCH = "feat/x";

function repo(specGate: string): string {
  const dir = deployHarness();
  const file = join(dir, ".claude/gates.json");
  writeFileSync(file, JSON.stringify({ ...JSON.parse(readFileSync(file, "utf-8")), codeBy: "driver", specGate }, null, 2));
  git(dir, "init", "-q", "-b", "main");
  write(dir, "README.md", "# demo\n");
  git(dir, "add", "README.md");
  git(dir, "commit", "-q", "-m", "init");
  git(dir, "checkout", "-q", "-b", BRANCH);
  return dir;
}

interface Live {
  id?: string;
  pid?: number;
  status?: string;
  branch?: string;
}

/** What the runner writes: the lock of the driver and the run file of the runner. */
function liveRun(dir: string, o: Live = {}): void {
  const id = o.id ?? ID;
  write(dir, ".claude/tmp/runs/lock", JSON.stringify({ id, pid: o.pid ?? LIVE }));
  write(dir, `.claude/tmp/workflow-runs/${id}/run.json`, JSON.stringify({ id, branch: o.branch ?? BRANCH, status: o.status ?? "running" }));
}

describe("run-status with a run of the runner (B1)", () => {
  const status = (dir: string) => spawnSync(join(dir, ".claude/bin/run-status"), [], { cwd: dir, encoding: "utf-8", input: "{}" });

  it("a live run of the runner prints one true line and exits 0", () => {
    const dir = repo("off");
    liveRun(dir);
    const r = status(dir);
    expect(r.status).toBe(0);
    expect(r.stdout).toBe(`workflow run ${ID} · running\n`);
  });

  it.each([
    ["a dead pid", { pid: DEAD }],
    ["status ended", { status: "ended" }],
  ])("%s: prints nothing and exits 0", (_name, o) => {
    const dir = repo("off");
    liveRun(dir, o);
    const r = status(dir);
    expect(r.status).toBe(0);
    expect(r.stdout).toBe("");
  });
});
