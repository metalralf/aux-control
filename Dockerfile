FROM oven/bun:1 AS build
WORKDIR /app
COPY package.json bun.lock ./
COPY plugins plugins
RUN bun install --frozen-lockfile
COPY . .
RUN bun run build && bun run server:build

FROM oven/bun:1-slim
WORKDIR /app
COPY --from=build /app/build/server.js server.js
COPY --from=build /app/dist dist
ENV PORT=3100 DATA_FILE=/data/units.json DIST=/app/dist
EXPOSE 3100
CMD ["bun", "server.js"]
