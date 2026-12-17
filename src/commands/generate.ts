/** The `generate` command: it writes the harness files into the repository. */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { emitHarness, RoutingTemplateError } from "../claude/harness.js";
import { warnNotRoot } from "../claude/repo-root.js";
import { missingSandboxTools, toolsLine } from "../claude/sandbox.js";
import { banner, log } from "../utils/logger.js";
import { commandExists, run } from "../utils/shell.js";
import { printNextSteps } from "./next-steps.js";

const NO_ALLOWED_WARNING =
  "Could not run .claude/bin/allowed --list (jq missing?), so run.allowedCommands was not written. " +
  "Install jq, then add run.allowedCommands to .claude/gates.json.";

/** Writes `allowed --list` into gates.json as run.allowedCommands (allow1 AC-4); false when the script cannot run. */
async function writeAllowedDefault(projectDir: string, env?: Record<string, string>): Promise<boolean> {
  const r = await run(join(projectDir, ".claude", "bin", "allowed"), ["--list"], { cwd: projectDir, env }).catch(() => null);
  if (!r || r.exitCode !== 0) return false;
  const path = join(projectDir, ".claude", "gates.json");
  try {
    const gates = JSON.parse(readFileSync(path, "utf-8")) as Record<string, unknown>;
    const prev = gates.run;
    const base = prev && typeof prev === "object" && !Array.isArray(prev) ? (prev as Record<string, unknown>) : {};
    gates.run = { ...base, allowedCommands: r.stdout === "" ? [] : r.stdout.split("\n") };
    writeFileSync(path, JSON.stringify(gates, null, 2) + "\n");
    return true;
  } catch {
    return false;
  }
}

/** `templatesDir`, `platform`, `exists` and `env` are test seams: where templates are read from, the tools check, and the PATH of `allowed`. */
export async function generateCommand(
  options: {
    force?: boolean;
    templatesDir?: string;
    platform?: string;
    exists?: (cmd: string) => Promise<boolean>;
    env?: Record<string, string>;
  } = {}
): Promise<void> {
  banner();

  const projectDir = process.cwd();

  if (existsSync(join(projectDir, ".claude")) && !options.force) {
    log.error(".claude/ already exists.");
    log.info("Run `agent-stack update` to refresh the harness (preserves rules/ and tmp/),");
    log.info("or pass --force to overwrite everything — including your gates.json, CLAUDE.md and settings.local.json.");
    process.exit(1);
  }

  log.step("Detecting project and generating the Claude harness...");
  let files;
  try {
    files = await emitHarness(projectDir, options.templatesDir);
  } catch (e) {
    if (!(e instanceof RoutingTemplateError)) throw e;
    log.error(e.message);
    process.exit(1);
  }

  const wrote = await writeAllowedDefault(projectDir, options.env);
  console.log();
  if (!wrote) log.warn(NO_ALLOWED_WARNING);
  log.success(`Generated ${files.length} harness file(s).`);
  await warnNotRoot(projectDir);
  const missing = await missingSandboxTools(options.platform ?? process.platform, options.exists ?? commandExists);
  if (missing.length > 0) log.warn(toolsLine(missing));
  printNextSteps();
}
