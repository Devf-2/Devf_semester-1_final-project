FROM node:22.22.2-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
RUN npm run check

FROM node:22.22.2-alpine
WORKDIR /app
ENV NODE_ENV=production HOST=0.0.0.0 PORT=3000 DATA_DIR=/app/.runtime
COPY --from=build /app/dist ./dist
COPY --from=build /app/server ./server
COPY --from=build /app/src/domain ./src/domain
COPY --from=build /app/src/models ./src/models
COPY --from=build /app/data ./data
COPY --from=build /app/package.json ./package.json
RUN mkdir -p /app/.runtime && chown -R node:node /app
USER node
EXPOSE 3000
CMD ["node", "server/index.mjs"]
