/** The masking of the evidence file (pure): secrets in the kept lines and in the command. */

/** A variable name that holds one of these words (case ignored) has a secret value. */
const SECRET_NAME = /TOKEN|SECRET|PASSWORD|PASSWD|KEY|CREDENTIAL|AUTH|COOKIE/i;
/** A value shorter than this is not masked. */
const MIN_VALUE = 8;
/** The key forms of AC-12; each part is linear (no nested quantifier). */
const KEY_FORMS = /sk-ant-[A-Za-z0-9_-]+|ghp_[A-Za-z0-9_]+|gho_[A-Za-z0-9_]+|github_pat_[A-Za-z0-9_]+|AKIA[A-Z0-9]{16}|xox[A-Za-z]-[A-Za-z0-9-]+|Bearer \S{20,}/g;
const BEGIN = /-----BEGIN[^\n]*PRIVATE KEY-----/;
const END = /-----END[^\n]*PRIVATE KEY-----/;

export interface Masked {
  lines: string[];
  command: string;
  /** The masked places: one for each replaced value or key form, one for each key block. */
  count: number;
}

/**
 * The values of `env` to be masked, the longest first. The text is masked line by line, so a value with line breaks is also masked
 * by each of its lines of MIN_VALUE characters or more, after the spaces at both ends are removed.
 */
function secrets(env: Record<string, string | undefined>): [string, string][] {
  const found: [string, string][] = [];
  for (const [name, value] of Object.entries(env)) {
    if (value === undefined || !SECRET_NAME.test(name)) continue;
    if (value.length >= MIN_VALUE) found.push([name, value]);
    for (const part of /[\r\n]/.test(value) ? value.split(/\r\n|\r|\n/) : []) {
      const line = part.trim();
      if (line.length >= MIN_VALUE) found.push([name, line]);
    }
  }
  return found.sort((a, b) => b[1].length - a[1].length);
}

/** Masks the key blocks in `lines`; a block that lost both its lines is not masked (answer A3). */
function maskBlocks(lines: string[]): { lines: string[]; count: number } {
  const out = [...lines];
  let count = 0;
  let pos = 0;
  while (pos < out.length) {
    const at = out.findIndex((l, i) => i >= pos && (BEGIN.test(l) || END.test(l)));
    if (at < 0) break;
    const span = spanOf(out, at, pos === 0);
    if (span !== null) {
      out.fill("[masked]", span[0], span[1] + 1);
      count++;
    }
    pos = (span === null ? at : span[1]) + 1;
  }
  return { lines: out, count };
}

/** The first and last line of the block at line `at`; null for an `END` line that is not the first marker. */
function spanOf(lines: string[], at: number, first: boolean): [number, number] | null {
  const line = lines[at] ?? "";
  if (!BEGIN.test(line)) return first ? [0, at] : null;
  if (END.test(line)) return [at, at];
  const stop = lines.findIndex((l, i) => i > at && END.test(l));
  return [at, stop < 0 ? lines.length - 1 : stop];
}

/** Replaces the secrets in one text; returns the text and the places replaced. */
function maskOne(text: string, vars: [string, string][]): { text: string; count: number } {
  let count = 0;
  let out = text;
  for (const [name, value] of vars) {
    const parts = out.split(value);
    if (parts.length > 1) {
      count += parts.length - 1;
      out = parts.join(`[masked: ${name}]`);
    }
  }
  out = out.replace(KEY_FORMS, () => {
    count++;
    return "[masked]";
  });
  return { text: out, count };
}

/** The masked lines, the masked command and the count of masked places. `env` is the environment of the real run. */
export function maskText(lines: string[], command: string, env: Record<string, string | undefined>): Masked {
  const vars = secrets(env);
  const blocks = maskBlocks(lines);
  let count = blocks.count;
  const masked = blocks.lines.map((l) => {
    if (l === "[masked]") return l;
    const r = maskOne(l, vars);
    count += r.count;
    return r.text;
  });
  const cmd = maskOne(command, vars);
  return { lines: masked, command: cmd.text, count: count + cmd.count };
}
