# 0091. Production secrets with rhs

- Status: Accepted
- Date: 2026-12-08
- Supersedes: [0083](0083-backoffice-deploy-hardening.md)
- Affects: docker/, docker-compose.prod.yml, .github/workflows/deploy.yml, .gitignore, .dockerignore

## Context

Decision [0083](0083-backoffice-deploy-hardening.md) writes every variable, including the secrets, to the `.env` file of the stack. The values are then in plain text on the server and in the container configuration, which `docker inspect` shows. [rhs](https://github.com/aodihis/rhs) decrypts an exported bundle of secrets and starts a program with them in its environment. This decision keeps the rest of 0083.

## Decision

- The deployment uses one host name. Traefik sends `/api` and `/mcp` to the API, `/_backoffice` and every path under `/_backoffice/` to the backoffice, and every other path to the platform. The longer rules have the higher priority.
- The API and the worker are separate containers started from one image, `docker/app.Dockerfile`, and the container command selects the process. The platform and the backoffice each have their own image, `docker/platform.Dockerfile` and `docker/backoffice.Dockerfile`: the Vite build served by nginx.
- The backoffice image is built for `/_backoffice/`, which its Dockerfile sets as `BACKOFFICE_BASE_PATH`, so the build environment cannot change it. The build bakes the path into the asset URLs, and nginx serves only that path.
- nginx answers a missing asset with `404`. A backoffice page that asks for a chunk of an earlier build after a deploy reloads once to load the new build. It adds `X-Robots-Tag: noindex, nofollow` to every backoffice response and forbids framing. These keep the backoffice out of search results, but the path is not a security control. The API's admin check is.
- PostgreSQL, RabbitMQ, Redis and Qdrant are shared services outside the stack, reached on the shared network.
- A manual run of the deploy workflow ([0087](0087-ci-and-deploy-run-only-manually.md)) builds and pushes the three images to GHCR in parallel, tagged with the commit, writes the `.env` file of the stack from the repository's variables, encrypts the repository's secrets into a bundle and copies it to the server, runs the migration in the API image as [0056](0056-production-runs-a-bundled-build.md) describes, and then starts the stack. Only after a successful deploy of the current head of `main` does `latest` move to the three images of that commit, so `latest` is always one set built together and never moves back.
- The secrets stay repository secrets and are not in `.env`. Each deploy encrypts them for the public key of the server, which is the repository variable `RHS_PUBLIC_KEY`. The private key stays on the server in `/etc/rhs/leren.key`, readable only by the container user.
- Each bundle is a file of its own, named by its hash, so a failed deploy does not change the secrets of the running containers. A successful deploy removes the older bundles.
- Before the first deploy to a server, create its key with `sudo rhs keygen -o /etc/rhs/leren.key > server.pub`, run `sudo chown 1000 /etc/rhs/leren.key`, and set `RHS_PUBLIC_KEY` to the content of `server.pub`.
- `rhs export` reads only the vault of a developer machine, so the workflow writes the bundle itself: a JSON object of names and values, encrypted with a pinned release of `age`. This is the bundle format of the pinned `rhs` version.
- The app image includes a release binary of `rhs`, pinned by version and checksum. The entrypoint of the API and the worker is `rhs exec`, which decrypts the bundle inside the container and replaces itself with the process.
- The deploy writes a hash of the bundle as a container label. The encryption differs on every run, so every deploy recreates the API and the worker with the current secrets.
- `docker/deploy-on-host.sh` runs the deploy on the server. It logs in to GHCR with the deploy job's token in a Docker config of its own, which it deletes when it exits, so the expiring token never stays on the server and the server's own registry logins are untouched. It keeps the images of the deployed commit and of the one before it, for a quick rollback, and removes older ones.
- The vector collection is named `leren_knowledge`, so that it does not collide with other applications on a shared Qdrant. `VECTOR_STORE_API_KEY` is an optional API key or JWT that the vector store sends to Qdrant.
- A variable without a value is left out of the generated `.env`, so the default of its schema applies.

## Consequences

- No CORS configuration or cross-site cookies are needed.
- The worker can be scaled or split by role without a change to the API container.
- A new environment variable must be added to the `deploy.yml` list to reach the containers. A secret goes in the list of the encryption step.
- A new `rhs` version in the image needs a check that its bundle format is unchanged.
- `docker inspect` and the files on the server do not show the secrets. Anyone with root or Docker access on the server can still read them.
- The app image runs only on `x86_64` servers.
- An app image built before this decision holds no `rhs`. Rolling back to one needs the Compose file and `.env` of that commit.
- A different backoffice path in production needs a change to its image, its nginx configuration and the Traefik rule. `BACKOFFICE_BASE_PATH` changes only the development server.
- A manual `docker compose pull` on the server needs a `docker login ghcr.io` first, with a token that can read the packages.
- `latest` lags behind the server when a newer commit was pushed during a deploy and its own run does not deploy, because only a deploy of the head of `main` moves it.
