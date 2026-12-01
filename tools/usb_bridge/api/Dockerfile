# Build từ thư mục tools/usb_bridge để lấy được shared/contract.d.ts.
FROM node:24.18.0-alpine AS build
WORKDIR /app/api
COPY api/package.json api/package-lock.json ./
RUN npm ci
COPY shared /app/shared
COPY api/tsconfig.json api/tsconfig.build.json api/nest-cli.json ./
COPY api/src ./src
RUN npm run build && npm prune --omit=dev

FROM node:24.18.0-alpine
ENV NODE_ENV=production
WORKDIR /app
COPY --from=build /app/api/package.json ./
COPY --from=build /app/api/node_modules ./node_modules
COPY --from=build /app/api/dist ./dist
USER node
EXPOSE 4000
CMD ["node", "dist/main.js"]
