# Stage 1: install the production dependencies (the npm cache stays in this stage).
FROM node:24-slim AS dependencies
WORKDIR /app/backend
COPY backend/package.json backend/package-lock.json ./
RUN npm ci --omit=dev
WORKDIR /app/frontend
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci --omit=dev

# Stage 2: the image that runs. It keeps the repository layout (backend/, database/, shared/, frontend/),
# so relative paths work.
FROM node:24-slim
ENV NODE_ENV=production
WORKDIR /app/backend
COPY --from=dependencies /app/backend/node_modules ./node_modules
COPY --from=dependencies /app/frontend/node_modules /app/frontend/node_modules
COPY backend/package.json ./
COPY backend/src ./src
COPY database /app/database
COPY shared /app/shared
COPY frontend/public /app/frontend/public
# /version.txt names the commit that is running, so a deployment can be verified. Render sets RENDER_GIT_COMMIT.
RUN echo unknown > /app/frontend/public/version.txt && chown node:node /app/frontend/public/version.txt
USER node
EXPOSE 3000
CMD ["sh", "-c", "echo \"${RENDER_GIT_COMMIT:-unknown}\" > /app/frontend/public/version.txt && exec node src/server.js"]
