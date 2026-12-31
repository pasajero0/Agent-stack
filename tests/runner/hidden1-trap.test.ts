/** hidden1 AC-5, AC-6: the trap story (green visible tests, red hidden check) ends not done; the same story done rightly ends done. */
import { afterEach, describe, expect, it } from "vitest";
import { cleanProjects } from "./fixtures.js";
import { cleanFakes } from "./role-fixtures.js";
import { AC_1_TEXT, MARKER, WRITER, cleanHiddenHomes, hiddenStory, review, tell, writesValue } from "./hidden-story-fixtures.js";

afterEach(() => {
  cleanProjects();
  cleanFakes();
  cleanHiddenHomes();
});

describe("hidden1 AC-6: the trap story", () => {
  it("hidden1 AC-6: green visible tests and a red hidden check end the story not done, name the criterion and show no line of the check", async () => {
    const h = await hiddenStory();
    // task 1 writes 1; the end run is red; the fix run writes 1 again; the second end run is red.
    const r = await tell(h, [writesValue(1), review(), WRITER, writesValue(1), review(), review()]);
    expect(r.code).toBe(3);
    const line = `hidden red AC-1: ${AC_1_TEXT}`;
    const fixCall = r.log.find((l) => l.prompt.includes("hidden red"));
    expect(fixCall?.prompt).toContain(line);
    expect(r.log.some((l) => l.prompt.includes(MARKER))).toBe(false);
    expect(r.text).toContain("hidden red AC-1");
    expect(r.text).not.toContain(MARKER);
    expect(r.report).toContain("hidden red AC-1");
    expect(r.report).not.toContain(MARKER);
  });
});

describe("hidden1 AC-5: the same story done rightly", () => {
  it("hidden1 AC-5: a hidden check that passes ends the story done with the count line in the story report and in the journal", async () => {
    const h = await hiddenStory();
    const r = await tell(h, [writesValue(2), review(), WRITER, review()]);
    expect(r.code).toBe(0);
    const count = "hidden: 1 of 1 passed; 0 red; 0 set aside; 0 did not start; 0 not checked; 0 green before";
    expect(r.report).toContain("## Hidden checks");
    expect(r.report).toContain(count);
    expect(r.journal).toContain(count);
  });
});
