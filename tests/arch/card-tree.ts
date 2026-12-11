import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

const FOLDERS = [
  "src/run/flows/gates",
  "src/run/blocks/check",
  "src/run/adapters/prompts",
  "src/run/core/types",
  "src/run/core/config",
  "src/run/reports/stats",
  "src/run/reports/metrics",
];

/** The files the architecture card rows name, with the names each must hold. */
const FILES: Record<string, string[]> = {
  "scripts/arch/entry.mjs": ["recordGate", "driverCheck"],
  "src/run/core/rules/transitions.ts": ["StepKind", "GATES"],
  "src/run/core/types/types.ts": ["LimitReason"],
  "src/run/core/rules/role-schemas.ts": ["roleSchemas"],
  "src/run/adapters/claude/args.ts": ["ROLE_TOOLS"],
  "src/run/reports/stats/calls.ts": ["CALL_ROLES"],
  "src/run/core/config/config.ts": ["DEFAULTS"],
  "src/run/core/config/lists.ts": ["ROLES", "SEVERITIES", "IMPLEMENT_STATUSES", "SPEC_VERDICTS", "STEP_KINDS"],
};

/** Gives a small temp tree the folders and files the card rows of scripts/codemap.mjs need. */
export function seedCardTree(root: string): void {
  for (const f of FOLDERS) mkdirSync(join(root, f), { recursive: true });
  for (const [file, names] of Object.entries(FILES)) {
    mkdirSync(dirname(join(root, file)), { recursive: true });
    const body = file.endsWith(".ts") ? `/** Stub for ${file}. */\n` : `// stub for ${file}\n`;
    writeFileSync(join(root, file), `${body}// ${names.join(" ")}\n`);
  }
}
