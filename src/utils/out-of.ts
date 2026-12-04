/** The line writer of a command: its `out` option, else `console.log`. The one `outOf` of the code base. */
export const outOf = (o: { out?: ((line: string) => void) | undefined }): ((line: string) => void) => o.out ?? ((line) => console.log(line));
