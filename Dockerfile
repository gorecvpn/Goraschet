# syntax=docker/dockerfile:1
FROM node:22-alpine AS deps
RUN apk add --no-cache openssl libc6-compat
WORKDIR /app
COPY package.json package-lock.json ./
COPY prisma ./prisma
RUN npm ci

FROM deps AS builder
WORKDIR /app
COPY . .
ENV NEXT_TELEMETRY_DISABLED=1
# Постоянный ключ между сборками: идентификаторы серверных действий не меняются при каждом деплое.
ENV NEXT_SERVER_ACTIONS_ENCRYPTION_KEY=3XXYa8boePS5nDjkkcZ9YMU/xmkIpOFWz9yntt5+2fg=
RUN --mount=type=cache,target=/app/.next/cache npm run build

FROM node:22-alpine AS runner
RUN apk add --no-cache openssl libc6-compat tzdata
WORKDIR /app
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 PORT=3000 HOSTNAME=0.0.0.0
ENV NODE_OPTIONS="--dns-result-order=ipv4first --no-network-family-autoselection"
# CLI Prisma нужен для применения миграций при старте
RUN npm install -g prisma@6.19.3 && npm cache clean --force
RUN addgroup -S app && adduser -S app -G app
COPY --from=builder --chown=app:app /app/.next/standalone ./
COPY --from=builder --chown=app:app /app/.next/static ./.next/static
COPY --from=builder --chown=app:app /app/public ./public
COPY --from=builder --chown=app:app /app/prisma ./prisma
COPY --from=builder --chown=app:app /app/node_modules/.prisma ./node_modules/.prisma
COPY --chown=app:app docker/entrypoint.sh /entrypoint.sh
USER app
EXPOSE 3000
ENTRYPOINT ["sh", "/entrypoint.sh"]
