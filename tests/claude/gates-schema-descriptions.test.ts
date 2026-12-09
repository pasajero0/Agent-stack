import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";

const schema: unknown = JSON.parse(
  readFileSync(new URL("../../templates/claude/gates.schema.json", import.meta.url), "utf-8")
);

/** The paths of the entries under any `properties` map, at any depth, that have no description. */
function undescribed(node: unknown, path: string): string[] {
  if (typeof node !== "object" || node === null) return [];
  return Object.entries(node).flatMap(([key, child]) => {
    const here = `${path}.${key}`;
    const nested = undescribed(child, here);
    if (key !== "properties" || typeof child !== "object" || child === null) return nested;
    const missing = Object.entries(child)
      .filter(([, p]) => !/\S/.test((p as { description?: string }).description ?? ""))
      .map(([name]) => `${here}.${name}`);
    return [...missing, ...nested];
  });
}

describe("gates.json schema descriptions", () => {
  it("every property, nested ones too, has a description", () => {
    expect(undescribed(schema, "schema")).toEqual([]);
  });
});
