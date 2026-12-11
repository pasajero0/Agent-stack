import { describe, expect, it } from "vitest";
import { findHits, replacePaths, type Hit } from "../../src/run/reports/metrics/clean.js";

// Secret-shaped strings are built by joining parts, so this file holds no real token shape.
const j = (...parts: string[]): string => parts.join("");
const SK = j("sk", "-ant-");
const PAT = j("github", "_pat_");
const BEGIN = j("-----", "BEGIN");

const HOME = "/Users/someone";
const HOME_REAL = "/System/Volumes/Data/Users/someone";
const TMP = "/var/folders/ab/cd12/T/";
const TMP_REAL = "/private/var/folders/ab/cd12/T";
const REPO = "/var/folders/ab/cd12/T/work/repo";
const REPO_REAL = "/private/var/folders/ab/cd12/T/work/repo";

const paths = { repo: [REPO, REPO_REAL], tmp: [TMP, TMP_REAL], home: [HOME, HOME_REAL] };
const clean = (text: string): string => replacePaths(text, paths);
const hits = (text: string): Hit[] => findHits(text, { home: [HOME, HOME_REAL] });

describe("replacePaths", () => {
  it("metrics1 AC-5: the repo path goes first, so a repo under the temp folder becomes <repo>", () => {
    expect(clean(`cd ${REPO}/src && ls ${REPO_REAL}/tests`)).toBe("cd <repo>/src && ls <repo>/tests");
    expect(clean(`at ${REPO}`)).toBe("at <repo>");
  });

  it("metrics1 AC-5: the temp folders (given, realpath, /var/folders, /private/tmp, /tmp) become <tmp>", () => {
    expect(clean(`${TMP}x.log`)).toBe("<tmp>/x.log");
    expect(clean(`${TMP_REAL}/x.log`)).toBe("<tmp>/x.log");
    expect(clean("/private/var/folders/zz/q9_w/T/a")).toBe("<tmp>/a");
    expect(clean("/var/folders/zz/q9_w/T/a")).toBe("<tmp>/a");
    expect(clean("see /private/tmp/a and /tmp/b")).toBe("see <tmp>/a and <tmp>/b");
    expect(clean("/tmp")).toBe("<tmp>");
    expect(clean("'/tmp/x'")).toBe("'<tmp>/x'");
  });

  it("metrics1 AC-5: the home folder goes last and becomes ~", () => {
    expect(clean(`${HOME}/.claude/settings.json`)).toBe("~/.claude/settings.json");
    expect(clean(`${HOME_REAL}/x`)).toBe("~/x");
    expect(replacePaths(`${HOME}/proj/a ${HOME}/b`, { repo: `${HOME}/proj`, tmp: [], home: HOME }))
      .toBe("<repo>/a ~/b");
    expect(replacePaths(`${HOME}/t/a`, { repo: [], tmp: `${HOME}/t`, home: HOME })).toBe("<tmp>/a");
  });

  it("metrics1 AC-5: a path matches only when the next character is not A-Za-z0-9._-", () => {
    expect(clean(`${HOME}x/a`)).toBe(`${HOME}x/a`);
    expect(clean(`${HOME}.bak`)).toBe(`${HOME}.bak`);
    expect(clean(`${HOME}-2`)).toBe(`${HOME}-2`);
    expect(clean(`${REPO}_old/a`)).toBe(`<tmp>/work/repo_old/a`);
    expect(clean("/tmpfoo /tmp.d /tmp-x /tmp_1")).toBe("/tmpfoo /tmp.d /tmp-x /tmp_1");
    expect(clean("/var/folders/zz/q9/Tx")).toBe("/var/folders/zz/q9/Tx");
    expect(clean(`${HOME}:x`)).toBe("~:x");
  });

  it("metrics1 AC-5: /tmp and /private/tmp need a previous character not A-Za-z0-9._~-, so .claude/tmp stays", () => {
    expect(clean(".claude/tmp/runs/r-1")).toBe(".claude/tmp/runs/r-1");
    expect(clean("a/tmp b-/tmp c_/tmp ~/tmp 1/tmp")).toBe("a/tmp b-/tmp c_/tmp ~/tmp 1/tmp");
    expect(clean("x/private/tmp/a")).toBe("x/private/tmp/a");
    expect(clean(`${REPO}/.claude/tmp/runs`)).toBe("<repo>/.claude/tmp/runs");
    expect(clean("(/tmp/a) \"/tmp\" =/tmp")).toBe("(<tmp>/a) \"<tmp>\" =<tmp>");
  });

  it("metrics1 AC-5: on Linux os.tmpdir() is /tmp, and it still does not cut .claude/tmp or /private/tmp", () => {
    // CI on Linux, 01/12: a given temp folder of /tmp turned .claude/tmp/runs into .claude<tmp>/runs.
    const linux = { repo: "/home/u/proj", tmp: "/tmp", home: "/home/u" };
    expect(replacePaths("keep .claude/tmp/runs", linux)).toBe("keep .claude/tmp/runs");
    expect(replacePaths("log /tmp/x.log and /private/tmp/a", linux)).toBe("log <tmp>/x.log and <tmp>/a");
    expect(replacePaths("cd /home/u/proj/src", linux)).toBe("cd <repo>/src");
  });

  it("metrics1 AC-5: an empty or root path in the inputs replaces nothing", () => {
    expect(replacePaths("/a/b", { repo: ["", "/"], tmp: "", home: "/" })).toBe("/a/b");
  });
});

