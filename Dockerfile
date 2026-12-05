# syntax=docker/dockerfile:1

FROM node:26.14.0-bookworm-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
RUN npm run build

# Development keeps the locked devDependencies for the source-watch services.
FROM build AS development
RUN mkdir -p /app/data && chown -R node:node /app/data /app/static
ENV HOME=/tmp
USER node
CMD ["node", "--watch", "--watch-preserve-output", "server.ts"]

# Production is always assembled from a pruned dependency tree.
FROM build AS production-dependencies
RUN npm prune --omit=dev

FROM node:26.14.0-bookworm-slim AS runtime
ENV NODE_ENV=production \
    PORT=5057 \
    IMAGE_ROOT=/library \
    APP_DATA_DIR=/app/data
WORKDIR /app
COPY --from=production-dependencies --chown=node:node /app/ /app/
RUN mkdir -p /app/data \
    && chown -R node:node /app
USER node
EXPOSE 5057
CMD ["node", "server.ts"]
