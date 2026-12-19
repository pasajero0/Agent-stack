/** The name of a hook script of the project, read from a hook command of `settings.json`. */

/**
 * A project hook script, quoted or not: `"$CLAUDE_PROJECT_DIR"/.claude/hooks/guard-bash.sh` gives `guard-bash.sh`.
 * Anchored on the project dir and on the end of the command, so `~/.claude/hooks/guard-bash.sh` is not mistaken for the harness's.
 */
export function hookScript(command: string): string | null {
  return /CLAUDE_PROJECT_DIR\}?"?\/\.claude\/hooks\/([\w.-]+\.sh)"?\s*$/.exec(command)?.[1] ?? null;
}
