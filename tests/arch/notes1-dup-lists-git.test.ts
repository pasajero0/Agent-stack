import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { spawnSync } from "../child-env.js";

const dup = (await import(new URL("../../scripts/arch/dup-lists.mjs", import.meta.url).href)) as {
  scanDupLists: (root: string) => { count: number };
};
const core = (await import(new URL("../../scripts/arch/core.mjs", import.meta.url).href)) as {
  gitEnv: (base?: Record<string, string | undefined>) => Record<string, string | undefined>;
};

const dirs: string[] = [];
afterEach(() => {
  vi.unstubAllEnvs();
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

function temp(): string {
  const d = mkdtempSync(join(tmpdir(), "notes1-dup-"));
  dirs.push(d);
  return d;
}

function git(cwd: string, args: string[]): void {
  const r = spawnSync("git", args, { cwd, encoding: "utf8" });
  if (r.status !== 0) throw new Error(`git ${args.join(" ")}: ${r.stderr}`);
}

function write(root: string, file: string, text: string): void {
  mkdirSync(dirname(join(root, file)), { recursive: true });
  writeFileSync(join(root, file), text);
}

function repo(trackGates: boolean): string {
  const root = temp();
  git(root, ["init", "-q"]);
  write(root, "src/a.ts", `export const A = ["x", "y", "z"];\n`);
  write(root, ".claude/gates.json", `{"k": ["x", "y", "z"]}\n`);
  git(root, ["add", "src/a.ts"]);
  if (trackGates) git(root, ["add", "-f", ".claude/gates.json"]);
  return root;
}

describe("dup-lists git environment", () => {
  it("notes1 AC-4: gitEnv returns a copy of the base with no GIT_ variable", () => {
    expect(core.gitEnv({ GIT_DIR: "x", GIT_WORK_TREE: "y", PATH: "/bin", HOME: "/h" })).toEqual({ PATH: "/bin", HOME: "/h" });
  });

  it("notes1 AC-4: scanDupLists does not read the repository that GIT_DIR names", () => {
    const first = repo(false);
    const second = repo(true);
    vi.stubEnv("GIT_DIR", join(second, ".git"));
    expect(dup.scanDupLists(first).count).toBe(0);
  });

  it("notes1 AC-6: scanDupLists throws when the .git file points to a missing folder", () => {
    const root = temp();
    writeFileSync(join(root, ".git"), `gitdir: ${join(root, "missing")}\n`);
    expect(() => dup.scanDupLists(root)).toThrow(new RegExp(`^dup-lists: git ls-files failed in ${root.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`));
  });
});
