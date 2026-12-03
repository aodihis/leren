/** Vendor-neutral contract for turning text into vectors. */
export interface Embedder {
  readonly dimensions: number;

  /**
   * Returns one vector per input text, in the order of `texts`. An empty input returns an empty
   * list without calling the provider.
   */
  embed(texts: string[], options?: { signal?: AbortSignal }): Promise<number[][]>;
}
