FROM node:26.15.1-alpine AS builder

RUN npm install -g pnpm@11.29.1

WORKDIR /app

COPY package.json pnpm-workspace.yaml pnpm-lock.yaml ./
COPY apps/web/package.json ./apps/web/

RUN pnpm install --frozen-lockfile --filter @sos-animal/web...

COPY apps/web ./apps/web

ARG PUBLIC_API_URL=http://localhost:8000/api/v1
ARG PUBLIC_STORAGE_URL=http://localhost:9000
ENV PUBLIC_API_URL=${PUBLIC_API_URL} \
    PUBLIC_STORAGE_URL=${PUBLIC_STORAGE_URL}

RUN pnpm --filter @sos-animal/web build

FROM nginx:1.30-alpine

COPY apps/web/nginx.conf /etc/nginx/nginx.conf
COPY --from=builder /app/apps/web/dist /usr/share/nginx/html

RUN chown -R nginx:nginx /usr/share/nginx/html

USER nginx

EXPOSE 4321

CMD ["nginx", "-g", "daemon off;"]
