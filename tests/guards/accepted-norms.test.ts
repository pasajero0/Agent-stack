/** Brief 20, part 2: an accepted norm stays accepted, on the branch where a human accepted it. */
import { chmodSync, existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { git, workflows, put, repo, writes, type Play } from "../runner/cycle-fixtures.js";
import { cleanProjects, type Json } from "../runner/fixtures.js";
import { launch, resume, RID, stateOf } from "../runner/resume-fixtures.js";

afterEach(cleanProjects);

const ID2 = "r-20261216-150000";
const STEPS: Json[] = [{ step: "code", role: "implementer" }, { step: "norms", run: ["norms"] }, { step: "commit" }];
const NORMS = ".agents/accepted/norms.json";

const row = (value: number): string => `  maxFileLines       ${value}    limit 300    BROKEN  src/big.ts`;
const over = (file: string, now: number): string => `  over limit: ${file} base 280 now ${now} limit 300 broken`;
const old = (n: number): string => `  over limit: src/old${n}.ts base 400 now 400 limit 300 old debt`;

/** The fake health: it prints `lines`, ends with exit 1 when one says `SLO broken`, and writes a false line to health.jsonl, as a role could. */
function health(dir: string, lines: string[]): void {
  // A file of a broken `over limit:` line is a file of the work tree (the program reads no other); the repository holds it.
  const made = lines.flatMap((l) => /over limit: (\S+) base .* broken$/.exec(l)?.[1] ?? []).filter((f) => !existsSync(join(dir, f)));
  for (const f of made) put(dir, f, "x\n");
  if (made.length > 0) {
    git(dir, "add", "-f", "--", ...made);
    git(dir, "commit", "-q", "-m", "chore: files of the norms");
  }
  const exit = lines.some((l) => l.includes("SLO broken")) ? 1 : 0;
  const body = ["mkdir -p .claude/tmp", 'echo \'{"broken":["maxFileLines"],"overLimit":[{"file":"src/big.ts","now":999,"status":"broken"}]}\' >> .claude/tmp/health.jsonl', ...lines.map((l) => `echo "${l}"`), `exit ${exit}`].join("\n");
  put(dir, ".claude/bin/health", `#!/usr/bin/env bash\ncd "$(dirname "$0")/../.." || exit 2\n${body}\n`);
  chmodSync(join(dir, ".claude/bin/health"), 0o755);
}

const broken = (value = 450, file = "src/big.ts"): string[] => [
  "health vs main — 1 changed code file(s)",
  row(value),
  over(file, value),
  "SLO broken: maxFileLines — fix the code; if the growth is justified, record why in an ADR",
];

const normsRepo = (): string => repo({ workflows: workflows(STEPS) });
const accepted = (dir: string): Json => JSON.parse(readFileSync(join(dir, NORMS), "utf8")) as Json;

/** The first task: it stops with `norms`, a human accepts, and it is done. */
async function acceptedRun(dir: string, lines = broken()): Promise<void> {
  health(dir, lines);
  const first = await launch(dir, { implementer: [writes(dir)] });
  expect(first.answer.kind === "stop" && first.answer.name).toBe("norms");
  const r = await resume(dir, {}, { acceptNorm: "ADR 12: the file is one table" });
  expect(r.code).toBe(0);
}

/** Another task on the branch: it writes its own file, then the norms step runs. */
const second = (dir: string, plays: Play[] = [(call) => (put(dir, "second.txt", "2\n"), writes(dir, "2\n")(call))]) => launch(dir, { implementer: plays }, { id: ID2 });

describe("part 2, item 1: --accept-norm writes the accepted norms file", () => {
  it("part 2, item 1: it names the measure, the file, the value, the branch, the run, the reason and the time", async () => {
    const dir = normsRepo();
    await acceptedRun(dir);
    const file = accepted(dir);
    expect(file.accepted).toHaveLength(1);
    expect(file.accepted[0]).toMatchObject({ name: "maxFileLines", file: "src/big.ts", value: 450, branch: "feat/x", run: RID, reason: "ADR 12: the file is one table" });
    expect(file.accepted[0].time).toMatch(/^\d{4}-\d{2}-\d{2}T/);
  });

  it("part 2, item 1: the values come from the output of the script, never from health.jsonl, which a role can write", async () => {
    const dir = normsRepo();
    await acceptedRun(dir, broken(450));
    expect(JSON.stringify(accepted(dir))).not.toContain("999");
  });

  it("part 2, item 1: a measure with no file (a dependency count) is accepted by its name and value", async () => {
    const dir = normsRepo();
    await acceptedRun(dir, ["  newDependencies   2      limit 0      BROKEN  zod", "SLO broken: newDependencies — fix"]);
    expect(accepted(dir).accepted).toEqual([expect.objectContaining({ name: "newDependencies", value: 2 })]);
    expect(accepted(dir).accepted[0]).not.toHaveProperty("file");
  });

  it("part 2, item 1: every broken line is read, also when the output is longer than the tail the step keeps", async () => {
    const dir = normsRepo();
    const lines = [
      "health vs main — 60 changed code file(s)",
      row(450),
      over("src/big.ts", 450),
      over("src/other.ts", 380),
      ...Array.from({ length: 70 }, (_, i) => old(i)),
      "SLO broken: maxFileLines — fix the code",
    ];
    await acceptedRun(dir, lines);
    expect(accepted(dir).accepted.map((a: Json) => `${a.file}:${a.value}`).sort()).toEqual(["src/big.ts:450", "src/other.ts:380"]);
  });

  it("part 2, item 1: nothing is broken now: the human is told, and nothing is written", async () => {
    const dir = normsRepo();
    health(dir, broken());
    await launch(dir, { implementer: [writes(dir)] });
    health(dir, ["health vs main — 0 changed code file(s)"]);
    const r = await resume(dir, {}, { acceptNorm: "reason" });
    expect(r.code).toBe(1);
    expect(r.text).toContain("no norm is broken");
    expect(existsSync(join(dir, NORMS))).toBe(false);
  });

  it("part 2, item 1: the run goes on with the step after norms: the work is committed", async () => {
    const dir = normsRepo();
    await acceptedRun(dir);
    expect(git(dir, "show", "--name-only", "--format=", "HEAD")).toContain("work.txt");
    expect(stateOf(dir)).toMatchObject({ status: "done" });
  });
});

describe("part 2, item 2: the norms step takes an accepted measure", () => {
  it("part 2, item 2: the next task on the branch passes, with a warning that names the file, the value and the reason", async () => {
    const dir = normsRepo();
    await acceptedRun(dir);
    const { answer } = await second(dir);
    expect(answer.kind).toBe("done");
    if (answer.kind !== "done") throw new Error("not done");
    const warning = answer.warnings.find((w) => w.includes("src/big.ts"));
    expect(warning).toContain("450");
    expect(warning).toContain("ADR 12: the file is one table");
    expect(answer.steps.find((s) => s.step === "norms")).toMatchObject({ outcome: "ok" });
  });

  it("part 2, item 2: a value that is smaller than the accepted one passes", async () => {
    const dir = normsRepo();
    await acceptedRun(dir);
    health(dir, broken(400));
    expect((await second(dir)).answer.kind).toBe("done");
  });

  it("part 2, item 2: a file that grew by one line stops again", async () => {
    const dir = normsRepo();
    await acceptedRun(dir);
    health(dir, broken(451));
    const { answer } = await second(dir);
    expect(answer.kind === "stop" && answer.name).toBe("norms");
  });

  it("part 2, item 2: a new file that is over the limit stops", async () => {
    const dir = normsRepo();
    await acceptedRun(dir);
    health(dir, broken(450, "src/another.ts"));
    expect((await second(dir)).answer.kind === "stop").toBe(true);
  });

  it("part 2, item 2: a new measure that is broken stops, also when the old one is accepted", async () => {
    const dir = normsRepo();
    await acceptedRun(dir);
    health(dir, [...broken().slice(0, 3), "  newDependencies   1      limit 0      BROKEN  zod", "SLO broken: maxFileLines newDependencies — fix"]);
    const { answer } = await second(dir);
    expect(answer.kind === "stop" && answer.name).toBe("norms");
  });

  it("part 2, item 2: on another branch the acceptance does not count", async () => {
    const dir = normsRepo();
    await acceptedRun(dir);
    git(dir, "checkout", "-q", "-b", "feat/y");
    const { answer } = await second(dir);
    expect(answer.kind === "stop" && answer.name).toBe("norms");
  });

  it("part 2, item 2: a run with no accepted norm stops as before", async () => {
    const dir = normsRepo();
    health(dir, broken());
    const { answer } = await launch(dir, { implementer: [writes(dir)] });
    expect(answer.kind === "stop" && answer.name).toBe("norms");
  });
});

describe("part 2, item 3: an accepted norms file that cannot be used accepts nothing", () => {
  for (const [what, text] of [
    ["not JSON", "{ not json"],
    ["another shape", JSON.stringify({ accepted: "all of them" })],
    ["an entry of another shape", JSON.stringify({ version: 1, accepted: [{ name: "maxFileLines", value: "big" }] })],
  ] as const) {
    it(`part 2, item 3: ${what}: the stop says so, and the norm is not accepted`, async () => {
      const dir = normsRepo();
      await acceptedRun(dir);
      put(dir, NORMS, text);
      const { answer } = await second(dir);
      expect(answer.kind).toBe("stop");
      if (answer.kind !== "stop") throw new Error("not a stop");
      expect(answer.name).toBe("norms");
      expect(answer.reason).toContain("accepted norms");
      expect(answer.reason).toContain("cannot be read");
    });
  }

  it("part 2, item 3: --accept-norm with a file that cannot be read is refused, and the file stays", async () => {
    const dir = normsRepo();
    health(dir, broken());
    await launch(dir, { implementer: [writes(dir)] });
    put(dir, NORMS, "{ not json");
    const r = await resume(dir, {}, { acceptNorm: "reason" });
    expect(r.code).toBe(1);
    expect(r.text).toContain("cannot be read");
    expect(readFileSync(join(dir, NORMS), "utf8")).toBe("{ not json");
  });
});
