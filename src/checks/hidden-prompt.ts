/** The task text of the role that writes the hidden checks, and the reading of the lines `not checked` of its report; pure. */

/** The task text: where the spec is, where the checks go, how a file is named, and the form of a line for a criterion it cannot check. */
export function writerPrompt(input: { spec: string; dir: string }): string {
  return [
    `Write the hidden checks of one story.`,
    `The accepted spec is at: ${input.spec}`,
    `Write the check files in this folder: ${input.dir}`,
    `Write one check file for each criterion. The file name holds the id of the criterion as a whole word, for example ${input.dir}/story-AC-3.test.ts for AC-3.`,
    `A check exits 0 when the criterion is met and 1 when it is not.`,
    `For a criterion that you cannot check, write no file. Put one line in your report: not checked AC-<n>: <reason>`,
  ].join("\n");
}

/** The reason of each line `not checked AC-<n>: <reason>` of a report, by criterion id. The first line of an id wins. */
export function notChecked(report: string | undefined): Record<string, string> {
  const notes: Record<string, string> = {};
  for (const line of (report ?? "").split(/\r?\n/)) {
    const m = /^\s*not checked (AC-\d+):\s*(.*)$/.exec(line);
    if (m !== null && notes[m[1]!] === undefined) notes[m[1]!] = m[2]!.trim();
  }
  return notes;
}
