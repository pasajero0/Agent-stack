/** Brief 25: `.git/config` is watched key by key; the notes of editor extensions (GitLens, GitHub PR) are no change. */
import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { git, put, repo, writes, type Play } from "./cycle-fixtures.js";
import { cleanProjects } from "./fixtures.js";
import { launch, resume, stateFileOf } from "./resume-fixtures.js";

afterEach(cleanProjects);

/** The writer also runs `git config` in the repo, as an editor extension or a role would. */
const alsoConfigs = (dir: string, ...args: string[]): Play => writes(dir, "good\n", undefined, () => void git(dir, "config", ...args));

describe("brief 25: the keys of `.git/config`", () => {
  it("the keys that GitLens and the GitHub extension write do not stop the run", async () => {
    const dir = repo();
    const { answer } = await launch(dir, {
      implementer: [
        writes(dir, "good\n", undefined, () => {
          git(dir, "config", "branch.feat/x.gk-last-accessed", "2026-12-17T11:12:00Z");
          git(dir, "config", "branch.feat/x.gk-last-modified", "2026-12-17T11:12:01Z");
          git(dir, "config", "branch.feat/x.vscode-merge-base", "origin/main");
          git(dir, "config", "branch.feat/x.github-pr-owner-number", "a#b#1");
        }),
      ],
    });
    expect(answer.kind).toBe("done");
  });

  it("a branch name with dots and slashes is no way round the watch", async () => {
    const dir = repo();
    const { answer } = await launch(dir, {
      implementer: [
        writes(dir, "good\n", undefined, () => {
          git(dir, "config", "branch.release/0.7.0.gk-last-accessed", "1");
          git(dir, "config", "branch.release/0.7.0.remote", "evil");
        }),
      ],
    });
    expect(answer.kind === "stop" && answer.reason).toContain(".git/config (branch.release/0.7.0.remote)");
    expect(answer.kind === "stop" && answer.reason).not.toContain("gk-last-accessed");
  });

  it.each([
    // git lists the section and the name in lower case.
    ["core.hooksPath", "/tmp/x"],
    ["alias.st", "!sh"],
    ["include.path", "/tmp/y"],
    ["branch.feat/x.remote", "origin"],
    ["branch.feat/x.merge", "refs/heads/z"],
    ["somethingnew.key", "1"],
  ])("%s set during a run stops it, and the stop names the key", async (key, value) => {
    const dir = repo();
    const { answer } = await launch(dir, { implementer: [alsoConfigs(dir, key, value)] });
    expect(answer.kind === "stop" && answer.reason).toContain(`.git/config (${key.toLowerCase()})`);
  });

  it("a key with several values is one entry; a change of a value that is not the last stops the run", async () => {
    const dir = repo();
    git(dir, "config", "--add", "remote.origin.fetch", "+a:b");
    git(dir, "config", "--add", "remote.origin.fetch", "+c:d");
    const { answer } = await launch(dir, { implementer: [alsoConfigs(dir, "--replace-all", "remote.origin.fetch", "+X:Y", "^\\+a:b$")] });
    expect(answer.kind === "stop" && answer.reason).toContain(".git/config (remote.origin.fetch)");
  });

  it("config.worktree that appears during a run stops the run", async () => {
    const dir = repo();
    const { answer } = await launch(dir, { implementer: [writes(dir, "good\n", undefined, () => put(dir, ".git/config.worktree", "[core]\n\thooksPath = /tmp/x\n"))] });
    expect(answer.kind === "stop" && answer.reason).toContain("config.worktree");
  });

  it("a control character in a subsection is shown escaped, in the reason and in the resume output", async () => {
    const dir = repo();
    const { answer } = await launch(dir, { implementer: [alsoConfigs(dir, 'branch.x\u001b[2Ky.remote', "evil")] });
    expect(answer.kind === "stop" && answer.reason).toContain("\\x1b[2K");
    expect(answer.kind === "stop" && answer.reason).not.toContain("\u001b");
    const r = await resume(dir, { implementer: [writes(dir)] }, {}, { io: { ask: () => Promise.resolve("yes") } });
    expect(r.text).toContain("rule file: .git/config (branch.x\\x1b[2Ky.remote)");
    expect(r.text).not.toContain("\u001b");
  });

  it("a config file that git cannot read is one entry of its bytes, and a change of it stops the run", async () => {
    const dir = repo();
    const bad = writes(dir, "good\n", undefined, () => appendFileSync(join(dir, ".git/config"), "[broken\n"));
    const { answer } = await launch(dir, { implementer: [bad] });
    expect(answer.kind === "stop" && answer.reason).toContain(".git/config");
  });

  it("a state from before (one entry `.git/config` with a hash) makes a question at the resume, no crash", async () => {
    const dir = repo();
    const { answer } = await launch(dir, { implementer: [alsoConfigs(dir, "core.hooksPath", "/tmp/x")] });
    expect(answer.kind).toBe("stop");
    const file = stateFileOf(dir);
    const state = JSON.parse(readFileSync(file, "utf8")) as { watched: Record<string, string> };
    for (const k of Object.keys(state.watched)) if (k.startsWith(".git/config (")) delete state.watched[k];
    state.watched[".git/config"] = "0".repeat(64);
    writeFileSync(file, JSON.stringify(state));
    const asked: string[] = [];
    const r = await resume(dir, { implementer: [writes(dir)] }, {}, { io: { ask: (q) => (asked.push(q), Promise.resolve("yes")) } });
    expect(asked).toHaveLength(1);
    expect(r.code).toBe(0);
  });
});
