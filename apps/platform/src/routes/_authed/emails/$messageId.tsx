import { Button, Tabs, TabsContent } from "@leren/ui";
import { Link, createFileRoute, notFound, useNavigate } from "@tanstack/react-router";
import { ExternalLinkIcon } from "lucide-react";
import { useState } from "react";
import type { ReactNode } from "react";

import { api } from "../../../modules/api/api-client";
import { EmailStatusBadge } from "../../../modules/emails/components/email-status-badge";
import { formatTime } from "../../../modules/emails/format-time";
import {
  CATEGORY_LABELS,
  DELIVERY_LABELS,
  DELIVERY_MODE_LABELS,
  OUTCOME_LABELS,
  STATUS_REASON_LABELS,
  labelFor,
} from "../../../modules/emails/labels";
import type { EmailDetail as Email } from "../../../modules/emails/types";
import { PageTabsList } from "../../../modules/layout/components/page-tabs-list";
import { StickyPageHeader } from "../../../modules/layout/components/sticky-page-header";

type TabName = "email" | "decision";

const TABS: { value: TabName; label: string }[] = [
  { value: "email", label: "Received email" },
  { value: "decision", label: "Decision" },
];

export const Route = createFileRoute("/_authed/emails/$messageId")({
  validateSearch: (search: Record<string, unknown>): { tab?: TabName } => ({
    tab: search.tab === "decision" ? "decision" : undefined,
  }),
  shouldReload: false,
  loader: async ({ params }) => {
    const response = await api.api.messages[":id"].$get({ param: { id: params.messageId } });

    if (response.status === 404) {
      throw notFound();
    }

    if (!response.ok) {
      throw new Error("Could not load the email.");
    }

    return response.json();
  },
  notFoundComponent: () => <p className="text-ink-muted">This email does not exist.</p>,
  component: EmailPage,
});

type Delivery = NonNullable<Email["decision"]>["delivery"];

/** A card of the side panel, in the style of the playbook form. */
function SidePanel({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="space-y-3 rounded-lg border bg-surface p-4">
      <h2 className="text-title-sm font-semibold">{title}</h2>
      {children}
    </section>
  );
}

/** A list of labelled values. A row whose value is `null` is left out. */
function Fields({ rows }: { rows: [string, ReactNode][] }) {
  return (
    <dl className="grid grid-cols-[8rem_1fr] gap-x-4 gap-y-2 text-sm">
      {rows
        .filter(([, value]) => value !== null)
        .map(([label, value]) => (
          <div key={label} className="contents">
            <dt className="text-ink-muted">{label}</dt>
            <dd className="break-words">{value}</dd>
          </div>
        ))}
    </dl>
  );
}

function Text({ children }: { children: string }) {
  return <pre className="whitespace-pre-wrap rounded-md bg-subtle p-4 text-sm">{children}</pre>;
}

function Json({ value }: { value: unknown }) {
  return (
    <pre className="overflow-x-auto rounded-md bg-subtle p-3 text-xs">
      {JSON.stringify(value, null, 2)}
    </pre>
  );
}

/**
 * The page that frames a formatted reply. Links open in a new tab. The base styles stand in for
 * those of a mail client, so the frame uses a plain font and a white page instead of design tokens.
 */
function previewDocument(html: string): string {
  return `<!doctype html><html><head><meta charset="utf-8"><base target="_blank"><style>body{margin:0;padding:12px;font:14px/1.5 system-ui,sans-serif}img{max-width:100%;height:auto}</style></head><body>${html}</body></html>`;
}

/**
 * Shows the HTML of a reply as it is sent. The frame runs no script and is sized to its content
 * once it and its images have loaded.
 */
function HtmlReply({ html }: { html: string }) {
  const [height, setHeight] = useState(240);

  return (
    <iframe
      title="HTML reply"
      sandbox="allow-same-origin allow-popups allow-popups-to-escape-sandbox"
      srcDoc={previewDocument(html)}
      style={{ height }}
      className="w-full rounded-md border bg-white"
      onLoad={(event) =>
        setHeight(event.currentTarget.contentDocument?.documentElement.scrollHeight ?? height)
      }
    />
  );
}

/**
 * Shows the email as it arrived. An ignored email keeps only its subject and addresses (decision
 * 0073), so its body is replaced by the reason it was ignored.
 */
function ReceivedEmail({ email }: { email: Email }) {
  return (
    <div className="max-w-3xl space-y-6">
      <Fields
        rows={[
          ["From", email.from],
          ["To", email.to.join(", ") || "—"],
          ["Cc", email.cc.length > 0 ? email.cc.join(", ") : null],
          ["Received", formatTime(email.receivedAt)],
          [
            "Status",
            email.statusReason ? labelFor(STATUS_REASON_LABELS, email.statusReason) : null,
          ],
        ]}
      />
      {email.ignored ? (
        <p className="text-sm text-ink-muted">
          No playbook handled this email, so only its subject and addresses are kept.
        </p>
      ) : (
        <Text>{email.body}</Text>
      )}
    </div>
  );
}

