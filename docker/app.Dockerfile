# The image of the API and the worker (decision 0056). The first stage builds the bundles and the
# second stage copies only the build output, so the image holds no source, no development
# dependencies and no `node_modules`. The container command selects the process: `dist/api.js`,
# `dist/worker.js`, or for a one-off run `dist/migrate.js` or the operator command line `dist/cli.js`.
# Production starts the process through `rhs`, which decrypts the secrets (decision 0091).
FROM node:24-slim AS rhs

ADD --checksum=sha256:0f039e7c60e2f9e77b78652e9126bc644a40770b709c993ad97a102586e90763 \
  https://github.com/aodihis/rhs/releases/download/v0.1.0/rhs-v0.1.0-x86_64-unknown-linux-gnu.tar.gz \
  /tmp/rhs.tar.gz
RUN mkdir /tmp/rhs && tar -xzf /tmp/rhs.tar.gz -C /tmp/rhs \
  && install -m 755 "$(find /tmp/rhs -type f -name rhs)" /usr/local/bin/rhs

FROM node:24-slim AS build

RUN corepack enable

WORKDIR /app
COPY --chown=node:node . .
RUN chown node:node /app

USER node
RUN pnpm install --frozen-lockfile
RUN pnpm build:app

FROM node:24-slim

WORKDIR /app
COPY --from=rhs /usr/local/bin/rhs /usr/local/bin/rhs
COPY --from=build --chown=node:node /app/out ./

ENV NODE_ENV=production
ENV HARNESS_CONFIG=/app/harness.config.js

USER node
CMD ["node", "dist/api.js"]
