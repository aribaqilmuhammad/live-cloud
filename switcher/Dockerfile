FROM node:22-bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends ffmpeg fonts-dejavu-core && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY server.js ./server.js
RUN mkdir -p /app/data/uploads && chown -R node:node /app
USER node
ENV HOST=0.0.0.0 PORT=8790
EXPOSE 8790
CMD ["node", "server.js"]
