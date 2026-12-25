# These two leave nothing that depends on the processor: they run on the one that builds, also for ARM
FROM --platform=$BUILDPLATFORM node:24-slim AS web
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --ignore-scripts --no-audit --no-fund
COPY vite.config.ts tsconfig.json ./
COPY shared shared
COPY web web
RUN npx vite build

FROM --platform=$BUILDPLATFORM node:24-slim AS libraries
WORKDIR /app
COPY package.json package-lock.json ./
# better-sqlite3 brings its compiled files along, for every processor: nothing to build
RUN npm ci --omit=dev --ignore-scripts --no-audit --no-fund && mkdir /data

FROM node:24-slim
ENV NODE_ENV=production HOST=0.0.0.0 PORT=8080 DATA_DIR=/data
WORKDIR /app
COPY --from=libraries --chown=node:node /data /data
COPY --from=libraries /app/node_modules node_modules
COPY package.json ./
COPY shared shared
COPY server server
COPY --from=web /app/dist dist
USER node
VOLUME /data
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s CMD ["node", "-e", "fetch(`http://127.0.0.1:${process.env.PORT}/api/health`).then((r) => process.exit(r.ok ? 0 : 1), () => process.exit(1))"]
CMD ["node", "server/index.ts"]
