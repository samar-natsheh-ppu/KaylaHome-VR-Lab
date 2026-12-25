FROM node:24-slim
WORKDIR /app
COPY backend/package.json backend/package-lock.json ./
RUN npm ci --omit=dev
COPY backend/src ./src
COPY database /app/database
ENV MIGRATIONS_DIR=/app/database
USER node
EXPOSE 3000
CMD ["node", "src/server.js"]
