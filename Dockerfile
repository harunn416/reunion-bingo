FROM node:24-alpine
WORKDIR /app
COPY --chown=node:node package.json game.mjs server.mjs ./
COPY --chown=node:node public ./public
RUN mkdir /app/data && chown node:node /app/data
USER node
EXPOSE 3000
ENV NODE_ENV=production
ENV DATA_DIR=/app/data
CMD ["node", "server.mjs"]
