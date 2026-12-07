import { execFileSync, spawnSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import tsupConfig from "../../tsup.config.js";

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), "..", "..");

/**
 * Q1: the dev tools after the update (commitlint 21, tsup 9). The build goes to a temp folder under node_modules, so
 * the repo's dist/ stays as it is for other tests, and dist/index.js still finds its packages in node_modules.
 */
describe("Q1: build and commit tools after the update", () => {
  let out = "";

  beforeAll(() => {
    const cache = join(repoRoot, "node_modules", ".cache");
    mkdirSync(cache, { recursive: true });
    out = mkdtempSync(join(cache, "q1-toolchain-"));
  });

  afterAll(() => {
    if (out) rmSync(out, { recursive: true, force: true });
  });

  it("Q1: tsup.config.ts targets node22, to match engines.node >=22.13", () => {
    const config = tsupConfig as { target?: unknown };
    expect(config.target).toBe("node22");
  });

  it("Q1: the build writes dist/index.js and dist/index.d.ts, and bin/cli.mjs --help works", () => {
    const dist = join(out, "dist");
    // The same config `pnpm build` runs (`tsup`), with only the output folder changed.
    execFileSync("pnpm", ["exec", "tsup", "--out-dir", dist], { cwd: repoRoot, stdio: "pipe" });
    expect(existsSync(join(dist, "index.js"))).toBe(true);
    expect(existsSync(join(dist, "index.d.ts"))).toBe(true);

    // bin/cli.mjs imports ../dist/index.js: a copy next to the temp dist runs the new build. The build reads
    // mcp/catalog.json and templates/ from the package root, so the temp root links to the repo's folders.
    mkdirSync(join(out, "bin"));
    copyFileSync(join(repoRoot, "bin", "cli.mjs"), join(out, "bin", "cli.mjs"));
    for (const d of ["mcp", "templates"]) symlinkSync(join(repoRoot, d), join(out, d));
    const help = spawnSync(process.execPath, [join(out, "bin", "cli.mjs"), "--help"], { encoding: "utf8" });
    expect(help.status, help.stderr).toBe(0);
    expect(help.stdout).toContain("Usage:");
  }, 120_000);

  /** Runs the husky commit-msg hook on a message file, as git does. */
  function commitMsgHook(message: string): number | null {
    const file = join(out, `msg-${Math.random().toString(36).slice(2)}`);
    writeFileSync(file, `${message}\n`);
    return spawnSync("sh", [join(repoRoot, ".husky", "commit-msg"), file], { cwd: repoRoot, encoding: "utf8" }).status;
  }

  it("Q1: the commit-msg hook passes a Conventional Commits message", () => {
    expect(commitMsgHook("chore(deps): update commitlint to 21 and tsup to 9")).toBe(0);
  }, 60_000);

  it("Q1: the commit-msg hook fails a message without a type", () => {
    expect(commitMsgHook("updated some stuff")).not.toBe(0);
  }, 60_000);

  it("defect 132: the commit-msg hook passes the scope task and the old scope it replaced", () => {
    expect(commitMsgHook("fix(quick): a commit made before ADR 0015")).toBe(0);
    expect(commitMsgHook("fix(task): a commit of a task run")).toBe(0);
  }, 60_000);

  it("Q1: the commit-msg hook fails a scope this repo does not know", () => {
    expect(commitMsgHook("chore(nope): update commitlint")).not.toBe(0);
  }, 60_000);
});
