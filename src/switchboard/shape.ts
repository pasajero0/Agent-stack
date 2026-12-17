/** Checks the shape of a switchboard file against its JSON Schema (ajv) and turns each ajv error into one line. */
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import Ajv, { type ErrorObject, type ValidateFunction } from "ajv";
import { hint } from "./suggest.js";

/** The names of the schema files, one per file of the switchboard. */
export const SCHEMA_NAMES = ["switchboard", "workflows", "roles", "gates", "story"] as const;
export type SchemaName = (typeof SCHEMA_NAMES)[number];

/** Keys that a workflow once had and has not now: each is a mistake that says to remove it, and is never read. */
const REMOVED = ["stops", "questions"];

/** The schema folder: `templates/switchboard`, found from `dist/` (the package) and from `src/switchboard/`. */
export function schemaDir(): string {
  const here = dirname(fileURLToPath(import.meta.url));
  for (const up of [["..", "templates", "switchboard"], ["..", "..", "templates", "switchboard"]]) {
    const dir = join(here, ...up);
    if (existsSync(dir)) return dir;
  }
  throw new Error("Could not find templates/switchboard; reinstall agent-stack.");
}

/** The folder of the default switchboard: `default/` inside the schema folder of the package. The one place that builds it. */
export const defaultDir = (): string => join(schemaDir(), "default");

const ajv = new Ajv({ allErrors: true, verbose: true });
const compiled = new Map<SchemaName, ValidateFunction>();

function validator(name: SchemaName): ValidateFunction {
  let v = compiled.get(name);
  if (!v) {
    v = ajv.compile(JSON.parse(readFileSync(join(schemaDir(), `${name}.schema.json`), "utf8")) as object);
    compiled.set(name, v);
  }
  return v;
}

/** `/task/steps/2` as `task.steps[2]`. */
function placeOf(instancePath: string): string {
  return instancePath
    .split("/")
    .slice(1)
    .map((s) => s.replace(/~1/g, "/").replace(/~0/g, "~"))
    .reduce((acc, s) => (/^\d+$/.test(s) ? `${acc}[${s}]` : acc === "" ? s : `${acc}.${s}`), "");
}

const TYPE_WORDS: Record<string, string> = {
  integer: "a whole number",
  string: "text",
  array: "a list",
  object: "an object",
  number: "a number",
  boolean: "true or false",
};

type Say = (e: ErrorObject, p: Record<string, unknown>) => string;

const SAY: Record<string, Say> = {
  additionalProperties: (e, p) => {
    const key = String(p.additionalProperty);
    const props = (e.parentSchema as { properties?: Record<string, unknown> } | undefined)?.properties ?? {};
    if (REMOVED.includes(key) && "steps" in props) return `unknown key "${key}"; remove it, the program decides when it stops`;
    return `unknown key "${key}"; ${hint(key, Object.keys(props))}`;
  },
  required: (_e, p) => `missing key "${String(p.missingProperty)}"; write it`,
  type: (_e, p) => `must be ${TYPE_WORDS[String(p.type)] ?? String(p.type)}`,
  minimum: (_e, p) => `must be ${String(p.limit)} or more`,
  minItems: (_e, p) => `must hold at least ${String(p.limit)} item(s)`,
  minLength: () => "must not be empty",
};

function messageOf(e: ErrorObject): string {
  return (SAY[e.keyword] ?? ((x) => x.message ?? "is not valid"))(e, e.params as Record<string, unknown>);
}

/** One line per shape mistake of `data`: `<file>: <place>: <what to write>`. */
export function shapeMistakes(name: SchemaName, file: string, data: unknown): string[] {
  const validate = validator(name);
  if (validate(data)) return [];
  return (validate.errors ?? []).map((e) => {
    const place = placeOf(e.instancePath);
    return `${file}: ${place === "" ? "" : `${place}: `}${messageOf(e)}`;
  });
}
