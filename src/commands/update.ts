/** The `update` command: it plans and applies the changes to an installed harness. */
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { detectHarnessParams } from "../detect/harness-params.js";
import {
  buildHarnessFiles,
  planUpdate,
  removeHarnessFiles,
  RoutingTemplateError,
  writeHarnessFiles,
  type UpdatePlan,
} from "../claude/harness.js";
import { CODE_BY_DEFAULT, CODE_BY_VALUES } from "../claude/gates.js";
import { isAgentStackProject } from "../claude/own-project.js";
import { missingSandboxTools, toolsLine } from "../claude/sandbox.js";
import { commandsOf } from "../claude/project-commands.js";
import { boardExists, defaultFiles, ensureAcceptedDir, installSwitchboard, schemaPlan, writeSchemas } from "../claude/switchboard-default.js";
import { laterCommandLines, unnamedLines } from "../claude/switchboard-missing.js";
import { banner, log } from "../utils/logger.js";
import { commandExists } from "../utils/shell.js";

/** `templatesDir`, `platform` and `exists` are test seams: where templates are read from, and the tools check. */
export async function updateCommand(
  options: {
    dryRun?: boolean;
    force?: boolean;
    templatesDir?: string;
    platform?: string;
    exists?: (cmd: string) => Promise<boolean>;
  } = {}
): Promise<void> {
  banner();

  const projectDir = process.cwd();
  if (!existsSync(join(projectDir, ".claude"))) {
    log.error("No .claude/ found. Run `agent-stack generate` to deploy the harness first.");
    process.exit(1);
  }

  const params = await detectHarnessParams(projectDir);
  const ownProject = isAgentStackProject(projectDir);
  let built;
  try {
    built = buildHarnessFiles(params, options.templatesDir, ownProject);
  } catch (e) {
    if (!(e instanceof RoutingTemplateError)) throw e;
    log.error(e.message);
    process.exit(1);
  }
  const plan = planUpdate(projectDir, built, { force: options.force, ownProject });
  const keys = plan.routingKeysAdded;
  const runChanges = plan.runKeysAdded.length ? `${plan.runKeysAdded.map((k) => `run.${k}`).join(", ")} added` : "";
  const missing = await missingSandboxTools(options.platform ?? process.platform, options.exists ?? commandExists);

  if (options.dryRun) {
    log.step("Harness update preview (dry run):");
    plan.created.forEach((p) => console.log(`  + ${p}`));
    plan.changed.forEach((p) => console.log(`  ~ ${p}`));
    plan.removed.forEach((p) => console.log(`  - ${p} (no longer part of the harness)`));
    plan.kept.forEach((p) =>
      console.log(
        p === ".claude/gates.json" && plan.routingAdded
          ? `  ~ ${p} (routing block added)`
          : p === ".claude/gates.json" && keys.length
            ? `  ~ ${p} (${keys.map((k) => `routing.${k}`).join(", ")} added)`
            : p === ".claude/gates.json" && runChanges
              ? `  ~ ${p} (${runChanges})`
              : p === ".claude/gates.json" && plan.schemaAdded
                ? `  ~ ${p} ($schema added)`
                : `  = ${p} (yours — kept)`
      )
    );
    plan.edited.forEach((p) => console.log(`  = ${p} (you changed it — kept; --force overwrites)`));
    if (!boardExists(projectDir)) defaultFiles(commandsOf(projectDir)).forEach((f) => console.log(`  + ${f.path}`));
    const schemas = schemaPlan(projectDir);
    schemas.created.forEach((p) => console.log(`  + ${p}`));
    schemas.changed.forEach((p) => console.log(`  ~ ${p}`));
    reportExtras(projectDir, plan, missing);
    console.log();
    log.dim(`  ${plan.unchanged} unchanged. rules/ and tmp/ are preserved (not emitter-owned).`);
    return;
  }

  log.step("Updating the Claude harness...");
  await writeHarnessFiles(projectDir, plan.gatesWithRouting ? [...plan.toWrite, plan.gatesWithRouting] : plan.toWrite);
  await removeHarnessFiles(projectDir, plan.removed);
  // A folder that is there is the human's: only a missing one gets the whole default.
  const schemas = schemaPlan(projectDir);
  for (const p of await installSwitchboard(projectDir)) log.success(p);
  // The schema folder is the package's: its files are written when missing or different, and only those are said.
  const written = await writeSchemas(projectDir);
  written.forEach((p) => log.success(p));
  await ensureAcceptedDir(projectDir);

  console.log();
  log.success(
    `Harness updated: ${plan.created.length + schemas.created.filter((p) => written.includes(p)).length} added, ` +
      `${plan.changed.length + schemas.changed.filter((p) => written.includes(p)).length} changed, ` +
      `${plan.removed.length} removed, ${plan.unchanged + schemas.unchanged} unchanged, ` +
      `${plan.kept.length + plan.edited.length} kept as yours.`
  );
  if (plan.routingAdded) log.dim("  added the routing block to .claude/gates.json");
  if (keys.length) log.dim(`  added ${keys.map((k) => `routing.${k}`).join(", ")} to .claude/gates.json`);
  if (plan.runKeysAdded.length) log.dim(`  added ${plan.runKeysAdded.map((k) => `run.${k}`).join(", ")} to .claude/gates.json`);
  if (plan.schemaAdded) log.dim("  added $schema to .claude/gates.json");
  log.dim(
    "  .claude/rules/, .claude/tmp/ and your seed files (CLAUDE.md, gates.json…) were left untouched" +
      (plan.routingAdded
        ? ", except the routing block added to gates.json."
        : keys.length
          ? ", except the routing keys added to gates.json."
          : ".")
  );
  plan.edited.forEach((p) => log.dim(`  kept ${p} — you changed it since it was deployed; --force overwrites`));
  reportExtras(projectDir, plan, missing);
}

