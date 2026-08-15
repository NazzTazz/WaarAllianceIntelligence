# syntax=docker/dockerfile:1.10

FROM node:24.19.0-bookworm-slim AS build
WORKDIR /app/simulator/waar-sim

COPY simulator/waar-sim/package.json simulator/waar-sim/package-lock.json ./
RUN --mount=type=cache,target=/root/.npm \
    npm ci --ignore-scripts

COPY simulator/waar-sim/index.html simulator/waar-sim/tsconfig.json simulator/waar-sim/vite.config.ts ./
COPY simulator/waar-sim/src ./src
RUN npm run build

FROM caddy:2.10.2-alpine AS runtime
RUN setcap -r /usr/bin/caddy
ENV XDG_CONFIG_HOME=/tmp/caddy/config
ENV XDG_DATA_HOME=/tmp/caddy/data
WORKDIR /srv

COPY --from=build --chown=65532:65532 /app/simulator/waar-sim/dist /srv

USER 65532:65532
EXPOSE 8080
HEALTHCHECK --interval=15s --timeout=3s --start-period=5s --retries=4 \
  CMD ["wget", "-q", "-O", "/dev/null", "http://127.0.0.1:8080/"]
CMD ["caddy", "file-server", "--root", "/srv", "--listen", ":8080", "--access-log"]
