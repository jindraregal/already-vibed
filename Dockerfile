FROM node:22-alpine
WORKDIR /app
COPY package.json server.js ./
COPY public ./public
COPY skill ./skill
COPY data ./data
ENV PORT=3000 STATE_DIR=/state NODE_NO_WARNINGS=1
EXPOSE 3000
RUN mkdir -p /state && chown node:node /state
USER node
CMD ["node", "server.js"]
