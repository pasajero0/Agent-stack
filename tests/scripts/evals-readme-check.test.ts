import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
// @ts-expect-error plain .mjs script without types
import { checkReadme } from "../../scripts/evals-readme-check.mjs";

const dir = mkdtempSync(join(tmpdir(), "evals-check-"));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

const COMMIT = "abcdef0123456789abcdef0123456789abcdef01";
let n = 0;

function fixture(opts: {
  agentStack?: string;
  dirty?: boolean;
  readmeVersion?: string;
  readmeCommit?: string;
  bare?: boolean;
}): string {
  const root = join(dir, `f${n++}`);
  mkdirSync(join(root, "evals", "results"), { recursive: true });
  writeFileSync(
    join(root, "evals", "results", "r.json"),
    JSON.stringify({ agentStack: opts.agentStack ?? "0.6.3", commit: COMMIT, dirty: opts.dirty ?? false, tasks: [] }),
  );
  const readme = join(root, "README.md");
  writeFileSync(
    readme,
    `# T\n\n- **What is checked:** 21/21 passed, on ${opts.readmeVersion ?? "0.6.3"}, commit ${opts.readmeCommit ?? "abcdef0"} —\n  [evals/results/r.json](evals/results/r.json).\n\nNext paragraph on 9.9.9.\n`,
  );
  if (!opts.bare) {
    writeFileSync(join(root, "package.json"), JSON.stringify({ version: "0.6.13" }));
    mkdirSync(join(root, "evals", "tasks"), { recursive: true });
  }
  return readme;
}

describe("evals-readme-check", () => {
  it("Q1 AC-1: a matching README and result file give no problem", () => {
    expect(checkReadme(fixture({}))).toEqual([]);
  });

  it("Q1 AC-2: a dirty result file is reported", () => {
    const e = checkReadme(fixture({ dirty: true })) as string[];
    expect(e).toHaveLength(1);
    expect(e[0]).toContain("dirty: true");
  });

  it("Q1 AC-3: a README version that is not the file's agentStack is reported", () => {
    const e = checkReadme(fixture({ readmeVersion: "0.6.2" })) as string[];
    expect(e).toHaveLength(1);
    expect(e[0]).toContain("0.6.2");
    expect(e[0]).toContain("0.6.3");
  });

  it("Q1 AC-4: a README that does not name the short commit is reported", () => {
    const e = checkReadme(fixture({ readmeCommit: "1234567" })) as string[];
    expect(e).toHaveLength(1);
    expect(e[0]).toContain("abcdef0");
  });

  function release(opts: { pkg: string; tasks: number; folders: number; agentStack: string }): string {
    const readme = fixture({ agentStack: opts.agentStack, readmeVersion: opts.agentStack });
    const root = join(readme, "..");
    writeFileSync(join(root, "package.json"), JSON.stringify({ version: opts.pkg }));
    writeFileSync(
      join(root, "evals", "results", "r.json"),
      JSON.stringify({
        agentStack: opts.agentStack,
        commit: COMMIT,
        dirty: false,
        tasks: Array.from({ length: opts.tasks }, (_, i) => ({ id: `t${i}` })),
      }),
    );
    for (let i = 0; i < opts.folders; i++) mkdirSync(join(root, "evals", "tasks", `t${i}`), { recursive: true });
    return readme;
  }

  it("K8 AC-1: a result from another major.minor than package.json is reported", () => {
    const e = checkReadme(release({ pkg: "0.6.13", agentStack: "0.5.4", tasks: 8, folders: 8 })) as string[];
    expect(e).toHaveLength(1);
    expect(e[0]).toContain("0.5.4");
    expect(e[0]).toContain("0.6.13");
  });

  it("K8 AC-2: a task count that differs from the folders in evals/tasks is reported", () => {
    const e = checkReadme(release({ pkg: "0.6.13", agentStack: "0.6.12", tasks: 7, folders: 8 })) as string[];
    expect(e).toHaveLength(1);
    expect(e[0]).toContain("7");
    expect(e[0]).toContain("8");
  });

  it("K8 AC-3: a result of the same major.minor and matching task count passes", () => {
    expect(checkReadme(release({ pkg: "0.6.13", agentStack: "0.6.12", tasks: 8, folders: 8 }))).toEqual([]);
  });

  it("K8 AC-4: a missing package.json and a missing evals/tasks/ are each reported by name", () => {
    const e = checkReadme(fixture({ bare: true })) as string[];
    expect(e).toHaveLength(2);
    expect(e.some((l) => l.includes("package.json is missing"))).toBe(true);
    expect(e.some((l) => l.includes("evals/tasks/ is missing"))).toBe(true);
  });

  it("Q1 AC-5: a README with no result link is reported", () => {
    const root = join(dir, "nolink");
    mkdirSync(root);
    writeFileSync(join(root, "README.md"), "# T\n");
    expect(checkReadme(join(root, "README.md"))).toHaveLength(1);
  });
});
