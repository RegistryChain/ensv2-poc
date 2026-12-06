# ENSv2 PoC gateway (EID-801). Build context is the REPO ROOT (pnpm workspace):
#   docker build -f gateway/Dockerfile .
# Modelled on DEV/registrychain-gateway/Dockerfile (Node 24 LTS), without Chromium or native build tools.
FROM node:24-bookworm-slim AS build
WORKDIR /app
RUN corepack enable
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY contracts/package.json contracts/
COPY scripts/package.json scripts/
COPY gateway/package.json gateway/
RUN pnpm install --frozen-lockfile --filter @ensv2-poc/gateway
COPY gateway gateway
RUN pnpm --filter @ensv2-poc/gateway build \
  && pnpm --filter @ensv2-poc/gateway deploy --prod --legacy /out

FROM node:24-bookworm-slim
ENV NODE_ENV=production PORT=8080
WORKDIR /app
COPY --from=build --chown=node:node /out .
USER node
EXPOSE 8080
CMD ["node", "dist/src/index.js"]
