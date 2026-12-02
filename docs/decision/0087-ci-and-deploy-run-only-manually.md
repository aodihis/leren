# 0087. CI and deploy run only manually

- Status: Accepted
- Date: 2026-12-02
- Affects: .github/workflows/ci.yml, .github/workflows/deploy.yml, docs/rules/general.md

## Context

Decision [0077](0077-ci-checks-gate-deploy.md) ran CI on every pull request and deployed on every push to `main`. The repository has used up its GitHub Actions minutes, so every pull request and every push to `main` spends minutes that are not available.

## Decision

- `.github/workflows/ci.yml` is a reusable workflow that only the deploy workflow calls. It no longer runs on pull requests.
- `.github/workflows/deploy.yml` starts only from a manual run, and it still runs CI before it builds and pushes the images.
- The checks that CI runs are unchanged, and the `pre-commit` hook still runs lint, the format check and the unit tests.

## Consequences

- Nothing checks a pull request on GitHub, so the author must run `pnpm check` before opening one.
- A change reaches production only when someone starts a deploy, and CI still gates that deploy.
- When Actions minutes are available again, a new decision restores the triggers of 0077.
