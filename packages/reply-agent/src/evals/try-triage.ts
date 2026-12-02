import { readFile } from "node:fs/promises";
import { parseArgs } from "node:util";
import { loadHarness } from "@leren/agents";
import { loadReplyAgents } from "../pipeline/agents";
import { prepareEmail, wrapUntrusted } from "../pipeline/guardrails";
import { triage } from "../pipeline/stages";
import type { Triage } from "../pipeline/types";
import { closeObserver, observer } from "./observer";

/**
 * Runs the triage stage on one email several times and prints each answer, using the model, effort
 * and token limit of the product. `--prompt FILE` replaces the triage prompt for the run only.
 *
 * Usage: pnpm try:triage [--subject S] [--body B] [--from F] [--runs N] [--prompt FILE]
 */
const { values } = parseArgs({
  options: {
    from: { type: "string", default: "someone@example.com" },
    subject: { type: "string", default: "Salary" },
    body: { type: "string", default: "Hi, what is the salary range for this role?" },
    runs: { type: "string", default: "5" },
    prompt: { type: "string" },
  },
});

const harness = await loadHarness();
const agents = loadReplyAgents(harness);

const instructions = values.prompt
  ? await readFile(values.prompt, "utf8")
  : agents.replyTriage.instructions;

const deps = {
  agents: { ...agents, replyTriage: { ...agents.replyTriage, instructions } },
  observer,
};

const email = wrapUntrusted(
  prepareEmail({ from: values.from, subject: values.subject, body: values.body }),
);

const runs = Math.max(1, Number(values.runs) || 1);

console.log(`Prompt: ${values.prompt ?? "prompts/reply-triage.md (config)"}
${email}`);

const answers = await Promise.allSettled(Array.from({ length: runs }, () => triage(deps, email)));

const confidences: number[] = [];

answers.forEach((answer, index) => {
  if (answer.status === "rejected") {
    console.log(`#${index + 1} failed: ${String(answer.reason)}`);

    return;
  }

  const result: Triage = answer.value;

  confidences.push(result.confidence);
  console.log(`#${index + 1} ${JSON.stringify(result)}`);
});

if (confidences.length > 0) {
  const mean = confidences.reduce((sum, value) => sum + value, 0) / confidences.length;

  console.log(
    `Confidence over ${confidences.length} runs: min ${Math.min(...confidences)}, mean ${mean.toFixed(2)}, max ${Math.max(...confidences)}`,
  );
}

await closeObserver();
