import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

const FOLDERS = ["src/checks", "src/roles", "src/switchboard", "src/journal", "src/shared"];

/** The files the architecture card rows name, with the names each must hold. */
const FILES: Record<string, string[]> = {
  // No row names it: codemap.test.ts writes its modules of scripts/arch beside this file.
  "scripts/arch/entry.mjs": [],
  "src/adapters/claude/args.ts": ["ROLE_TOOLS"],
  "src/switchboard/words.ts": ["STOP_NAMES", "BUILT_IN_RUNS"],
  "src/switchboard/run-config.ts": ["DEFAULTS"],
  "templates/claude/gates.schema.json": [],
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
