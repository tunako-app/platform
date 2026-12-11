# One image for the five services: `docker build --build-arg APP=chat .`
# NOT verified in the authoring sandbox (its build network goes through a proxy); only
# `docker compose config` was checked. Expect to fix small things on the first real build.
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
