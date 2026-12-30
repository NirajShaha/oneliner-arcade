# OneLine Arcade web - production image (Next.js standalone).
# Stages:
#   deps    - install dependencies from the frozen lockfile
#   migrate - one-shot Drizzle migration runner (compose `web-migrate`)
#   build   - build Next.js with API_URL baked into rewrites
#   runtime - minimal Node image running the standalone server

FROM oven/bun:1.5.0-slim AS deps
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1
COPY package.json bun.lock ./
RUN bun install --frozen-lockfile

FROM deps AS migrate
COPY . .
CMD ["bun", "run", "db:migrate"]

FROM deps AS build
ARG API_URL=http://localhost:8000
ENV API_URL=$API_URL
COPY . .
RUN bun run build

FROM node:22-alpine AS runtime
WORKDIR /app
ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    PORT=3000 \
    HOSTNAME=0.0.0.0

COPY --from=build --chown=node:node /app/public ./public
COPY --from=build --chown=node:node /app/.next/standalone ./
COPY --from=build --chown=node:node /app/.next/static ./.next/static

USER node
EXPOSE 3000

CMD ["node", "server.js"]
