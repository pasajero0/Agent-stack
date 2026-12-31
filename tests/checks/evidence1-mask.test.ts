/** evidence1, Task 4: the clean, the masking and the cut of the output. */
import { afterEach, describe, expect, it, vi } from "vitest";
import { maskText } from "../../src/checks/evidence-mask.js";
import { git, put } from "../runner/cycle-fixtures.js";
import { cleanProjects } from "../runner/fixtures.js";
import { cleanFakes } from "../runner/role-fixtures.js";
import { cleanMarks, evidenceProject, runEvidence } from "./evidence-fixtures.js";

afterEach(() => {
  vi.unstubAllEnvs();
  cleanProjects();
  cleanMarks();
  cleanFakes();
});

/** Replaces `show.mjs` of the project with `source` and commits it. */
function showing(p: ReturnType<typeof evidenceProject>, source: string): void {
  put(p.dir, "show.mjs", source);
  git(p.dir, "add", "-A");
  git(p.dir, "commit", "-q", "-m", "test: show");
}

describe("evidence1: the clean and the cut", () => {
  it("evidence1 AC-11: the file keeps 50 lines, with no ESC, no CR, none over 300 characters, and the value masked", async () => {
    const value = "tok-".concat("abcdefghijklmnopqrstuvwxyz0123456789"); // 40 characters
    vi.stubEnv("EVIDENCE_TEST_TOKEN", value);
    const p = evidenceProject();
    showing(
      p,
      [
        `const v = process.env.EVIDENCE_TEST_TOKEN;`,
        `for (let i = 0; i < 60; i++) {`,
        `  if (i === 30) process.stdout.write("x".repeat(270) + v + "y".repeat(90) + "\\n");`,
        `  else if (i % 2) process.stdout.write("\\u001b[31mline " + i + "\\u001b[0m\\r\\n");`,
        `  else process.stdout.write("line " + i + "\\n");`,
        `}`,
        ``,
      ].join("\n"),
    );
    const r = await runEvidence(p);
    const file = r.file ?? "";
    const block = file.split("\n").slice(file.split("\n").findIndex((l) => l.startsWith("```")) + 1, file.split("\n").lastIndexOf("```"));
    expect(block).toHaveLength(50);
    expect(block[0]).toBe("line 10");
    expect(block[49]).toBe("line 59");
    expect(file).not.toContain("\u001b");
    expect(file).not.toContain("\r");
    expect(Math.max(...block.map((l) => l.length))).toBeLessThanOrEqual(300);
    expect(file).toContain("[masked: EVIDENCE_TEST_TOKEN]");
    expect(file).not.toContain(value);
    expect(file).not.toContain(value.slice(0, 20));
    expect(file).not.toContain(value.slice(20));
  });
});

const NAMES = ["TOKEN", "SECRET", "PASSWORD", "PASSWD", "KEY", "CREDENTIAL", "AUTH", "COOKIE"];
const VALUE = "v4lue-0123456789";

