import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, describe, expect, it } from "vitest";
import { buildGatesConfig, runSettingDefaults } from "../../src/claude/gates.js";
import { loadRunnerConfig } from "../../src/switchboard/run-config.js";
import { bash, cleanupProjects, deployHarness, patchGates, runHook, setMode, TS_PARAMS, write } from "./fixture.js";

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
const WORDS = ["accept", "allow-test", "accept-norm"];
const HERE = dirname(fileURLToPath(import.meta.url));

interface Case {
  name: string;
  list?: unknown;
  command: string;
  guaranteed: boolean;
  covered: boolean;
}
const TABLE = JSON.parse(readFileSync(join(HERE, "../fixtures/onloop1-covered.json"), "utf-8")) as Case[];

const answer = (o: Record<string, unknown>) => JSON.stringify({ type: "answer", ...o });

function journal(dir: string, id: string, lines: string[]): void {
  write(dir, `.claude/tmp/workflow-runs/${id}/journal.jsonl`, lines.join("\n") + "\n");
}

/** A project with a done run (2 open questions), a run with no guarantees and a run that is not done. `list` undefined: no key. */
function project(list?: unknown, guaranteed = true): string {
  const dir = deployHarness();
  if (list !== undefined) patchGates(dir, { run: { operatorAnswers: list } });
  journal(dir, RUN, [
    answer({ kind: "done", workflow: "story", guaranteed, warnings: ["question for a human: a", "question for a human: b", "a note"] }),
  ]);
  journal(dir, "r-20261223-111111", [answer({ kind: "done", workflow: "story", guaranteed: false, warnings: [] })]);
  journal(dir, "r-20261223-222222", [answer({ kind: "done", workflow: "story" }), answer({ kind: "stopped", workflow: "story" })]);
  return dir;
}

function call(
  dir: string,
  cmd: string,
  mode: string | null = "auto",
  env: Record<string, string> = OPERATOR,
  extra: Record<string, unknown> = {}
) {
  const input = { ...bash(cmd), ...(mode === null ? {} : { permission_mode: mode }), cwd: dir, ...extra };
  return runHook(dir, "guard-bash.sh", input, env);
}

const decisionOf = (stdout: string): { decision: string; reason: string } => {
  const out = JSON.parse(stdout) as { hookSpecificOutput: { hookEventName: string; permissionDecision: string; permissionDecisionReason: string } };
  expect(out.hookSpecificOutput.hookEventName).toBe("PreToolUse");
  return { decision: out.hookSpecificOutput.permissionDecision, reason: out.hookSpecificOutput.permissionDecisionReason };
};

const SENTENCE = (words: string): string => ` The operator answers: run.operatorAnswers in .claude/gates.json names ${words}.`;
const ACCEPT = `agent-stack accept ${RUN} --popup`;

