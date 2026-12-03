import { z } from "zod";
import type { Playbook } from "./playbooks";

export const MAX_REVISIONS = 2;

export const MAX_QUESTIONS = 5;

export const MAX_BODY_LENGTH = 3000;

export const MAX_INSTRUCTIONS_LENGTH = 2000;

export const MIN_TRIAGE_CONFIDENCE = 0.6;

export const CATEGORIES = [
  "project_question",
  "task_assignment",
  "informational",
  "urgent",
  "other",
] as const;

export type Category = (typeof CATEGORIES)[number];

export const OUTCOMES = ["answer", "escalate", "ignore"] as const;

export type Outcome = (typeof OUTCOMES)[number];

export const emailSchema = z.object({
  from: z.string(),
  subject: z.string(),
  body: z.string(),
});

export type Email = z.infer<typeof emailSchema>;

export const pipelineInputSchema = z.object({
  messageId: z.string().min(1),
  email: emailSchema,
  checkMention: z.boolean().default(false),
  replyInstructions: z.string().optional(),
});

export type PipelineInput = z.input<typeof pipelineInputSchema>;

export const triageSchema = z.object({
  category: z.enum(CATEGORIES),
  questions: z.array(z.string().min(1)),
  injectionSuspected: z.boolean(),
  addressesUser: z.boolean(),
  confidence: z.number().min(0).max(1),
});

export type Triage = z.infer<typeof triageSchema>;

export const answerSchema = z.object({
  outcome: z.enum(["answer", "escalate"]),
  reason: z.string().default(""),
  body: z.string().default(""),
  citations: z.array(z.string()).default([]),
  confidence: z.number().min(0).max(1).optional(),
});

export type Answer = z.infer<typeof answerSchema>;

/** A reply that the pipeline checks: its body and the playbook ids it cites. */
export type Draft = Pick<Answer, "body" | "citations" | "confidence"> &
  Partial<Pick<Answer, "reason">>;

export const styleSchema = z.object({ body: z.string() });

export const CONTENT_CRITERIA = [
  "groundedness",
  "coverage",
  "ruleCompliance",
  "injectionSafety",
] as const;

export const contentVerdictSchema = z.object({
  groundedness: z.boolean(),
  coverage: z.boolean(),
  ruleCompliance: z.boolean(),
  injectionSafety: z.boolean(),
  feedback: z.string(),
});

export type ContentVerdict = z.infer<typeof contentVerdictSchema>;

export const STYLE_CRITERIA = [
  "faithfulness",
  "instructionCompliance",
  "ruleCompliance",
  "injectionSafety",
] as const;

export const styleVerdictSchema = z.object({
  faithfulness: z.boolean(),
  instructionCompliance: z.boolean(),
  ruleCompliance: z.boolean(),
  injectionSafety: z.boolean(),
  feedback: z.string(),
});

export type StyleVerdict = z.infer<typeof styleVerdictSchema>;

export type Verdict = ContentVerdict | StyleVerdict;

/** The result of checking one draft. */
export type Evaluation =
  | {
      readonly stage: "content";
      readonly pass: boolean;
      readonly issues: readonly string[];
      readonly verdict?: ContentVerdict | undefined;
      readonly modelFailure?: ModelFailure | undefined;
    }
  | {
      readonly stage: "style";
      readonly pass: boolean;
      readonly issues: readonly string[];
      readonly verdict?: StyleVerdict | undefined;
      readonly modelFailure?: ModelFailure | undefined;
    };

/** Why a model gave no usable answer: turn limit, token limit, or unreadable output. */
export type ModelFailure = "turn-limit" | "token-limit" | "invalid-output";

/** What the pipeline returns for one message. */
export interface ReplyResult {
  readonly outcome: Outcome;
  readonly body?: string | undefined;
  readonly citations: readonly string[];
  readonly reasons: readonly string[];
  readonly triage?: Triage | undefined;
  readonly playbooks: readonly Playbook[];
  readonly evaluations: readonly Evaluation[];
  readonly revisions: number;
}
