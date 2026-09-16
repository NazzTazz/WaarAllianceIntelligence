# syntax=docker/dockerfile:1.10

FROM node:24.19.0-bookworm-slim AS build
WORKDIR /app/wai/server

COPY wai/package.json /app/wai/package.json
COPY wai/server/package.json wai/server/package-lock.json ./
RUN --mount=type=cache,target=/root/.npm \
    npm ci --ignore-scripts

COPY wai/server/tsconfig.json wai/server/tsconfig.build.json ./
COPY wai/server/src ./src
COPY wai/modules /app/wai/modules
COPY wai/shared/simulation.js /app/wai/shared/simulation.js
RUN npm run build

FROM node:24.19.0-bookworm-slim AS runtime
ENV NODE_ENV=production
WORKDIR /app/wai/server

COPY wai/package.json /app/wai/package.json
COPY wai/server/package.json wai/server/package-lock.json ./
RUN --mount=type=cache,target=/root/.npm \
    npm ci --omit=dev --ignore-scripts

COPY --from=build --chown=node:node /app/wai/server/dist ./dist
COPY --from=build --chown=node:node /app/wai/shared /app/wai/shared
COPY --from=build --chown=node:node /app/wai/modules /app/wai/modules

USER node
EXPOSE 3000
HEALTHCHECK --interval=15s --timeout=3s --start-period=10s --retries=4 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:3000/health').then(r=>{if(!r.ok)process.exit(1)}).catch(()=>process.exit(1))"]
CMD ["node", "dist/main.js"]
