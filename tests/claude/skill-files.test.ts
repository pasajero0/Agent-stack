import { describe, it, expect } from "vitest";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

// m7: read the raw files under templates/claude and parse the frontmatter here, with no YAML dependency.
const repo = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const root = join(repo, "templates/claude");

type Kind = "skill" | "agent";
interface Shipped {
  file: string; // path from the repo root, used in every message
  kind: Kind;
  folder: string; // the skill folder name; "" for an agent
  dir: string; // the folder of the file, for the link check
  text: string;
}

const FOLDER_NAME = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const INDICATORS = "-?:,[]{}#&*!|>%@`";

function frontmatter(text: string): string[] | null {
  const lines = text.split(/\r?\n/);
  if (lines[0] !== "---") return null;
  const end = lines.indexOf("---", 1);
  return end < 0 ? null : lines.slice(1, end);
}

function unquote(value: string): string {
  const q = value[0];
  return (q === '"' || q === "'") && value.length >= 2 && value.endsWith(q) ? value.slice(1, -1) : value;
}

// Each check is a pure function of its inputs. It returns one message per broken rule; [] means the file is fine.
// A message names the file and the rule: `<file>: rule "<rule>" broken (<detail>)`.

function checkSize(file: string, text: string): string[] {
  const out: string[] = [];
  const lines = text.endsWith("\n") ? text.split("\n").length - 1 : text.split("\n").length;
  if (lines > 500) out.push(`${file}: rule "at most 500 lines" broken (${lines})`);
  if (text.length > 17500) out.push(`${file}: rule "at most 17500 characters" broken (${text.length})`);
  return out;
}

function checkFolderName(file: string, folder: string): string[] {
  return FOLDER_NAME.test(folder) ? [] : [`${file}: rule "skill folder name matches ${FOLDER_NAME.source}" broken (${folder})`];
}

function checkFrontmatter(file: string, text: string): string[] {
  const fm = frontmatter(text);
  if (!fm) return [`${file}: rule "file has a frontmatter" broken`];
  const out: string[] = [];
  const values = new Map<string, string>();
  for (const line of fm) {
    if (line.trim() === "") continue;
    const m = line.match(/^([A-Za-z0-9_-]+): (.*\S.*)$/);
    if (!m) {
      out.push(`${file}: rule "each frontmatter line is <key>: <value>" broken (${line.slice(0, 40)})`);
      continue;
    }
    const key = m[1];
    const value = m[2].trim();
    if (values.has(key)) out.push(`${file}: rule "no key repeats" broken (${key})`);
    values.set(key, value);
    if (value[0] === '"' || value[0] === "'") {
      if (value.length < 2 || !value.endsWith(value[0]))
        out.push(`${file}: rule "a quoted value ends with the same quote" broken (${key})`);
    } else {
      if (value.includes(": ")) out.push(`${file}: rule "an unquoted value has no ': '" broken (${key})`);
      if (INDICATORS.includes(value[0]))
        out.push(`${file}: rule "an unquoted value does not start with ${INDICATORS}" broken (${key})`);
    }
  }
  const raw = values.get("description");
  const desc = raw === undefined ? "" : unquote(raw).trim();
  if (desc === "") out.push(`${file}: rule "description is non-empty" broken`);
  else if (desc.length > 1024) out.push(`${file}: rule "description has at most 1024 characters" broken (${desc.length})`);
  return out;
}

