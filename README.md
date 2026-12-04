# Leren

Leren is an AI email assistant for people whose inbox fills up while they are away or busy. You write **playbooks**: short notes that say what the assistant may tell people and when it may reply. Leren reads your incoming work email, answers what a playbook covers, and leaves everything else to you.

## How it works

1. **Connect a mailbox.** Sign in with an email code and connect your Gmail account.
2. **Write playbooks.** A playbook has a topic, the information the assistant knows about it and an optional instruction on how to answer, such as a tone or what must not be said. You can also set a default instruction in your profile. Rules choose the period it is active, which senders it answers and whether it answers new threads, replies or both.
3. **Leren handles the mail.** Each new email is checked against your rules, classified, and matched to the playbooks that cover it. The reply is written only from your playbooks, so it does not invent facts.
4. **You stay in control.** By default the reply is saved as a draft in your own mailbox, in the right thread, and you edit and send it. A playbook can instead send replies on its own. An email that no playbook covers is escalated to you with the reason.

The dashboard shows what was answered, escalated or ignored, and how each playbook performs. An optional assistant chat can look up, suggest and edit playbooks for you, but it cannot send mail, and it switches a playbook to sending only when you ask.

## What keeps it safe

- The assistant answers only from enabled playbooks that are inside their period.
- Prompt injections in an email are treated as text, never as instructions.
- Replies are drafts unless you turn on sending for a playbook.
- `pnpm run evals` runs every evaluation suite. `pnpm run evals:assistant` evaluates the assistant, and `pnpm run evals:reply` evaluates the drafter of the reply pipeline.

## Built with

| Part         | Role                                                                            |
| ------------ | ------------------------------------------------------------------------------- |
| `platform`   | React web app: playbooks, message log, dashboard, chat                          |
| `backoffice` | Admin web app: usage, pipelines, users and the audit log, under `/_backoffice/` |
| `api`        | Hono API with OpenAPI docs and an MCP server for the agent                      |
| `worker`     | Queue consumers: email listener, pipeline, reply delivery                       |
| Infra        | PostgreSQL, Qdrant, RabbitMQ, Redis, Anvia agents and Lens traces               |

Read the [user guide](docs/overview/guide.md), the [high-level design](docs/overview/README.md) and the [decisions](docs/README.md) for details.

## Run it

You need Node.js 20+, pnpm 11 and Docker with Compose.

```sh
cp .env.example .env   # set BETTER_AUTH_SECRET, RABBITMQ_URL, EMBEDDING_API_KEY
pnpm install
docker compose -f docker-compose.dev.yml up -d   # PostgreSQL, Qdrant, RabbitMQ, Redis, Mailpit
pnpm --filter @leren/db db:migrate
pnpm --filter @leren/api dev
pnpm --filter @leren/platform dev
pnpm --filter @leren/backoffice dev   # http://localhost:5173/_backoffice/
pnpm --filter @leren/worker dev
```

- Sign-in codes arrive in Mailpit at http://localhost:58025.
- Make a backoffice admin with `pnpm cli admin create you@example.com`, which creates the user when needed, or `pnpm cli admin grant you@example.com` for an existing user. In the production image, run `node dist/cli.js` with the same arguments, for example `docker compose -f docker-compose.prod.yml run --rm api node dist/cli.js admin grant you@example.com`.
- API reference (Scalar): http://localhost:3000/scalar. The raw OpenAPI document is at `/openapi.json`.
- Walkthrough of the success criteria with simulated emails: `pnpm demo`.
- Checks: `pnpm lint`, `pnpm format:check`, `pnpm test`, `pnpm test:e2e`.
- To keep `.env` encrypted, run `pnpm env:encrypt` and use the `*:secure` scripts.

## License

[MIT](LICENSE)
