/** Q1 AC-2: EPIPE on stdout (a reader that closed the pipe early) is a normal end, not a crash. */
import { PassThrough } from "node:stream";
import { describe, expect, it } from "vitest";
import { endOnEpipe, isPipe } from "../../src/commands/run.js";

const errno = (code: string): NodeJS.ErrnoException => Object.assign(new Error(code), { code });

describe("Q1: EPIPE on stdout", () => {
  it("Q1 AC-2: an EPIPE error exits quietly with 0", () => {
    const stream = new PassThrough();
    const exits: number[] = [];
    endOnEpipe(stream, (c) => exits.push(c));
    stream.emit("error", errno("EPIPE"));
    expect(exits).toEqual([0]);
  });

  it("Q1 AC-2: an error other than EPIPE is not hidden", () => {
    const stream = new PassThrough();
    const exits: number[] = [];
    endOnEpipe(stream, (c) => exits.push(c));
    expect(() => stream.emit("error", errno("EIO"))).toThrow("EIO");
    expect(exits).toEqual([]);
  });

  it("Q1 AC-2: the handling is for a pipe or a socket only, not a file or a terminal", () => {
    const kind = (k: "fifo" | "socket" | "file") => () => ({ isFIFO: () => k === "fifo", isSocket: () => k === "socket" });
    expect(isPipe(1, kind("fifo"))).toBe(true);
    expect(isPipe(1, kind("socket"))).toBe(true);
    expect(isPipe(1, kind("file"))).toBe(false);
    expect(isPipe(1, () => { throw new Error("EBADF"); })).toBe(false);
  });
});
