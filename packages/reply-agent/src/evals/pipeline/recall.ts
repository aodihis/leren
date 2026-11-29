import { EvalOutcome, createEvalTypes, runEvalCli } from "@anvia/core/evals";
import type { EvalTarget } from "@anvia/core/evals";
import { loadHarness, resolveEmbeddingModel } from "@leren/agents";
import { playbooks, users } from "@leren/db";
import { createTestDatabase } from "@leren/db/testing";
import { createEmbedder } from "@leren/embedder";
import { NOT_APPLICABLE, applyGate } from "@leren/evals";
import type { Thresholds } from "@leren/evals";
import {
  KNOWLEDGE_COLLECTION,
  KNOWLEDGE_SEARCH_LIMIT,
  recallAtK,
  searchKnowledge,
  toEmbeddingText,
  toVectorMetadata,
} from "@leren/knowledge";
import { createVectorStore } from "@leren/vector-db";
import type { VectorStore } from "@leren/vector-db";
import { reporters } from "../observer";
import { corpus, recallCases } from "./recall-cases";
import type { RecallExpectation, RecallInput } from "./recall-cases";

const QDRANT_URL = process.env.VECTOR_STORE_URL ?? "http://localhost:16333";
const COLLECTION = `knowledge_eval_${crypto.randomUUID().replaceAll("-", "")}`;

/** The output of one retrieval case: the fixture ids that the search returned, best first. */
type RecallOutput = { status: "found" | "no_reliable_result"; retrieved: readonly string[] };

const { defineMetric } = createEvalTypes<RecallInput, RecallOutput, RecallExpectation>();

const rename = (collection: string) =>
  collection === KNOWLEDGE_COLLECTION ? COLLECTION : collection;

/**
 * Redirects the knowledge collection of a real store to a collection that only this run uses, so
 * the run never reads or changes the development index.
 */
function isolateCollection(store: VectorStore): VectorStore {
  return {
    ensureCollection: (config) => store.ensureCollection({ ...config, name: rename(config.name) }),
    upsert: (collection, records) => store.upsert(rename(collection), records),
    search: (query) => store.search({ ...query, collection: rename(query.collection) }),
    delete: (collection, ids) => store.delete(rename(collection), ids),
    list: (collection) => store.list(rename(collection)),
    deleteCollection: (collection) => store.deleteCollection(rename(collection)),
  };
}

/**
 * The case ids that `EVAL_CASES` names, separated by commas. Without it, every case runs. They are
 * checked before the temporary database exists, so a wrong id leaves nothing behind.
 */
const only = process.env.EVAL_CASES?.split(",")
  .map((id) => id.trim())
  .filter(Boolean);

const unknown = only?.filter((id) => !recallCases.some((testCase) => testCase.id === id)) ?? [];

if (unknown.length > 0) {
  throw new Error(`Unknown eval cases: ${unknown.join(", ")}`);
}

const cases = only?.length
  ? recallCases.filter((testCase) => only.includes(testCase.id))
  : recallCases;

const harness = await loadHarness();
const embeddingModel = resolveEmbeddingModel(harness.config);

const embedder = createEmbedder({
  baseUrl: embeddingModel.definition.baseUrl,
  apiKey: embeddingModel.apiKey,
  model: embeddingModel.definition.modelId,
  dimensions: embeddingModel.definition.dimensions,
});

const store = isolateCollection(createVectorStore({ url: QDRANT_URL }));
const database = await createTestDatabase();
const fixtureIdByRowId = new Map<string, string>();

/**
 * Inserts the corpus for one new user and indexes it with the real embedder, in the way the worker
 * indexes a playbook. It returns the id of the user, whose playbooks the searches are limited to.
 */
async function indexCorpus(): Promise<string> {
  const [user] = await database.db
    .insert(users)
    .values({ email: `${crypto.randomUUID()}@example.com` })
    .returning({ id: users.id });

  const rows = await database.db
    .insert(playbooks)
    .values(
      corpus.map(({ topic, information, instruction }) => ({
        userId: user.id,
        timezone: "UTC",
        topic,
        information,
        instruction,
      })),
    )
    .returning();

  rows.forEach((row, index) => fixtureIdByRowId.set(row.id, corpus[index].id));

  const vectors = await embedder.embed(rows.map(toEmbeddingText));

  await store.ensureCollection({ name: KNOWLEDGE_COLLECTION, dimensions: embedder.dimensions });
  await store.upsert(
    KNOWLEDGE_COLLECTION,
    rows.map((row, index) => ({
      id: row.id,
      vector: vectors[index],
      metadata: toVectorMetadata(row),
    })),
  );

  return user.id;
}

