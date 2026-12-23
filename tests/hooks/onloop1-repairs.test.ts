import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, describe, expect, it } from "vitest";
import { bash, cleanupProjects, deployHarness, patchGates, runHook, write } from "./fixture.js";

afterAll(cleanupProjects);

const temps: string[] = [];
afterAll(() => {
  for (const d of temps) rmSync(d, { recursive: true, force: true });
});
/** A temp folder outside the projects of the fixture; it is removed after the file. */
function tempDir(prefix: string): string {
  const d = mkdtempSync(join(tmpdir(), prefix));
  temps.push(d);
  return d;
}

const RUN = "r-20261223-101500";
const OPERATOR = { AGENT_STACK_RUN: "", AGENT_STACK_OWNER: "" };
const HERE = dirname(fileURLToPath(import.meta.url));
const NAMES = ["@pasajero_0/agent-stack", "someone-else"];
const JOIN = "\\\n";

const answer = (o: Record<string, unknown>) => JSON.stringify({ type: "answer", ...o });

/** A project of the given package name with a done run `RUN`. */
function project(name: string, list: unknown = ["accept", "allow-test", "accept-norm"], workflow = "story", guaranteed = true): string {
  const dir = deployHarness();
  write(dir, "package.json", JSON.stringify({ name }));
  if (list !== undefined) patchGates(dir, { run: { operatorAnswers: list } });
  write(dir, `.claude/tmp/workflow-runs/${RUN}/journal.jsonl`, answer({ kind: "done", workflow, guaranteed, warnings: [] }) + "\n");
  return dir;
}

function call(dir: string, cmd: string, mode: string | null = "auto", extra: Record<string, unknown> = {}) {
  const input = { ...bash(cmd), ...(mode === null ? {} : { permission_mode: mode }), cwd: dir, ...extra };
  return runHook(dir, "guard-bash.sh", input, OPERATOR);
}

const decisionOf = (stdout: string): { decision: string; reason: string } => {
  const out = JSON.parse(stdout) as { hookSpecificOutput: { permissionDecision: string; permissionDecisionReason: string } };
  return { decision: out.hookSpecificOutput.permissionDecision, reason: out.hookSpecificOutput.permissionDecisionReason };
};

/** The hook never prints `allow` for this command: it refuses (exit 2) or asks. */
function neverAllow(dir: string, cmd: string): void {
  const r = call(dir, cmd);
  if (r.code === 0) expect(decisionOf(r.stdout).decision, cmd).toBe("ask");
  else expect(r.code, cmd).toBe(2);
}

function refused(dir: string, cmd: string): void {
  const r = call(dir, cmd);
  expect(r.code, cmd).toBe(2);
  expect(r.stdout, cmd).toBe("");
  expect(r.stderr, cmd).toContain("Blocked:");
}

describe("onloop1 a join of a backslash and a newline is read as the shell reads it", () => {
  for (const name of NAMES) {
    it(`onloop1 AC-14: a join inside accept, agent-stack and --popup is refused, alone and together (${name})`, () => {
      const dir = project(name);
      const forms = [
        `agent-stack acc${JOIN}ept ${RUN} --popup`,
        `agent-st${JOIN}ack accept ${RUN} --popup`,
        `agent-stack accept ${RUN} --pop${JOIN}up`,
        `agent-st${JOIN}ack acc${JOIN}ept ${RUN} --pop${JOIN}up`,
        `agent-stack res${JOIN}ume ${RUN} --allow-test a.test.ts --pop${JOIN}up`,
      ];
      for (const f of forms) refused(dir, f);
    });

    it(`onloop1 AC-14: a comment that ends in a letter and a join, with the form in the next line, is refused (${name})`, () => {
      const dir = project(name);
      refused(dir, `echo ok # a${JOIN}agent-stack accept ${RUN} --popup`);
      refused(dir, `# note${JOIN}\nagent-stack accept ${RUN} --popup`);
    });

    it(`onloop1 AC-14: echo and git commit that name the form in quotes still pass with a join (${name})`, () => {
      const dir = project(name);
      for (const f of [
        `echo 'agent-stack accept ${RUN} --popup' ${JOIN}more`,
        `git commit -m 'agent-stack accept ${RUN} --popup' ${JOIN}--allow-empty`,
        `echo ${JOIN}'agent-stack accept ${RUN} --popup'`,
      ]) {
        const r = call(dir, f);
        expect(r.code, f).toBe(0);
        expect(r.stdout, f).toBe("");
      }
    });
  }

  it("onloop1 AC-14: in the agent-stack project a join inside accept alone is refused", () => {
    const dir = project("agent-stack");
    refused(dir, `acc${JOIN}ept ${RUN} --popup`);
    refused(dir, `a=agent; {$a-stack,accept,${RUN},--popup}`);
  });
});

