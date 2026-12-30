# Standalone dashboard. Build from the repository root:
#   docker build -f client/Dockerfile --build-arg VITE_AUTH_API_URL=https://api.example.com .
FROM node:22-alpine AS build
WORKDIR /repo
RUN npm install -g pnpm@10.12.2
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml .npmrc ./
COPY client/package.json client/
RUN pnpm install --frozen-lockfile --filter client
COPY client client
ARG VITE_AUTH_API_URL
ARG VITE_LOGIN_URL
RUN pnpm --filter client build

FROM nginx:alpine
COPY client/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /repo/client/dist /usr/share/nginx/html
