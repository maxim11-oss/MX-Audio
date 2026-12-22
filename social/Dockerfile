FROM node:22-alpine
WORKDIR /app
# Alle Dateien des Dienstes: Eine Liste von Hand vergaß jam.js und recap.js, und der Dienst startete nicht
COPY *.js ./
# Nicht als root laufen: data/ gehört dem Benutzer node (uid 1000). Ein vorhandener, gemounteter Ordner muss ihm
# ebenfalls gehören (siehe README).
RUN mkdir -p /app/data && chown node:node /app/data
USER node
EXPOSE 4320
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||4320)+'/health').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"
CMD ["node", "service.js"]
