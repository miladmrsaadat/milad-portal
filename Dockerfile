FROM node:22-alpine

WORKDIR /app
ENV NODE_ENV=production \
    MILAD_V7_MODE=public-demo \
    HOST=0.0.0.0 \
    PORT=3000

COPY server ./server
COPY v6/index.html ./v6/index.html
COPY v6/assets ./v6/assets
COPY v6/manus-routes.json ./v6/manus-routes.json
RUN rm -f /app/v6/assets/js/data.js \
    && test ! -e /app/v6/assets/js/data.js \
    && test -f /app/v6/assets/js/public-demo-data.js

EXPOSE 3000
CMD ["node", "server/index.js"]
