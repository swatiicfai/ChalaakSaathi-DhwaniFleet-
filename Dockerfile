FROM node:24-slim

WORKDIR /app

COPY package*.json ./
RUN npm ci --omit=dev

COPY server.js db.js tmsService.js acousticValidator.js ./
COPY integrations ./integrations
COPY public ./public

ENV NODE_ENV=production
ENV PORT=8080
ENV DATA_DIR=/tmp/chalaaksaathi-data

EXPOSE 8080

CMD ["node", "server.js"]
