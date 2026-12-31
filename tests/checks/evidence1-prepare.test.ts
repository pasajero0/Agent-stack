/** evidence1, planted.prepare: the step runs it in the result copy before the build and the Show command. */
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { pinPlatform } from "../claude/pin-platform.js";
import { git, put } from "../runner/cycle-fixtures.js";
import { cleanProjects, type Json } from "../runner/fixtures.js";
import { cleanFakes } from "../runner/role-fixtures.js";
import { cleanMarks, copiesLeft, evidenceProject, runEvidence, type EvidenceProject } from "./evidence-fixtures.js";

pinPlatform();

afterEach(() => {
  cleanProjects();
  cleanMarks();
  cleanFakes();
});

/** Commits `planted.prepare`, a `show.mjs` that needs `needed.txt` (made only by the preparation), and the end workflow. */
function project(prepare: string, over: { build?: string } = {}): EvidenceProject {
  const p = evidenceProject({ ...(over.build === undefined ? {} : { build: over.build }), allowed: ["node show.mjs", "node build.mjs"] });
  const file = join(p.dir, ".claude/gates.json");
  const gates = JSON.parse(readFileSync(file, "utf8")) as Json;
  put(p.dir, ".claude/gates.json", JSON.stringify({ ...gates, planted: { prepare } }));
  put(p.dir, "prepare.mjs", `import { writeFileSync } from "node:fs";\nwriteFileSync("needed.txt", "x");\n`);
  put(p.dir, "build.mjs", `import { existsSync } from "node:fs";\nprocess.exit(existsSync("needed.txt") ? 0 : 5);\n`);
  put(
    p.dir,
    "show.mjs",
    `import { existsSync, writeFileSync } from "node:fs";\nwriteFileSync(${JSON.stringify(p.mark)}, "ran");\nprocess.exit(existsSync("needed.txt") ? 0 : 1);\n`,
  );
  git(p.dir, "add", "-A");
  git(p.dir, "commit", "-q", "-m", "chore: prepare");
  return p;
}

describe("evidence1: planted.prepare", () => {
  it("evidence1 AC-3: planted.prepare runs in the copy before the build and the Show command", async () => {
    const p = project("node prepare.mjs", { build: "node build.mjs" });
    const r = await runEvidence(p);
    const step = r.steps.find((s) => s.step === "evidence");
    expect(step?.outcome).toBe("ok");
    expect(existsSync(p.mark)).toBe(true);
    expect(existsSync(join(p.dir, "needed.txt"))).toBe(false);
    expect(copiesLeft(p)).toEqual([]);
  });

  it("evidence1 AC-9: a red planted.prepare ends the step blocked and nothing else runs", async () => {
    const p = project("node -e 'process.exit(3)'", { build: "node build.mjs" });
    const r = await runEvidence(p);
    const step = r.steps.find((s) => s.step === "evidence");
    expect(step?.outcome).toBe("blocked");
    expect(step?.reason).toBe("evidence: the command planted.prepare failed in the result copy: exit 3");
    expect(existsSync(p.mark)).toBe(false);
    expect(r.file).toBeNull();
    expect(copiesLeft(p)).toEqual([]);
  });
});
