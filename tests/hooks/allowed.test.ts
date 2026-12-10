import { afterAll, describe, expect, it } from "vitest";
import { mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { spawnSync } from "../child-env.js";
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

interface Result {
  code: number | null;
  out: string;
  err: string;
}

/** Run the deployed `allowed` in `dir` with one argument. */
function run(dir: string, arg: string, env?: NodeJS.ProcessEnv): Result {
  const r = spawnSync("/bin/bash", [join(dir, ".claude/bin/allowed"), arg], { cwd: dir, encoding: "utf-8", env });
  return { code: r.status, out: r.stdout, err: r.stderr + (r.error ? `\nspawn error: ${r.error.message}` : "") };
}

function allowed(list: string[], command: string): Result {
  return run(repo(list), command);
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

/** The AC-3 list: entries a fixed refusal must win over. */
const AC3_LIST = ["bash scripts/x.sh", "node scripts/x.mjs", "python3 -m x", "pnpm test", "pnpm node"];

/** [command, <name>] for each AC-3 case. */
const FIXED: Array<[string, string]> = [
  ["eval x", "eval"],
  ["env x", "env"],
  ["xargs rm", "xargs"],
  [". ./x", "."],
  ["source x", "source"],
  ["exec x", "exec"],
  ["timeout 5 x", "timeout"],
  ["pnpm exec x", "pnpm exec"],
  ["pnpm dlx x", "pnpm dlx"],
  ["npx x", "npx"],
  ["find . -name x", "find"],
  ["bash -lc x", "bash -c"],
  ["bash '-c' x", "bash -c"],
  ["/bin/sh -c x", "sh -c"],
  ["node -e x", "node -e"],
  ['node "--eval" x', "node --eval"],
  ["node --eval=x", "node --eval"],
  ["node --import=x", "node --import"],
  ["node -r x", "node -r"],
  ["pnpm node -e x", "node -e"],
  ["pnpm x y", "pnpm x"],
  ["pnpm --dir . exec y", "pnpm exec"],
  ["python3 -c x", "python3 -c"],
  ["perl -E x", "perl -E"],
  ["ruby -e x", "ruby -e"],
  ["deno eval x", "deno eval"],
];

describe("allowed: fixed refusals (allow1 AC-3)", () => {
  for (const [command, name] of FIXED) {
    it(`allow1 AC-3: \`${command}\` is a refused command (${name}) under a wide list`, () => {
      expectRefused(command, `a refused command (${name}): ${command}`);
    });

    it(`allow1 AC-3: \`${command}\` is a refused command (${name}) also when the AC-3 entries are listed`, () => {
      expectRefused(command, `a refused command (${name}): ${command}`, AC3_LIST);
    });
  }

  it("allow1 AC-3: the AC-3 entries themselves allow their commands", () => {
    expectAllowed(AC3_LIST, "bash scripts/x.sh a && node scripts/x.mjs && python3 -m x -q && pnpm node y.js");
  });

  it("allow1 AC-3: the refusal line names the part that holds the fixed refusal", () => {
    expectRefused("pnpm test && eval x", "a refused command (eval): eval x");
  });

  const AWK = "awk 'END{exit NR>400}' src/run/adapters/process/leftovers.ts";

  it("allow1 AC-3: `awk '…'` with no awk entry is not on the list", () => {
    expectRefused(AWK, `not on the list: ${AWK}`);
  });

  it("allow1 AC-3: `awk '…'` with an awk entry is allowed", () => {
    expectAllowed([...WIDE, "awk"], AWK);
  });
});

/** A deployed harness with `commands` set and no `run.allowedCommands` (an old gates.json). */
function oldGates(commands: Record<string, string>): string {
  const dir = deployHarness();
  const gates = JSON.parse(readFileSync(join(dir, ".claude/gates.json"), "utf-8")) as { run?: { allowedCommands?: unknown } };
  // generate writes the run settings with defaults (quiet1); an old file is one with no allow list.
  expect(gates.run?.allowedCommands).toBeUndefined();
  patchGates(dir, { commands });
  return dir;
}

function expectList(dir: string, list: string[]): void {
  const r = run(dir, "--list");
  expect(r.code, r.out + r.err).toBe(0);
  expect(r.out).toBe(list.map((e) => `${e}\n`).join(""));
}

describe("allowed --list: the effective list (allow1 AC-4)", () => {
  it("allow1 AC-4: with no setting the default holds the parts of commands.test and commands.lint, then item 2", () => {
    const dir = oldGates({ test: "pnpm test:fast && pnpm test:slow", lint: "cd web && pnpm eslint {file}" });
    expectList(dir, ["pnpm test:fast", "pnpm test:slow", "cd web", "pnpm eslint", ...ITEM2]);
  });

  it("allow1 AC-4: the default takes commands.testFile, leaves out redirects, repeats and bad word lists", () => {
    const dir = oldGates({
      test: "pnpm test >/dev/null 2>&1 && pnpm test && true",
      lint: "pnpm",
      testFile: "CI=1 pnpm vitest run {file} -t x",
    });
    expectList(dir, ["pnpm test", "true", "CI=1 pnpm vitest run", ...ITEM2.filter((e) => e !== "true")]);
  });

  it("allow1 AC-4: the default of a fresh harness is commands.test, then item 2", () => {
    expectList(oldGates({ test: "pnpm test", lint: "" }), ["pnpm test", ...ITEM2]);
  });

  it("allow1 AC-4: the default list is the one the matcher uses", () => {
    const dir = oldGates({ test: "pnpm test:fast && pnpm test:slow", lint: "cd web && pnpm eslint {file}" });
    expect(run(dir, "pnpm test:slow -t x && .claude/bin/verify T1").code).toBe(0);
    const r = run(dir, "pnpm typecheck");
    expect(r.code).toBe(1);
    expect(r.out).toBe("refused: not on the list: pnpm typecheck\n");
  });

  it("allow1 AC-4: with the setting present --list prints run.allowedCommands as written", () => {
    expectList(repo(["pnpm test", "cd web", "true"]), ["pnpm test", "cd web", "true"]);
  });
});

describe("allowed: commands.generate (fix-1)", () => {
  it("fix-1: with no run.allowedCommands each generate command is allowed and an unknown one is refused", () => {
    const dir = deployHarness();
    const gates = JSON.parse(readFileSync(join(dir, ".claude/gates.json"), "utf-8")) as { run?: { allowedCommands?: unknown }; commands?: Record<string, unknown> };
    expect(gates.run?.allowedCommands).toBeUndefined();
    patchGates(dir, { commands: { ...(gates.commands ?? {}), generate: ["pnpm codemap", "node scripts/gen.mjs"] } });
    for (const command of ["pnpm codemap", "node scripts/gen.mjs"]) {
      const r = run(dir, command);
      expect(r.code, `${command}\n${r.out}${r.err}`).toBe(0);
      expect(r.out).toBe("");
    }
    const bad = run(dir, "pnpm unknown-thing");
    expect(bad.code).toBe(1);
    expect(bad.out).toBe("refused: not on the list: pnpm unknown-thing\n");
  });
});

/** A deployed harness whose gates.json gets `run.allowedCommands: value` exactly. */
function setting(value: unknown): string {
  const dir = deployHarness();
  patchGates(dir, { run: { allowedCommands: value } });
  return dir;
}

function expectCannotRead(dir: string, why: string, arg = "true"): void {
  const r = run(dir, arg);
  expect(r.code, r.out + r.err).toBe(2);
  expect(r.out).toBe("");
  expect(r.err).toBe(`allowed: ${why}\n`);
}

describe("allowed: a list that cannot be read (allow1 AC-5)", () => {
  for (const bad of ["eval", "bash -c", "a;b", "cd ..", "timeout 5", "pnpm", "node", "x*"]) {
    it(`allow1 AC-5: the entry \`${bad}\` is bad (exit 2)`, () => {
      expectCannotRead(setting(["pnpm test", bad]), `run.allowedCommands entry 2 is bad: ${bad}`);
    });
  }

  it("allow1 AC-5: a bad entry also stops --list", () => {
    expectCannotRead(setting(["eval"]), "run.allowedCommands entry 1 is bad: eval", "--list");
  });

  it("allow1 AC-5: an entry that holds a newline is bad, shown with ?", () => {
    expectCannotRead(setting(["pnpm test\neval x"]), "run.allowedCommands entry 1 is bad: pnpm test?eval x");
  });

  it("allow1 AC-5: an empty entry is bad", () => {
    expectCannotRead(setting(["true", "  "]), "run.allowedCommands entry 2 is bad: ");
  });

  for (const value of ["pnpm test", [1], { a: "b" }, ["true", null]]) {
    it(`allow1 AC-5: run.allowedCommands ${JSON.stringify(value)} is not an array of strings`, () => {
      expectCannotRead(setting(value), "run.allowedCommands is not an array of strings");
    });
  }

  it("allow1 AC-5: [] refuses every command as not on the list", () => {
    expectRefused("true", "not on the list: true", []);
    expectRefused(".claude/bin/verify T1", "not on the list: .claude/bin/verify T1", []);
    expect(run(repo([]), "--list")).toEqual({ code: 0, out: "", err: "" });
  });

  it("allow1 AC-5: no gates.json gives exit 2", () => {
    const dir = deployHarness();
    rmSync(join(dir, ".claude/gates.json"));
    expectCannotRead(dir, ".claude/gates.json is missing");
  });

  it("allow1 AC-5: a gates.json that is not JSON gives exit 2", () => {
    const dir = deployHarness();
    writeFileSync(join(dir, ".claude/gates.json"), "{");
    expectCannotRead(dir, ".claude/gates.json is not JSON");
  });

  it("allow1 AC-5: no jq on PATH gives exit 2", () => {
    const dir = deployHarness();
    const bin = join(dir, "fakebin");
    mkdirSync(bin);
    const dirname = spawnSync("/bin/bash", ["-c", "command -v dirname"], { encoding: "utf-8" }).stdout.trim();
    symlinkSync(dirname, join(bin, "dirname"));
    const r = run(dir, "true", { PATH: bin });
    expect(r.code, r.out + r.err).toBe(2);
    expect(r.err).toBe("allowed: jq not found\n");
  });
});

/** This repo's list (the Contract): 13 entries. */
const THIS_REPO = [
  "pnpm test",
  "pnpm typecheck",
  "pnpm vitest run",
  "pnpm test:procs",
  "pnpm test:fast",
  "pnpm test:slow",
  "pnpm build",
  ...ITEM2,
];

describe("allowed: speed", () => {
  it("20 calls on a 1000-character command end within 30 s", () => {
    let command = "pnpm vitest run";
    for (let n = 0; command.length < 1000; n++) command += ` tests/x${n}.test.ts`;
    command = command.slice(0, 1000);
    expect(command.length).toBe(1000);
    const dir = repo(THIS_REPO);
    const start = Date.now();
    for (let n = 0; n < 20; n++) {
      const r = run(dir, command);
      expect(r.code, r.out + r.err).toBe(0);
    }
    expect(Date.now() - start).toBeLessThan(30_000);
  }, 60_000);
});
