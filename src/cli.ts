/** The commander program: it defines the CLI commands and wires each one to its command file. */
import { Command } from "commander";
import { initCommand } from "./commands/init.js";
import { detectCommand } from "./commands/detect.js";
import { mcpCommand } from "./commands/mcp.js";
import { generateCommand } from "./commands/generate.js";
import { updateCommand } from "./commands/update.js";
import { syncCommand } from "./commands/sync.js";
import { usageCommand } from "./commands/usage.js";
import { runAction } from "./commands/run.js";
import { cleanDeprecatedAction } from "./commands/clean-deprecated.js";
import { acceptCommand } from "./commands/accept.js";
import { resumeCommand } from "./commands/resume.js";
import { switchboardCommand } from "./commands/switchboard.js";
import { statsCommand } from "./commands/stats.js";
import { startCommand } from "./commands/start.js";
import { storyCommand } from "./commands/story.js";
import { metricsAction, metricsArchiveAction } from "./commands/metrics.js";
import { toolVersion } from "./shared/tool-version.js";

export const program = new Command();

program
  .name("agent-stack")
  .description("CLI that deploys a Claude Code harness and manages MCP servers")
  .version(toolVersion());

program
  .command("init")
  .description("Setup wizard: detect Claude Code, deploy the harness, install MCP servers")
  .action(initCommand);

program
  .command("detect")
  .description("Detect the project and whether Claude Code is installed")
  .action(detectCommand);

const mcp = program
  .command("mcp")
  .description("Manage MCP servers");

mcp
  .command("install")
  .description("Install and configure MCP servers for Claude Code")
  .action(() => mcpCommand("install"));

mcp
  .command("list")
  .description("List configured MCP servers")
  .action(() => mcpCommand("list"));

program
  .command("generate")
  .description("Deploy the Claude harness into the current repo (fresh)")
  .option("-f, --force", "Overwrite an existing .claude/ harness")
  .action(generateCommand);

program
  .command("update")
  .description("Update an existing harness to the current version (keeps seed files, rules/ and tmp/)")
  .option("--dry-run", "Show what would change without writing")
  .option("-f, --force", "Also overwrite harness files you changed since they were deployed")
  .action(updateCommand);

program
  .command("sync")
  .description("Detect Claude Code and generate or update the harness")
  .action(syncCommand);

program
  .command("usage")
  .description("Report what the harness did in this project's Claude Code session logs")
  .option("--days <n>", "Only count the last n days")
  .option("--logs <dir>", "Read logs from this directory instead of ~/.claude/projects/<project>")
  .option("--json", "Print the report as JSON")
  .option("--save", "Also save the summary to .claude/tmp/usage/<date>.json (counts only, no conversation text)")
  .action(usageCommand);

program
  .command("run")
  .description('Drive the pipeline: run task|plan|story "<description>", or --resume / --status / --cancel a run')
  .argument("[mode]", "task (one change), plan (a spec and a plan, no code), story (a feature)")
  .argument("[description]", "what to build or fix")
  .option("--stage <id>", "with run plan or run story: stage id the task gate proposes (still validated)")
  .option("--from-plan <stage>", "with run story: run the plan that run plan committed for this stage; no planner step, no description")
  .option("--cell <cell>", "with run task: the routing cell task-1 uses instead of M·medium, e.g. L·low")
  .option("--resume [id]", "continue a waiting or interrupted run (default: the locked one)")
  .option("--status [id]", "print the run; change nothing")
  .option("--cancel [id]", "cancel a waiting or interrupted run")
  .option("--watch [id]", "show the run live until it ends (default: the locked one); change nothing")
  .option("--answer <text>", 'with --resume: one line of input for the gate the run waits at; repeat it; "" is Enter', (v: string, all: string[]) => [...all, v], [] as string[])
  .option("--by <who>", "with --resume and --answer: who gave the answers, chat or human")
  .option("--ground <why>", "with --resume and --answer: the ground of the answers, policy or human")
  .option("--stats", "print counts and the driver SLO over every run in this repo; change nothing")
  .option("--json", "with --status or --stats: print the run and its gate card, or the stats, as JSON")
  .action(runAction);

