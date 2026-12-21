FROM node:22-bookworm-slim

WORKDIR /app

RUN corepack enable
COPY package.json pnpm-lock.yaml .npmrc ./
RUN pnpm install --frozen-lockfile

COPY . .
RUN pnpm build
RUN pnpm exec expo export --platform web --output-dir web-dist

ENV NODE_ENV=production
EXPOSE 3000
CMD ["pnpm", "start"]
