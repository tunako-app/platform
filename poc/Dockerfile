# One image for the five services: `docker build --build-arg APP=chat .`
# Built and run in the authoring sandbox (see README, "Running the services in containers").
# Behind a TLS-intercepting proxy, trust its CA from outside this file (a throwaway build context
# with the CA copied in, or a build secret): never bake a proxy or a CA into the committed image.
FROM node:24-alpine AS build
WORKDIR /poc
COPY package.json package-lock.json tsconfig.base.json biome.json ./
COPY contracts ./contracts
COPY kit ./kit
COPY apps ./apps
COPY e2e/package.json ./e2e/package.json
RUN npm ci
RUN npm run build

FROM node:24-alpine
ARG APP
ENV APP=${APP}
ENV NODE_ENV=production
WORKDIR /poc
COPY --from=build /poc /poc
CMD ["sh", "-c", "npm run start -w @tunako-poc/${APP}"]
