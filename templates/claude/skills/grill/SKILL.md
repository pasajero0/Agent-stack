---
description: Grill the user about a feature, plan or design before any spec or code — walk the decision tree in numbered rounds of main and minor questions, each with a recommended answer. Then record decisions as ADRs and edge cases in the spec draft. Use when the user says "grill me", "/grill", "stress-test this idea", or starts a new stage.
argument-hint: "[what to grill: a feature, a stage, a design]"
disable-model-invocation: true
---

# Grill

Interview the user relentlessly until you both share one understanding of **$ARGUMENTS** — then write it
down. Nothing gets built during a grill. (Method after `grilling` in mattpocock/skills, MIT.)

## How

1. **Map the decision tree.** Every decision opens dependent decisions. The *frontier* is every
   question whose prerequisites are already settled.
2. **Ask in rounds.** A round takes questions from the current frontier in two groups:
   - **Main** — at most 5: the questions whose answer changes the work the most. The user answers each
     one. Number them and format them like this:

     > ❓ **3. Duplicate events** — When the same `eventId` arrives twice, do we drop it silently or
     > count it in a `duplicates` field?
     > ➡️ Recommended: count it — callers can see retries without failing the batch.

   - **Minor** — at most 10: each with a recommended answer in one line, numbered `m1`, `m2`, …. When the
     user says nothing about a minor question, its recommendation is accepted. The user may change any of
     them.
   - Each question is one sentence, worded so that "yes" accepts the recommendation. Always recommend;
     never ask open-ended.
   - If there are more than 10 minor questions, say that the work is probably bigger than stated. Ask the
     10 that matter most; the rest wait for the next round.
3. **Facts are your job, decisions are the user's.** Never ask the user what the code, the docs or the
   environment can tell you — look it up yourself (delegate to the `researcher` subagent for wide
   searches). Questions that depend on a pending lookup wait; the rest of the frontier goes ahead.
4. **Recompute after each answer.** Answers settle branches and reveal new ones. Rounds go on until the
   user stops (or the frontier is empty).
5. **Hunt for the unhappy paths.** For every happy path ask what fails: invalid input, duplicates,
   timeouts, partial failure, concurrency, limits, permissions, empty and huge data. Ask about hostile input
   too: injection (SQL, shell), path traversal (`../`), secrets in logs and error messages. These become
   edge cases in the spec, so an attack becomes a criterion and then a test. This step is the one home of
   the hostile-input list; spec-reviewer points here.
6. **Ask about limits.** What must the builder not add (tables, services, languages, dependencies), what
   must stay compatible, and which goal wins when two conflict. These fill the spec's `## Constraints`.

## Output (only after the user confirms the shared understanding)

- **Decisions with alternatives** → one ADR each via `/adr` (context, decision, rejected options and why).
- **Edge cases, limits, failure behaviour** → the "Edge cases" and unhappy-path sections of the stage's
  spec draft (`/spec`), as EARS criteria where possible.
- **Still open** → listed under NEEDS HUMAN DECISION, never guessed.

Finish with a short summary: decisions taken, ADRs written, edge cases captured, questions still open.

## Under the driver

The driver (`agent-stack run`) gives you the task description, a starting map and the stage ids in use.
There is no chat: you ask one round, and the human answers at gate:answers.

- You have Read, Glob and Grep only: look facts up yourself, do not delegate (step 3 names a subagent for
  a chat).
- Put the main questions in `questions` and the minor ones in `minor`, each as `{text, recommended}`.
  0 to 5 main questions are valid; at most 10 minor.
- If you found more than 10 minor questions, put the 10 that matter most in `minor`, and say in `bigger`,
  in one line, that the work is probably bigger than stated and why.
- Size the work: task, story or epic. Propose a stage id and a title; for an epic, a split into stages
  (id and goal each).
- Do not write ADRs or a spec: the section "Output" is for a chat. The spec role gets your questions with
  the human's answers.
