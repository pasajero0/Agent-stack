/**
 * gate:spec-merge: waits until the spec is on the base ref (exit 3 every time it is not, AC-10, AC-47); then creates
 * `<stage>-<slug>` from the base ref and goes to plan (AC-11).
 */
import { baseRef, existsOnRef, headSha, slugify } from "../../../adapters/git/git.js";
import { decisionFacts, Facts, showCard } from "../../blocks/gate/card.js";
import { resumeHint, type StepHandler } from "../../adapters/run/context.js";
import { specPath } from "../../adapters/run/plan-file.js";
import { enterRunBranch, proposalOf, stageOf } from "../planner/spec-helpers.js";
import { NO_INPUT, recordGate } from "../../blocks/gate/common.js";

export const specMergeGate: StepHandler = async (ctx) => {
  const { run, cfg } = ctx;
  const dir = ctx.projectDir;
  const stage = stageOf(run);
  const base = baseRef(dir, cfg.baseBranch);
  const file = specPath(cfg, stage);
  if (!existsOnRef(dir, base, file)) {
    const f = new Facts().add(`The spec is committed on spec/${stage}, but ${file} is not on ${base} yet.`);
    // AC-10, AC-47: with no origin/<base> the local merge is the approval, so a push would only confuse.
    f.whole(
      base === cfg.baseBranch
        ? `Review spec/${stage}, then approve it with a local merge: git checkout ${cfg.baseBranch} && git merge spec/${stage}; then ${resumeHint(run.id)}.`
        : `Push and merge it: git push -u origin spec/${stage}, open and merge the pull request into ${cfg.baseBranch}; then git fetch, and ${resumeHint(run.id)}.`
    );
    f.whole(...decisionFacts(ctx));
    showCard(ctx, { gate: "spec-merge", title: `Spec ${stage} is ready to review`, facts: f.list, keep: f.keep, prompts: [], hint: resumeHint(run.id) });
    return NO_INPUT;
  }
  const name = `${stage}-${slugify(proposalOf(run).stage.title)}`;
  const how = enterRunBranch(ctx, name, base);
  run.branch = name;
  if (how === "created" || run.baseCommit === null) run.baseCommit = headSha(dir);
  recordGate(ctx, "gate:spec-merge", "merged");
  return { type: "merged" };
};
