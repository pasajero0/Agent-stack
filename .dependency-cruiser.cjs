// dependency-cruiser rules: the layer rules of src/ and import cycles (ADR 0019).
// Run: pnpm exec depcruise src --config .dependency-cruiser.cjs
// The arch-guard hook keeps its own rules in .claude/gates.json; this file does not change them.
// A type-only import is not counted, so every rule skips the "type-only" dependency type.
// Import cycles are a check too (rule no-circular).

const TYPE_ONLY = ["type-only"];
const LOCAL = ["local"]; // a file of this repo, inside src or outside it (npm and node: modules have other types)
// The six folders of the runner (brief 21): one block of the map is one folder of src/.
// Who may import whom as a run-time value (a type-only import is free). Every folder may also use src/adapters, src/utils and
// src/shared. The runner never imports roles: the command hands them in.
const LINE_ARROWS = [
  { folder: "runner", name: "runner-takes-checks-guards-journal-and-switchboard", takes: ["checks", "guards", "journal", "switchboard"] },
  { folder: "checks", name: "checks-take-guards-and-switchboard", takes: ["guards", "switchboard"] },
  { folder: "guards", name: "guards-take-switchboard", takes: ["switchboard"] },
  { folder: "roles", name: "roles-take-guards-and-switchboard", takes: ["guards", "switchboard"] },
  { folder: "journal", name: "journal-takes-switchboard", takes: ["switchboard"] },
  { folder: "switchboard", name: "switchboard-takes-only-adapters-helpers-and-shared", takes: [] },
];

function lineFolderRules() {
  return LINE_ARROWS.map(({ folder, name, takes }) => {
    const own = [folder, ...takes].join("|");
    const list = takes.length > 0 ? takes.join(", ") + ", " : "";
    return {
      name,
      comment: `${folder} takes ${takes.length > 0 ? takes.join(", ") : "nothing of the runner"}: src/${folder}/** imports src/${folder}, ${list}src/adapters, src/utils and src/shared`,
      severity: "error",
      from: { path: `^src/${folder}/` },
      to: { path: "^src/", pathNot: [`^src/(?:${own}|utils|shared|adapters)/`], dependencyTypesNot: TYPE_ONLY },
    };
  });
}

/** @type {import('dependency-cruiser').IConfiguration} */
module.exports = {
  forbidden: [
    {
      name: "helpers-take-nothing",
      comment: "helpers take nothing: src/utils/* imports only helpers",
      severity: "error",
      from: { path: "^src/utils/[^/]+$" },
      to: { pathNot: "^src/utils/", dependencyTypes: LOCAL, dependencyTypesNot: TYPE_ONLY },
    },
    {
      name: "shared-kernel-takes-only-helpers",
      comment: "shared kernel takes only helpers: src/shared/* imports only src/utils and src/shared",
      severity: "error",
      from: { path: "^src/shared/[^/]+$" },
      to: { pathNot: "^src/(?:utils|shared)/", dependencyTypes: LOCAL, dependencyTypesNot: TYPE_ONLY },
    },
    {
      name: "adapters-take-only-adapters-helpers-and-shared",
      comment: "adapters take only adapters, helpers and shared: src/adapters/** imports only src/adapters, src/utils and src/shared",
      severity: "error",
      from: { path: "^src/adapters/" },
      to: { pathNot: "^src/(?:adapters|utils|shared)/", dependencyTypes: LOCAL, dependencyTypesNot: TYPE_ONLY },
    },
    {
      name: "installer-does-not-use-the-commands",
      comment: "installer does not use the commands: src/claude/*, src/detect/*, src/mcp/*, src/usage/*",
      severity: "error",
      from: { path: "^src/(?:claude|detect|mcp|usage)/[^/]+$" },
      to: { path: "^src/commands/", dependencyTypesNot: TYPE_ONLY },
    },
    ...lineFolderRules(),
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
