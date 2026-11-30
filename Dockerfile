# syntax=docker/dockerfile:1
FROM node:22-bookworm-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
# Optional CA for builds behind a TLS-inspecting proxy (no-op when the secret is absent)
RUN --mount=type=secret,id=npmca,required=false sh -c 'if [ -f /run/secrets/npmca ]; then npm config set cafile /run/secrets/npmca; fi; npm ci --include=dev'
COPY tsconfig.json tsconfig.build.json ./
COPY src ./src
RUN npm run build && npm prune --omit=dev

FROM node:22-bookworm-slim
ENV NODE_ENV=production
WORKDIR /app
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
COPY package.json ./
COPY migrations ./migrations
COPY fixtures ./fixtures
COPY deploy/roster.json ./deploy/roster.json
USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||3000)+'/healthz').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
# Same image runs the web service (default) or the worker: `node dist/src/worker.js`
CMD ["node", "dist/src/web/server.js"]
