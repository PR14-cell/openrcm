# Stage 1: Build frontend assets
FROM node:24-alpine AS builder

WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci

COPY tsconfig.json tsconfig.app.json tsconfig.node.json vite.config.ts postcss.config.js tailwind.config.js index.html ./
COPY src ./src

# Build without baking local .env URLs so frontend uses same-origin /api/v1
RUN npm run build

# Stage 2: Production runtime
FROM node:24-alpine AS production

WORKDIR /app

ENV NODE_ENV=production
ENV PORT=8002
ENV HOST=0.0.0.0
ENV OPENCRM_DATA_DIR=/app/server/data

COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force

COPY server ./server
COPY --from=builder /app/dist ./dist

RUN mkdir -p /app/server/data && chown -R node:node /app

USER node

EXPOSE 8002

VOLUME ["/app/server/data"]

HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:' + (process.env.PORT || 8002) + '/api/health').then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"

CMD ["node", "server/index.js"]
