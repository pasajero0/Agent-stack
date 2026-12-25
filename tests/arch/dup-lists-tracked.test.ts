import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";

const mod = (await import(new URL("../../scripts/arch/dup-lists.mjs", import.meta.url).href)) as {
  scanDupLists: (root: string) => { count: number; pairs: [string, string, string[]][] };
};

let tmp = "";
afterEach(() => {
  if (tmp) rmSync(tmp, { recursive: true, force: true });
  tmp = "";
});

/** git in `cwd` with no GIT_* variable, so it acts on that folder only. */
function git(cwd: string, args: string[]): void {
  const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith("GIT_")));
  const r = spawnSync("git", args, { cwd, env, encoding: "utf8" });
  if (r.status !== 0) throw new Error(`git ${args.join(" ")}: ${r.stderr}`);
}

function write(root: string, file: string, text: string): void {
  mkdirSync(dirname(join(root, file)), { recursive: true });
  writeFileSync(join(root, file), text);
}

describe("dup-lists reads only tracked files", () => {
  it("a list in a file that git does not track makes no pair", () => {
    tmp = mkdtempSync(join(tmpdir(), "dup-tracked-"));
    git(tmp, ["init", "-q"]);
    write(tmp, "src/a.ts", `export const A = ["x", "y", "z"];\n`);
    write(tmp, ".claude/gates.json", `{"k": ["x", "y", "z"]}\n`);
    git(tmp, ["add", "src/a.ts"]);
    expect(mod.scanDupLists(tmp).count).toBe(0);

    git(tmp, ["add", "-f", ".claude/gates.json"]);
    expect(mod.scanDupLists(tmp).pairs).toEqual([[".claude/gates.json", "src/a.ts", ["x", "y", "z"]]]);
  });
});