function checkAgentName(file: string, text: string): string[] {
  const line = (frontmatter(text) ?? []).map((l) => l.match(/^name: (.+)$/)).find((m) => m !== null);
  const expected = file.replace(/^.*\//, "").replace(/\.md$/, "");
  const name = line ? unquote(line[1].trim()) : undefined;
  return name === expected ? [] : [`${file}: rule "agent name equals its file name without .md" broken (${name ?? "none"})`];
}

// m8: skip URL schemes, '#' anchors, code spans and fenced blocks; remove a '#fragment'; resolve from `dir`,
// the SKILL.md folder. `exists` is a parameter so the check stays pure in its tests.
function checkLinks(file: string, text: string, dir: string, exists: (path: string) => boolean = existsSync): string[] {
  const body = text
    .replace(/^ {0,3}(```|~~~)[\s\S]*?^ {0,3}\1[^\n]*$/gm, "")
    .replace(/(`+)[^\n]*?\1/g, "");
  const out: string[] = [];
  for (const m of body.matchAll(/\[[^\]]*\]\(\s*<?([^)\s>]+)>?[^)]*\)/g)) {
    const target = m[1];
    if (/^[a-z][a-z0-9+.-]*:/i.test(target) || target.startsWith("#") || target.startsWith("/")) continue;
    const path = target.split("#")[0];
    if (!exists(resolve(dir, path)))
      out.push(`${file}: rule "a relative link points to an existing file" broken (${target})`);
  }
  return out;
}

function checkAll(f: Shipped, exists: (path: string) => boolean = existsSync): string[] {
  return [
    ...checkSize(f.file, f.text),
    ...checkFrontmatter(f.file, f.text),
    ...(f.kind === "skill"
      ? [...checkFolderName(f.file, f.folder), ...checkLinks(f.file, f.text, f.dir, exists)]
      : checkAgentName(f.file, f.text)),
  ];
}

function shipped(): Shipped[] {
  const files: Shipped[] = [];
  for (const folder of readdirSync(join(root, "skills"), { withFileTypes: true })) {
    if (!folder.isDirectory()) continue;
    const dir = join(root, "skills", folder.name);
    const p = join(dir, "SKILL.md");
    if (existsSync(p))
      files.push({ file: `templates/claude/skills/${folder.name}/SKILL.md`, kind: "skill", folder: folder.name, dir, text: readFileSync(p, "utf8") });
  }
  const agents = join(root, "agents");
  for (const f of readdirSync(agents).filter((n) => n.endsWith(".md"))) {
    files.push({ file: `templates/claude/agents/${f}`, kind: "agent", folder: "", dir: agents, text: readFileSync(join(agents, f), "utf8") });
  }
  return files;
}

/** Asserts that exactly one message came out, and that it names the file and the rule. */
function expectOne(messages: string[], file: string, rule: string): void {
  expect(messages).toHaveLength(1);
  expect(messages[0]).toContain(`${file}: rule "`);
  expect(messages[0]).toContain(rule);
}