describe("onloop1 a gap of two words is a space or a tab only", () => {
  it("onloop1 AC-9: a word of U+2003 or U+3000 hides no option, so a resume never gets allow", () => {
    const dir = project("someone-else");
    for (const gap of [" ", "　"]) {
      for (const hidden of ["--rule-file=x", "--more-usd=5"]) {
        neverAllow(dir, `agent-stack resume ${RUN} --allow-test a.test.ts --comment ${gap} ${hidden} --popup`);
        neverAllow(dir, `agent-stack resume ${RUN} --comment ${gap} ${hidden} --allow-test a.test.ts --popup`);
      }
    }
  });
});

describe("onloop1 the name of a workflow holds no line break", () => {
  const NASTY = ["a\nb", "a\rb", "a\u001fb", "a\r\nb"];

  it("onloop1 AC-9: a name with a control character and no guarantees asks in auto and is refused in dontAsk", () => {
    for (const wf of NASTY) {
      const dir = project("someone-else", ["accept"], wf, false);
      const ask = call(dir, `agent-stack accept ${RUN} --popup`, "auto");
      expect(ask.code, JSON.stringify(wf)).toBe(0);
      const d = decisionOf(ask.stdout);
      expect(d.decision, JSON.stringify(wf)).toBe("ask");
      expect(d.reason, JSON.stringify(wf)).toContain("NO GUARANTEES.");
      const no = call(dir, `agent-stack accept ${RUN} --popup`, "dontAsk");
      expect(no.code, JSON.stringify(wf)).toBe(2);
    }
  });

  it("onloop1 AC-9: the same names with guarantees get allow", () => {
    for (const wf of NASTY) {
      const dir = project("someone-else", ["accept"], wf, true);
      const r = call(dir, `agent-stack accept ${RUN} --popup`, "auto");
      expect(r.code, JSON.stringify(wf)).toBe(0);
      expect(decisionOf(r.stdout).decision, JSON.stringify(wf)).toBe("allow");
    }
  });
});

describe("onloop1 a covered resume holds only for its project", () => {
  const RESUME = `agent-stack resume ${RUN} --allow-test a.test.ts --popup`;

  it("onloop1 AC-14: a cwd in another project is refused and names the physical path; no cwd asks", () => {
    const dir = project("someone-else");
    const other = tempDir("onloop1-repairs-other-");
    const r = call(dir, RESUME, "auto", { cwd: other });
    expect(r.code).toBe(2);
    expect(r.stdout).toBe("");
    expect(r.stderr).toBe(
      `Blocked: the list of run.operatorAnswers holds only for ${realpathSync(dir)}. Run the same command from that folder.\n`
    );
    const sub = join(dir, "sub");
    mkdirSync(sub);
    expect(call(dir, RESUME, "auto", { cwd: sub }).code).toBe(2);
    expect(decisionOf(call(dir, RESUME, "auto").stdout).decision).toBe("allow");
    const input = { ...bash(RESUME), permission_mode: "auto" };
    const no = runHook(dir, "guard-bash.sh", input, OPERATOR);
    expect(no.code).toBe(0);
    expect(decisionOf(no.stdout).decision).toBe("ask");
  });
});

describe("onloop1 the session start says the mode on each source", () => {
  it("onloop1 AC-8: the lines come for startup, resume, clear and compact", () => {
    const dir = project("someone-else", ["accept", "allow-test"]);
    const tmp = tempDir("onloop1-repairs-tmp-");
    for (const source of ["startup", "resume", "clear", "compact"]) {
      const r = runHook(dir, "session-start-context.sh", { session_id: `s-${source}`, cwd: dir, source }, { AGENT_STACK_RUN: "", TMPDIR: tmp });
      expect(r.code, source).toBe(0);
      expect(r.stdout, source).toContain("🔁 Human on the loop (.claude/gates.json, run.operatorAnswers): you, the operator chat, answer these yourself: accept, allow-test.\n");
    }
  });
});

describe("onloop1 each word of the list covers a form", () => {
  const schema = JSON.parse(readFileSync(join(HERE, "../../templates/claude/gates.schema.json"), "utf-8")) as {
    properties: { run: { properties: { operatorAnswers: { items: { enum: string[] } } } } };
  };
  const FORMS: Record<string, string> = {
    accept: `agent-stack accept ${RUN} --popup`,
    "allow-test": `agent-stack resume ${RUN} --allow-test a.test.ts --popup`,
    "accept-norm": `agent-stack resume ${RUN} --accept-norm why --popup`,
  };

  it("onloop1 AC-1: a list with one word gives allow for the form of that word, and a word with no form here is red", () => {
    const words = schema.properties.run.properties.operatorAnswers.items.enum;
    expect(words.length).toBeGreaterThan(0);
    for (const w of words) {
      const form = FORMS[w];
      expect(form, `the test has no form for the word ${w}`).toBeDefined();
      const r = call(project("someone-else", [w]), form as string);
      expect(r.code, w).toBe(0);
      expect(decisionOf(r.stdout).decision, w).toBe("allow");
    }
  });
});
