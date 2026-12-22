/** driverout1 task 8: the cases of tests/run/progress.test.ts about the kept parsers of the output stream. */
import { describe, expect, it } from "vitest";
import { parseResult } from "../../src/adapters/claude/result.js";
import { lineSplitter, toolLine, toolLines } from "../../src/adapters/claude/stream-lines.js";

describe("tool lines (AC-78)", () => {
  it("v04 AC-78: a tool line names the file, the command or the pattern, on one line, cut to 80", () => {
    expect(toolLine("Read", { file_path: "src/a.ts" })).toBe("   · Read src/a.ts");
    expect(toolLine("Bash", { command: "pnpm test\n  --run" })).toBe("   · Bash pnpm test --run");
    expect(toolLine("Grep", { pattern: "TODO" })).toBe("   · Grep TODO");
    expect(toolLine("TodoWrite", { todos: [] })).toBe("   · TodoWrite");
    const long = toolLine("Bash", { command: "x".repeat(200) });
    expect(long).toBe(`   · Bash ${"x".repeat(79)}…`);
  });

  it("v04 AC-78: only assistant tool_use events give lines; other events give none", () => {
    const event = { type: "assistant", message: { content: [{ type: "text", text: "hi" }, { type: "tool_use", name: "Edit", input: { file_path: "a.ts" } }] } };
    expect(toolLines(event)).toEqual(["   · Edit a.ts"]);
    expect(toolLines({ type: "user", message: { content: [] } })).toEqual([]);
    expect(toolLines("not an object")).toEqual([]);
  });

  it("v04 AC-78: the result is the last result event; a line that is not JSON is skipped; none gives null", () => {
    const stream = ['{"type":"system"}', "garbage", '{"type":"result","subtype":"success","num_turns":2}', '{"type":"result","subtype":"success","num_turns":5}', ""].join("\n");
    expect(parseResult(stream)?.["num_turns"]).toBe(5);
    expect(parseResult('{"type":"assistant"}\nnot json\n')).toBeNull();
  });

  it("v04 AC-78: the splitter gives whole lines only, across chunks", () => {
    const s = lineSplitter();
    expect(s.push('{"a":')).toEqual([]);
    expect(s.push('1}\n{"b"')).toEqual(['{"a":1}']);
    expect(s.push(":2}\n")).toEqual(['{"b":2}']);
    expect(s.rest()).toBe("");
  });
});
