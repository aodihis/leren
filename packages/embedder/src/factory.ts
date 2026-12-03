import { createOpenAiEmbedder } from "./openai";
import type { Embedder } from "./types";

/** Settings for the embedding provider. None of them name a vendor. */
export type EmbedderOptions = {
  baseUrl: string;
  apiKey: string;
  model: string;
  dimensions: number;
  fetch?: typeof fetch;
};

/**
 * Creates the `Embedder` that the applications use. Callers depend on this function and on the
 * `Embedder` contract only, so the implementation behind it can change without touching them.
 * The implementation is currently the OpenAI-compatible one.
 */
export function createEmbedder(options: EmbedderOptions): Embedder {
  return createOpenAiEmbedder(options);
}
