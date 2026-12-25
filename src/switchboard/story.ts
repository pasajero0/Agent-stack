/** The story file of the switchboard (`story.json`): what the shape check let through becomes a `Story`, and the line the command prints. */
import { isRecord } from "../utils/is-record.js";
import { strings } from "./strings.js";
import type { Story } from "./types.js";

/** The settings of a story file that passed the shape check; null for any other value (the shape check names it). */
export function storyOf(raw: unknown): Story | null {
  if (!isRecord(raw)) return null;
  const o = raw;
  const { end, fix, fixes } = o;
  if (typeof end !== "string" || typeof fix !== "string" || typeof fixes !== "number") return null;
  return { after: strings(o.after), atEnd: strings(o.atEnd), end, fix, fixes, ...(typeof o.limitUsd === "number" ? { limitUsd: o.limitUsd } : {}) };
}

/** The one line of `agent-stack switchboard` for the story. */
export function storyLine(s: Story): string {
  return `story: after ${s.after.join(", ")}; a task leaves out ${s.atEnd.length > 0 ? s.atEnd.join(", ") : "nothing"}; end ${s.end}; fix ${s.fix}; fixes ${s.fixes}`;
}