describe("onloop1 guard-bash answers for the operator", () => {
  it("onloop1 AC-1: each case of the table is allow or ask", () => {
    expect(TABLE.length).toBeGreaterThanOrEqual(18);
    for (const c of TABLE) {
      const dir = project(c.list, c.guaranteed);
      const r = call(dir, `agent-stack ${c.command}`);
      expect(r.code, c.name).toBe(0);
      expect(decisionOf(r.stdout).decision, c.name).toBe(c.covered ? "allow" : "ask");
    }
  });

  it("onloop1 AC-1: a covered accept says the run, the workflow, the open questions and the list", () => {
    const r = call(project(["accept"]), ACCEPT);
    expect(r.code).toBe(0);
    expect(decisionOf(r.stdout)).toEqual({
      decision: "allow",
      reason: `Accept run ${RUN} of the workflow story. Open questions: 2.${SENTENCE("accept")}`,
    });
  });

  it("onloop1 AC-2: a covered resume names each decision and each word of the list", () => {
    const r = call(project(WORDS), `agent-stack resume ${RUN} --allow-test a.test.ts --accept-norm why --comment x --popup`);
    expect(decisionOf(r.stdout)).toEqual({
      decision: "allow",
      reason:
        `Resume run ${RUN}. The run may change this old test: a.test.ts. ` +
        `The norms that .claude/bin/health finds broken now are accepted on this branch, with the reason: why.` +
        SENTENCE("allow-test, accept-norm"),
    });
  });

  it("onloop1 AC-2: a reason of more than 600 characters is cut, and the sentence of the list stays whole", () => {
    const paths = Array.from({ length: 12 }, (_, i) => `tests/${"d".repeat(60)}-${i}.test.ts`);
    const opts = paths.map((p) => `--allow-test ${p}`).join(" ");
    const r = call(project(["allow-test"]), `agent-stack resume ${RUN} ${opts} --popup`);
    const { decision, reason } = decisionOf(r.stdout);
    expect(decision).toBe("allow");
    expect(reason.endsWith(SENTENCE("allow-test"))).toBe(true);
    const head = reason.slice(0, reason.length - SENTENCE("allow-test").length);
    expect(head.length).toBeLessThanOrEqual(600);
    expect(head).toMatch(/^Resume run r-20261223-101500\. The run may change this old test: /);
    expect(head).toMatch(/ and \d+ more\.$/);
  });

  it("onloop1 AC-1: allow also in bypassPermissions, dontAsk, with no mode and with mode autonomous", () => {
    const dir = project(["accept"]);
    for (const mode of ["bypassPermissions", "dontAsk", null, "default", "acceptEdits"]) {
      const r = call(dir, ACCEPT, mode);
      expect(r.code, String(mode)).toBe(0);
      expect(decisionOf(r.stdout).decision, String(mode)).toBe("allow");
    }
    setMode(dir, "autonomous");
    expect(decisionOf(call(dir, ACCEPT, "auto").stdout).decision).toBe("allow");
  });

  it("onloop1 AC-10: the mode plan is refused, whatever the list holds", () => {
    const r = call(project(WORDS), ACCEPT, "plan");
    expect(r.code).toBe(2);
    expect(r.stdout).toBe("");
    expect(r.stderr).toContain("this chat is in plan");
  });

  it("onloop1 AC-10: a subagent and each run variable are refused, with a full list", () => {
    const dir = project(WORDS);
    const old = "Blocked: only a human runs this, in their own terminal: it writes the acceptance mark of a human. Ask the human to run: agent-stack accept " + RUN;
    const sub = call(dir, ACCEPT, "auto", OPERATOR, { agent_id: "a1" });
    expect(sub.code).toBe(2);
    expect(sub.stderr).toContain(old);
    for (const env of [{ AGENT_STACK_RUN: "r-x" }, { AGENT_STACK_OWNER: "someone" }]) {
      const r = call(dir, ACCEPT, "auto", { ...OPERATOR, ...env });
      expect(r.code).toBe(2);
      expect(r.stdout).toBe("");
      expect(r.stderr).toContain(old);
    }
  });

  it("onloop1 AC-9: a listed command with a bad run id or a run that is not done gets the line of today", () => {
    const dir = project(WORDS);
    const bad = call(dir, "agent-stack accept r-bad --popup", "dontAsk");
    expect(bad.code).toBe(2);
    expect(bad.stderr).toContain("Blocked: the run id r-bad is not of the form r-<yyyymmdd>-<hhmmss>");
    const open = call(dir, "agent-stack accept r-20261223-222222 --popup");
    expect(open.code).toBe(2);
    expect(open.stderr).toContain("Blocked: run r-20261223-222222 is not done (its last answer is stopped); only a done run can be accepted");
    const none = call(dir, "agent-stack accept r-20261223-999999 --popup");
    expect(none.code).toBe(2);
    expect(none.stderr).toContain("has no journal that can be read");
    const resume = call(dir, "agent-stack resume r-bad --allow-test a.test.ts --popup");
    expect(resume.code).toBe(2);
    expect(resume.stderr).toContain("Blocked: the run id r-bad is not of the form");
  });

  it("onloop1 AC-9: a run with no guarantees asks in auto and is refused in dontAsk", () => {
    const dir = project(["accept"], false);
    const ask = decisionOf(call(dir, ACCEPT, "auto").stdout);
    expect(ask.decision).toBe("ask");
    expect(ask.reason).toContain("NO GUARANTEES.");
    const no = call(dir, ACCEPT, "dontAsk");
    expect(no.code).toBe(2);
    expect(no.stderr).toContain("the popup asks only in the permission modes");
  });

  it("onloop1 AC-14: a cwd in another project is refused, a cwd through a symbolic link is allowed, no cwd asks", () => {
    const dir = project(["accept"]);
    const other = tempDir("onloop1-other-");
    const r = call(dir, ACCEPT, "auto", OPERATOR, { cwd: other });
    expect(r.code).toBe(2);
    expect(r.stdout).toBe("");
    expect(r.stderr).toMatch(/^Blocked: the list of run\.operatorAnswers holds only for \S+\. Run the same command from that folder\.\n$/);
    const link = join(tempDir("onloop1-link-"), "p");
    symlinkSync(dir, link);
    expect(decisionOf(call(dir, ACCEPT, "auto", OPERATOR, { cwd: link }).stdout).decision).toBe("allow");
    const sub = join(dir, "sub");
    mkdirSync(sub);
    expect(call(dir, ACCEPT, "auto", OPERATOR, { cwd: sub }).code).toBe(2);
    const input = { ...bash(ACCEPT), permission_mode: "auto" };
    const no = runHook(dir, "guard-bash.sh", input, OPERATOR);
    expect(no.code).toBe(0);
    expect(decisionOf(no.stdout).decision).toBe("ask");
    const noDont = runHook(dir, "guard-bash.sh", { ...input, permission_mode: "dontAsk" }, OPERATOR);
    expect(noDont.code).toBe(2);
  });

  it("onloop1 AC-11: a bad list counts as no list in the hook, so the popup opens", () => {
    for (const list of ["accept", { accept: true }, ["more-usd"], ["accept", "rule-file"], ["accept", "other"], 7, null]) {
      const dir = project();
      patchGates(dir, { run: { operatorAnswers: list } });
      const r = call(dir, ACCEPT);
      expect(r.code, JSON.stringify(list)).toBe(0);
      expect(decisionOf(r.stdout).decision, JSON.stringify(list)).toBe("ask");
    }
  });
});

