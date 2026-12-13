// dependency-cruiser rules: the layer rules of src/ and import cycles (ADR 0019).
// Replaces the table in scripts/arch/layers.mjs. Run: pnpm exec depcruise src --config .dependency-cruiser.cjs
// The arch-guard hook keeps its own rules in .claude/gates.json; this file does not change them.
// A type-only import is not counted (same as the old scanner), so every rule skips the "type-only" dependency type.
// New against the old scanner: the driver rules also cover files in sub-folders of a group (src/run/<layer>/<group>/sub/x.ts).
// New against the old scanner: import cycles are a check (rule no-circular).

const TYPE_ONLY = ["type-only"];
const LOCAL = ["local"]; // a file of this repo, inside src or outside it (npm and node: modules have other types)
const DRIVER_FILE = "^src/run/(?:core|adapters|blocks|flows|reports)/[^/]+/";

/** @type {import('dependency-cruiser').IConfiguration} */
module.exports = {
  forbidden: [
    {
      name: "helpers-take-nothing",
      comment: "helpers take nothing: a file in src/utils imports only helpers (src/utils, sub-folders too) and npm or node: modules",
      severity: "error",
      from: { path: "^src/utils/[^/]+$" },
      to: { pathNot: "^src/utils/", dependencyTypes: LOCAL, dependencyTypesNot: TYPE_ONLY },
    },
    {
      name: "shared-kernel-takes-only-helpers",
      comment: "shared kernel takes only helpers: a file in src/shared imports only src/utils, src/shared and npm or node: modules",
      severity: "error",
      from: { path: "^src/shared/[^/]+$" },
      to: { pathNot: "^src/(?:utils|shared)/", dependencyTypes: LOCAL, dependencyTypesNot: TYPE_ONLY },
    },
    {
      name: "installer-does-not-use-the-driver",
      comment: "installer does not use the driver: src/claude, detect, mcp, usage never import src/commands or src/run",
      severity: "error",
      from: { path: "^src/(?:claude|detect|mcp|usage)/[^/]+$" },
      to: { path: "^src/(?:commands|run)/", dependencyTypesNot: TYPE_ONLY },
    },
    {
      name: "driver-core-imports-core-only",
      comment: "driver core imports core only",
      severity: "error",
      from: { path: "^src/run/core/[^/]+/" },
      to: { path: "^src/run/(?:adapters|blocks|flows|reports)/[^/]+/", dependencyTypesNot: TYPE_ONLY },
    },
    {
      name: "driver-adapters-import-core-and-adapters",
      comment: "driver adapters import core and adapters",
      severity: "error",
      from: { path: "^src/run/adapters/[^/]+/" },
      to: { path: "^src/run/(?:blocks|flows|reports)/[^/]+/", dependencyTypesNot: TYPE_ONLY },
    },
    {
      name: "driver-blocks-import-core-adapters-and-own-block",
      comment: "driver blocks import core, adapters and their own block (the same group folder of blocks)",
      severity: "error",
      from: { path: "^src/run/blocks/([^/]+)/" },
      to: {
        path: "^src/run/(?:blocks|flows|reports)/[^/]+/",
        pathNot: "^src/run/blocks/$1/",
        dependencyTypesNot: TYPE_ONLY,
      },
    },
    {
      name: "driver-flows-import-core-adapters-blocks-and-flows",
      comment: "driver flows import core, adapters, blocks and flows",
      severity: "error",
      from: { path: "^src/run/flows/[^/]+/" },
      to: { path: "^src/run/reports/[^/]+/", dependencyTypesNot: TYPE_ONLY },
    },
    {
      name: "driver-reports-import-core-and-reports",
      comment: "driver reports import core and reports",
      severity: "error",
      from: { path: "^src/run/reports/[^/]+/" },
      to: { path: "^src/run/(?:adapters|blocks|flows)/[^/]+/", dependencyTypesNot: TYPE_ONLY },
    },
    {
      name: "driver-does-not-use-the-installer-or-the-entry",
      comment: "driver does not use the installer or the entry (DRIVER_OUTSIDE): no driver layer imports commands, claude, detect, mcp, usage",
      severity: "error",
      from: { path: DRIVER_FILE },
      to: { path: "^src/(?:commands|claude|detect|mcp|usage)(?:/|\\.ts$)", dependencyTypesNot: TYPE_ONLY },
    },
    {
      name: "no-circular",
      comment: "no import cycle that exists at run time: every step of the cycle must be a run-time import (a type-only step breaks it)",
      severity: "error",
      from: {},
      to: { circular: true, viaOnly: { dependencyTypesNot: TYPE_ONLY } },
    },
  ],
  options: {
    doNotFollow: { path: "node_modules" },
    // Read the source text, not the compiled output: `import { T }` of a type is still an import, as in the old scanner.
    tsPreCompilationDeps: true,
    tsConfig: { fileName: "tsconfig.json" },
    enhancedResolveOptions: {
      exportsFields: ["exports"],
      conditionNames: ["import", "require", "node", "default", "types"],
      extensions: [".ts", ".js", ".mjs", ".cjs", ".json"],
    },
  },
};
