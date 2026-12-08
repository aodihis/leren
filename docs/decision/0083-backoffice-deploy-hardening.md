# 0083. Backoffice deploy hardening

- Status: Superseded
- Date: 2026-12-02
- Supersedes: [0078](0078-backoffice-image-and-route.md)
- Superseded by: [0091](0091-production-secrets-with-rhs.md)
- Affects: docker/, docker-compose.prod.yml, .github/workflows/deploy.yml, .env.example, packages/knowledge, packages/vector-db, apps/api, apps/worker, apps/backoffice, docs/overview/README.md, README.md

## Context

The platform calls the API with relative URLs, and the session cookie, the OAuth callbacks at `${API_URL}/api/...` and the MCP endpoint at `/mcp` all assume that the platform and the API share an origin. Decision [0076](0076-backoffice-app-and-admin-role.md) serves the backoffice on the same host under `/_backoffice/`, so it shares that origin too. In production the API and the worker run a bundled build ([0056](0056-production-runs-a-bundled-build.md)), and the worker roles are independent of the API ([0045](0045-worker-roles.md)). This decision replaces [0078](0078-backoffice-image-and-route.md), which deployed the backoffice image without tags by commit, a guarded `latest`, a host script or recovery from stale chunks.

## Decision

- The deployment uses one host name. Traefik sends `/api` and `/mcp` to the API, `/_backoffice` and every path under `/_backoffice/` to the backoffice, and every other path to the platform. The longer rules have the higher priority.
- The API and the worker are separate containers started from one image, `docker/app.Dockerfile`, and the container command selects the process. The platform and the backoffice each have their own image, `docker/platform.Dockerfile` and `docker/backoffice.Dockerfile`: the Vite build served by nginx.
- The backoffice image is built for `/_backoffice/`, which its Dockerfile sets as `BACKOFFICE_BASE_PATH`, so the build environment cannot change it. The build bakes the path into the asset URLs, and nginx serves only that path.
- nginx answers a missing asset with `404`. A backoffice page that asks for a chunk of an earlier build after a deploy reloads once to load the new build. It adds `X-Robots-Tag: noindex, nofollow` to every backoffice response and forbids framing. These keep the backoffice out of search results, but the path is not a security control. The API's admin check is.
- PostgreSQL, RabbitMQ, Redis and Qdrant are shared services outside the stack, reached on the shared network.
- A push to `main` builds and pushes the three images to GHCR in parallel, tagged with the commit, writes the `.env` file of the stack from the repository's variables and secrets, runs the migration in the API image as [0056](0056-production-runs-a-bundled-build.md) describes, and then starts the stack. Only after a successful deploy of the current head of `main` does `latest` move to the three images of that commit, so `latest` is always one set built together and never moves back.
- `docker/deploy-on-host.sh` runs the deploy on the server. It logs in to GHCR with the deploy job's token in a Docker config of its own, which it deletes when it exits, so the expiring token never stays on the server and the server's own registry logins are untouched. It keeps the images of the deployed commit and of the one before it, for a quick rollback, and removes older ones.
- The vector collection is named `leren_knowledge`, so that it does not collide with other applications on a shared Qdrant. `VECTOR_STORE_API_KEY` is an optional API key or JWT that the vector store sends to Qdrant.
- A variable without a value is left out of the generated `.env`, so the default of its schema applies.

## Consequences

- No CORS configuration or cross-site cookies are needed.
- The worker can be scaled or split by role without a change to the API container.
- A new environment variable must be added to the `deploy.yml` list to reach the containers.
- A different backoffice path in production needs a change to its image, its nginx configuration and the Traefik rule. `BACKOFFICE_BASE_PATH` changes only the development server.
- A manual `docker compose pull` on the server needs a `docker login ghcr.io` first, with a token that can read the packages.
- `latest` lags behind the server when a newer commit was pushed during a deploy and its own run does not deploy, because only a deploy of the head of `main` moves it.
