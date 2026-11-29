import { Link, createFileRoute, notFound } from "@tanstack/react-router";
import { useState } from "react";
import type { ReactNode } from "react";

import { api } from "../../../modules/api/api-client";
import { EmailStatusBadge } from "../../../modules/emails/components/email-status-badge";
import {
  CATEGORY_LABELS,
  DELIVERY_LABELS,
  DELIVERY_MODE_LABELS,
  OUTCOME_LABELS,
  STATUS_REASON_LABELS,
  labelFor,
} from "../../../modules/emails/labels";

export const Route = createFileRoute("/_authed/emails/$messageId")({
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
  notFoundComponent: () => <p className="text-muted-foreground">This email does not exist.</p>,
  component: EmailPage,
});

const TIME_FORMAT = new Intl.DateTimeFormat(undefined, {
  dateStyle: "medium",
  timeStyle: "medium",
});

function formatTime(value: string | null): string {
  return value ? TIME_FORMAT.format(new Date(value)) : "—";
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="space-y-3">
      <h2 className="text-title-sm font-semibold">{title}</h2>
      {children}
    </section>
  );
}

function Fields({ rows }: { rows: [string, ReactNode][] }) {
  return (
    <dl className="grid grid-cols-[7.5rem_1fr] gap-x-4 gap-y-2 text-sm">
      {rows.map(([label, value]) => (
        <div key={label} className="contents">
          <dt className="text-ink-muted">{label}</dt>
          <dd className="break-words">{value}</dd>
        </div>
      ))}
    </dl>
  );
}

function Json({ label, value }: { label: string; value: unknown }) {
  return (
    <details>
      <summary className="cursor-pointer text-sm">{label}</summary>
      <pre className="mt-2 overflow-x-auto rounded-md bg-subtle p-3 text-xs">
        {JSON.stringify(value, null, 2)}
      </pre>
    </details>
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
 * Shows one email, its reply, the playbooks the reply cites and why the pipeline ended as it did,
 * with the delivery record beside them. The page has no actions, because the user acts on a draft
 * in the mailbox (decision 0046).
 */
function EmailPage() {
  const email = Route.useLoaderData();
  const { decision } = email;

  return (
    <div className="mx-auto max-w-5xl space-y-8">
      <div className="space-y-2">
        <Link to="/emails" className="text-sm">
          Back to processed emails
        </Link>
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="text-2xl font-semibold">{email.subject || "(no subject)"}</h1>
          <EmailStatusBadge status={email.status} />
        </div>
      </div>
      <div className="grid items-start gap-8 lg:grid-cols-[minmax(0,1fr)_22rem]">
        <div className="min-w-0 space-y-8">
          <Section title="Email">
            <Fields
              rows={[
                ["From", email.from],
                ["To", email.to.join(", ") || "—"],
                ["Received", formatTime(email.receivedAt)],
                ["Status reason", labelFor(STATUS_REASON_LABELS, email.statusReason)],
              ]}
            />
            <pre className="whitespace-pre-wrap rounded-md bg-subtle p-3 text-sm">{email.body}</pre>
          </Section>
          {decision ? (
            <Section title="Decision">
              <Fields
                rows={[
                  ["Outcome", OUTCOME_LABELS[decision.outcome]],
                  ["Category", labelFor(CATEGORY_LABELS, decision.category)],
                  ["Revisions", String(decision.revisions)],
                  ["Reasons", decision.reasons.length > 0 ? decision.reasons.join(" ") : "—"],
                ]}
              />
              <h3 className="text-sm font-semibold">Reply</h3>
              {decision.bodyHtml && (
                <>
                  <h4 className="text-label text-ink-muted">HTML</h4>
                  <HtmlReply html={decision.bodyHtml} />
                  <h4 className="text-label text-ink-muted">Plain text</h4>
                </>
              )}
              {decision.body ? (
                <pre className="whitespace-pre-wrap rounded-md bg-subtle p-3 text-sm">
                  {decision.body}
                </pre>
              ) : (
                <p className="text-muted-foreground">The assistant wrote no reply.</p>
              )}
              <h3 className="text-sm font-semibold">Cited playbooks</h3>
              {decision.citedPlaybooks.length > 0 ? (
                <ul className="list-disc pl-5 text-sm">
                  {decision.citedPlaybooks.map((playbook) => (
                    <li key={playbook.id}>
                      <Link to="/playbooks/$playbookId" params={{ playbookId: playbook.id }}>
                        {playbook.topic}
                      </Link>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-muted-foreground">The reply cites no playbook.</p>
              )}
            </Section>
          ) : (
            <p className="text-muted-foreground">
              The assistant has not decided on this email yet.
            </p>
          )}
        </div>
        {decision && (
          <aside className="lg:sticky lg:top-0">
            <section className="space-y-4 rounded-lg border bg-surface p-4">
              <h2 className="text-title-sm font-semibold">Delivery</h2>
              <Fields
                rows={[
                  ["Mode", labelFor(DELIVERY_MODE_LABELS, decision.delivery.mode)],
                  [
                    "State",
                    decision.delivery.state ? DELIVERY_LABELS[decision.delivery.state] : "—",
                  ],
                  ["Attempts", String(decision.delivery.attempts)],
                  ["Started", formatTime(decision.delivery.startedAt)],
                  ["Finished", formatTime(decision.delivery.finishedAt)],
                  ["Draft id", decision.delivery.mailboxDraftId ?? "—"],
                  ["Sent message id", decision.delivery.sentMessageId ?? "—"],
                  ["Error", decision.delivery.error ?? "—"],
                ]}
              />
              {decision.delivery.request !== null && (
                <Json
                  label="Request that was stored before the call"
                  value={decision.delivery.request}
                />
              )}
              {decision.delivery.response !== null && (
                <Json label="Answer of the provider" value={decision.delivery.response} />
              )}
            </section>
          </aside>
        )}
      </div>
    </div>
  );
}
