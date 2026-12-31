FROM cloudflare/cloudflared:latest AS connector
FROM node:22-alpine
COPY --from=connector /usr/local/bin/cloudflared /usr/local/bin/cloudflared
WORKDIR /app
COPY package*.json ./
RUN --mount=type=secret,id=ca,target=/run/ca.pem if [ -f /run/ca.pem ]; then export NODE_EXTRA_CA_CERTS=/run/ca.pem; fi; npm ci
COPY . .
RUN npm run build && chmod 644 *.js *.json *.css *.html
USER node
CMD ["node","gateway.js"]
