# 0077. CI checks gate pull requests and deploys

- Status: Superseded
- Date: 2026-12-01
- Affects: .github/workflows/ci.yml, .github/workflows/deploy.yml, docs/rules/general.md
- Superseded by: [0087](0087-ci-and-deploy-run-only-manually.md)

## Context

Lint, formatting, typechecking and tests ran only in the local `pre-commit` hook, which can be skipped. A push to `main` built and deployed the images without running any check ([0055](0055-docker-deployment-on-one-host.md)). The repository is owned by a user account, so GitHub's merge queue is not available.

## Decision

- `.github/workflows/ci.yml` runs on every pull request. It has two parallel jobs, which are the checks that branch protection requires:
  - `Lint, format and typecheck` runs lint, the format check, the lint rule tests, a build of the web apps and the typecheck. Each check runs even when an earlier one fails, so one run reports every failure.
  - `Unit and integration tests` runs `pnpm test` against PostgreSQL, RabbitMQ, Redis and Qdrant service containers on the same ports as `docker-compose.dev.yml`.
- The deploy workflow calls the CI workflow first, so the full suite runs on `main` before the images are built and pushed.
- The web app builds generate the TanStack Router route trees, which are not committed and which the typecheck and the route tests import.

## Consequences

- A failing check on `main` stops the deploy, and no image is pushed for that commit.
- A deploy takes as long as CI plus the image build.
- A new service that the tests need must be added to the `test` job's services.