describe("onloop1 the setting", () => {
  const schema = JSON.parse(readFileSync(join(HERE, "../../templates/claude/gates.schema.json"), "utf-8")) as {
    properties: { run: { properties: { operatorAnswers: { type: string; uniqueItems: boolean; default?: unknown; items: { enum: string[] } } } } };
  };
  const prop = schema.properties.run.properties.operatorAnswers;

  function config(list?: unknown): string {
    const dir = deployHarness();
    if (list !== undefined) patchGates(dir, { run: { operatorAnswers: list } });
    return dir;
  }

  it("onloop1 AC-15: generate writes no operatorAnswers, and the schema has no default for it", () => {
    const built = buildGatesConfig(TS_PARAMS, {}) as unknown as Record<string, unknown>;
    expect(JSON.stringify(built)).not.toContain("operatorAnswers");
    expect(Object.keys(runSettingDefaults())).not.toContain("operatorAnswers");
    expect(readFileSync(join(config(), ".claude/gates.json"), "utf-8")).not.toContain("operatorAnswers");
    expect(prop.type).toBe("array");
    expect(prop.uniqueItems).toBe(true);
    expect(prop.default).toBeUndefined();
    expect(prop.items.enum).toEqual(WORDS);
  });

  it("onloop1 AC-15: an absent and an empty list leave the key out", () => {
    expect("operatorAnswers" in loadRunnerConfig(config())).toBe(false);
    expect("operatorAnswers" in loadRunnerConfig(config([]))).toBe(false);
  });

  it("onloop1 AC-1: loadRunnerConfig gives the list, and takes each word of the enum of the schema", () => {
    expect(loadRunnerConfig(config(WORDS)).operatorAnswers).toEqual(WORDS);
    for (const w of prop.items.enum) expect(loadRunnerConfig(config([w])).operatorAnswers).toEqual([w]);
  });

  it("onloop1 AC-11: loadRunnerConfig refuses each bad value with the text of the refusal", () => {
    for (const bad of ["accept", { a: 1 }, ["more-usd"], ["accept", "rule-file"], ["Accept"], [1], 7, null]) {
      const dir = config(bad);
      const text =
        `gates.json run.operatorAnswers may hold only accept, allow-test and accept-norm; got ${JSON.stringify(bad)}. ` +
        "Money and a changed rule file always wait for a human. Fix .claude/gates.json.";
      expect(() => loadRunnerConfig(dir), JSON.stringify(bad)).toThrow(text);
    }
  });
});

