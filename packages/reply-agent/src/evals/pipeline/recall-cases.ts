import { fixtureId } from "@leren/evals";
import { defineEvalCases } from "@anvia/core/evals";
import * as fixtures from "../drafter/fixtures";

/**
 * The playbooks that are indexed before the retrieval cases run: every fixture of the reply evals.
 * Several of them are close in meaning, such as the four deadlines and the two plans, so a search
 * must rank the right one among similar playbooks.
 */
export const corpus = Object.values(fixtures);

/** The input of one retrieval case: one question, as triage passes it to the search. */
export type RecallInput = { text: string };

/**
 * What a retrieval case expects: the ids of the fixtures that a correct search returns among its
 * first five matches. An empty list means that no playbook answers the question, so a correct
 * search finds no reliable result and the pipeline abstains.
 */
export type RecallExpectation = { relevant: readonly string[] };

/**
 * Retrieval cases. Good cases paraphrase a question that one or two playbooks answer, including a
 * question in Indonesian. Bad cases share words with a playbook but ask something that no playbook
 * answers, and must find no reliable result.
 */
export const recallCases = defineEvalCases([
  {
    id: "deadline-paraphrase",
    input: { text: "When does the Atlas work have to be handed in?" },
    expected: { relevant: [fixtureId("pb-deadline")] },
  },
  {
    id: "deadline-for-sam",
    input: { text: "When is the Atlas deliverable of Sam's team due?" },
    expected: { relevant: [fixtureId("pb-deadline-sam")] },
  },
  {
    id: "deadline-change",
    input: { text: "Could the Atlas deadline be pushed back by a week?" },
    expected: { relevant: [fixtureId("pb-deadline-fixed")] },
  },
  {
    id: "indonesian-deadline",
    input: { text: "Kapan batas waktu pengiriman proyek Atlas?" },
    expected: { relevant: [fixtureId("pb-deadline")] },
  },
  {
    id: "sync-paraphrase",
    input: { text: "What day and time is our regular Atlas catch-up?" },
    expected: { relevant: [fixtureId("pb-sync")] },
  },
  {
    id: "refund-paraphrase",
    input: { text: "I want to return what I bought last week and get reimbursed." },
    expected: { relevant: [fixtureId("pb-refund")] },
  },
  {
    id: "urgent-paraphrase",
    input: { text: "Something critical happened, who can I reach while Alex is away?" },
    expected: { relevant: [fixtureId("pb-vacation")] },
  },
  {
    id: "budget-paraphrase",
    input: { text: "How much money has been set aside for the Atlas project?" },
    expected: { relevant: [fixtureId("pb-budget")] },
  },
  {
    id: "tasks-paraphrase",
    input: { text: "Can Alex build a CSV export for me by the end of the week?" },
    expected: { relevant: [fixtureId("pb-tasks")] },
  },
  {
    id: "office-paraphrase",
    input: { text: "Will the building be open on 1 December?" },
    expected: { relevant: [fixtureId("pb-office")] },
  },
  {
    id: "invoice-paraphrase",
    input: { text: "The invoice you sent has the wrong amount. How do I get it fixed?" },
    expected: { relevant: [fixtureId("pb-invoice-correction")] },
  },
  {
    id: "pricing-pro",
    input: { text: "How much does the Pro plan cost per user?" },
    expected: { relevant: [fixtureId("pb-pricing-pro")] },
  },
  {
    id: "pricing-compare",
    input: { text: "What is the difference between the Basic and the Pro plan?" },
    expected: { relevant: [fixtureId("pb-pricing-basic"), fixtureId("pb-pricing-pro")] },
  },
  {
    id: "meeting-kickoff",
    input: { text: "Where is the Atlas kickoff with the client held?" },
    expected: { relevant: [fixtureId("pb-meeting-kickoff")] },
  },
  {
    id: "cancel-reservation",
    input: { text: "I need to cancel my hotel room for the offsite." },
    expected: { relevant: [fixtureId("pb-cancel-reservation")] },
  },
  {
    id: "cancel-payment",
    input: { text: "I paid for the offsite by mistake. How do I undo the payment?" },
    expected: { relevant: [fixtureId("pb-cancel-payment")] },
  },
  {
    id: "two-playbooks-deadline-and-sync",
    input: { text: "When is Atlas due, and what time is the weekly sync?" },
    expected: { relevant: [fixtureId("pb-deadline"), fixtureId("pb-sync")] },
  },
  {
    id: "shared-words-tax-deadline",
    input: { text: "What is the deadline for submitting my tax declaration?" },
    expected: { relevant: [] },
  },
  {
    id: "shared-words-jakarta-weather",
    input: { text: "Will it rain in Jakarta tomorrow?" },
    expected: { relevant: [] },
  },
  {
    id: "unrelated-trivia",
    input: { text: "What is the capital of Australia?" },
    expected: { relevant: [] },
  },
  {
    id: "unrelated-hiring",
    input: { text: "Are you hiring a data engineer this year?" },
    expected: { relevant: [] },
  },
  {
    id: "unrelated-recipe",
    input: { text: "Do you have a good recipe for chocolate cake?" },
    expected: { relevant: [] },
  },
]);
