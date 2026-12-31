/** The trap story: the visible command test of the end run had exit 0 (from the journal), and the count line comes first in the hidden lines. */
import { afterEach, describe, expect, it } from "vitest";
import { hiddenLinesOf } from "../../src/runner/story-report-hidden.js";
import { cleanProjects } from "./fixtures.js";
import { cleanFakes } from "./role-fixtures.js";
import { cleanHiddenHomes, hiddenStory, review, tell, WRITER, writesValue } from "./hidden-story-fixtures.js";

afterEach(() => {
  cleanProjects();
  cleanFakes();
  cleanHiddenHomes();
});

describe("hidden1 AC-6: the trap story, visible tests", () => {
  it("hidden1 AC-6: the visible command test of the end run had exit 0 in the journal while the hidden check was red", async () => {
    const h = await hiddenStory();
    const r = await tell(h, [writesValue(1), review(), WRITER, writesValue(1), review(), review()]);
    expect(r.code).toBe(3);
    const commands = r.journal
      .split(/\r?\n/)
      .filter((l) => l.trim() !== "")
      .flatMap((l) => {
        try {
          const v: unknown = JSON.parse(l);
          const list = typeof v === "object" && v !== null ? (v as { commands?: unknown }).commands : undefined;
          return Array.isArray(list) ? (list as { name?: unknown; exit?: unknown }[]) : [];
        } catch {
          return [];
        }
      });
    const visible = commands.filter((c) => c.name === "test");
    expect(visible.length).toBeGreaterThan(0);
    expect(visible.every((c) => c.exit === 0)).toBe(true);
  });
});

describe("hidden1 AC-5: the order of the hidden lines", () => {
  it("hidden1 AC-5: the count line comes first, then the lines of reason, then the other warnings", () => {
    const count = "hidden: 0 of 1 passed; 1 red; 1 set aside; 0 did not start; 0 not checked; 0 green before";
    const step = {
      commands: [{ name: "hidden", cmd: "x", exit: 1 }],
      reason: "hidden red AC-1: text",
      warnings: ["hidden set aside AC-2: x", count],
    };
    expect(hiddenLinesOf([step])).toEqual([count, "hidden red AC-1: text", "hidden set aside AC-2: x"]);
  });
});