describe("onloop1 the name of the CLI is found by its edges", () => {
  const someone = (): string => {
    const dir = project();
    return dir;
  };
  const refused = (dir: string, cmd: string) => {
    const r = call(dir, cmd, "auto");
    expect(r.code, cmd).toBe(2);
    expect(r.stderr, cmd).toContain("Blocked: a popup form is the whole command");
  };

  it("a hidden name is refused in a project that is not agent-stack", () => {
    const dir = someone();
    refused(dir, `$'agent-stack' accept ${RUN} --popup`);
    refused(dir, `$"agent-stack" accept ${RUN} --popup`);
    refused(dir, `agent-stack>/dev/null accept ${RUN} --popup`);
    refused(dir, `Agent-Stack accept ${RUN} --popup`);
    refused(dir, `{agent-stack,accept,${RUN},--popup}`);
  });

  it("a brace form is refused in the agent-stack project too", () => {
    const dir = someone();
    write(dir, "package.json", JSON.stringify({ name: "agent-stack" }));
    refused(dir, `{agent-stack,accept,${RUN},--popup}`);
  });

  it("another name that holds agent-stack still passes", () => {
    const r = call(someone(), `my-agent-stack accept x --popup`, "auto");
    expect(r.code).toBe(0);
    expect(r.stdout).toBe("");
  });

  it("a $, a parenthesis or a brace outside quotes makes the whole command refused", () => {
    const dir = someone();
    const base = `echo 'agent-stack accept x --popup'`;
    const ok = call(dir, base, "auto");
    expect(ok.code).toBe(0);
    for (const tail of [" $HOME", " a(b)", " x{a,b}"]) {
      const r = call(dir, base + tail, "auto");
      expect(r.code, tail).toBe(2);
      expect(r.stderr, tail).toContain("Blocked: a popup form is the whole command");
    }
  });

  it("a file with the popup form and then rg --pre is refused, and grep in a document still passes", () => {
    const dir = someone();
    const r = call(dir, `echo 'agent-stack accept x --popup' > x; rg --pre sh . x`, "auto");
    expect(r.code).toBe(2);
    expect(r.stderr).toContain("Blocked: a popup form is the whole command");
    const g = call(dir, `grep 'agent-stack accept x --popup' docs/x.md`, "auto");
    expect(g.code).toBe(0);
    expect(g.stdout).toBe("");
  });
});

describe("onloop1 the session start says the mode", () => {
  const start = (dir: string, env: Record<string, string> = {}) =>
    runHook(dir, "session-start-context.sh", { session_id: "s1", cwd: dir, source: "startup" }, { TMPDIR: tempDir("onloop1-start-"), ...env });

  it("onloop1 AC-8: with a list it prints the four lines, with the words in the order of the list", () => {
    const r = start(project(["accept", "accept-norm"]), { AGENT_STACK_RUN: "" });
    expect(r.code).toBe(0);
    expect(r.stdout).toContain(
      "🔁 Human on the loop (.claude/gates.json, run.operatorAnswers): you, the operator chat, answer these yourself: accept, accept-norm.\n" +
        "Take the recommended answer and give your reason. Use the popup form (accept <run-id> --popup, resume <run-id> … --popup): no popup opens.\n" +
        "Ask the human only for money, a changed rule file, a run with no guarantees, a push to the base branch, merge, tag, publish, delete and the protection settings.\n" +
        "At the end show one report: what was done point by point, the remarks, your decisions, and how to undo them.\n"
    );
  });

  it("onloop1 AC-8: with no list, a bad list, an empty list or AGENT_STACK_RUN set it prints nothing of this", () => {
    for (const list of [undefined, [], "accept", ["more-usd"], ["accept", "x"]]) {
      expect(start(project(list), { AGENT_STACK_RUN: "" }).stdout, JSON.stringify(list)).not.toContain("Human on the loop");
    }
    expect(start(project(WORDS), { AGENT_STACK_RUN: "r-20261223-101500" }).stdout).not.toContain("Human on the loop");
  });
});
