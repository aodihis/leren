# 0080. The user stops an assistant chat run with its own request

- Status: Superseded
- Date: 2026-12-01
- Affects: apps/api, apps/platform, docs/overview/README.md, docs/rules/backend.md
- Superseded by: [0081](0081-assistant-runs-in-redis-with-resumable-streams.md)

## Context

Since [0079](0079-assistant-runs-outlive-the-request.md), a chat run belongs to the server and outlives the request that started it. Closing the stream no longer stops a run, so the user had no way to stop an answer they no longer want.

## Decision

- `POST /api/assistant/conversations/:sessionId/stop` cancels the user's run of that conversation and answers `204` once it has stopped. It answers `204` when nothing runs, so stopping twice is safe, and it never stops another user's run.
- The turns that the run saved before it stopped stay. When the run stopped before it saved the question, the route saves the question, so the conversation keeps it. The unfinished answer is not saved.
- While the assistant answers, the chat's Send button is a Stop button. The page detaches from its stream before it asks the server to stop, so a stopped answer is not shown as a failure, and it keeps the partial answer it showed until the chat is opened again.

## Consequences

- The user can stop an answer in the chat they are in and in a chat they return to.
- A stopped answer is lost when the chat is opened again, because only finished turns are saved.
- Stopping depends on the run being tracked in the same API process, as in 0079.
- The route stops whichever run of the conversation is in progress. A stop that arrives after its run ended and a new run of the same chat started, for example from another tab, stops the new run.
- The route answers once the run has stopped. A step of the run that ignores the abort signal delays the answer until the step ends.
