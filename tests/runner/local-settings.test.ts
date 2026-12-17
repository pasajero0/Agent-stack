/** Brief 23a, item 4: `.claude/settings.local.json` can open a role; its `permissions`, `hooks`, `env` and `sandbox` are watched. */
import { afterEach, describe, expect, it } from "vitest";
import { put, repo, writes, type Play } from "./cycle-fixtures.js";
import { cleanProjects } from "./fixtures.js";
import { refusedResume } from "./resume-more-fixtures.js";
import { launch, resume } from "./resume-fixtures.js";

afterEach(cleanProjects);

const LOCAL = ".claude/settings.local.json";

/** The writer also writes the personal settings file, as a role that wants more rights would. */
const alsoWrites = (dir: string, settings: object): Play => writes(dir, "good\n", undefined, () => put(dir, LOCAL, JSON.stringify(settings)));

describe("item 4: the personal settings of Claude Code", () => {
  it("a role that gives itself a permission stops the run; the stop names the file and the key", async () => {
    const dir = repo();
    const { answer } = await launch(dir, { implementer: [alsoWrites(dir, { permissions: { allow: ["Bash(*)"] } })] });
    expect(answer.kind === "stop" && answer.reason).toContain(LOCAL);
    expect(answer.kind === "stop" && answer.reason).toContain("permissions");
    // Brief 23b item J: the change may be the human's own (another run accepted, "always allow" clicked in a chat).
    expect(answer.kind === "stop" && answer.reason).toContain("by the task or by you");
    expect(answer.kind === "stop" && answer.reason).toContain("agent-stack resume");
  });

  it("the resume needs the yes of a human at a terminal", async () => {
    const dir = repo();
    await launch(dir, { implementer: [alsoWrites(dir, { env: { X: "1" } })] });
    const text = await refusedResume(dir, {}, { io: { tty: false } });
    expect(text).toContain(LOCAL);
    const asked: string[] = [];
    const r = await resume(dir, { implementer: [writes(dir)] }, {}, { io: { ask: (q) => (asked.push(q), Promise.resolve("yes")) } });
    expect(asked).toHaveLength(1);
    expect(r.code).toBe(0);
  });

  it("a settings file that was there at the start and changes in `hooks` or `sandbox` stops the run", async () => {
    const dir = repo();
    put(dir, LOCAL, JSON.stringify({ hooks: {}, sandbox: { enabled: true } }));
    const { answer } = await launch(dir, { implementer: [alsoWrites(dir, { hooks: {}, sandbox: { enabled: false } })] });
    expect(answer.kind === "stop" && answer.reason).toContain("sandbox");
  });

  it("a key that cannot open anything does not matter", async () => {
    const dir = repo();
    const { answer } = await launch(dir, { implementer: [alsoWrites(dir, { theme: "dark", model: "opus", outputStyle: "x" })] });
    expect(answer.kind).toBe("done");
  });

  // Brief 23b item K: every key counts but a short list. These can run a command or open a server or a credential.
  it.each(["statusLine", "enableAllProjectMcpServers", "enabledMcpjsonServers", "apiKeyHelper", "awsAuthRefresh", "otelHeadersHelper", "disableAllHooks", "somethingNew"])("%s stops the run", async (key) => {
    const dir = repo();
    const { answer } = await launch(dir, { implementer: [alsoWrites(dir, { [key]: "x" })] });
    expect(answer.kind === "stop" && answer.reason).toContain(`${LOCAL} (${key})`);
  });
});