/** Shows how the reply was delivered, with the raw request and answer behind a disclosure. */
function DeliveryPanel({
  delivery,
  state,
}: {
  delivery: Delivery;
  state: NonNullable<Delivery["state"]>;
}) {
  return (
    <SidePanel title="Delivery">
      <Fields
        rows={[
          ["Mode", labelFor(DELIVERY_MODE_LABELS, delivery.mode)],
          ["State", DELIVERY_LABELS[state]],
          ["Finished", formatTime(delivery.finishedAt)],
          [
            "Error",
            delivery.error ? (
              <>
                {labelFor(STATUS_REASON_LABELS, delivery.error.code)}
                {delivery.error.detail && (
                  <span className="block text-ink-muted">{delivery.error.detail}</span>
                )}
              </>
            ) : null,
          ],
        ]}
      />
      <details className="text-sm">
        <summary className="cursor-pointer text-ink-muted">Technical details</summary>
        <div className="mt-3 space-y-3">
          <Fields
            rows={[
              ["Attempts", String(delivery.attempts)],
              ["Started", formatTime(delivery.startedAt)],
              ["Draft id", delivery.mailboxDraftId],
              ["Sent message id", delivery.sentMessageId],
            ]}
          />
          {delivery.request !== null && <Json value={delivery.request} />}
          {delivery.response !== null && <Json value={delivery.response} />}
        </div>
      </details>
    </SidePanel>
  );
}

/** Shows what the assistant decided, the reply it wrote, the playbooks it cited and the delivery. */
function DecisionView({ email }: { email: Email }) {
  const { decision } = email;

  if (!decision) {
    return (
      <p className="text-sm text-ink-muted">
        {email.ignored
          ? `No decision: ${labelFor(STATUS_REASON_LABELS, email.statusReason).toLowerCase()}.`
          : "The assistant has not decided on this email yet."}
      </p>
    );
  }

  return (
    <div className="grid items-start gap-8 lg:grid-cols-[minmax(0,1fr)_22rem]">
      <div className="min-w-0 space-y-8">
        <Fields
          rows={[
            ["Outcome", OUTCOME_LABELS[decision.outcome]],
            ["Category", labelFor(CATEGORY_LABELS, decision.category)],
            ["Reasons", decision.reasons.length > 0 ? decision.reasons.join(" ") : null],
          ]}
        />
        <section className="space-y-3">
          <h2 className="text-label font-semibold text-ink-muted">Reply</h2>
          {decision.bodyHtml && <HtmlReply html={decision.bodyHtml} />}
          {decision.body ? (
            <Text>{decision.body}</Text>
          ) : (
            <p className="text-sm text-ink-muted">The assistant wrote no reply.</p>
          )}
        </section>
      </div>
      <aside className="space-y-4 lg:sticky lg:top-36">
        <SidePanel title="Cited playbooks">
          {decision.citedPlaybooks.length > 0 ? (
            <ul className="space-y-1 text-sm">
              {decision.citedPlaybooks.map((playbook) => (
                <li key={playbook.id}>
                  <Link to="/playbooks/$playbookId" params={{ playbookId: playbook.id }}>
                    {playbook.topic}
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-ink-muted">The reply cites no playbook.</p>
          )}
        </SidePanel>
        {decision.delivery.state && (
          <DeliveryPanel delivery={decision.delivery} state={decision.delivery.state} />
        )}
      </aside>
    </div>
  );
}

/**
 * Shows one processed email in two tabs, the email as it arrived and the decision, with the active
 * tab in the URL. The user acts on a draft in the mailbox (decision 0046), which `mailboxUrl` opens
 * when the provider has a link.
 */
function EmailPage() {
  const email = Route.useLoaderData();
  const tab = Route.useSearch().tab ?? "email";
  const navigate = useNavigate();

  return (
    <Tabs
      value={tab}
      onValueChange={(value) =>
        void navigate({
          to: "/emails/$messageId",
          params: { messageId: email.id },
          search: value === "decision" ? { tab: "decision" } : {},
          replace: true,
        })
      }
      className="gap-0"
    >
      <StickyPageHeader className="space-y-3 pt-4">
        <div className="flex items-start justify-between gap-4">
          <div className="min-w-0 space-y-1">
            <div className="flex flex-wrap items-center gap-3">
              <h1 className="truncate text-title-lg font-semibold">
                {email.subject || "(no subject)"}
              </h1>
              <EmailStatusBadge status={email.status} />
            </div>
            <p className="truncate text-body-sm text-ink-muted">
              {email.from} · {formatTime(email.receivedAt)}
            </p>
          </div>
          {email.mailboxUrl && (
            <Button asChild variant="outline" size="sm">
              <a href={email.mailboxUrl} target="_blank" rel="noreferrer">
                Open in mailbox
                <ExternalLinkIcon />
              </a>
            </Button>
          )}
        </div>
        <PageTabsList tabs={TABS} />
      </StickyPageHeader>
      <TabsContent value="email" className="pb-12">
        <ReceivedEmail email={email} />
      </TabsContent>
      <TabsContent value="decision" className="pb-12">
        <DecisionView email={email} />
      </TabsContent>
    </Tabs>
  );
}
