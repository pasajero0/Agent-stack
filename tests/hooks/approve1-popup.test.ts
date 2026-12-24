import { createHash } from "node:crypto";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { bash, cleanupProjects, deployHarness, patchGates, runHook, write } from "./fixture.js";

afterAll(cleanupProjects);

const RUN = "r-20261223-101500";
const OPERATOR = { AGENT_STACK_RUN: "", AGENT_STACK_OWNER: "" };

const answer = (o: Record<string, unknown>) => JSON.stringify({ type: "answer", ...o });

function journal(dir: string, id: string, lines: string[]): void {
  write(dir, `.claude/tmp/workflow-runs/${id}/journal.jsonl`, lines.join("\n") + "\n");
}

/** A project with a done run, and a stopped one. */
function project(): string {
  const dir = deployHarness();
  journal(dir, RUN, [
    JSON.stringify({ type: "step", warnings: ["question for a human: old"] }),
    "{ broken line",
    answer({ kind: "done", workflow: "story", guaranteed: true, warnings: ["question for a human: a", "question for a human: a", "question for a human: b", "a note"] }),
  ]);
  journal(dir, "r-20261223-111111", [answer({ kind: "done", workflow: "story", guaranteed: false, warnings: [] })]);
  journal(dir, "r-20261223-222222", [answer({ kind: "done", workflow: "story" }), answer({ kind: "stopped", workflow: "story" })]);
  return dir;
}

/** `mode` null: the hook input has no permission_mode. */
const input = (cmd: string, mode: string | null = "auto", extra: Record<string, unknown> = {}) => ({
  ...bash(cmd),
  ...(mode === null ? {} : { permission_mode: mode }),
  ...extra,
});

function ask(dir: string, cmd: string, mode: string | null = "auto", env: Record<string, string> = OPERATOR) {
  return runHook(dir, "guard-bash.sh", input(cmd, mode), env);
}

const reasonOf = (stdout: string): string => {
  const out = JSON.parse(stdout) as { hookSpecificOutput: { hookEventName: string; permissionDecision: string; permissionDecisionReason: string } };
  expect(out.hookSpecificOutput.hookEventName).toBe("PreToolUse");
  expect(out.hookSpecificOutput.permissionDecision).toBe("ask");
  return out.hookSpecificOutput.permissionDecisionReason;
};

function snapshot(dir: string): string {
  const h = createHash("sha256");
  const walk = (rel: string): void => {
    let names: string[] = [];
    try {
      names = readdirSync(join(dir, rel)).sort();
    } catch {
      return;
    }
    for (const n of names) {
      const p = join(rel, n);
      if (statSync(join(dir, p)).isDirectory()) walk(p);
      else h.update(p).update(readFileSync(join(dir, p)));
    }
  };
  walk(".agents/accepted");
  walk(".claude/tmp/workflow-runs");
  return h.digest("hex");
}

