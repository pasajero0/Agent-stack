/** Rule of check configs and manifests: a task does not change what the checks run or which packages it uses. */
import { readFileSync } from "node:fs";
import { basename, join } from "node:path";
import { isRecord } from "../../utils/is-record.js";
import { existsOnRef, git } from "../../run/adapters/git/git.js";
import { globMatch } from "../../run/blocks/check/checks.js";
import { changedConfigs, isCheckConfig, isTestFile, kindOf } from "../../run/blocks/check/frozen-config.js";
import { isManifest, manifestChanges, named } from "../../run/blocks/check/frozen-manifest.js";
import type { WriteFindings } from "./types.js";

/**
 * More files that decide what the checks do. To be merged into frozen-config.ts when the old driver goes.
 * A pattern with `/` matches the whole path, any other the file name in any folder (as in the old list).
 */
const MORE_CONFIGS: readonly string[] = [
  "tsconfig*.json",
  ".dependency-cruiser.*",
  "knip.*",
  ".husky/*",
  "*/.husky/*",
  "lefthook.*",
  "commitlint.config.*",
  ".commitlintrc*",
  "vite.config.*",
  "vitest.setup.*",
  "jest.setup.*",
  ".mocharc.*",
  ".nycrc*",
  "setup.cfg",
  "pyproject.toml",
  ".npmrc",
];

export const isMoreConfig = (path: string): boolean => MORE_CONFIGS.some((g) => globMatch(g, g.includes("/") ? path : basename(path)));

/** The dependency sections of a manifest, as in frozen-manifest.ts (to be merged with it too). */
const DEP_SECTIONS: readonly (readonly string[])[] = [
  ["dependencies"], ["devDependencies"], ["optionalDependencies"], ["peerDependencies"], ["overrides"], ["resolutions"], ["pnpm", "overrides"],
];

function section(o: Record<string, unknown>, path: readonly string[]): Record<string, unknown> {
  let cur: unknown = o;
  for (const k of path) cur = isRecord(cur) ? cur[k] : undefined;
  return isRecord(cur) ? cur : {};
}

function parse(text: string): Record<string, unknown> {
  try {
    const v: unknown = JSON.parse(text);
    return isRecord(v) ? v : {};
  } catch {
    return {};
  }
}

/** What `manifestChanges` does not say: a script that is new, a dependency that is gone. */
function manifestMore(dir: string, base: string, path: string): string[] {
  const where = named(path);
  const now = parse(kindOf(join(dir, path)) === "file" ? readFileSync(join(dir, path), "utf8") : "{}");
  const before = parse(existsOnRef(dir, base, path) ? git(dir, ["show", `${base}:${path}`]).stdout : "{}");
  const out: string[] = [];
  const was = section(before, ["scripts"]);
  for (const name of Object.keys(section(now, ["scripts"]))) if (!Object.hasOwn(was, name)) out.push(`new script ${named(name)} in ${where}`);
  for (const key of DEP_SECTIONS) {
    const is = section(now, key);
    for (const name of Object.keys(section(before, key))) if (!Object.hasOwn(is, name)) out.push(`removed dependency ${named(name)} in ${where} (${key.join(".")})`);
  }
  return out;
}

/** The line for a check config that is not only a list of new test files. */
function configLine(dir: string, path: string, existed: boolean): string {
  if (!existed) return `new check config ${named(path)}`;
  if (kindOf(join(dir, path)) === "gone") return `deleted check config ${named(path)}`;
  return `changed check config ${named(path)} (now ${git(dir, ["hash-object", "--", path]).stdout.trim().slice(0, 7)})`;
}

/** A manifest that is new in the task and lies under testGlobs is a fixture project, not the manifest of this one. */
const isFixture = (dir: string, base: string, testGlobs: string[], path: string): boolean => isTestFile(testGlobs, path) && !existsOnRef(dir, base, path);

/** The check configs and package manifests among the changed paths; a config that only lists new test files passes with a warning. */
export function configChanges(dir: string, base: string, testGlobs: string[], diff: string[]): WriteFindings {
  const out: WriteFindings = { stops: [], warnings: [] };
  const configs = diff.filter(isCheckConfig);
  const old = configs.filter((p) => existsOnRef(dir, base, p));
  for (const p of configs.filter((c) => !old.includes(c))) out.stops.push(configLine(dir, p, false));
  for (const { path, files } of changedConfigs(dir, base, testGlobs, old)) {
    if (files === null) out.stops.push(configLine(dir, path, true));
    else out.warnings.push(`test config change passed: ${named(path)} lists new test file(s) ${files.map(named).join(", ")}`);
  }
  for (const p of diff.filter((c) => isMoreConfig(c) && !isCheckConfig(c))) out.stops.push(configLine(dir, p, existsOnRef(dir, base, p)));
  for (const p of diff.filter((m) => isManifest(m) && !isFixture(dir, base, testGlobs, m))) {
    out.stops.push(...manifestChanges(dir, base, p), ...manifestMore(dir, base, p));
  }
  return out;
}
