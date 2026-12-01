# The image of the backoffice: the Vite build served by nginx under /_backoffice/ (decision 0078).
# The build bakes that path into its asset URLs, and the reverse proxy sends the path here. The
# image sets the path itself, so a BACKOFFICE_BASE_PATH in the build environment cannot change it.
FROM node:24-slim AS build

ENV BACKOFFICE_BASE_PATH=/_backoffice/

RUN corepack enable

WORKDIR /app
COPY --chown=node:node . .
RUN chown node:node /app

USER node
RUN pnpm install --frozen-lockfile
RUN pnpm --filter @leren/backoffice build

FROM nginx:1.27-alpine
RUN rm -rf /usr/share/nginx/html/*
COPY docker/backoffice.nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/apps/backoffice/dist /usr/share/nginx/html/_backoffice
EXPOSE 80
