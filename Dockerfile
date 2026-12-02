FROM node:22-slim
WORKDIR /app
ENV NODE_ENV=production
COPY package*.json ./
RUN npm ci --omit=dev
COPY . .
# keep the database on a mounted volume so it survives redeploys
ENV DB_PATH=/data/data.db
RUN mkdir -p /data
EXPOSE 3000
CMD ["npm", "start"]
