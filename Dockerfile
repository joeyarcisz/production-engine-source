# Production Engine, built from source.
#
#   docker compose up        builds this image and runs it with Postgres
#
# See docker-compose.yml for the settings it reads. The build skips Next.js's
# in-build type check (the repository's `npm run typecheck` covers the same
# code), which keeps the build inside a 4 GB Node heap.

FROM node:22-bookworm-slim AS build
WORKDIR /app
RUN apt-get update \
  && apt-get install -y --no-install-recommends openssl ca-certificates \
  && rm -rf /var/lib/apt/lists/*
COPY package.json package-lock.json ./
COPY prisma ./prisma
RUN npm ci
COPY . .
ENV NEXT_TELEMETRY_DISABLED=1 \
    PE_SKIP_BUILD_TYPECHECK=1 \
    NODE_OPTIONS=--max-old-space-size=4096
RUN npm run build && rm -rf .next/cache

FROM node:22-bookworm-slim
WORKDIR /app
RUN apt-get update \
  && apt-get install -y --no-install-recommends openssl ca-certificates \
  && rm -rf /var/lib/apt/lists/*
ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    PORT=3000 \
    PE_STATE_DIR=/app/state
COPY --from=build --chown=node:node /app /app
RUN mkdir -p /app/state && chown node:node /app/state
USER node
EXPOSE 3000
VOLUME /app/state
CMD ["npx", "tsx", "scripts/docker-start.ts"]