/** Builds the eval target, which searches the corpus of `userId` with the real embedder and index. */
function createTarget(userId: string): EvalTarget<RecallInput, RecallOutput> {
  return async (input, _testCase, context) => {
    const result = await searchKnowledge(
      { db: database.db, store, embedder },
      { userId, text: input.text },
      { signal: context?.signal },
    );

    if (result.status === "no_reliable_result") {
      return { status: result.status, retrieved: [] };
    }

    return {
      status: "found",
      retrieved: result.matches.map(
        ({ playbook }) => fixtureIdByRowId.get(playbook.id) ?? playbook.id,
      ),
    };
  };
}

/**
 * Passes when every relevant playbook is among the first five matches, which is a Recall@5 of 1 for
 * the case. It applies to the cases that have a relevant playbook.
 */
const recall = defineMetric({
  name: "recall-at-5",
  dataType: "BOOLEAN",
  evaluate({ case: testCase, output }) {
    const relevant = [...(testCase.expected?.relevant ?? [])];

    if (relevant.length === 0) {
      return EvalOutcome.pass(true, { comment: NOT_APPLICABLE });
    }

    const score = recallAtK(relevant, [...output.retrieved], KNOWLEDGE_SEARCH_LIMIT);

    return score === 1
      ? EvalOutcome.pass(true)
      : EvalOutcome.fail(false, {
          comment: `Recall@5 ${score.toFixed(2)}. Wanted [${relevant.join(", ")}], got [${output.retrieved.join(", ")}]`,
        });
  },
});

/**
 * Passes when a question that no playbook answers finds no reliable result, so the pipeline
 * abstains instead of drafting from an unrelated playbook. It applies to the cases without a
 * relevant playbook.
 */
const abstains = defineMetric({
  name: "correct-abstention",
  dataType: "BOOLEAN",
  evaluate({ case: testCase, output }) {
    if ((testCase.expected?.relevant ?? []).length > 0) {
      return EvalOutcome.pass(true, { comment: NOT_APPLICABLE });
    }

    return output.status === "no_reliable_result"
      ? EvalOutcome.pass(true)
      : EvalOutcome.fail(false, {
          comment: `Found [${output.retrieved.join(", ")}] for a question that no playbook answers`,
        });
  },
});

/**
 * The quality gate of the retrieval suite, as pass rates over the cases that each metric applies
 * to. Both depend on the embedding model and on `DEFAULT_MIN_SCORE`, so changing either must
 * revisit them.
 */
const thresholds: Thresholds = {
  "recall-at-5": 0.9,
  "correct-abstention": 0.75,
};

try {
  const userId = await indexCorpus();

  const result = await runEvalCli({
    name: "pipeline-recall",
    cases,
    target: createTarget(userId),
    reporters,
    concurrency: 4,
    metrics: [recall, abstains],
  });

  const relevantById = new Map<string, string[]>(
    cases.map((testCase) => [testCase.id, [...testCase.expected.relevant]]),
  );

  const scores = result.results.flatMap((entry) => {
    const relevant = relevantById.get(entry.case.id) ?? [];

    return relevant.length === 0 || !entry.output
      ? []
      : [recallAtK(relevant, [...entry.output.retrieved], KNOWLEDGE_SEARCH_LIMIT)];
  });

  const mean = scores.reduce((sum, score) => sum + score, 0) / Math.max(scores.length, 1);

  console.log(
    `\nMean Recall@${KNOWLEDGE_SEARCH_LIMIT}: ${mean.toFixed(3)} over ${scores.length} cases`,
  );

  applyGate(result, thresholds);
} finally {
  try {
    await store.deleteCollection(KNOWLEDGE_COLLECTION);
  } finally {
    await database.drop();
  }
}
