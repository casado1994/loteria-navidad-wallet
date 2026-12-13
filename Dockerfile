# Servidor de la app (sin dependencias en producción)
FROM node:22-alpine
WORKDIR /app
ENV NODE_ENV=production \
    PORT=8080
COPY package.json ./
COPY server ./server
COPY public ./public
EXPOSE 8080
USER node
HEALTHCHECK --interval=30s --timeout=5s CMD wget -qO- http://127.0.0.1:8080/api/salud || exit 1
CMD ["node", "server/index.js"]
