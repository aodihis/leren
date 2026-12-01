# 0081. Assistant chat runs are registered in Redis and stream through Anvia's resumable streams

- Status: Accepted
- Date: 2026-12-01
- Affects: apps/api, apps/platform, packages/chat-runs, docs/rules/backend.md, docs/rules/packages.md, docs/overview/README.md

## Context

[0079](0079-assistant-runs-outlive-the-request.md) made a chat run outlive its request and tracked the runs in progress in the API process, and [0080](0080-stop-an-assistant-chat-run.md) let the user stop a run in that process. That is wrong for more than one API process or after a restart, and a user who returned to a chat saw the answer only when it was saved, not as it was written. [0053](0053-redis-and-per-user-mcp-rate-limit.md) asks for a decision for every new use of Redis.

## Decision

- Add `@leren/chat-runs`. Its `ChatRunRegistry` registers the run of a conversation in Redis with one atomic write, so a second message to a running chat is refused with `409` in every process. A run expires after 10 minutes without a refresh, and its process refreshes it every minute, so the run of a crashed process is reported for at most 10 minutes. Keys start with `chat-runs:`.
- Any process can stop a run that another one owns. A stop is announced on a Redis channel and also left as a key that the owner checks every second, because pub/sub can lose a message. `POST /api/assistant/conversations/:sessionId/stop` answers `204` once the run has stopped or when nothing runs. A stop that is not answered within 10 seconds removes a run that has not been refreshed for 2 minutes, because its owner is gone, and ends its stream. It leaves a refreshed run alone, and the stop or the delete is then refused with `409`.
- From 0080, the Stop button and the platform's handling of a failed stop stay. A stopped run, including one that a stop removed, ends its history with the assistant note "You stopped this answer.", after its question when it had saved nothing. The history then alternates, and the agent does not answer the stopped question together with the next one, which it did when the question was kept alone. A history that already ends in a finished reply gets no note. A run that a shutdown stopped gets "This answer was interrupted." instead, and a run that failed with an error gets "This answer failed.". The notes live in `@leren/chat-runs/notes`, which has no dependencies, so the platform keeps a partial answer on screen when the saved history ends in a note.
- On shutdown, the API refuses new chat messages with `503`, stops its own runs, including those that are still starting, and only then closes Redis, so a restart leaves no conversation reported as running.
- The routes that only show conversations treat an unreachable Redis as no run, so saved conversations still load, and the conversation reports `runStatusKnown: false` so the platform keeps its resume cursor. Sending a message, resuming, stopping or deleting while Redis is unreachable is refused with `503`.
- `@leren/chat-runs` also implements Anvia's `ResumableStreamStore` on Redis streams. A running stream is kept for 10 minutes after its last event, and its run renews it every minute, so the stream of a crashed process ends with its run. An ended stream is kept for 15 minutes. Keys start with `chat-streams:`. The in-memory registry and Anvia's in-memory store serve tests and a single process, and both pairs pass one contract test.
- The API opens the stream of a run and writes its client events to it in the background, in order and without blocking the agent. A failed write loses that event, and the run drops its writes for 5 seconds after a failure, so a down Redis cannot slow the answer. `POST /api/assistant/chat` answers from the stream, and the same request with a `resume` cursor answers from that cursor. The stream id starts with the user and the conversation. While a conversation runs, only its current run resumes, and otherwise only a conversation that still exists resumes, so other requests are refused with `404`. A reader retries short Redis failures before it ends the stream with an error.
- The platform's `useChat` keeps its cursor in `localStorage` and resumes when the server reports the chat as running with the cursor's stream, so a user who returns to a chat, or reloads the page, sees the answer continue. A cursor of another run is deleted. A cursor holds the chat's messages, so the platform also deletes it when the chat is not running, when the chat is deleted and when the user signs out. A browser without a cursor shows the chat as working until the answer is saved, as in 0079.
- Everything else in 0079 stays: a run outlives its request, the history lists running conversations, and a conversation's prompt is shown until the run saves it.

## Consequences

- Several API processes can serve the chat, and a run survives the process that served its request but not the process that runs it. An API shutdown stops its runs, which keep their questions and saved steps but not their unfinished answers.
- Every chat run writes each event to Redis, and every reader of a running answer holds its own Redis connection while it waits for events. Many open readers can reach the Redis connection limit, and a shared reader is a later change.
- A stream is gone 15 minutes after it ends, so a cursor older than that falls back to the saved conversation.
- A stop that arrives after its run ended and a new run of the same chat started, for example from another tab, stops the new run.
