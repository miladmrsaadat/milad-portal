FROM node:22-alpine

WORKDIR /app
ENV NODE_ENV=production \
    MILAD_V7_MODE=public-demo \
    HOST=0.0.0.0 \
    PORT=3000

COPY server ./server
COPY v6/index.html ./v6/index.html
COPY v6/assets/css ./v6/assets/css
COPY v6/assets/fonts ./v6/assets/fonts
COPY v6/assets/public-demo ./v6/assets/public-demo
COPY v6/assets/js/app.js v6/assets/js/cover-art-lab.js v6/assets/js/persian-music-intelligence.js v6/assets/js/public-demo-data.js v6/assets/js/library.js v6/assets/js/listening.js v6/assets/js/folders.js ./v6/assets/js/
COPY v6/manus-routes.json ./v6/manus-routes.json
RUN rm -f /app/v6/assets/js/data.js \
    && test ! -e /app/v6/assets/js/data.js \
    && test -f /app/v6/assets/js/public-demo-data.js

EXPOSE 3000
CMD ["node", "server/index.js"]
