/** Brief 22: a signal stops the runner try and its children and leaves no temporary folder, as with the driver. */
import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { spawn } from "../child-env.js";
import { tempDir } from "./helpers.js";
import { runnerTasks, stubRoot } from "./runner-helpers.js";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

describe("eval runner and signals", () => {
  for (const [signal, code] of [["SIGINT", 130], ["SIGTERM", 143]] as const) {
    it(`22.8: ${signal} stops the running start, removes its temp folder and exits ${code}`, async () => {
      const hang = join(tempDir(), "hang");
      const out = join(tempDir(), "out");
      mkdirSync(out, { recursive: true });
      const child = spawn(process.execPath, [stubRoot(), "--runner", "--tasks-dir", runnerTasks(), "--k", "1", "--yes", "--out", out], {
        env: { ...process.env, STUB_HANG: hang },
        stdio: ["ignore", "pipe", "pipe"],
      });
      const closed = new Promise<number | null>((resolve) => child.on("close", (c) => resolve(c)));
      for (let i = 0; i < 300 && !existsSync(hang); i++) await sleep(100);
      expect(existsSync(hang), "the stub start never began").toBe(true);
      const [pid, cwd] = readFileSync(hang, "utf8").split(" ") as [string, string];
      expect(existsSync(cwd)).toBe(true);
      child.kill(signal);
      expect(await closed).toBe(code);
      expect(existsSync(cwd)).toBe(false);
      await sleep(200);
      expect(() => process.kill(Number(pid), 0)).toThrow();
    }, 60_000);
  }
});
