FROM node:22-alpine
WORKDIR /app
COPY server.js live-prompt.json ./
COPY public ./public
RUN rm -rf public/audio public/selftest.js && mkdir -p /data && chown node:node /data
ENV PORT=8080 DATA_DIR=/data
USER node
EXPOSE 8080
VOLUME /data
CMD ["node", "server.js"]
