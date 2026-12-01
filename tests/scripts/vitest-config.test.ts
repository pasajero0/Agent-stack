import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { afterEach, describe, expect, it, vi } from "vitest";

const CONFIG = pathToFileURL(join(__dirname, "..", "..", "vitest.config.ts")).href;

/** Load the config fresh, so the CI variable is read again. */
async function load(): Promise<{ test?: { maxWorkers?: unknown } }> {
  vi.resetModules();
  return (await import(/* @vite-ignore */ CONFIG)).default;
}

describe("vitest config workers", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("Q1: locally maxWorkers is 4", async () => {
    vi.stubEnv("CI", "");
    expect((await load()).test?.maxWorkers).toBe(4);
  });

  it("Q1: with CI set maxWorkers is not 4", async () => {
    vi.stubEnv("CI", "true");
    expect((await load()).test?.maxWorkers).not.toBe(4);
  });
});