describe("approve1 popup in guard-bash", () => {
  it("approve1 AC-1: a done run asks, with the run, the workflow, the open questions and the sentence", () => {
    const dir = project();
    const r = ask(dir, `agent-stack accept ${RUN} --popup`);
    expect(r.code).toBe(0);
    const reason = reasonOf(r.stdout);
    expect(reason).toBe(
      `Accept run ${RUN} of the workflow story. Open questions: 2. Yes writes the acceptance mark: a workflow gated after this run may start.`
    );
    expect(reason).not.toContain("NO GUARANTEES");
  });

  it("approve1 AC-1: NO GUARANTEES only when guaranteed is false", () => {
    const dir = project();
    const reason = reasonOf(ask(dir, "agent-stack accept r-20261223-111111 --popup").stdout);
    expect(reason).toContain("of the workflow story. NO GUARANTEES. Open questions: 0.");
  });

  it("approve1 AC-1: default, acceptEdits and auto all ask", () => {
    const dir = project();
    for (const mode of ["default", "acceptEdits", "auto"]) {
      const r = ask(dir, `agent-stack accept ${RUN} --popup`, mode);
      expect(r.code, mode).toBe(0);
      reasonOf(r.stdout);
    }
  });

  it("approve1 AC-1: node bin/cli.mjs is refused in an agent-stack project, and passes in another one", () => {
    const dir = project();
    write(dir, "package.json", JSON.stringify({ name: "@pasajero_0/agent-stack" }));
    const r = ask(dir, `node bin/cli.mjs accept ${RUN} --popup`);
    expect(r.code).toBe(2);
    expect(r.stdout).toBe("");
    expect(r.stderr).toBe("Blocked: a popup form is the whole command, with --popup as its last word: it starts with node\n");
    const other = project();
    write(other, "package.json", JSON.stringify({ name: "someone-else" }));
    const o = ask(other, `node bin/cli.mjs accept ${RUN} --popup`);
    expect(o.code).toBe(0);
    expect(o.stdout).not.toContain('"ask"');
  });

  it("approve1 AC-2: each kind of decision gives its sentence", () => {
    const dir = project();
    const one = (opts: string) => reasonOf(ask(dir, `agent-stack resume ${RUN} ${opts} --popup`).stdout);
    expect(one("--allow-test tests/a.test.ts")).toBe(`Resume run ${RUN}. The run may change this old test: tests/a.test.ts.`);
    expect(one('--accept-norm "legacy file"')).toBe(
      `Resume run ${RUN}. The norms that .claude/bin/health finds broken now are accepted on this branch, with the reason: legacy file.`
    );
    expect(one("--more-usd 5")).toBe(`Resume run ${RUN}. Yes adds $5 to the money limit.`);
    expect(one("--rule-file .claude/rules/a.md")).toBe(`Resume run ${RUN}. The run goes on with this changed rule file: .claude/rules/a.md.`);
  });

  it("approve1 AC-2: two kinds together, in the order of the spec; --comment is not shown", () => {
    const dir = project();
    const r = ask(dir, `agent-stack resume ${RUN} --comment 'secret words' --rule-file=r.md --allow-test a.test.ts --allow-test b.test.ts --more-usd 3 --popup`);
    expect(r.code).toBe(0);
    const reason = reasonOf(r.stdout);
    expect(reason).toBe(
      `Resume run ${RUN}. The run may change this old test: a.test.ts, b.test.ts. Yes adds $3 to the money limit. The run goes on with this changed rule file: r.md.`
    );
    expect(reason).not.toContain("secret");
  });

  it("approve1 AC-7: agent_id and a run variable refuse with the old line and no --popup", () => {
    const dir = project();
    const cmds = [
      `agent-stack accept ${RUN} --popup`,
      `agent-stack resume ${RUN} --allow-test a.test.ts --rule-file x.md --popup`,
      `agent-stack accept ${RUN} --popup && ls`, // AC-13 would refuse it too
      `agent-stack accept bad-id --popup`,
    ];
    for (const cmd of cmds) {
      const sub = runHook(dir, "guard-bash.sh", input(cmd, "bypassPermissions", { agent_id: "a1" }), OPERATOR);
      const run = runHook(dir, "guard-bash.sh", input(cmd), { AGENT_STACK_RUN: "r-1", AGENT_STACK_OWNER: "" });
      const owner = runHook(dir, "guard-bash.sh", input(cmd), { AGENT_STACK_RUN: "", AGENT_STACK_OWNER: "1" });
      for (const r of [sub, run, owner]) {
        expect(r.code, cmd).toBe(2);
        expect(r.stderr).toContain("only a human runs this, in their own terminal");
        expect(r.stderr).not.toContain("--popup");
        expect(r.stdout).toBe("");
      }
    }
  });

  it("approve1 AC-8: no mode, bypassPermissions, dontAsk, plan and an unknown word refuse", () => {
    const dir = project();
    for (const mode of [null, "bypassPermissions", "dontAsk", "plan", "xyz"]) {
      const r = ask(dir, `agent-stack accept ${RUN} --popup`, mode);
      expect(r.code, String(mode)).toBe(2);
      expect(r.stdout).toBe("");
      expect(r.stderr).toContain("the popup asks only in the permission modes default, acceptEdits and auto");
      expect(r.stderr).toContain(`this chat is in ${mode ?? "no mode"}`);
      expect(r.stderr).toContain(`Ask the human to run, in their own terminal: agent-stack accept ${RUN}`);
      expect(r.stderr).not.toContain("--popup ");
      expect(r.stderr).not.toMatch(/accept r-\d+-\d+ --popup/);
    }
  });

  it("approve1 AC-8: mode autonomous refuses with NEEDS HUMAN DECISION", () => {
    const dir = project();
    patchGates(dir, { mode: "autonomous" });
    const r = ask(dir, `agent-stack accept ${RUN} --popup`);
    expect(r.code).toBe(2);
    expect(r.stdout).toBe("");
    expect(r.stderr).toContain("NEEDS HUMAN DECISION");
  });

  it("approve1 AC-9: a popup resume with only --comment refuses and opens no popup", () => {
    const dir = project();
    const r = ask(dir, `agent-stack resume ${RUN} --comment 'x' --popup`);
    expect(r.code).toBe(2);
    expect(r.stdout).toBe("");
    expect(r.stderr).toContain("this resume carries no decision of a human: run it without --popup");
  });

  it("approve1 AC-10: the old forms in the chat are refused, with the hint to add --popup", () => {
    const dir = project();
    for (const cmd of [
      `agent-stack accept ${RUN}`,
      `agent-stack resume ${RUN} --allow-test a.test.ts`,
      `agent-stack resume ${RUN} --accept-norm "x"`,
      `agent-stack resume ${RUN} --more-usd 5`,
    ]) {
      const r = ask(dir, cmd);
      expect(r.code, cmd).toBe(2);
      expect(r.stderr).toContain("only a human runs this, in their own terminal");
      expect(r.stderr).toContain("Ask the human to run:");
      expect(r.stderr).toContain("or, in the operator chat, add --popup to the same command");
    }
    for (const cmd of ["agent-stack init", "agent-stack update", "agent-stack sync", "agent-stack generate"]) {
      const r = ask(dir, cmd);
      expect(r.code, cmd).toBe(2);
      expect(r.stderr).not.toContain("--popup");
    }
  });

  it("approve1 AC-10: no hint with agent_id or a run variable", () => {
    const dir = project();
    const sub = runHook(dir, "guard-bash.sh", input(`agent-stack accept ${RUN}`, "auto", { agent_id: "a1" }), OPERATOR);
    const run = runHook(dir, "guard-bash.sh", input(`agent-stack resume ${RUN} --more-usd 5`), { AGENT_STACK_RUN: "r-1", AGENT_STACK_OWNER: "" });
    for (const r of [sub, run]) {
      expect(r.code).toBe(2);
      expect(r.stderr).toContain("only a human runs this");
      expect(r.stderr).not.toContain("popup");
    }
  });

  it("approve1 AC-12: an ask writes nothing under .agents/accepted and .claude/tmp/workflow-runs", () => {
    const dir = project();
    write(dir, ".agents/accepted/old.json", "{}");
    const before = snapshot(dir);
    expect(ask(dir, `agent-stack accept ${RUN} --popup`).code).toBe(0);
    expect(ask(dir, `agent-stack resume ${RUN} --allow-test a.test.ts --popup`).code).toBe(0);
    expect(snapshot(dir)).toBe(before);
  });

  it("approve1 AC-13: each sign and prefix of the list refuses, and no popup opens", () => {
    const dir = project();
    const base = `agent-stack accept ${RUN} --popup`;
    const cases: Array<[string, string]> = [
      [`${base}; ls`, "it holds ;"],
      [`${base} && ls`, "it holds &&"],
      [`${base} || ls`, "it holds ||"],
      [`${base} | cat`, "it holds |"],
      [`${base}\nls`, "it holds a newline"],
      [`${base} $(ls)`, "it holds $("],
      [`${base} \`ls\``, "it holds a backtick"],
      [`${base} > out.txt`, "it holds a redirect"],
      [`${base} < in.txt`, "it holds a redirect"],
      [`env FOO=1 ${base}`, "it starts with env"],
      [`sudo ${base}`, "it starts with sudo"],
      [`pnpm dlx ${base}`, "it starts with pnpm"],
      [`npx ${base}`, "it starts with npx"],
      [`cd . && ${base}`, "it holds &&"],
      [`agent-stack accept ${RUN} --popup extra`, "a word comes after --popup"],
      [`agent-stack accept ${RUN} --force --popup`, "the word --force is not an option of accept --popup"],
      [`agent-stack resume ${RUN} --yes --popup`, "the word --yes is not an option of resume --popup"],
    ];
    for (const [cmd, why] of cases) {
      const r = ask(dir, cmd);
      expect(r.code, cmd).toBe(2);
      expect(r.stdout, cmd).toBe("");
      expect(r.stderr, cmd).toContain("a popup form is the whole command, with --popup as its last word");
      expect(r.stderr, cmd).toContain(why);
    }
  });

  it("approve1 AC-13: a text inside double quotes with $ is refused", () => {
    const dir = project();
    const r = ask(dir, `agent-stack resume ${RUN} --accept-norm "x $HOME" --popup`);
    expect(r.code).toBe(2);
    expect(r.stdout).toBe("");
  });

  it("approve1 AC-13: --popup on init, generate, update and sync refuses", () => {
    const dir = project();
    for (const verb of ["init", "generate", "update", "sync"]) {
      const r = ask(dir, `agent-stack ${verb} --popup`);
      expect(r.code, verb).toBe(2);
      expect(r.stdout).toBe("");
      expect(r.stderr).toContain("--popup is only for accept and resume");
    }
  });

  it("approve1 AC-13: a bad run id, a missing journal and a stopped run refuse", () => {
    const dir = project();
    const bad = ask(dir, "agent-stack accept r-1 --popup");
    expect(bad.code).toBe(2);
    expect(bad.stderr).toContain("the run id r-1 is not of the form r-<yyyymmdd>-<hhmmss>");
    const badResume = ask(dir, "agent-stack resume x --more-usd 1 --popup");
    expect(badResume.code).toBe(2);
    expect(badResume.stderr).toContain("is not of the form");
    const missing = ask(dir, "agent-stack accept r-20261223-999999 --popup");
    expect(missing.code).toBe(2);
    expect(missing.stderr).toContain("run r-20261223-999999 has no journal that can be read");
    const stopped = ask(dir, "agent-stack accept r-20261223-222222 --popup");
    expect(stopped.code).toBe(2);
    expect(stopped.stderr).toContain("run r-20261223-222222 is not done (its last answer is stopped); only a done run can be accepted");
    for (const r of [bad, badResume, missing, stopped]) expect(r.stdout).toBe("");
  });

  it("approve1 AC-13: a popup form inside bash -c, sh -c, zsh -c and eval is refused; a text that names it passes", () => {
    const dir = project();
    const inner = `agent-stack accept ${RUN} --popup`;
    for (const cmd of [`bash -c '${inner}'`, `sh -c "${inner}"`, `zsh -c '${inner}'`, `eval '${inner}'`]) {
      const r = ask(dir, cmd);
      expect(r.code, `${cmd} => ${r.stderr}${r.stdout}`).toBe(2);
      expect(r.stdout, cmd).toBe("");
      expect(r.stderr, cmd).toContain("it starts with");
    }
    const msg = ask(dir, `git commit -m "mention agent-stack accept ${RUN} --popup"`);
    expect(msg.code).toBe(0);
    expect(msg.stdout).toBe("");
  });

  it("approve1 AC-15: a path of 200 characters is cut to 120 with …", () => {
    const dir = project();
    const path = "p".repeat(200);
    const reason = reasonOf(ask(dir, `agent-stack resume ${RUN} --allow-test ${path} --popup`).stdout);
    expect(reason).toContain(`${"p".repeat(119)}…`);
    expect(reason).not.toContain("p".repeat(120));
  });

  it("approve1 AC-15: 12 paths show 10 and 'and 2 more'", () => {
    const dir = project();
    const paths = Array.from({ length: 12 }, (_, i) => `t${i + 1}.test.ts`);
    const reason = reasonOf(ask(dir, `agent-stack resume ${RUN} ${paths.map((p) => `--allow-test ${p}`).join(" ")} --popup`).stdout);
    expect(reason).toContain("t10.test.ts and 2 more.");
    expect(reason).not.toContain("t11.test.ts");
  });

  it("approve1 AC-15: over 600 characters, rule files go first; every sentence and the norm reason stay", () => {
    const dir = project();
    const long = (c: string, n: number) => c.repeat(100) + String(n);
    const allow = [1, 2, 3, 4].map((n) => long("a", n));
    const rules = [1, 2, 3, 4, 5].map((n) => long("r", n));
    const cmd = `agent-stack resume ${RUN} ${allow.map((p) => `--allow-test ${p}`).join(" ")} --accept-norm "the reason" --more-usd 7 ${rules.map((p) => `--rule-file ${p}`).join(" ")} --popup`;
    const reason = reasonOf(ask(dir, cmd).stdout);
    expect(reason.length).toBeLessThanOrEqual(600);
    expect(reason).toContain(`Resume run ${RUN}.`);
    expect(reason).toContain("The run may change this old test:");
    expect(reason).toContain("with the reason: the reason.");
    expect(reason).toContain("Yes adds $7 to the money limit.");
    expect(reason).toContain("The run goes on with this changed rule file:");
    expect(reason).toMatch(/changed rule file: 5 more\.$/);
    expect(reason).toMatch(/old test: [^.]* and \d+ more\./);
  });
});
