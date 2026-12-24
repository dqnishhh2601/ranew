# NOT BUILT OR RUN during the hackathon (no Docker on the development machine). Provided as a starting point;
# see docs/deployment.md. Expects an external PostgreSQL 15+ and a persistent volume for /data.
FROM node:24-bookworm-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
RUN npm run build && npm run models:pull

FROM node:24-bookworm-slim
WORKDIR /app
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 STORAGE_DIR=/data/storage HOST=0.0.0.0 PORT=3000
COPY --from=build /app /app
RUN useradd --system --home /app ranew && mkdir -p /data/storage && chown -R ranew /data /app/.next
USER ranew
VOLUME /data
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=40s CMD node -e "fetch('http://127.0.0.1:3000/api/health').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"
# Migrations are applied by `npm run db:migrate` as a separate, privileged step — never by the web container.
CMD ["npm", "run", "start"]
