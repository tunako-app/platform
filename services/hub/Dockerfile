# The hub. Build context is the repository root: `docker build -f services/hub/Dockerfile .`
# Behind a TLS-intercepting proxy, trust its CA from outside this file (a throwaway build context with
# the CA copied in): never bake a proxy or a CA into the committed image.
FROM node:24-alpine AS build
WORKDIR /platform
COPY . .
RUN npm ci
RUN npm run build -w @tunako/contracts && npm run build -w @tunako/nest && npm run build -w @tunako/hub
# Only what the hub needs at run time: its dependencies, then the three built workspaces.
RUN rm -rf node_modules && npm ci --omit=dev -w @tunako/hub --ignore-scripts

FROM node:24-alpine
ENV NODE_ENV=production
WORKDIR /platform
COPY --from=build /platform/node_modules node_modules
COPY --from=build /platform/packages/contracts packages/contracts
COPY --from=build /platform/packages/nest packages/nest
COPY --from=build /platform/services/hub services/hub
USER node
EXPOSE 5104
# HOST defaults to 127.0.0.1 in the kit: a container must listen on all interfaces.
ENV HOST=0.0.0.0 PORT=5104
CMD ["node", "services/hub/dist/main.js"]
