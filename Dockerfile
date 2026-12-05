# syntax=docker/dockerfile:1

FROM node:26.14.0-bookworm-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
RUN npm run build
RUN npm prune --omit=dev

FROM node:26.14.0-bookworm-slim AS runtime
ENV NODE_ENV=production \
    PORT=5057 \
    IMAGE_ROOT=/library \
    APP_DATA_DIR=/app/data
WORKDIR /app
COPY --from=build --chown=node:node /app/ /app/
RUN mkdir -p /app/data \
    && chown -R node:node /app
USER node
EXPOSE 5057
CMD ["node", "server.ts"]