describe("evidence1: the masking", () => {
  it.each(NAMES)("evidence1 AC-12: the value of a variable named X_%s is masked", (word) => {
    const name = `evidence_x_${word.toLowerCase()}`;
    const m = maskText([`a ${VALUE} b`], `run ${VALUE}`, { [name]: VALUE });
    expect(m.lines).toEqual([`a [masked: ${name}] b`]);
    expect(m.command).toBe(`run [masked: ${name}]`);
    expect(m.count).toBe(2);
  });

  it("evidence1 AC-12: a short value and a variable with another name are not masked", () => {
    const m = maskText([`short1234 ${VALUE}`], "", { MY_TOKEN: "short12", PLAIN: VALUE });
    expect(m).toEqual({ lines: [`short1234 ${VALUE}`], command: "", count: 0 });
  });

  it.each([
    ["sk-ant-", "sk-ant-api03-abcDEF_123-xyz"],
    ["ghp_", "ghp_abcdefghijklmnopqrstuvwxyz0123"],
    ["gho_", "gho_abcdefghijklmnopqrstuvwxyz0123"],
    ["github_pat_", "github_pat_11ABCDEFG0abcdefghij_klmnop"],
    ["AKIA", "AKIAABCDEFGH01234567"],
    ["xoxb-", "xoxb-1234567890-abcdefghij"],
    ["Bearer ", "Bearer abcdefghij0123456789"],
  ])("evidence1 AC-12: the key form %s is masked", (_name, secret) => {
    const m = maskText([`before ${secret} after`], "", {});
    expect(m.lines).toEqual(["before [masked] after"]);
    expect(m.lines.join("")).not.toContain(secret);
    expect(m.count).toBe(1);
  });

  const BEGIN = "-----BEGIN RSA PRIVATE KEY-----";
  const END = "-----END RSA PRIVATE KEY-----";

  it.each([
    ["a whole key block", ["a", BEGIN, "AAAA", "BBBB", END, "z"], ["a", "[masked]", "[masked]", "[masked]", "[masked]", "z"]],
    ["a block whose BEGIN line is cut away", ["a", "AAAA", END, "z"], ["[masked]", "[masked]", "[masked]", "z"]],
    ["a block whose END line is cut away", ["a", BEGIN, "AAAA", "BBBB"], ["a", "[masked]", "[masked]", "[masked]"]],
  ])("evidence1 AC-12: %s is masked and counts one place", (_name, lines, want) => {
    const m = maskText(lines, "", {});
    expect(m.lines).toEqual(want);
    expect(m.count).toBe(1);
  });

  it("evidence1 AC-12: a block that lost both its lines is not masked", () => {
    const m = maskText(["AAAA", "BBBB"], "", {});
    expect(m).toEqual({ lines: ["AAAA", "BBBB"], command: "", count: 0 });
  });

  it("evidence1 AC-12: each line of a secret value with line breaks is masked", () => {
    const value = '{\n  "private_key": "abcdefghijkl",\n  "id": "x",\n  "token": "mnopqrstuvwx"\n}';
    const m = maskText(['"private_key": "abcdefghijkl",', "id x", '  "token": "mnopqrstuvwx"  '], "", { MY_CREDENTIAL: value });
    expect(m.lines.join("\n")).not.toContain("abcdefghijkl");
    expect(m.lines.join("\n")).not.toContain("mnopqrstuvwx");
    expect(m.lines[1]).toBe("id x");
    expect(m.count).toBe(2);
  });

  it("evidence1 AC-12: 50 lines of 10 000 characters take less than 2 s", () => {
    const lines = Array.from({ length: 50 }, () => "a".repeat(10_000));
    const start = Date.now();
    maskText(lines, "", { MY_TOKEN: VALUE });
    expect(Date.now() - start).toBeLessThan(2000);
  });

  it("evidence1 AC-12: a value in the Show command is masked in the file, the journal and the exit line", async () => {
    const value = "s3cretvalue12345";
    vi.stubEnv("EVIDENCE_TEST_SECRET", value);
    const command = `node show.mjs ${value}`;
    const p = evidenceProject({ show: `Show: ${command}`, allowed: [command] });
    const r = await runEvidence(p);
    const file = r.file ?? "";
    expect(file).toContain("[masked: EVIDENCE_TEST_SECRET]");
    expect(file).not.toContain(value);
    expect(file).toContain("masked places: 1");
    const line = JSON.stringify(r.lines.find((l) => l.step === "evidence"));
    expect(line).toContain("[masked: EVIDENCE_TEST_SECRET]");
    expect(line).not.toContain(value);
  });

  it("evidence1 AC-12: a value in commands.build is masked in the build line, the red reason, the journal and the count when the Show command is red", async () => {
    const value = "s3cretvalue12345";
    vi.stubEnv("EVIDENCE_TEST_SECRET", value);
    const build = `node build.mjs ${value}`;
    const p = evidenceProject({ build, allowed: [build, "node show.mjs"] });
    put(p.dir, "build.mjs", "process.exit(0);\n");
    showing(p, `console.log("show saw " + process.env.EVIDENCE_TEST_SECRET);\nprocess.exit(1);\n`);
    const r = await runEvidence(p);
    const step = r.steps.find((s) => s.step === "evidence");
    expect(step?.outcome).toBe("red");
    const reason = step?.reason ?? "";
    expect(reason.split("\n")[0]).toBe("evidence: `node show.mjs` exited 1; the plan expects 0");
    expect(reason).toContain("[masked: EVIDENCE_TEST_SECRET]");
    expect(reason).not.toContain(value);
    const file = r.file ?? "";
    expect(file).toContain("Build: `node build.mjs [masked: EVIDENCE_TEST_SECRET]` · exit 0");
    expect(file).not.toContain(value);
    // One place in the build command and one in the output of the Show command.
    expect(file).toContain("masked places: 2");
    const line = JSON.stringify(r.lines.find((l) => l.step === "evidence"));
    expect(line).toContain("node build.mjs [masked: EVIDENCE_TEST_SECRET]");
    expect(line).not.toContain(value);
  });
});
