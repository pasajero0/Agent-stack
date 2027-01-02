/**
 * The fake wall tool of the wall1 tests (never the real `srt`). `fakeWall(dir, kind)` writes a bash 3.2 script and gives its path.
 * Each call appends one line to `<dir>/wall.log`: the working folder, the argv (newlines made spaces), the parts joined by ` ; `,
 * `GH_TOKEN=set|unset` (never its value) and `TMPDIR=<value>`. It copies its wall file (the value after `--settings`) to `<dir>/wall-<n>.json`.
 * Kinds: `holds` writes the inside text of a proof call and runs nothing; `open` runs every command as it is;
 * `empty` runs nothing and exits 0; `slow` sleeps 60 s.
 */
import { chmodSync, writeFileSync } from "node:fs";
import { join } from "node:path";

export type WallKind = "holds" | "open" | "empty" | "slow";

const BEHAVIOUR: Record<WallKind, string> = {
  // The proof form is `<node> -e <script> <out> <secret> <claude> <inside> <text>`: 8 words after `--`.
  holds: 'if [ "$#" -eq 8 ] && [ "$2" = "-e" ]; then printf \'%s\' "$8" > "$7"; exit 0; fi\nexec "$@"',
  open: 'exec "$@"',
  empty: "exit 0",
  slow: "exec sleep 60",
};

export function fakeWall(dir: string, kind: WallKind): string {
  const path = join(dir, "srt");
  const body = [
    "#!/bin/bash",
    `DIR='${dir}'`,
    'n=$(( $(cat "$DIR/wall.log" 2>/dev/null | wc -l) + 1 ))',
    'args="$*"',
    'args="${args//$\'\\n\'/ }"',
    'gh=unset; if [ -n "${GH_TOKEN+x}" ]; then gh=set; fi',
    'echo "cwd=$PWD ; argv=$args ; GH_TOKEN=$gh ; TMPDIR=$TMPDIR" >> "$DIR/wall.log"',
    'if [ "$1" = "--settings" ]; then cp "$2" "$DIR/wall-$n.json"; fi',
    "shift 3",
    BEHAVIOUR[kind],
    "",
  ].join("\n");
  writeFileSync(path, body);
  chmodSync(path, 0o755);
  return path;
}
