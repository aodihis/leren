# 0079. An assistant chat run outlives the request that started it

- Status: Superseded
- Date: 2026-12-01
- Affects: apps/api, apps/platform, docs/overview/README.md, docs/rules/backend.md
- Superseded by: [0081](0081-assistant-runs-in-redis-with-resumable-streams.md)

## Context

A chat run of the Assistant Agent was tied to its HTTP request in two ways. The route passed the request's abort signal to the run, and the run was driven by the response reading Anvia's agent stream, which cancels the run when its reader stops. The platform's `useChat` aborts its request when the chat page unmounts. Leaving the chat while the assistant answered therefore cancelled the run, and the turn was lost.

## Decision

- A run belongs to the server. `POST /api/assistant/chat` gives the run an abort signal of its own instead of the request's, and reads the agent stream to its end even after the client disconnects, so the run finishes and saves its turn.
- Deleting a conversation cancels its run and waits for it to stop before it clears the history, so a deleted conversation is not saved again.
- The API tracks the runs in progress in its process. `GET /api/assistant` marks each conversation with `running` and lists a running conversation that has nothing saved yet. `GET /api/assistant/conversations/:sessionId` returns `running` and, until the run saves it, the prompt being answered as the last message.
- A run counts as running until its `run_end` event, which Anvia emits after it saves the turn.
- The platform shows a running conversation as working, with a spinner in the chat history, and blocks sending to it. While a conversation runs, the platform checks the list every two seconds and reloads when a run ends, so the answer appears without a reload. The answer is not streamed after the user returns. A reply that the open page is streaming is never replaced by the working state.
- A second message to a running chat is still refused with `409`.

## Consequences

- Leaving the chat no longer loses a run, and the user sees that the assistant is still working when they return.
- Leaving the chat no longer stops a run. Only deleting the conversation does, and a stop control would need its own request. A shutdown of the API still ends runs without saving them.
- Which runs are in progress is held in memory, so it is correct for one API process. Several API processes, or a restart during a run, would report a run wrongly or lose it. Moving the state to Redis, or adopting Anvia's resumable streams, which would also stream the answer to a returning user, is a later step.
