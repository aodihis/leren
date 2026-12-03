# General rules

## Tooling

| Command                | Purpose                    |
| ---------------------- | -------------------------- |
| `pnpm lint`            | Run oxlint                 |
| `pnpm lint:fix`        | Run oxlint with autofix    |
| `pnpm format`          | Format with oxfmt          |
| `pnpm format:check`    | Check formatting           |
| `pnpm test:lint-rules` | Test the custom lint rules |
| `pnpm test`            | Run the unit tests         |
| `pnpm test:watch`      | Run the unit tests on save |
| `pnpm test:coverage`   | Run tests with coverage    |
| `pnpm test:e2e`        | Run the end-to-end tests   |

Lint and formatting must pass before committing. `pnpm check` runs lint, format check, typecheck and tests in one command. The `pre-commit` hook in `.githooks/` runs lint, the format check and the unit tests, and `pnpm install` enables it. The tests need the services from `docker compose -f docker-compose.dev.yml up -d`. CI runs the same checks before a deploy. Deploys start only from a manual run, and CI does not run on pull requests. See [0087](../decision/0087-ci-and-deploy-run-only-manually.md).

## Lint rules

Custom rules live in `tooling/oxlint/` and are enabled in `tooling/oxlint/base.json`.

- **Comments:** only JSDoc blocks and tool directives are allowed. Use JSDoc for a function, class, type or file, and keep it concise: `max-jsdoc-words` limits a JSDoc description to 50 words, or 15 words on a type alias or interface, not counting block tags such as `@param`. `no-variable-comments` rejects JSDoc on variables, unless a function or class expression initializes them, and on properties of types and interfaces, unless a function type literal annotates them, alone or with `| undefined` or `| null`. The check is syntactic, so a value wrapped in a call or typed with a named alias is rejected. State what they need in the JSDoc of the code that uses them. State invariants the code upholds or relies on. Do not comment what the code already makes obvious. Write complete sentences as statements of current truth, never narrating what changed.
- **Ternaries:** do not nest them.
- **State:** no module-level `let` or `var`. Hold state explicitly.
- **Spacing:** keep blank lines between logical groups. `pnpm lint:fix` fixes this.
- **Types:** no chained type assertions.
- **Arrays:** avoid adjacent `filter` and `map` passes.
- **Objects:** no conditional empty-object spreads such as `...(cond ? { a } : {})`.

## Tests

- Use Vitest. Configuration lives in `vitest.config.ts` at the root. See [0009](../decision/0009-vitest-for-unit-tests.md).
- Put a test next to the code as `name.test.ts` or `name.test.tsx`.
- Platform component and route tests run in `jsdom` with Testing Library. See [0018](../decision/0018-testing-library-for-platform-components.md).
- Tests that need PostgreSQL use `createTestDatabase` from `@leren/db/testing`, which creates a migrated database per call. Start the services with `docker compose -f docker-compose.dev.yml up -d` first. Tests that need a vector store use `createInMemoryVectorStore` from `@leren/vector-db`. Code that consumes queues is tested with `createInMemoryQueue` from `@leren/queue/testing`. The RabbitMQ client and the Qdrant adapter are tested against the real services from `docker compose -f docker-compose.dev.yml up -d`, using the same contract tests as their in-memory counterparts.
- Integration tests, which use real PostgreSQL, RabbitMQ, Qdrant or an in-process app, are Vitest tests next to the code like unit tests. Only `*.integration.test.ts` files may use the real vector store and broker instead of the in-memory doubles, and they need the services from `docker compose -f docker-compose.dev.yml up -d`. End-to-end tests drive the real platform in a browser with Playwright and live in `tests/e2e/specs/` as `*.spec.ts`. See [0016](../decision/0016-playwright-for-e2e-tests.md).
- Run the end-to-end tests with `pnpm test:e2e` after `docker compose -f docker-compose.dev.yml up -d`. Run `pnpm --filter @leren/e2e install:browsers` once to download Chromium. The tests start their own API and platform on ports 13100 and 15174 against the `leren_e2e` database, and read sign-in codes from Mailpit. Vitest does not collect them and they do not count toward coverage.
- Coverage must stay at or above 80% for lines, branches, functions and statements. `packages/agents`, `packages/assistant-agent` and `packages/reply-agent` are excluded because agents are evaluated with evals. Do not lower a threshold to make a change pass.

## Commits

Use the format: a subject line, then `*` bullets for each change. Prefix the subject with `(FIX)` for bug fixes.
