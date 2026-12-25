/** How a yes came: the operator chat answered itself (the list of `run.operatorAnswers`), a human in the popup of Claude Code, or a human at a terminal. */
export type YesBy = "operator" | "popup" | "terminal";

/** Who wrote the `--comment` of a resume: a human, or the operator chat (or a run) when one of the machine variables is set. */
export type CommentBy = "human" | "operator";
