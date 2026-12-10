import { execFileSync } from "../child-env.js";
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { cleanDeprecatedCommand } from "../../src/commands/clean-deprecated.js";
import { markedFiles, markReason, stillImported } from "../../src/run/adapters/env/deprecated.js";

let dir: string;
let lines: string[];

function sh(...args: string[]): string {
  return execFileSync("git", args, { cwd: dir, encoding: "utf8" }).trim();
}

function put(path: string, content: string): void {
  const full = join(dir, path);
  mkdirSync(dirname(full), { recursive: true });
  writeFileSync(full, content);
}

function commitAll(msg: string): void {
  sh("add", "-A");
  sh("commit", "-q", "-m", msg);
}

const run = (yes: boolean) => cleanDeprecatedCommand({ yes }, { projectDir: dir, out: (l) => lines.push(l) });

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "clean-dep-"));
  lines = [];
  sh("init", "-q", "-b", "main");
  sh("config", "user.email", "t@example.com");
  sh("config", "user.name", "T");
  sh("config", "commit.gpgsign", "false");
  put("keep.txt", "keep\n");
  put("old.txt", "@deprecated delete: replaced by keep.txt\nbody\n");
  put("src/gone.ts", "// @deprecated delete: unused helper\nexport const x = 1;\n");
  commitAll("chore: init");
});

afterEach(() => rmSync(dir, { recursive: true, force: true }));

describe("deprecated marks", () => {
  it("Q1 AC-1: only a first line that starts with the marker counts", () => {
    expect(markReason("@deprecated delete: no longer used")).toBe("no longer used");
    expect(markReason("// @deprecated delete: no longer used")).toBe("no longer used");
    expect(markReason("# @deprecated delete: x")).toBe("x");
    expect(markReason("see @deprecated delete: x")).toBeNull();
    expect(markReason("@deprecated use y instead")).toBeNull();
  });

  it("Q1 AC-1: a marker on a later line does not mark the file", () => {
    put("late.txt", "title\n@deprecated delete: late\n");
    expect(markedFiles(dir).map((m) => m.path)).toEqual(["old.txt", "src/gone.ts"]);
  });

  it("defect 143: after a #! line, the marker on the second line marks the file (LF, CRLF, BOM)", () => {
    expect(markReason("#!/usr/bin/env bash\n# @deprecated delete: old script")).toBe("old script");
    expect(markReason("#!/usr/bin/env node\r\n// @deprecated delete: old bin\r\nrun();\r\n")).toBe("old bin");
    expect(markReason("﻿#!/bin/sh\n# @deprecated delete: x\n")).toBe("x");
  });

  it("defect 143: after a #! line, only the second line can hold the marker", () => {
    expect(markReason("#!/bin/sh")).toBeNull();
    expect(markReason("#!/bin/sh\necho hi\n# @deprecated delete: late\n")).toBeNull();
    expect(markReason("#!/bin/sh @deprecated delete: x\necho hi\n")).toBeNull();
  });

  it("defect 143: a marked script that starts with #! is listed with its reason", () => {
    put("bin/old.sh", "#!/usr/bin/env bash\n# @deprecated delete: old script\necho hi\n");
    expect(markedFiles(dir)).toContainEqual({ path: "bin/old.sh", reason: "old script" });
  });

  it("Q1 AC-2: a relative import of a marked file is found, with or without the extension", () => {
    put("src/user.ts", 'import { x } from "./gone.js";\n');
    put("src/other.ts", 'import "./nothing.js";\n');
    expect([...stillImported(dir, markedFiles(dir))]).toEqual([["src/gone.ts", ["src/user.ts"]]]);
  });
});

