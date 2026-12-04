import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

type Decide = (files: string[]) => boolean;
const scriptPath = "../../scripts/ci-full.mjs";
const { decideFull } = (await import(scriptPath)) as { decideFull: Decide };

describe("ci-full", () => {
  it("Q1 AC-1: only Markdown and docs files give false", () => {
    expect(decideFull(["README.md", "docs/a/b.png", "CHANGELOG.md"])).toBe(false);
  });

  it("Q1 AC-2: one code file gives true", () => {
    expect(decideFull(["README.md", "src/cli.ts"])).toBe(true);
  });

  it("Q1 AC-3: an empty list gives true", () => {
    expect(decideFull([])).toBe(true);
    expect(decideFull(["", "  "])).toBe(true);
  });

  it("Q1 AC-4: a folder named like docs, or a non-docs path, gives true", () => {
    expect(decideFull(["src/docs/x.ts"])).toBe(true);
    expect(decideFull(["docsx/a.txt"])).toBe(true);
  });

  it("Q1 AC-5: the script reads the list from stdin and prints true or false", () => {
    const script = fileURLToPath(new URL(scriptPath, import.meta.url));
    const run = (input: string) =>
      spawnSync(process.execPath, [script], { input, encoding: "utf8" }).stdout.trim();
    expect(run("docs/x.md\r\nREADME.md\r\n")).toBe("false");
    expect(run("docs/x.md\nsrc/a.ts\n")).toBe("true");
  });
});
