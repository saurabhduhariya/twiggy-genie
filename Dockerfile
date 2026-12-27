FROM node:24.24.0-bookworm-slim@sha256:57701ab7c5e907b8a28c043c4ae5dad66156fc2016bc05602f07d688cf2c0202 AS tooling
RUN npm install --prefix /tools --ignore-scripts --no-audit --no-fund pnpm@12.30.1
ENV PATH="/tools/node_modules/.bin:${PATH}"
WORKDIR /app
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/server/package.json apps/server/
COPY apps/web/package.json apps/web/
COPY packages/contracts/package.json packages/contracts/

FROM tooling AS build
RUN pnpm install --frozen-lockfile
COPY tsconfig.json ./
COPY apps/server/ apps/server/
COPY apps/web/ apps/web/
COPY packages/contracts/ packages/contracts/
COPY packages/catalogue/src/cuisines.json packages/catalogue/src/
ARG VITE_SUPABASE_URL
ARG VITE_SUPABASE_PUBLISHABLE_KEY
RUN test -n "$VITE_SUPABASE_URL" && test -n "$VITE_SUPABASE_PUBLISHABLE_KEY" && pnpm build

FROM tooling AS production-dependencies
RUN pnpm --filter '@twiggy/server...' install --prod --frozen-lockfile --ignore-scripts

FROM node:24.24.0-bookworm-slim@sha256:57701ab7c5e907b8a28c043c4ae5dad66156fc2016bc05602f07d688cf2c0202 AS runtime
WORKDIR /app
ARG RELEASE_SHA
RUN printf '%s' "$RELEASE_SHA" | grep -Eq '^[a-f0-9]{40}$'
LABEL org.opencontainers.image.source="https://github.com/saurabhduhariya/twiggy-genie" \
      org.opencontainers.image.revision="$RELEASE_SHA"
ENV NODE_ENV=production BIND_HOST=0.0.0.0 PORT=10000
COPY --from=production-dependencies /app/node_modules/ node_modules/
COPY --from=production-dependencies /app/apps/server/node_modules/ apps/server/node_modules/
COPY --from=production-dependencies /app/packages/contracts/node_modules/ packages/contracts/node_modules/
COPY package.json ./
COPY apps/server/package.json apps/server/
COPY packages/contracts/package.json packages/contracts/
COPY packages/contracts/src/index.ts packages/contracts/src/common.ts packages/contracts/src/chat.ts packages/contracts/src/http.ts packages/contracts/src/mcp.ts packages/contracts/src/voice.ts packages/contracts/src/
COPY packages/catalogue/src/cuisines.json packages/catalogue/src/
COPY db/migrations/ db/migrations/
COPY --from=build /app/apps/server/dist/ apps/server/dist/
COPY --from=build /app/apps/web/dist/ apps/web/dist/
RUN chmod -R a+rX /app
USER node
EXPOSE 10000
CMD ["node", "apps/server/dist/main.js"]
