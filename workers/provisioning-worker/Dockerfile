FROM node:22-alpine

WORKDIR /app

COPY workers/provisioning-worker/package.json ./
RUN npm install --omit=dev

COPY workers/provisioning-worker/dist ./dist
COPY gmis-app/supabase/tenant-setup.sql ./canonical-sql/tenant-setup.sql
COPY gmis-app/supabase/migrations/phase0/0001_tenant_phase0_security_and_parity.sql ./canonical-sql/migrations/phase0/0001_tenant_phase0_security_and_parity.sql
COPY gmis-app/supabase/migrations/phase2/0003_tenant_phase2_global_academic_structure.sql ./canonical-sql/migrations/phase2/0003_tenant_phase2_global_academic_structure.sql
COPY gmis-app/supabase/migrations/security/0004_tenant_security_hardening.sql ./canonical-sql/migrations/security/0004_tenant_security_hardening.sql

ENV NODE_ENV=production
ENV PORT=8787
ENV GMIS_TENANT_SQL_DIR=/app/canonical-sql

EXPOSE 8787

CMD ["node", "dist/src/server.js"]
