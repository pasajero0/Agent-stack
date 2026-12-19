/** Asks the human one question at the terminal and gives the answer. The one place that reads a line from stdin for a yes. */
import { createInterface } from "node:readline/promises";

export async function askHuman(question: string): Promise<string> {
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  try {
    return await rl.question(question);
  } finally {
    rl.close();
  }
}
