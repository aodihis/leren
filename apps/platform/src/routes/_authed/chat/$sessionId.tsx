import { parseMessages } from "@anvia/core/completion";
import { initialMessagesFromMemory } from "@anvia/react";
import { createFileRoute, getRouteApi, useRouter } from "@tanstack/react-router";

import { api } from "../../../modules/api/api-client";
import { Conversation } from "../../../modules/assistant/components/conversation";
import { useRefreshWhenRunsEnd } from "../../../modules/assistant/use-refresh-when-runs-end";

const authed = getRouteApi("/_authed");

export const Route = createFileRoute("/_authed/chat/$sessionId")({
  gcTime: 0,
  loader: async ({ params }) => {
    const response = await api.api.assistant.conversations[":sessionId"].$get({
      param: { sessionId: params.sessionId },
    });

    if (!response.ok) {
      throw new Error("Could not open this chat.");
    }

    const body = await response.json();

    return {
      messages: initialMessagesFromMemory(parseMessages(body.messages)),
      running: body.running,
      runStatusKnown: body.runStatusKnown,
      streamId: body.streamId,
    };
  },
  component: ChatPage,
});

/**
 * The assistant chat, filling the page. An unused id is a new chat with the welcome screen.
 * The sidebar history reloads when a run ends or the user leaves a working chat. The page watches
 * its own server run when the separately loaded history does not list it as running.
 */
function ChatPage() {
  const { sessionId } = Route.useParams();
  const { messages, running, runStatusKnown, streamId } = Route.useLoaderData();
  const { user } = authed.useRouteContext();
  const { available, conversations } = authed.useLoaderData();
  const router = useRouter();

  const listed = conversations.find((conversation) => conversation.id === sessionId);
  const title = listed?.title;

  useRefreshWhenRunsEnd(running && !listed?.running ? [sessionId] : []);

  return (
    <div className="flex h-full min-h-0 flex-col bg-surface">
      <header className="flex h-header flex-none items-center border-b px-6">
        <h1 className="min-w-0 truncate text-title-sm font-semibold">{title ?? "New chat"}</h1>
      </header>
      <Conversation
        key={sessionId}
        id={sessionId}
        title={title}
        initialMessages={messages}
        running={running}
        runStatusKnown={runStatusKnown}
        streamId={streamId}
        available={available}
        userName={user.firstName || user.name || user.email}
        onRunEnd={() => router.invalidate()}
        onLeaveWhileWorking={() =>
          void router.invalidate({ filter: (match) => match.routeId === "/_authed" })
        }
      />
    </div>
  );
}
