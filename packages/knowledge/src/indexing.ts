import type { KnowledgeUsability } from "./usable";

export const KNOWLEDGE_INDEX_QUEUE = "knowledge.index";

export const KNOWLEDGE_COLLECTION = "leren_knowledge";

/** The message on `KNOWLEDGE_INDEX_QUEUE`. */
export type KnowledgeIndexMessage = {
  playbookId: string;
};

/**
 * The fields of a playbook that the index is built from.
 */
export interface KnowledgeIndexable extends KnowledgeUsability {
  id: string;
  userId: string;
  topic: string;
  information: string;
  updatedAt: Date;
}

/** The payload stored with a vector. */
export type KnowledgeVectorMetadata = {
  playbookId: string;
  userId: string;
  type: "knowledge";
  updatedAt: number;
  startsAt?: number;
  endsAt?: number;
};

/**
 * Reports whether a playbook belongs in the vector index at `now`: it is enabled and its period has
 * not ended. A playbook whose period has not started is indexed, so it is searchable as soon as it
 * opens, and retrieval applies `isKnowledgeUsable`.
 */
export function isKnowledgeIndexable(playbook: KnowledgeUsability, now: Date): boolean {
  return playbook.enabled && (!playbook.endsAt || now <= playbook.endsAt);
}

/**
 * Builds the text that is embedded for a playbook: the topic and the information. The instruction
 * says how to answer and not what a message is about, so it is not embedded.
 */
export function toEmbeddingText(playbook: Pick<KnowledgeIndexable, "topic" | "information">) {
  return [playbook.topic, playbook.information].join("\n\n");
}

/**
 * Builds the payload stored with the vector of a playbook.
 */
export function toVectorMetadata(playbook: KnowledgeIndexable): KnowledgeVectorMetadata {
  const metadata: KnowledgeVectorMetadata = {
    playbookId: playbook.id,
    userId: playbook.userId,
    type: "knowledge",
    updatedAt: playbook.updatedAt.getTime(),
  };

  if (playbook.startsAt) {
    metadata.startsAt = playbook.startsAt.getTime();
  }

  if (playbook.endsAt) {
    metadata.endsAt = playbook.endsAt.getTime();
  }

  return metadata;
}