program
  .command("clean-deprecated")
  .description("List the files marked '@deprecated delete:'; with --yes remove them in one commit (a human runs it)")
  .option("--yes", "remove the files and commit")
  .option("--message <header>", "commit header instead of 'chore: remove deprecated files' (for a commitlint that needs a scope)")
  .action(cleanDeprecatedAction);

program
  .command("switchboard")
  .description("Check .agents/switchboard/switchboard.json and the files it names, and print the workflows; --diagram prints Mermaid (read only)")
  .option("--diagram", "print the Mermaid diagram of the workflows")
  .action(async (options) => process.exit(await switchboardCommand(options)));

program
  .command("stats")
  .description("Print the runs, ends, stops and green steps of the runner, from its journals (read only)")
  .option("--since <date>", "count only the runs from this day on, YYYY-MM-DD")
  .option("--csv <file>", "also write one line per run to this file")
  .action(async (options) => process.exit(await statsCommand(options)));

program
  .command("start")
  .description("Run one task through a workflow of .agents/switchboard with Claude Code: a commit on this branch, or a stop for a human")
  .argument("<workflow>", "the name of a workflow in the workflows file of the switchboard, for example task")
  .argument("[text]", "the task")
  .option("--verify <command>", "the command that proves the task")
  .option("--after <run-id>", "the run a human accepted (agent-stack accept); a workflow with a gate starts only with it")
  .action(async (workflow: string, text: string | undefined, options) => process.exit(await startCommand(workflow, text ?? "", options)));

program
  .command("story")
  .description("Run the tasks of an accepted plan one after the other, then one run that judges the whole story; after a stop the same command goes on")
  .argument("<plan-run-id>", "the id of the plan run that a human accepted (agent-stack accept)")
  .option("--from <n|end>", "a human did the tasks before task n by hand (end: all of them); the runs that are not done are forgotten")
  .action(async (planRunId: string, options) => process.exit(await storyCommand(planRunId, options)));

program
  .command("accept")
  .description("Accept a finished run of the runner, so a gated workflow can start after it; a human runs it in their own terminal")
  .argument("<run-id>", "the id of a run that ended done with a commit")
  .option("--yes", "do not ask: the human has read what the run made (needed when there is no terminal)")
  .action(async (runId: string, options) => process.exit(await acceptCommand(runId, options)));

program
  .command("resume")
  .description("Go on with a run of the runner that stopped, with the answer of a human; the run keeps its id, its folder and its journal")
  .argument("<run-id>", "the id of a run that stopped or was interrupted (it is in the output of start)")
  .option("--comment <text>", "an answer or an instruction for the roles; it gives the run new attempts")
  .option("--allow-test <path>", "this run may change this old test file; repeat it for more files (a human at a terminal)", (v: string, all: string[]) => [...all, v], [] as string[])
  .option("--accept-norm <reason>", "the broken code norm is accepted on this branch, with a reason (a human at a terminal)")
  .action(async (runId: string, options) => process.exit(await resumeCommand(runId, { allowTest: options.allowTest, ...(options.comment === undefined ? {} : { comment: options.comment }), ...(options.acceptNorm === undefined ? {} : { acceptNorm: options.acceptNorm }) })));

const metrics = program
  .command("metrics")
  .description("Write runs.csv, steps.csv, stops.csv, gates.csv, calls.csv, evals.csv, defects.csv, health.csv and tasks.csv into docs/metrics/ from the run records, the eval results, docs/defects.md and .claude/tmp/health.jsonl; change no run or source")
  .option("--out <dir>", "write the nine files into this folder instead of docs/metrics/")
  .action(metricsAction);

metrics
  .command("archive <version>")
  .description("Pack the run folders no earlier archive holds into docs/metrics/runs/runs-<version>.tgz, paths replaced")
  .action(metricsArchiveAction);
