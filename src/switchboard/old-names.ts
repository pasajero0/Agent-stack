/** The names of the switchboard before 0.7.0: a switchboard that still has one is refused with one line that says what to rename. */
import { isRecord } from "../utils/is-record.js";

const OLD_KEY = "pipelines";
const OLD_FILE = "pipelines.json";

/** The line for an index that uses the old key or names the old file; null when the index has neither. */
export function oldNameMistake(index: unknown): string | null {
  if (!isRecord(index)) return null;
  if (Object.hasOwn(index, OLD_KEY)) return `switchboard.json: the key "${OLD_KEY}" is now "workflows"; rename the key, and rename the file ${OLD_FILE} to workflows.json`;
  const file = index["workflows"];
  if (typeof file === "string" && /(^|[\\/])pipelines\.json$/.test(file)) return `switchboard.json: the file "${OLD_FILE}" is now "workflows.json"; rename the file, and the name in "workflows"`;
  return null;
}
