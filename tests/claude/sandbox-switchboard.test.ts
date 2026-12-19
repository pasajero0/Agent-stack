/** The fourth harness path, `./.agents/switchboard`: a project made before it gets it on `update`; a removed one stays removed. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { generateCommand } from "../../src/commands/generate.js";
import { updateCommand } from "../../src/commands/update.js";
import { EXPECTED_HARNESS_WRITE_PATHS } from "./harness-paths.js";
import { pinPlatform } from "./pin-platform.js";

pinPlatform();

/** A deliberate subset: what a project made before the switchboard path had. */
const OLD = ["./.claude/gates.json", "./.claude/bin", "./CLAUDE.md"];
const ALL = [...EXPECTED_HARNESS_WRITE_PATHS];
/** What `update` adds to such a project. */
const ADDED = ALL.filter((p) => !OLD.includes(p));
const FOURTH = "./.agents/switchboard";
const WITHOUT_FOURTH = ALL.filter((p) => p !== FOURTH);
const COLOUR = new RegExp("\\u001b\\[[0-9;]*m", "g");

const dirs: string[] = [];
let project: string;
let printed: string[];

const path = (rel: string): string => join(project, ".claude", rel);
const readJson = (rel: string): Record<string, unknown> => JSON.parse(readFileSync(path(rel), "utf-8")) as Record<string, unknown>;
const write = (rel: string, value: unknown): void => writeFileSync(path(rel), JSON.stringify(value, null, 2) + "\n");

function capture(): void {
  printed = [];
  const grab = (...a: unknown[]): void => {
    printed.push(a.map(String).join(" ").replace(COLOUR, ""));
  };
  vi.spyOn(console, "log").mockImplementation(grab);
  vi.spyOn(console, "error").mockImplementation(grab);
  vi.spyOn(console, "warn").mockImplementation(grab);
}

const warnings = (): string[] => printed.filter((l) => l.startsWith("⚠ ")).map((l) => l.slice(2));
const fsOf = (): Record<string, unknown> => (readJson("settings.json").sandbox as { filesystem: Record<string, unknown> }).filesystem;
const manifestSandbox = (): Record<string, unknown> => readJson(".harness.json").generatedSandbox as Record<string, unknown>;

/** settings.json and the record of the manifest, both set to `settings` and `record`. */
function setLists(settings: string[], record: string[]): void {
  const s = readJson("settings.json");
  const sandbox = s.sandbox as { filesystem: Record<string, unknown> };
  write("settings.json", { ...s, sandbox: { ...sandbox, filesystem: { ...sandbox.filesystem, denyWrite: settings } } });
  const m = readJson(".harness.json");
  write(".harness.json", { ...m, generatedSandbox: { ...(m.generatedSandbox as Record<string, unknown>), denyWrite: record } });
}

describe("the fourth harness path", () => {
  beforeEach(async () => {
    project = mkdtempSync(join(tmpdir(), "sandbox-switchboard-"));
    dirs.push(project);
    vi.spyOn(process, "cwd").mockReturnValue(project);
    capture();
    await generateCommand();
    vi.spyOn(process, "exit").mockImplementation((code?: string | number | null) => {
      throw new Error(`process.exit(${String(code)})`);
    });
    capture();
  });
  afterEach(() => {
    vi.restoreAllMocks();
    for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
  });

  it("a project made before it (three entries, three recorded) gets the fourth in both, with no warning", async () => {
    setLists(OLD, OLD);
    await updateCommand();
    expect(fsOf().denyWrite).toEqual([...OLD, ...ADDED]);
    expect(manifestSandbox().denyWrite).toEqual([...OLD, ...ADDED]);
    expect(warnings()).toEqual([]);
  });

  it("the user removed it after it was recorded: update keeps it removed and warns", async () => {
    setLists(WITHOUT_FOURTH, ALL);
    await updateCommand();
    expect(fsOf().denyWrite).toEqual(WITHOUT_FOURTH);
    expect(warnings()).toEqual([`${FOURTH} is writable by Bash inside the sandbox: it is not in sandbox.filesystem.denyWrite`]);
  });
});
