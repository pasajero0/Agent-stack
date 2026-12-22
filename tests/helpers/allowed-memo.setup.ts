/** Puts the allowed memo (allowed-memo.ts) under the driver's code, in the engine-* test files only. */
import { readFileSync } from "node:fs";
import { basename } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, vi } from "vitest";
import { memoAllowed, type SpawnSync } from "./allowed-memo.js";

vi.mock("node:child_process", async (importOriginal) => {
  const real = await importOriginal<typeof import("node:child_process")>();
  if (!basename(expect.getState().testPath ?? "").startsWith("engine-")) return real;
  const matcher = readFileSync(fileURLToPath(new URL("../../templates/claude/bin/allowed", import.meta.url)), "utf8");
  // The memo takes the (command, args, options) form, the one the driver uses; the other forms pass through it.
  return { ...real, spawnSync: memoAllowed(real.spawnSync as SpawnSync, matcher) };
});
