/** The link rule of the skill files, shared by skill-files.test.ts and drive-skill-cases.test.ts. */
import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { expect } from "vitest";

// m8: skip URL schemes, '#' anchors, code spans and fenced blocks; remove a '#fragment'; resolve from `dir`,
// the SKILL.md folder. `exists` is a parameter so the check stays pure in its tests.
export function checkLinks(file: string, text: string, dir: string, exists: (path: string) => boolean = existsSync): string[] {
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

/** Asserts that exactly one message came out, and that it names the file and the rule. */
export function expectOne(messages: string[], file: string, rule: string): void {
  expect(messages).toHaveLength(1);
  expect(messages[0]).toContain(`${file}: rule "`);
  expect(messages[0]).toContain(rule);
}
