FROM node:22-alpine
WORKDIR /app
COPY stats.js sweep.js devices.js store.js limits.js friends.js chat.js shares.js upload.js service.js ./
EXPOSE 4320
CMD ["node", "service.js"]
