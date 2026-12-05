# Self-contained image for hosts that build from git (Render, Railway, Koyeb, Fly, Cloud Run).
# Build context = REPOSITORY ROOT:  docker build -f workers/provisioning-worker/deploy/Dockerfile .
FROM node:22-alpine AS build
WORKDIR /w
COPY workers/provisioning-worker/package.json workers/provisioning-worker/package-lock.json ./
RUN npm ci
COPY workers/provisioning-worker/tsconfig.json ./
COPY workers/provisioning-worker/src ./src
COPY workers/provisioning-worker/test ./test
RUN npx tsc -p tsconfig.json

FROM node:22-alpine
WORKDIR /app
COPY workers/provisioning-worker/package.json workers/provisioning-worker/package-lock.json ./
RUN npm ci --omit=dev
COPY --from=build /w/dist ./dist
COPY gmis-app/supabase/tenant-setup.sql ./canonical-sql/tenant-setup.sql
COPY gmis-app/supabase/migrations ./canonical-sql/migrations
ENV NODE_ENV=production PORT=8787 GMIS_TENANT_SQL_DIR=/app/canonical-sql
USER node
EXPOSE 8787
HEALTHCHECK --interval=30s --timeout=5s CMD wget -qO- http://127.0.0.1:${PORT}/health || exit 1
CMD ["node", "dist/src/server.js"]
