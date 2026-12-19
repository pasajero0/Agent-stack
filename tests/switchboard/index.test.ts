import { chmodSync, existsSync, linkSync, mkdirSync, symlinkSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { board, cleanProjects, copy, WORKFLOWS, project, ROLES } from "../runner/fixtures.js";

afterEach(cleanProjects);

const BOARD = ".agents/switchboard";
const put = (dir: string, rel: string, text: string): void => {
  mkdirSync(dirname(join(dir, BOARD, rel)), { recursive: true });
  writeFileSync(join(dir, BOARD, rel), text);
};

describe("switchboard.json: the index", () => {
  it("the drafts with their index pass", async () => {
    const r = await board(project());
    expect(r.code).toBe(0);
  });

  it("a missing index gives one line that shows the two keys", async () => {
    const r = await board(project({ index: null }));
    expect(r.code).toBe(1);
    expect(r.lines).toHaveLength(1);
    expect(r.text).toContain("switchboard.json: the file is missing; write .agents/switchboard/switchboard.json");
    expect(r.text).toContain('"workflows": "./workflows.json"');
    expect(r.text).toContain('"roles": "./roles.json"');
  });

  it("an index that is not JSON gives one line", async () => {
    const r = await board(project({ index: "{ nope" }));
    expect(r.code).toBe(1);
    expect(r.lines).toHaveLength(1);
    expect(r.text).toContain("switchboard.json: not valid JSON");
  });

  it("the files are read from the paths of the index, and the lines name them so", async () => {
    const dir = project({ index: { workflows: "./my-flows.json", roles: "./people/roles.json" }, workflows: null, roles: null });
    const p = copy(WORKFLOWS);
    p["task"].steps[3].role = "reviewer";
    put(dir, "my-flows.json", JSON.stringify(p));
    put(dir, "people/roles.json", JSON.stringify(ROLES));
    const r = await board(dir);
    expect(r.code).toBe(1);
    expect(r.text).toContain('my-flows.json: task.steps[3]: step "review" uses the role "reviewer"; people/roles.json has: implementer, code-reviewer');
    expect(r.text).not.toContain("workflows.json");
  });

  it("the warning line names the file of the index", async () => {
    const dir = project({ index: { workflows: "my-flows.json", roles: "roles.json" }, workflows: null });
    const p = copy(WORKFLOWS);
    p["task"].attempts = 1;
    put(dir, "my-flows.json", JSON.stringify(p));
    const r = await board(dir);
    expect(r.code).toBe(0);
    expect(r.text).toContain("warning: my-flows.json: task: attempts is 1");
  });

  it("both keys are required, and $schema is allowed", async () => {
    const r = await board(project({ index: { $schema: "./switchboard.schema.json", workflows: "./workflows.json" } }));
    expect(r.code).toBe(1);
    expect(r.lines).toEqual(['switchboard.json: missing key "roles"; write it']);
    expect((await board(project({ index: { $schema: "x", workflows: "./workflows.json", roles: "./roles.json" } }))).code).toBe(0);
  });

  it("an unknown key is a mistake with the hint of the nearest key", async () => {
    const r = await board(project({ index: { workflows: "./workflows.json", roles: "./roles.json", role: "./x.json" } }));
    expect(r.code).toBe(1);
    expect(r.text).toContain('switchboard.json: unknown key "role"; did you mean "roles"?');
  });

  it("a path to a file that does not exist names the key and the path", async () => {
    const r = await board(project({ index: { workflows: "./nowhere.json", roles: "./roles.json" } }));
    expect(r.code).toBe(1);
    expect(r.text).toContain('switchboard.json: workflows: "./nowhere.json" does not exist');
  });

  it.each(["/etc/passwd", "../outside.json", "sub/../../x.json"])("a path with .. or an absolute path says to write it without: %s", async (path) => {
    const r = await board(project({ index: { workflows: path, roles: "./roles.json" } }));
    expect(r.code).toBe(1);
    expect(r.text).toContain(`switchboard.json: workflows: "${path}" is not allowed; write the path without ".." and not absolute`);
    expect(r.text).not.toContain("leaves");
  });

  it("an entry that is a link is a mistake, to a file or to a folder", async () => {
    const dir = project({ index: { workflows: "./link.json", roles: "./roles.json" } });
    put(dir, "../outside.json", JSON.stringify(WORKFLOWS));
    symlinkSync("../outside.json", join(dir, BOARD, "link.json"));
    mkdirSync(join(dir, "elsewhere"));
    symlinkSync("../../elsewhere", join(dir, BOARD, "folder-link"));
    const r = await board(dir);
    expect(r.code).toBe(1);
    expect(r.text).toContain('"link.json" is a link; put the file itself here');
    expect(r.text).toContain('"folder-link" is a link; put the file itself here');
  });

  it("the folder of the switchboard, or .agents, as a link is one mistake", async () => {
    const other = project();
    for (const [link, target] of [[".agents", join(other, ".agents")], [BOARD, join(other, BOARD)]] as const) {
      const d = project({ index: null, workflows: null, roles: null });
      const at = join(d, link);
      mkdirSync(join(at, ".."), { recursive: true });
      symlinkSync(target, at);
      const r = await board(d);
      expect(r.code).toBe(1);
      expect(r.text).toContain(`${link} is a link`);
    }
  });

  it("a name that differs in the case is not the file: it does not exist", async () => {
    const r = await board(project({ index: { workflows: "./Workflows.json", roles: "./roles.json" } }));
    expect(r.code).toBe(1);
    expect(r.text).toContain('switchboard.json: workflows: "./Workflows.json" does not exist');
  });

  it("the index must be named switchboard.json exactly", async () => {
    const dir = project({ index: null });
    put(dir, "Switchboard.json", JSON.stringify({ workflows: "./workflows.json", roles: "./roles.json" }));
    const r = await board(dir);
    expect(r.code).toBe(1);
    // A disk that ignores case (macOS) reads Switchboard.json as the index and says how it must be named;
    // a disk that keeps case apart (Linux) has no switchboard.json at all. Both are right refusals.
    if (existsSync(join(dir, BOARD, "switchboard.json"))) expect(r.text).toContain("must be named exactly switchboard.json");
    else expect(r.text).toContain("switchboard.json: the file is missing; write");
  });

  it("a named file with another hard link is a mistake", async () => {
    const dir = project();
    linkSync(join(dir, BOARD, "roles.json"), join(dir, "other-name.json"));
    const r = await board(dir);
    expect(r.code).toBe(1);
    expect(r.text).toContain('"roles.json" has more than one hard link');
  });

  it("a key that names switchboard.json itself is a mistake", async () => {
    const r = await board(project({ index: { workflows: "switchboard.json", roles: "./roles.json" } }));
    expect(r.code).toBe(1);
    expect(r.text).toContain("workflows: names switchboard.json itself");
  });

  it("two keys that name the same file are a mistake", async () => {
    const r = await board(project({ index: { workflows: "./workflows.json", roles: "workflows.json" } }));
    expect(r.code).toBe(1);
    expect(r.text).toContain('switchboard.json: workflows and roles name the same file "workflows.json"');
  });

  it("a file that the index does not name is a mistake, of any kind, in a sub-folder too", async () => {
    const dir = project();
    put(dir, "old-flows.json", "{}");
    put(dir, "more/extra.json", "{}");
    put(dir, "notes.md", "x");
    const r = await board(dir);
    expect(r.code).toBe(1);
    expect(r.text).toContain('switchboard.json: "old-flows.json" lies in the folder and the index does not name it');
    expect(r.text).toContain('"more/extra.json" lies in the folder');
    expect(r.text).toContain('"notes.md" lies in the folder');
    expect(r.text).not.toContain('"switchboard.json" lies');
  });

  it("a name that starts with a dot is left out", async () => {
    const dir = project();
    put(dir, ".DS_Store", "x");
    expect((await board(dir)).code).toBe(0);
  });

  it("a folder that cannot be read is a mistake line, not a thrown error", async () => {
    const dir = project();
    put(dir, "locked/a.json", "{}");
    chmodSync(join(dir, BOARD, "locked"), 0o000);
    try {
      const r = await board(dir);
      expect(r.code).toBe(1);
      expect(r.text).toContain("switchboard.json: the folder cannot be read");
    } finally {
      chmodSync(join(dir, BOARD, "locked"), 0o755);
    }
  });

  it("a key of a role or of the index keeps the usual line for an unknown key", async () => {
    const roles = copy(ROLES);
    roles.implementer.stops = {};
    const r = await board(project({ roles }));
    expect(r.text).toContain('roles.json: implementer: unknown key "stops"');
    expect(r.text).not.toContain("decides when it stops");
  });

  it("the diagram reads the files of the index", async () => {
    const dir = project({ index: { workflows: "./a/p.json", roles: "./roles.json" }, workflows: null });
    put(dir, "a/p.json", JSON.stringify(WORKFLOWS));
    expect((await board(dir, true)).lines[0]).toBe("flowchart TD");
  });
});
