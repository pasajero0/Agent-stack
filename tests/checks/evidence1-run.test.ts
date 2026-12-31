/** evidence1, Task 3: the real run: the result copy, commands.build, the Show command and the evidence file. */
import { existsSync, mkdirSync, readFileSync, realpathSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { headSha } from "../../src/adapters/git/git.js";
import { runWorkflow } from "../../src/runner/cycle.js";
import type { Answer, StepLine, StepRecord } from "../../src/runner/types.js";
import { pinPlatform } from "../claude/pin-platform.js";
import { git, put } from "../runner/cycle-fixtures.js";
import { cleanProjects, type Json } from "../runner/fixtures.js";
import { cleanFakes, deps, fake, reviewWith } from "../runner/role-fixtures.js";
import { cleanMarks, copiesLeft, evidenceProject, type EvidenceProject } from "./evidence-fixtures.js";

pinPlatform();

afterEach(() => {
  cleanProjects();
  cleanMarks();
  cleanFakes();
});

/** A folder outside the project for the log of the scripts. */
function logFile(p: EvidenceProject): string {
  const dir = join(p.mark, "..");
  mkdirSync(dir, { recursive: true });
  return join(dir, "scripts.log");
}

const readLog = (file: string): string[] => (existsSync(file) ? readFileSync(file, "utf8").split("\n").filter((l) => l !== "") : []);

/** `build.mjs` and `show.mjs` of the project, each with `body` after a line in the log; committed. */
function scripts(p: EvidenceProject, log: string, bodies: { build?: string; show?: string }): void {
  const head = (name: string): string =>
    `import { appendFileSync, writeFileSync, rmSync } from "node:fs";\nimport { realpathSync } from "node:fs";\nappendFileSync(${JSON.stringify(log)}, "${name} " + realpathSync(process.cwd()) + "\\n");\n` +
    `writeFileSync("new-${name}.txt", "x");\nwriteFileSync("data.txt", "changed by ${name}");\nrmSync("gone.txt", { force: true });\n`;
  put(p.dir, "data.txt", "data");
  put(p.dir, "gone.txt", "gone");
  put(p.dir, "build.mjs", head("build") + (bodies.build ?? ""));
  put(p.dir, "show.mjs", head("show") + (bodies.show ?? ""));
  git(p.dir, "add", "-A");
  git(p.dir, "commit", "-q", "-m", "chore: scripts");
}

/** Sets keys of `run` in gates.json and commits. */
function limits(p: EvidenceProject, run: Json): void {
  const file = join(p.dir, ".claude/gates.json");
  const gates = JSON.parse(readFileSync(file, "utf8")) as Json;
  put(p.dir, ".claude/gates.json", JSON.stringify({ ...gates, run: { ...gates.run, ...run } }));
  git(p.dir, "add", "-A");
  git(p.dir, "commit", "-q", "--allow-empty", "-m", "chore: limits");
}

interface Ran {
  answer: Answer;
  steps: StepRecord[];
  lines: StepLine[];
  file: string | null;
}

/** Commits the end workflow: the steps in `before`, then the step `evidence`. */
function endFlow(p: EvidenceProject, before: Json[] = []): void {
  const steps = [...before, { step: "evidence", run: ["evidence"] }];
  put(p.dir, ".agents/switchboard/workflows.json", JSON.stringify({ ...(JSON.parse(readFileSync(join(p.dir, ".agents/switchboard/workflows.json"), "utf8")) as Json), "story-end": { steps } }));
  git(p.dir, "add", "-A");
  git(p.dir, "commit", "-q", "--allow-empty", "-m", "chore: end workflow");
}

/** The end run of the story with the fake answers `responses`; call `endFlow` first. */
async function runStory(p: EvidenceProject, more: { responses?: unknown[]; signal?: AbortSignal } = {}): Promise<Ran> {
  const f = fake(more.responses ?? []);
  const journal = join(p.runDir, "journal.jsonl");
  const answer = await runWorkflow(
    {
      projectDir: p.dir,
      workflow: "story-end",
      task: { id: "r-20261230-110000", text: "end", verify: "" },
      reviewBase: headSha(p.dir),
      story: { plan: "r-20261230-100000", spec: "docs/specs/ev2/SPEC.md" },
      journal,
      ...(more.signal === undefined ? {} : { signal: more.signal }),
    },
    deps(p.dir, f.env),
  );
  const lines = existsSync(journal)
    ? readFileSync(journal, "utf8").split("\n").filter((l) => l.trim() !== "").map((l) => JSON.parse(l) as { type: string }).filter((l): l is StepLine => l.type === "step")
    : [];
  const file = join(p.runDir, "evidence.md");
  return { answer, steps: answer.kind === "refused" ? [] : answer.steps, lines, file: existsSync(file) ? readFileSync(file, "utf8") : null };
}

const evidenceStep = (r: Ran): StepRecord | undefined => r.steps.find((s) => s.step === "evidence");

describe("evidence1: the real run", () => {
  it("evidence1 AC-3: the build runs before the Show command in a copy that is not the project", async () => {
    const p = evidenceProject({ build: "node build.mjs", allowed: ["node show.mjs", "node build.mjs"] });
    const log = logFile(p);
    scripts(p, log, {});
    endFlow(p);
    const r = await runStory(p);
    expect(evidenceStep(r)?.outcome).toBe("ok");
    const seen = readLog(log);
    expect(seen.map((l) => l.split(" ")[0])).toEqual(["build", "show"]);
    const real = realpathSync(p.dir);
    for (const l of seen) {
      const cwd = l.slice(l.indexOf(" ") + 1);
      expect(cwd.startsWith(realpathSync(tmpdir()))).toBe(true);
      expect(cwd.startsWith(real)).toBe(false);
    }
    const line = r.lines.find((l) => l.step === "evidence");
    expect(line?.commands.map((c) => `${c.name}:${c.exit}`)).toEqual(["build:0", "evidence:0"]);
  });

  it("evidence1 AC-4: the file holds what the program ran, never the numbers of a role", async () => {
    const p = evidenceProject({ build: "node build.mjs", allowed: ["node show.mjs", "node build.mjs"] });
    scripts(p, logFile(p), { show: 'console.log("hello from show");\n' });
    const lie = "I ran `rm -rf x` and it exited 7 after 99 s at commit 1234567890abcdef1234567890abcdef12345678";
    endFlow(p, [{ step: "look", role: "code-reviewer" }]);
    const r = await runStory(p, {
      responses: [reviewWith({ findings: [{ severity: "suggestion", text: lie }] })],
    });
    expect(evidenceStep(r)?.outcome).toBe("ok");
    const file = r.file ?? "";
    const sha = headSha(p.dir);
    const at = [
      "## Real run",
      "Command: `node show.mjs`",
      `Expected exit: 0 · exit: 0 · `,
      `commit ${sha} · masked places: 0`,
      "Build: `node build.mjs` · exit 0",
      "Written by agent-stack ",
      "```text",
      "hello from show",
    ].map((part) => file.indexOf(part));
    expect(at.every((i) => i >= 0)).toBe(true);
    expect([...at]).toEqual([...at].sort((a, b) => a - b));
    expect(file).toMatch(/exit: 0 · \d+ s · commit [0-9a-f]{40} · masked places: 0/);
    for (const bad of ["rm -rf", "exit 7", "99 s", "1234567890abcdef"]) expect(file).not.toContain(bad);
  });

  const CASES: [string, { build?: string; show?: string; run?: Json }, string, string][] = [
    ["the Show command exits 1", { show: "process.exit(1);\n" }, "evidence: `node show.mjs` exited 1; the plan expects 0", "exit: 1"],
    ["the build exits 2", { build: 'console.log("build line");\nprocess.exit(2);\n' }, "evidence: `node build.mjs` exited 2; the plan expects 0", "exit: not started"],
    ["the Show command runs over the time limit", { show: "setTimeout(() => {}, 60000);\n", run: { checkTimeoutMin: 0.002 } }, "evidence: `node show.mjs` ran over run.checkTimeoutMin (0.002 min)", "exit: time limit"],
  ];

  it.each(CASES)("evidence1 AC-8: red when %s", async (_name, bodies, line, exitText) => {
    const p = evidenceProject({ build: "node build.mjs", allowed: ["node show.mjs", "node build.mjs"] });
    scripts(p, logFile(p), { ...bodies, show: `console.log("show line");\n${bodies.show ?? ""}` });
    if (bodies.run !== undefined) limits(p, bodies.run);
    endFlow(p);
    const r = await runStory(p);
    const step = evidenceStep(r);
    expect(step?.outcome).toBe("red");
    const [first, ...rest] = (step?.reason ?? "").split("\n");
    expect(first).toBe(line);
    expect(rest.join("\n")).toContain(bodies.build === undefined ? "show line" : "build line");
    expect(r.file).toContain(exitText);
    if (bodies.build !== undefined) expect(r.file).toContain("build line");
  });

  const ENDS: [string, { show?: string; allowed?: string[]; abort?: boolean }][] = [
    ["ok", {}],
    ["red", { show: "process.exit(1);\n" }],
    ["blocked", { allowed: ["node build.mjs"] }],
    ["aborted", { show: "setTimeout(() => {}, 60000);\n", abort: true }],
  ];

  it.each(ENDS)("evidence1 AC-10: the project and the temp folder are as before at the end %s", async (_name, end) => {
    const p = evidenceProject({ build: "node build.mjs", allowed: end.allowed ?? ["node show.mjs", "node build.mjs"] });
    const log = logFile(p);
    scripts(p, log, end.show === undefined ? {} : { show: end.show });
    endFlow(p);
    const head = headSha(p.dir);
    const before = git(p.dir, "status", "--porcelain");
    const pending = new AbortController();
    const running = runStory(p, end.abort === true ? { signal: pending.signal } : {});
    if (end.abort === true) {
      const until = Date.now() + 20_000;
      while (!readLog(log).some((l) => l.startsWith("show ")) && Date.now() < until) await new Promise((res) => setTimeout(res, 25));
      expect(readLog(log).some((l) => l.startsWith("show "))).toBe(true);
      pending.abort();
    }
    const r = await running;
    if (end.abort === true) expect(evidenceStep(r)?.outcome).toBe("aborted");
    expect(r.answer.kind).not.toBe("refused");
    expect(headSha(p.dir)).toBe(head);
    expect(git(p.dir, "status", "--porcelain")).toBe(before);
    expect(readFileSync(join(p.dir, "data.txt"), "utf8")).toBe("data");
    expect(existsSync(join(p.dir, "gone.txt"))).toBe(true);
    expect(copiesLeft(p)).toEqual([]);
    expect(readdirSync(tmpdir()).filter((n) => n.startsWith("agent-stack-evidence-") && copiesLeft(p).includes(n))).toEqual([]);
  });
});
