/** The defaults of the `hidden` key in run-config.ts and in the schema are the same (the comment in run-config.ts says a test compares them). */
import { afterEach, describe, expect, it } from "vitest";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { hiddenSettings } from "../../src/switchboard/run-config.js";

const ROOT = fileURLToPath(new URL("../..", import.meta.url));
const dirs: string[] = [];

afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

interface HiddenSchema {
  properties: { hidden: { properties: Record<string, { default?: unknown }> } };
}

describe("the defaults of hidden in the schema", () => {
  it("hidden defaults: hidden.command and hidden.dir of the schema equal hiddenSettings of a project without the key", () => {
    const schema = JSON.parse(readFileSync(join(ROOT, "templates/claude/gates.schema.json"), "utf8")) as HiddenSchema;
    const dir = mkdtempSync(join(tmpdir(), "hidden-defaults-"));
    dirs.push(dir);
    mkdirSync(join(dir, ".claude"), { recursive: true });
    writeFileSync(join(dir, ".claude", "gates.json"), "{}\n");
    const props = schema.properties.hidden.properties;
    expect({ command: props["command"]?.default, dir: props["dir"]?.default }).toEqual(hiddenSettings(dir));
  });
});
