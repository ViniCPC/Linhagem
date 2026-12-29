# syntax=docker/dockerfile:1
# O contexto é a raiz do projeto. A lista do que entra está em Dockerfile.dockerignore.
FROM node:24.12.0-trixie-slim AS base
WORKDIR /app
COPY package.json package-lock.json ./

FROM base AS compilacao
RUN npm ci
COPY . .
RUN npm run build

# Somente o que a execução usa. As duas imagens recebem os mesmos arquivos.
FROM base AS pacote
RUN npm ci --omit=dev
COPY apps/api/drizzle apps/api/drizzle
COPY --from=compilacao /app/dist/api/src dist/api/src
COPY --from=compilacao /app/dist/web dist/web

FROM node:24.12.0-trixie-slim AS app
ENV NODE_ENV=production
WORKDIR /app
COPY --from=pacote /app .
RUN install -d -o node -g node -m 700 /dados/arquivos
USER node
EXPOSE 3000
CMD ["node", "dist/api/src/main.js"]

# Migrações, contas e cópias. Usa as ferramentas da mesma versão do banco.
FROM postgres:18.1 AS operacao
RUN apt-get update \
  && apt-get install -y --no-install-recommends libstdc++6 libatomic1 \
  && rm -rf /var/lib/apt/lists/* \
  && groupadd -g 1000 node \
  && useradd -u 1000 -g node -M node \
  && install -d -o node -g node -m 700 /dados/arquivos
COPY --from=base /usr/local/bin/node /usr/local/bin/node
ENV NODE_ENV=production PG_BIN=/usr/lib/postgresql/18/bin
WORKDIR /app
COPY --from=pacote /app .
USER node
ENTRYPOINT ["node"]
