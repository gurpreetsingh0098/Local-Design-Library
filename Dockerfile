# syntax=docker/dockerfile:1

FROM node:26-bookworm-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
RUN npm run build
RUN rm -rf node_modules

FROM node:26-bookworm-slim AS runtime
ENV NODE_ENV=production \
    PORT=5057 \
    IMAGE_ROOT=/library \
    APP_DATA_DIR=/app/data \
    OPEN_BROWSER=false
WORKDIR /app
COPY --from=build --chown=node:node /app/ /app/
RUN npm ci --omit=dev \
    && npm cache clean --force \
    && mkdir -p /app/data \
    && chown -R node:node /app
USER node
EXPOSE 5057
CMD ["node", "server.ts"]