describe("findHits", () => {
  it("metrics1 AC-9: finds each kind with its 1-based line and never the matched text", () => {
    const text = [
      "clean line",
      `token ${SK}${"a".repeat(20)}`,
      `x ${j("gh", "p_")}${"A1".repeat(18)}`,
      `y ${j("gh", "o_")}${"b".repeat(36)} z ${j("gh", "s_")}${"C".repeat(36)}`,
      `${PAT}${"a_1".repeat(8)}`,
      `${BEGIN} RSA PRIVATE KEY-----`,
      `${BEGIN} PRIVATE KEY-----`,
      "mail jane.doe@corp.io now",
      `home ${HOME}/x`,
      `real ${HOME_REAL}`,
    ].join("\n");
    const found = hits(text);
    expect(found).toEqual([
      { line: 2, kind: "api key" },
      { line: 3, kind: "github token" },
      { line: 4, kind: "github token" },
      { line: 5, kind: "github token" },
      { line: 6, kind: "private key" },
      { line: 7, kind: "private key" },
      { line: 8, kind: "e-mail" },
      { line: 9, kind: "home path" },
      { line: 10, kind: "home path" },
    ]);
    for (const h of found) expect(Object.keys(h).sort()).toEqual(["kind", "line"]);
    expect(JSON.stringify(found)).not.toContain("corp.io");
  });

  it("metrics1 AC-9: a home path counts anywhere in the line, even with no boundary", () => {
    expect(hits(`${HOME}2/a`)).toEqual([{ line: 1, kind: "home path" }]);
  });

  it("metrics1 AC-9: one line with several kinds gives one hit per kind", () => {
    expect(hits(`a@corp.io b@corp.io ${SK}${"x".repeat(25)}`)).toEqual([
      { line: 1, kind: "api key" },
      { line: 1, kind: "e-mail" },
    ]);
  });

  it("metrics1 AC-9: a github token needs 36 characters after ghp_/gho_/ghs_", () => {
    expect(hits(`${j("gh", "p_")}${"a".repeat(35)}`)).toEqual([]);
    expect(hits(`${j("gh", "x_")}${"a".repeat(36)}`)).toEqual([]);
  });

  it("metrics1 AC-9: a clean text has no hits", () => {
    expect(hits("<repo>/src/a.ts\n~/x\n<tmp>/y\n")).toEqual([]);
  });

  it("metrics1 AC-15: addresses in reserved test domains are not hits", () => {
    const text = [
      "a@example.com", "b@example.org", "c@example.net", "d@mail.example.com", "e@X.Example.ORG",
      "f@foo.example", "g@foo.invalid", "h@a.b.test", "i@host.localhost", "J@EXAMPLE.COM",
    ].join("\n");
    expect(hits(text)).toEqual([]);
  });

  it("metrics1 AC-15: service addresses are not hits; every other real address is", () => {
    const pass = [
      "noreply@anthropic.com", "noreply@github.com", "git@github.com:owner/repo.git",
      "12345+someone@users.noreply.github.com", "NoReply@GitHub.com",
    ].join("\n");
    expect(hits(pass)).toEqual([]);
    const real = [
      "x.noreply@github.com", "noreply@anthropic.co", "someone@github.com", "a@notexample.com",
      "b@example.com.evil.io", "c@test.io",
    ].join("\n");
    expect(hits(real)).toEqual([1, 2, 3, 4, 5, 6].map((line) => ({ line, kind: "e-mail" })));
  });

  it("metrics1 AC-9: an address right after another one, with no space, is found", () => {
    expect(hits("test@example.com+a.person@mail.org")).toEqual([{ line: 1, kind: "e-mail" }]);
    expect(hits("a@example.com,b.c@corp.io")).toEqual([{ line: 1, kind: "e-mail" }]);
    // The second address is read with its own domain: both reserved, so no hit.
    expect(hits("test@example.com+a.person@example.org")).toEqual([]);
    // A first part with no valid domain does not hide the address after it.
    expect(hits("a@b+c@mail.org")).toEqual([{ line: 1, kind: "e-mail" }]);
  });

  it("metrics1 NFR: the e-mail scan stays linear on 20 KB runs with no @ and on runs of @", () => {
    const lines = [
      "x".repeat(20_000),
      "a.".repeat(10_000),
      "a+".repeat(10_000),
      "a@".repeat(10_000),
      `${"a.".repeat(10_000)}@`,
      `@${"a.".repeat(10_000)}`,
      "a@b.".repeat(5_000),
    ];
    const text = Array.from({ length: 10 }, () => lines.join("\n")).join("\n");
    const start = Date.now();
    hits(text);
    expect(Date.now() - start).toBeLessThan(1_000);
  });

  it("metrics1 AC-15: a bare or short sk-ant- or github_pat_ is not a hit (m3)", () => {
    const text = [
      `grep -n '${PAT}' src`,
      `${PAT}${"a".repeat(21)}`,
      `${SK}`,
      `${SK}${"a".repeat(19)}`,
      `${BEGIN} PUBLIC KEY-----`,
    ].join("\n");
    expect(hits(text)).toEqual([]);
  });
});
