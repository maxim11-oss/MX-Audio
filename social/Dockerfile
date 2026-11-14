FROM node:22-alpine
WORKDIR /app
COPY stats.js sweep.js devices.js service.js ./
EXPOSE 4320
CMD ["node", "service.js"]
