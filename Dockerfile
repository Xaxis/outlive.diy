# A self-hosted copy of outlive.diy: the site and the account service from one
# origin, as one small Node server. selfhost/compose.yaml builds it with the
# operator's settings and runs it beside Postgres; docs/self-hosting.md says
# what that copy is and is not.
#
#   cd selfhost && cp example.env .env && docker compose up -d --build

ARG NODE_VERSION=24.3.0

FROM node:${NODE_VERSION}-bookworm-slim AS build
WORKDIR /src
# Yarn 1, which wrote the lockfile. Not every Node image carries it.
RUN command -v yarn >/dev/null || npm install --global yarn@1.22.22
COPY package.json yarn.lock ./
COPY apps/web/package.json apps/web/
COPY packages/core/package.json packages/core/
COPY packages/service/package.json packages/service/
RUN yarn install --frozen-lockfile --network-timeout 600000
COPY . .
# The site is built for one address and one operator, so these are build
# arguments, not runtime settings: links, the policy and the page that says
# who runs this copy are all written at build time.
ARG PUBLIC_ORIGIN
ARG OPERATOR_NAME
ARG OPERATOR_CONTACT=
ARG OUTLIVE_COMMIT=
ENV PUBLIC_ORIGIN=${PUBLIC_ORIGIN} \
    OPERATOR_NAME=${OPERATOR_NAME} \
    OPERATOR_CONTACT=${OPERATOR_CONTACT} \
    OUTLIVE_COMMIT=${OUTLIVE_COMMIT} \
    NEXT_TELEMETRY_DISABLED=1
RUN node tools/selfhost-output.mjs

FROM node:${NODE_VERSION}-bookworm-slim
ENV NODE_ENV=production \
    PORT=8080
WORKDIR /app
COPY --from=build --chown=node:node /src/dist/selfhost ./
# Where sign-in codes are written when MAIL_DIR=/mail rather than mailed.
RUN mkdir /mail && chown node:node /mail
USER node
EXPOSE 8080
HEALTHCHECK --interval=15s --timeout=5s --start-period=40s --retries=3 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:' + (process.env.PORT || 8080) + '/api/health').then((r) => process.exit(r.ok ? 0 : 1), () => process.exit(1))"]
CMD ["node", "server.mjs"]