describe("checks1 skill and agent files", () => {
  it("checks1 AC-1: every shipped SKILL.md and agent file follows the rules", () => {
    const files = shipped();
    const skillFolders = readdirSync(join(root, "skills"), { withFileTypes: true }).filter((d) => d.isDirectory());
    const agentFiles = readdirSync(join(root, "agents")).filter((n) => n.endsWith(".md"));
    // every skill folder ships a SKILL.md, and every one of them and every agent file is checked
    expect(files.filter((f) => f.kind === "skill").map((f) => f.folder).sort()).toEqual(skillFolders.map((d) => d.name).sort());
    expect(files.filter((f) => f.kind === "agent")).toHaveLength(agentFiles.length);
    expect(skillFolders.length).toBeGreaterThan(0);
    expect(agentFiles.length).toBeGreaterThan(0);
    expect(files.flatMap((f) => checkAll(f))).toEqual([]);
  });

  it("checks1 AC-1: the link check follows m8", () => {
    const dir = join(root, "skills", "s");
    const file = "templates/claude/skills/s/SKILL.md";
    const seen: string[] = [];
    const none = (p: string): boolean => (seen.push(p), false);
    // skipped: URL schemes, anchors, code spans, fenced blocks (``` and ~~~, with a language tag)
    expect(checkLinks(file, "[a](https://x.y/nope.md) [m](mailto:a@b.c)", dir, none)).toEqual([]);
    expect(checkLinks(file, "[b](#nope)", dir, none)).toEqual([]);
    expect(checkLinks(file, "see `[c](nope.md)` and ``[c2](nope.md)``", dir, none)).toEqual([]);
    expect(checkLinks(file, "```bash\n[d](nope.md)\n```\n~~~\n[e](nope.md)\n~~~\n", dir, none)).toEqual([]);
    expect(seen).toEqual([]);
    // a '#fragment' is removed, and the path resolves from the SKILL.md folder
    const only = (want: string) => (p: string): boolean => (seen.push(p), p === want);
    expect(checkLinks(file, "[f](../other/ref.md#part)", dir, only(join(root, "skills", "other", "ref.md")))).toEqual([]);
    expect(seen).toEqual([join(root, "skills", "other", "ref.md")]);
    // with the real file system: spec/template.md exists next to spec/SKILL.md, not next to drive/SKILL.md
    expect(checkLinks(file, "[t](template.md)", join(root, "skills", "spec"))).toEqual([]);
    expect(checkLinks(file, "[n](../../_normative.md#x)", join(root, "skills", "spec"))).toEqual([]);
    expectOne(checkLinks(file, "[t](template.md)", join(root, "skills", "drive")), file, "a relative link points to an existing file");
  });

  it("checks1 AC-2: each rule reports a message naming the file and the rule", () => {
    const skill = "templates/claude/skills/x/SKILL.md";
    const agent = "templates/claude/agents/foo.md";
    const fm = (lines: string) => checkFrontmatter(skill, `---\n${lines}\n---\nbody\n`);
    // good samples give no message, so each bad sample below fails only because of its rule
    expect(fm("description: fine")).toEqual([]);
    expect(checkFolderName(skill, "good-name-2")).toEqual([]);
    expect(checkSize(skill, "x\n".repeat(500))).toEqual([]);
    expect(checkSize(skill, "a".repeat(17500))).toEqual([]);
    expect(checkAgentName(agent, "---\nname: foo\ndescription: d\n---\n")).toEqual([]);
    expect(fm(`description: ${"a".repeat(1024)}`)).toEqual([]);

    // one bad sample per rule
    for (const name of ["Bad_Name", "bad--name", "-bad", "bad-"])
      expectOne(checkFolderName(skill, name), skill, "skill folder name matches");
    expectOne(checkFrontmatter(skill, "no frontmatter\n"), skill, "file has a frontmatter");
    expectOne(fm("name: a"), skill, "description is non-empty");
    expectOne(fm('description: ""'), skill, "description is non-empty");
    expectOne(fm(`description: ${"a".repeat(1025)}`), skill, "description has at most 1024 characters");
    expectOne(checkSize(skill, "x\n".repeat(501)), skill, "at most 500 lines");
    expectOne(checkSize(skill, "a".repeat(17501)), skill, "at most 17500 characters");
    expectOne(checkAgentName(agent, "---\nname: bar\ndescription: d\n---\n"), agent, "agent name equals its file name without .md");
    expectOne(checkAgentName(agent, "---\ndescription: d\n---\n"), agent, "agent name equals its file name without .md");
    expectOne(fm("description: d\njust text"), skill, "each frontmatter line is <key>: <value>");
    expectOne(fm("description: d\ntools:"), skill, "each frontmatter line is <key>: <value>");
    expectOne(fm("description: d\ndescription: e"), skill, "no key repeats");
    expectOne(fm("description: a: b"), skill, "an unquoted value has no ': '");
    for (const c of INDICATORS)
      expectOne(fm(`description: ${c}x`), skill, "an unquoted value does not start with");
    expectOne(fm('description: "open'), skill, "a quoted value ends with the same quote");
    expectOne(fm("description: 'open\""), skill, "a quoted value ends with the same quote");
    expectOne(checkLinks(skill, "see [x](./missing.md#a)", join(root, "skills", "x")), skill, "a relative link points to an existing file");

    // checkAll, which the AC-1 test runs, gives the same message, so that test fails on a bad file
    const bad: Shipped = { file: agent, kind: "agent", folder: "", dir: join(root, "agents"), text: "---\nname: bar\ndescription: d\n---\n" };
    expectOne(checkAll(bad), agent, "agent name equals its file name without .md");
  });

  it("checks1 NFR: the check runs in under 2 s on the shipped files", () => {
    const t = Date.now();
    shipped().flatMap((f) => checkAll(f));
    expect(Date.now() - t).toBeLessThan(2000);
  });
});