describe("agent-stack clean-deprecated", () => {
  it("Q1 AC-2: without --yes it lists each file with its reason and removes nothing", async () => {
    expect(await run(false)).toBe(0);
    expect(lines).toContain("marked for deletion: old.txt — replaced by keep.txt");
    expect(lines).toContain("marked for deletion: src/gone.ts — unused helper");
    expect(existsSync(join(dir, "old.txt"))).toBe(true);
  });

  it("Q1 AC-2: with --yes it removes the files in one commit whose body names each file and reason; revert brings them back", async () => {
    const before = sh("rev-list", "--count", "HEAD");
    expect(await run(true), lines.join("\n")).toBe(0);
    expect(Number(sh("rev-list", "--count", "HEAD"))).toBe(Number(before) + 1);
    expect(existsSync(join(dir, "old.txt"))).toBe(false);
    expect(existsSync(join(dir, "src/gone.ts"))).toBe(false);
    expect(existsSync(join(dir, "keep.txt"))).toBe(true);
    expect(sh("log", "-1", "--format=%s")).toBe("chore: remove deprecated files");
    const body = sh("log", "-1", "--format=%b");
    expect(body).toContain("- old.txt: replaced by keep.txt");
    expect(body).toContain("- src/gone.ts: unused helper");
    sh("revert", "--no-edit", "HEAD");
    expect(existsSync(join(dir, "old.txt"))).toBe(true);
  });

  it("Q1 AC-3: --message replaces the header and the body stays", async () => {
    const msg = "chore(deps): remove deprecated files";
    expect(await cleanDeprecatedCommand({ yes: true, message: msg }, { projectDir: dir, out: (l) => lines.push(l) })).toBe(0);
    expect(sh("log", "-1", "--format=%s")).toBe(msg);
    expect(sh("log", "-1", "--format=%b")).toContain("- old.txt: replaced by keep.txt");
  });

  it("Q1 AC-3: a refused commit says that --message sets the header, and restores the files", async () => {
    const hook = join(dir, ".git/hooks/commit-msg");
    writeFileSync(hook, '#!/bin/sh\ngrep -q "^chore(" "$1" || { echo "scope required"; exit 1; }\n', { mode: 0o755 });
    expect(await run(true)).toBe(1);
    expect(lines.join("\n")).toContain("--message");
    expect(existsSync(join(dir, "old.txt"))).toBe(true);
    lines = [];
    const msg = "chore(deps): remove deprecated files";
    expect(await cleanDeprecatedCommand({ yes: true, message: msg }, { projectDir: dir, out: (l) => lines.push(l) }), lines.join("\n")).toBe(0);
    expect(existsSync(join(dir, "old.txt"))).toBe(false);
  });

  /** Refuses a body line over 100 characters, as commitlint's body-max-line-length does. */
  const limitBodyLines = () => {
    const check = 'process.exit(require("fs").readFileSync(process.argv[1], "utf8").split("\\n").some((l) => l.length > 100) ? 1 : 0)';
    writeFileSync(join(dir, ".git/hooks/commit-msg"), `#!/bin/sh\nexec "${process.execPath}" -e '${check}' "$1"\n`, { mode: 0o755 });
  };

  it.each(["long.txt", "z-long.txt"])(
    "defect 139: a 104-character reason is wrapped at spaces, onto lines indented by two spaces (%s)",
    async (name) => {
      const reason = `${"word ".repeat(20)}last`;
      expect(reason).toHaveLength(104);
      put(name, `@deprecated delete: ${reason}\n`);
      commitAll("chore: long");
      limitBodyLines();
      expect(await run(true), lines.join("\n")).toBe(0);
      const body = sh("log", "-1", "--format=%b").split("\n");
      expect(Math.max(...body.map((l) => l.length))).toBeLessThanOrEqual(100);
      const start = body.findIndex((l) => l.startsWith(`- ${name}: `));
      const end = body.findIndex((l, i) => i > start && l.startsWith("- "));
      const entry = body.slice(start, end === -1 ? body.length : end);
      expect(entry.length).toBeGreaterThan(1);
      expect(entry.slice(1).every((l) => /^ {2}\S/.test(l))).toBe(true);
      expect(entry.map((l) => l.trim()).join(" ")).toBe(`- ${name}: ${reason}`);
      expect(body.filter((l) => l.startsWith("- "))).toHaveLength(3);
    },
  );

  it("defect 139: only the reason is wrapped; a path with a tab and two spaces is kept as is", async () => {
    const name = `a\ttab  two ${"p".repeat(70)}.txt`;
    put(name, "@deprecated delete: replaced by keep.txt\n");
    commitAll("chore: odd name");
    limitBodyLines();
    expect(await run(true), lines.join("\n")).toBe(0);
    expect(sh("log", "-1", "--format=%b")).toContain(`- ${name}: replaced by\n  keep.txt`);
  });

  it("defect 139: if no reason word fits after the path, the reason starts on the next line", async () => {
    const name = `${"p".repeat(90)}.txt`;
    put(name, "@deprecated delete: replaced by keep.txt\n");
    commitAll("chore: long name");
    limitBodyLines();
    expect(await run(true), lines.join("\n")).toBe(0);
    expect(sh("log", "-1", "--format=%b")).toContain(`- ${name}:\n  replaced by keep.txt`);
  });

  it("defect 139: a single word longer than the limit is cut with an ellipsis", async () => {
    put("long.txt", `@deprecated delete: see ${"x".repeat(150)} now\n`);
    commitAll("chore: long");
    limitBodyLines();
    expect(await run(true), lines.join("\n")).toBe(0);
    const body = sh("log", "-1", "--format=%b");
    expect(body).toContain(`- long.txt: see\n  ${"x".repeat(97)}…\n  now`);
  });

  it("Q1 AC-2: it refuses on a dirty tree and removes nothing", async () => {
    put("keep.txt", "changed\n");
    expect(await run(true)).toBe(1);
    expect(lines.join("\n")).toContain("not clean");
    expect(existsSync(join(dir, "old.txt"))).toBe(true);
  });

  it("Q1 AC-2: it refuses when a marked file is still imported", async () => {
    put("src/user.ts", 'import { x } from "./gone.js";\n');
    commitAll("feat: use gone");
    const head = sh("rev-parse", "HEAD");
    expect(await run(true)).toBe(1);
    expect(lines.join("\n")).toContain("src/gone.ts is still imported by src/user.ts");
    expect(sh("rev-parse", "HEAD")).toBe(head);
    expect(existsSync(join(dir, "src/gone.ts"))).toBe(true);
  });

  it("Q1 AC-2: with no marked file it says so and commits nothing", async () => {
    sh("rm", "-q", "old.txt", "src/gone.ts");
    sh("commit", "-q", "-m", "chore: drop");
    const head = sh("rev-parse", "HEAD");
    expect(await run(true)).toBe(0);
    expect(lines).toEqual(["no file is marked for deletion"]);
    expect(sh("rev-parse", "HEAD")).toBe(head);
  });
});
