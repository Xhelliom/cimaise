# Relais LAN de Cimaise : un seul fichier, aucune dépendance npm.
FROM node:22-alpine
ARG VERSION=dev
LABEL org.opencontainers.image.title="cimaise-relais" \
      org.opencontainers.image.description="Relais LAN : saisir une clé sur le téléphone pour la TV (QR code)" \
      org.opencontainers.image.version="${VERSION}" \
      org.opencontainers.image.licenses="MIT"
WORKDIR /app
COPY server.mjs ./
ENV NODE_ENV=production PORT=8080
EXPOSE 8080
USER node
HEALTHCHECK --interval=30s --timeout=3s CMD wget -qO- "http://127.0.0.1:${PORT}/healthz" || exit 1
CMD ["node", "server.mjs"]
