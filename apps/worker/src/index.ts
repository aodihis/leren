import { loadHarness, resolveEmbeddingModel, resolveTaskModel } from "@leren/agents";
import { createChannelProviders, parseEncryptionKey } from "@leren/channels";
import { createDb } from "@leren/db";
import { EMAIL_DELIVER_QUEUE } from "@leren/inbox";
import { createEmbedder } from "@leren/embedder";
import { createObserver } from "@leren/observability";
import { createRabbitMqQueue } from "@leren/queue";
import { readReplyPrompts } from "@leren/reply-agent";
import { createVectorStore } from "@leren/vector-db";

import harness from "../../../harness.config";
import { loadConfig } from "./config";
import { logger } from "./logger";
import { createJobs } from "./modules";
import { EMAIL_CLEANUP_QUEUE } from "./modules/email-cleanup/job";
import { requestEmailPolls } from "./modules/email-poll/job";
import { KNOWLEDGE_DRIFT_QUEUE } from "./modules/knowledge-index/job";
import { createPipelineRunner } from "./modules/reply-run/pipeline";
import { Worker } from "./worker";

const config = loadConfig();
const roles = new Set(config.WORKER_ROLES);

const queue = await createRabbitMqQueue({
  url: config.RABBITMQ_URL,
  onConnectionLost: (error) => {
    logger.fatal("Lost the RabbitMQ connection", { error });
    process.exit(1);
  },
});

const db = createDb(config.DATABASE_URL);

/**
 * The one observer of the process. It batches telemetry, so it is flushed after each reply run and
 * closed when the process stops, or the last batch is lost.
 */
const observer = createObserver();

/**
 * Builds what the reply pipeline needs. In a process that also runs other roles, a missing model,
 * prompt or MCP session secret only disables the pipeline, and queued messages wait. A process
 * whose only role is `processor` fails at startup instead.
 */
async function createReplyRun() {
  try {
    if (!config.MCP_SESSION_SECRET) {
      throw new Error("MCP_SESSION_SECRET is not set");
    }

    const loaded = await loadHarness();

    return {
      db,
      observer,
      sessions: { db, secret: config.MCP_SESSION_SECRET },
      publishDeliver: async (message: { messageId: string }) => {
        await queue.publish(EMAIL_DELIVER_QUEUE, message, { idempotencyKey: message.messageId });
      },
      runPipeline: createPipelineRunner({
        harness: loaded,
        models: {
          triage: resolveTaskModel(loaded.config, "replyTriage").key,
          draft: resolveTaskModel(loaded.config, "reply").key,
          judge: resolveTaskModel(loaded.config, "replyJudge").key,
        },
        prompts: await readReplyPrompts(loaded),
        observer,
        mcpUrl: config.MCP_URL,
      }),
    };
  } catch (error) {
    if (!roles.has("listener") && !roles.has("indexer")) {
      throw error;
    }

    logger.warn("The reply pipeline is disabled", { error });

    return undefined;
  }
}

/**
 * Builds the vector store and the embedder of the `indexer` role. They are required only when the
 * role starts, so a process without it needs no embedding model and no vector store (decision 0045).
 */
function createIndexer() {
  if (!config.VECTOR_STORE_URL) {
    throw new Error("The indexer role needs VECTOR_STORE_URL");
  }

  const embeddingModel = resolveEmbeddingModel(harness);

  return {
    store: createVectorStore({ url: config.VECTOR_STORE_URL, apiKey: config.VECTOR_STORE_API_KEY }),
    embedder: createEmbedder({
      baseUrl: embeddingModel.definition.baseUrl,
      apiKey: embeddingModel.apiKey,
      model: embeddingModel.definition.modelId,
      dimensions: embeddingModel.definition.dimensions,
    }),
  };
}

const channels =
  roles.has("listener") || roles.has("processor")
    ? {
        providers: createChannelProviders(config),
        encryptionKey: config.CHANNEL_TOKEN_ENCRYPTION_KEY
          ? parseEncryptionKey(config.CHANNEL_TOKEN_ENCRYPTION_KEY)
          : undefined,
      }
    : undefined;

const jobs = createJobs({
  queue,
  db,
  listener:
    channels && roles.has("listener")
      ? { channels, pollIntervalMs: config.EMAIL_POLL_INTERVAL_SECONDS * 1000 }
      : undefined,
  processor:
    channels && roles.has("processor")
      ? {
          reply: await createReplyRun(),
          deliver: { channels },
          retentionDays: config.EMAIL_RETENTION_DAYS,
        }
      : undefined,
  indexer: roles.has("indexer") ? createIndexer() : undefined,
});

const worker = new Worker({ queue, jobs });

await worker.start();

logger.info("Worker started", {
  roles: [...roles],
  jobs: jobs.map((job) => job.name),
});

/** The timers of the started roles. Each belongs to one role, so a process runs only its own. */
const timers: NodeJS.Timeout[] = [];

/** Runs `request` now and every `intervalMs`. A failure is logged, and the next tick asks again. */
function every(intervalMs: number, failure: string, request: () => Promise<unknown>): void {
  const tick = () => {
    request().catch((error: unknown) => {
      logger.error(failure, { error });
    });
  };

  tick();
  timers.push(setInterval(tick, intervalMs));
}

if (roles.has("indexer")) {
  every(
    config.KNOWLEDGE_DRIFT_INTERVAL_MINUTES * 60_000,
    "Could not request a knowledge drift check",
    () => queue.publish(KNOWLEDGE_DRIFT_QUEUE, {}),
  );
}

if (channels && roles.has("processor")) {
  every(config.EMAIL_CLEANUP_INTERVAL_MINUTES * 60_000, "Could not request the email cleanup", () =>
    queue.publish(EMAIL_CLEANUP_QUEUE, {}),
  );
}

if (channels && roles.has("listener")) {
  every(config.EMAIL_POLL_INTERVAL_SECONDS * 1000, "Could not request the email polls", () =>
    requestEmailPolls({ db, channels, queue }),
  );
}

const shutdown = async () => {
  logger.info("Shutting down worker");

  for (const timer of timers) {
    clearInterval(timer);
  }

  await worker.stop();
  await queue.close();
  await observer.close();
  process.exit(0);
};

process.on("SIGINT", shutdown);

process.on("SIGTERM", shutdown);
