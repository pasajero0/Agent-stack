---
description: Use when code, a test or a shell script touches paths, temp folders, processes, tar, sed, file watchers or the Node version, so it works on macOS and Linux. Lists known differences and what to check in a diff.
---

# Portability

One list of the macOS and Linux differences that already broke this repo. The implementer and the code-reviewer
both use it.

## When to use

Use it when the change touches any of these:

- paths, and the temp folder (`os.tmpdir()`, `/tmp`);
- processes and their environment;
- shell commands in code, tests, hooks or `bin/` scripts;
- `tar`, `sed`, `mktemp`, `stat`, `date`;
- file watchers;
- the Node version (APIs and flags newer than `engines` in `package.json`).

## Known differences

| Difference | macOS | Linux | Source |
|---|---|---|---|
| temp folder (`os.tmpdir()`) | long unique path under `/var/folders` | `/tmp`, which also appears inside other paths such as `.claude/tmp` | #86 |
| `tar` | bsdtar flags (`--uid 0 --gid 0 --uname '' --gname ''`, `COPYFILE_DISABLE=1`) | GNU tar flags (`--owner=0 --group=0 --numeric-owner`) | the `tar` part of #86 |
| `mktemp` | ignores `TMPDIR` when no template is given | uses `TMPDIR` | #54 |
| sandbox tools | none needed | needs `bubblewrap` and `socat`; adds warning lines to output | #53 |
| `ps -E` | hides the environment of system binaries | the environment is in `/proc/<pid>/environ` | #66 |
| `sed -i` | needs an empty suffix argument: `sed -i ''` | no suffix argument: `sed -i` | macOS checked 01/12; Linux side not checked on a machine |
| `stat`, `date` | BSD flags | GNU flags | macOS checked 01/12; Linux side not checked on a machine |
| file name case | case-insensitive by default | case-sensitive | macOS checked 01/12; Linux side not checked on a machine |

## Check the diff

Search the diff for: `tmpdir`, `/tmp`, `tar`, `sed -i`, `stat `, `date `, `mktemp`, `ps `, a system tool spawned
inside a test, a file watcher, and an API newer than the Node version in `engines`.

For each hit, ask:

- Does the code handle both columns of the table?
- Does the code match a path only at a path start (a folder boundary), never as a substring?
- Does a test fake a system tool completely, instead of calling the real one? For example, a test fakes `tar` fully.
- Does a watcher test wait for the final state with a bounded wait?

## Rules

- A green run on this machine proves this OS and this Node version only. A mock never proves another OS.
  The report names the host, the Node version, and what was not checked.
- Temp folders: use `os.tmpdir()` with `fs.mkdtemp`. In shell, call `mktemp` with a template inside `$TMPDIR`,
  because macOS ignores `TMPDIR` without a template.
  Compare paths after `realpath`, because macOS resolves `/var` to `/private/var`.
- Processes: pass an executable and an argument array, not a shell string. Use `process.execPath` for Node.
  Negative PIDs and process groups exist only on POSIX.
- Register the cleanup when the resource is taken. Stop child processes and wait for `close`. Close streams and
  watchers before removing their files.
- Watcher events repeat, merge and arrive late. Assert the final state with a bounded wait, not a sleep and
  not an event count.
- Platform decisions in code take a `platform` parameter that defaults to `process.platform`. A test passes it.
  Never assign `process.platform`.
- Shell hooks and `bin/` scripts stay bash 3.2 compatible.
- Parse line output with both LF and CRLF.
