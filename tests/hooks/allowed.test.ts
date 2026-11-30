import { afterAll, describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { cleanupProjects, deployHarness, patchGates } from "./fixture.js";

afterAll(cleanupProjects);

/** The default's item 2 (Contract, "Effective list"). */
const ITEM2 = ["test", "true", "grep", ".claude/bin/verify", ".claude/bin/trace", ".claude/bin/health"];

/** A wide list: a refusal in AC-2 must come from the rule, not from a missing entry. */
const WIDE = ["pnpm test", "pnpm vitest run", "cd web", "diff", "cat", ...ITEM2];

const repos = new Map<string, string>();

/** One deployed harness per list, with `run.allowedCommands` set in .claude/gates.json. */
function repo(list: string[]): string {
  const key = JSON.stringify(list);
  const known = repos.get(key);
  if (known) return known;
  const dir = deployHarness();
  const gates = JSON.parse(readFileSync(join(dir, ".claude/gates.json"), "utf-8")) as { run?: Record<string, unknown> };
  patchGates(dir, { run: { ...(gates.run ?? {}), allowedCommands: list } });
  repos.set(key, dir);
  return dir;
}

function allowed(list: string[], command: string): { code: number | null; out: string; err: string } {
  const dir = repo(list);
  const r = spawnSync("/bin/bash", [join(dir, ".claude/bin/allowed"), command], { cwd: dir, encoding: "utf-8" });
  return { code: r.status, out: r.stdout, err: r.stderr + (r.error ? `\nspawn error: ${r.error.message}` : "") };
}

function expectAllowed(list: string[], command: string): void {
  const r = allowed(list, command);
  expect(r.code, `${command}\n${r.out}${r.err}`).toBe(0);
  expect(r.out).toBe("");
}

function expectRefused(command: string, line: string, list: string[] = WIDE): void {
  const r = allowed(list, command);
  expect(r.code, `${command}\n${r.out}${r.err}`).toBe(1);
  expect(r.out).toBe(`refused: ${line}\n`);
}

describe("allowed: a command on the list (allow1 AC-1)", () => {
  it("allow1 AC-1: a pnpm vitest run command with a quoted -t pattern matches entry `pnpm vitest run`", () => {
    expectAllowed(["pnpm vitest run"], 'pnpm vitest run tests/x.test.ts -t "AC-(3|12):"');
  });

  it("allow1 AC-1: `test -f a && grep -q 'x$' b` matches the default's item 2", () => {
    expectAllowed(ITEM2, "test -f a && grep -q 'x$' b");
  });

  it("allow1 AC-1: `true` matches the default's item 2", () => {
    expectAllowed(ITEM2, "true");
  });

  it("allow1 AC-1: `grep -c x < tests/a.ts > out.txt` matches, with both redirects inside the repository", () => {
    expectAllowed(ITEM2, "grep -c x < tests/a.ts > out.txt");
  });

  it("allow1 AC-1: `./.claude/bin/verify T1` matches entry `.claude/bin/verify` (a leading ./ is removed)", () => {
    expectAllowed([".claude/bin/verify"], "./.claude/bin/verify T1");
  });

  it("allow1 AC-1: `CI=1 pnpm test` matches entry `CI=1 pnpm test`", () => {
    expectAllowed(["CI=1 pnpm test"], "CI=1 pnpm test");
  });

  it("allow1 AC-1: `pnpm test >/dev/null 2>&1` matches entry `pnpm test`", () => {
    expectAllowed(["pnpm test"], "pnpm test >/dev/null 2>&1");
  });

  it("allow1 AC-1: `pnpm test -- -t x` matches entry `pnpm test`", () => {
    expectAllowed(["pnpm test"], "pnpm test -- -t x");
  });
});

describe("allowed: whole-command, operator and redirect refusals (allow1 AC-2)", () => {
  it("allow1 AC-2: `test $(wc -l < f) -le 4` is command substitution", () => {
    expectRefused("test $(wc -l < f) -le 4", "command substitution: test $(wc -l < f) -le 4");
  });

  it("allow1 AC-2: a backtick is command substitution", () => {
    expectRefused("test `id`", "command substitution: test `id`");
  });

  it("allow1 AC-2: `grep \"$HOME\" f` is a $ outside single quotes", () => {
    expectRefused('grep "$HOME" f', 'a $ outside single quotes: grep "$HOME" f');
  });

  it("allow1 AC-2: `pnpm test &` is a refused operator (&)", () => {
    expectRefused("pnpm test &", "a refused operator (&): pnpm test &");
  });

  it("allow1 AC-2: `pnpm test&rm x` is a refused operator (&)", () => {
    expectRefused("pnpm test&rm x", "a refused operator (&): pnpm test&rm x");
  });

  it("allow1 AC-2: a newline character between two commands is a newline, shown as ?", () => {
    expectRefused("pnpm test\ntrue", "a newline: pnpm test?true");
  });

  it("allow1 AC-2: `grep 'x f` is a quote without its pair", () => {
    expectRefused("grep 'x f", "a quote without its pair: grep 'x f");
  });

  it("allow1 AC-2: `pnpm test \\; x` is a backslash outside single quotes", () => {
    expectRefused("pnpm test \\; x", "a backslash outside single quotes: pnpm test \\; x");
  });

  it("allow1 AC-2: a tab between two words is a tab outside quotes, shown as ?", () => {
    expectRefused("pnpm\ttest", "a tab outside quotes: pnpm?test");
  });

  it("allow1 AC-2: `{ pnpm test; }` is a glob or brace outside quotes", () => {
    expectRefused("{ pnpm test; }", "a glob or brace outside quotes: { pnpm test; }");
  });

  it("allow1 AC-2: `true *.ts` is a glob or brace outside quotes", () => {
    expectRefused("true *.ts", "a glob or brace outside quotes: true *.ts");
  });

  it("allow1 AC-2: `true -?` is a glob or brace outside quotes", () => {
    expectRefused("true -?", "a glob or brace outside quotes: true -?");
  });

  it("allow1 AC-2: `(pnpm test)` is a refused operator (()", () => {
    expectRefused("(pnpm test)", "a refused operator ((): (pnpm test)");
  });

  it("allow1 AC-2: `diff <(a) b` is a refused operator (<()", () => {
    expectRefused("diff <(a) b", "a refused operator (<(): diff <(a) b");
  });

  it("allow1 AC-2: `cat <<E` is a refused operator (<<)", () => {
    expectRefused("cat <<E", "a refused operator (<<): cat <<E");
  });

  it("allow1 AC-2: `pnpm test |& grep x` is a refused operator (|&)", () => {
    expectRefused("pnpm test |& grep x", "a refused operator (|&): pnpm test |& grep x");
  });

  it("allow1 AC-2: `pnpm test >|x` is a refused operator (>|)", () => {
    expectRefused("pnpm test >|x", "a refused operator (>|): pnpm test >|x");
  });

  it("allow1 AC-2: `pnpm test &&` is an empty part", () => {
    expectRefused("pnpm test &&", "an empty part: pnpm test &&");
  });

  it("allow1 AC-2: `; true` is an empty part", () => {
    expectRefused("; true", "an empty part: ; true");
  });

  it("allow1 AC-2: `pnpm test >` is a redirect with no target", () => {
    expectRefused("pnpm test >", "a redirect with no target: pnpm test >");
  });

  it("allow1 AC-2: `pnpm test > /tmp/x` is a redirect outside the repository", () => {
    expectRefused("pnpm test > /tmp/x", "a redirect outside the repository: pnpm test > /tmp/x");
  });

  it("allow1 AC-2: `true > '/tmp/x'` is a redirect outside the repository (a quote in the target)", () => {
    expectRefused("true > '/tmp/x'", "a redirect outside the repository: true > '/tmp/x'");
  });

  it("allow1 AC-2: `pnpm vitest run a>/tmp/x` is a redirect outside the repository", () => {
    expectRefused("pnpm vitest run a>/tmp/x", "a redirect outside the repository: pnpm vitest run a>/tmp/x");
  });

  it("allow1 AC-2: `> ../x` is a redirect outside the repository", () => {
    expectRefused("> ../x", "a redirect outside the repository: > ../x");
  });

  it("allow1 AC-2: `> ~/x` is a redirect outside the repository", () => {
    expectRefused("> ~/x", "a redirect outside the repository: > ~/x");
  });

  it("allow1 AC-2: `cd web && true > x` is a redirect outside the repository (a > after a cd part)", () => {
    expectRefused("cd web && true > x", "a redirect outside the repository: true > x");
  });

  it("allow1 AC-2: `> .claude/gates.json` is a redirect into .claude/ or .git/", () => {
    expectRefused("> .claude/gates.json", "a redirect into .claude/ or .git/: > .claude/gates.json");
  });

  it("allow1 AC-2: `> ./.Claude//bin/allowed` is a redirect into .claude/ or .git/ (any letter case)", () => {
    expectRefused("> ./.Claude//bin/allowed", "a redirect into .claude/ or .git/: > ./.Claude//bin/allowed");
  });

  it("allow1 AC-2: `> .git/hooks/pre-commit` is a redirect into .claude/ or .git/", () => {
    expectRefused("> .git/hooks/pre-commit", "a redirect into .claude/ or .git/: > .git/hooks/pre-commit");
  });

  it("allow1 AC-2: a 4001-character command is too long, with <text> cut to 500 characters and …", () => {
    const command = `pnpm test ${"a".repeat(4001 - "pnpm test ".length)}`;
    expect(command.length).toBe(4001);
    expectRefused(command, `too long: ${command.slice(0, 500)}…`);
  });

  it("allow1 AC-2: `>&1/../x` is a refused operator (>&): the digit is part of a file name, not a descriptor", () => {
    expectRefused("pnpm test >&1/../x", "a refused operator (>&): pnpm test >&1/../x");
  });

  it("allow1 AC-2: a digit inside a word stays in the word (`pnpm test2>x` is not `pnpm test`)", () => {
    expectRefused("pnpm test2>x", "not on the list: pnpm test2>x", ["pnpm test"]);
  });

  it("allow1 AC-2: an escape character in a refused part shows as ?", () => {
    expectRefused("true && x\u001by", "not on the list: x?y");
  });
});
