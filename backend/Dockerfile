FROM node:24-slim
# The image keeps the repository layout (backend/, database/, shared/, frontend/), so relative paths work.
WORKDIR /app/backend
COPY backend/package.json backend/package-lock.json ./
RUN npm ci --omit=dev
COPY frontend/package.json frontend/package-lock.json /app/frontend/
RUN cd /app/frontend && npm ci --omit=dev
COPY backend/src ./src
COPY database /app/database
COPY shared /app/shared
COPY frontend/public /app/frontend/public
USER node
EXPOSE 3000
CMD ["node", "src/server.js"]