/** The `codeBy` of gates.json, boxed; undefined when the file is missing, is not JSON or is not a JSON object. */
function readCodeBy(projectDir: string): { value: unknown } | undefined {
  const path = join(projectDir, ".claude", "gates.json");
  if (!existsSync(path)) return undefined;
  let parsed: unknown;
  try {
    parsed = JSON.parse(readFileSync(path, "utf-8"));
  } catch {
    return undefined;
  }
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) return undefined;
  return { value: (parsed as Record<string, unknown>).codeBy };
}

const isUnset = (v: unknown): boolean => v === undefined || v === null || v === "";

/** True when gates.json is a JSON object whose `codeBy` is missing, null or "". Any other case: false. */
function gatesLacksCodeBy(projectDir: string): boolean {
  const read = readCodeBy(projectDir);
  return read !== undefined && isUnset(read.value);
}

/** The JSON text of a set `codeBy` that the harness does not know (a non-text value counts); else undefined. */
function unknownCodeBy(projectDir: string): string | undefined {
  const read = readCodeBy(projectDir);
  if (read === undefined || isUnset(read.value)) return undefined;
  const known = (CODE_BY_VALUES as readonly unknown[]).includes(read.value);
  return known ? undefined : JSON.stringify(read.value);
}

function reportExtras(projectDir: string, plan: UpdatePlan, missingTools: readonly string[]): void {
  unnamedLines(projectDir).forEach((l) => log.dim(`  ${l}`));
  laterCommandLines(projectDir).forEach((l) => log.dim(`  ${l}`));
  plan.customHooks.forEach((h) => log.dim(`  kept your hook in settings.json — ${h}`));
  plan.customSettings.forEach((s) => log.dim(`  kept your setting in settings.json — ${s}`));
  plan.retiredHooks.forEach((h) => {
    const path = `.claude/hooks/${h}`;
    // The delete clause only when the file is there and update neither deletes it nor lists it as orphaned.
    const ask = existsSync(join(projectDir, path)) && !plan.removed.includes(path) && !plan.orphaned.includes(path);
    log.dim(`  dropped ${h} from settings.json — no longer part of the harness${ask ? `; delete ${path}` : ""}`);
  });
  plan.orphaned.forEach((p) =>
    log.dim(`  left ${p} — no longer part of the harness, but you changed it; delete it if unused`)
  );
  if (gatesLacksCodeBy(projectDir)) {
    log.warn(
      'gates.json has no codeBy, so only the runner edits code (agent-stack start). To let a chat edit code again, a human adds "codeBy": "anyone" to .claude/gates.json.'
    );
  }
  const found = unknownCodeBy(projectDir);
  if (found !== undefined) {
    log.warn(
      `gates.json has codeBy ${found}, which the harness does not know, so it is read as ${CODE_BY_DEFAULT}. Known values: ${CODE_BY_VALUES.join(", ")}.`
    );
  }
  if (plan.noHashes) {
    log.warn(
      "This harness predates file hashes, so your own edits cannot be told apart this time: every `~` file " +
        "is overwritten, hand edits included. Copy any you changed first. From the next update on, " +
        "files you change are kept."
    );
  }
  if (plan.gatesWarning) log.warn(plan.gatesWarning);
  if (plan.settingsUnreadable) {
    log.warn(".claude/settings.json is not valid JSON, so it was left as is. Fix it, then run update again.");
  }
  if (plan.readDenyWarning) log.warn(plan.readDenyWarning);
  plan.permissionLines.forEach((l) => log.warn(l));
  plan.sandboxLines.forEach((l) => (l.kind === "warn" ? log.warn(l.text) : log.dim(l.text)));
  if (missingTools.length > 0) log.warn(toolsLine(missingTools));
}
