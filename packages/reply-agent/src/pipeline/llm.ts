import { createAgent } from "@leren/agents";
import type { HarnessAgent } from "@leren/agents";
import type { Observer } from "@leren/observability";
import type { z } from "zod";

/** The result of reading a model's text as JSON that matches a schema. */
export type ParsedOutput<Value> =
  | { readonly ok: true; readonly value: Value }
  | { readonly ok: false; readonly error: string };

/**
 * Finds the JSON object in a model's text, which may be wrapped in a code fence or in sentences,
 * by taking the text from the first opening brace to the last closing brace.
 */
function extractJson(text: string): string | undefined {
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");

  return start === -1 || end < start ? undefined : text.slice(start, end + 1);
}

/** The start of a model's text, for an error message. */
function snippet(text: string): string {
  return JSON.stringify(text.slice(0, 200));
}

/** Reads a model's text as JSON and validates it against the schema. It never throws. */
export function parseJsonOutput<Value>(
  text: string,
  schema: z.ZodType<Value>,
): ParsedOutput<Value> {
  const json = extractJson(text);

  if (json === undefined) {
    return { ok: false, error: "The output contains no JSON object." };
  }

  let data: unknown;

  try {
    data = JSON.parse(json);
  } catch {
    return { ok: false, error: "The output is not valid JSON." };
  }

  const result = schema.safeParse(data);

  return result.success
    ? { ok: true, value: result.data }
    : { ok: false, error: `The output does not match the schema: ${result.error.message}` };
}

/**
 * Thrown when a model answered but its answer is not the expected JSON. It is the only model call
 * failure about the answer's content. Every other error, such as an abort or a provider failure, is
 * a failure of the call that a retry may fix.
 */
export class InvalidModelOutputError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "InvalidModelOutputError";
  }
}

/** What `generateJson` needs to ask a model one question. */
export interface GenerateJsonOptions<Value> {
  /** The id that names the call in traces, such as `reply-triage`. */
  readonly id: string;
  readonly observer: Observer;
  /** The agent whose model, controls and output token limit the call uses. */
  readonly agent: Pick<HarnessAgent, "model" | "controls" | "maxTokens">;
  /** The system prompt of the call, which is the prompt of the agent or built from it. */
  readonly instructions: string;
  readonly prompt: string;
  readonly schema: z.ZodType<Value>;
  readonly abortSignal?: AbortSignal | undefined;
}

/**
 * Asks a model one question with a traced single-turn agent without tools and returns the answer
 * as a validated object. The answer is parsed here as JSON, so any model works without structured
 * output. Throws `InvalidModelOutputError` when the answer is invalid or cut off at the token
 * limit.
 */
export async function generateJson<Value>(options: GenerateJsonOptions<Value>): Promise<Value> {
  const { model, controls, maxTokens } = options.agent;

  const agent = createAgent({
    id: options.id,
    model,
    instructions: options.instructions,
    maxTurns: 1,
    maxTokens,
    controls,
    observer: options.observer,
  });

  const response = await agent.generate({
    prompt: options.prompt,
    abortSignal: options.abortSignal,
  });

  if (response.type !== "response") {
    throw new InvalidModelOutputError(`The model stopped without an answer: ${response.type}.`);
  }

  if (response.finishReason === "length") {
    throw new InvalidModelOutputError(
      `The answer was cut off at the limit of ${maxTokens ?? "the model's"} output tokens.`,
    );
  }

  const parsed = parseJsonOutput(response.text, options.schema);

  if (!parsed.ok) {
    throw new InvalidModelOutputError(`${parsed.error} Output: ${snippet(response.text)}`);
  }

  return parsed.value;
}
