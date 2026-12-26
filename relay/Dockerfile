FROM node:22-alpine

RUN apk add --no-cache su-exec

WORKDIR /app
COPY server.js ./server.js
COPY docker-entrypoint.sh ./docker-entrypoint.sh
RUN mkdir -p /app/data \
 && chown -R node:node /app \
 && chmod +x /app/docker-entrypoint.sh

ENV RELAY_HOST=127.0.0.1 \
    RELAY_PORT=8899 \
    RELAY_DATA_DIR=/app/data \
    MEDIAMTX_API_URL=http://127.0.0.1:9997

EXPOSE 8899
ENTRYPOINT ["/app/docker-entrypoint.sh"]
