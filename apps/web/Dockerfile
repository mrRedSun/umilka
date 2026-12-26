# syntax=docker/dockerfile:1.20
# The app, with the courses, licence texts and notices in it. The owner's commands and the nightly
# backup are other commands of this one image.
# Build from the repository root: docker buildx bake app
# (docker-bake.hcl also hands it the licence notices of the compiler's image, from the same checkout).

FROM node:24.23.0-trixie-slim@sha256:83079001d4ca6bf276035aa1c7b819b9542fc87a858a4fdc52ccc014bbf92143 AS build
WORKDIR /repo
RUN corepack enable
COPY package.json pnpm-workspace.yaml pnpm-lock.yaml .npmrc ./
COPY --parents packages/*/package.json apps/web/package.json ./
RUN pnpm install --frozen-lockfile --filter @workspace/web...
COPY tools/notices tools/notices
COPY --parents packages/*/src apps/web courses CHANGELOG.md ./
# React's development half is slower and says more.
ENV NODE_ENV=production
RUN pnpm --filter @workspace/web build && node apps/web/scripts/content.ts build --out /catalog
# Volumes take over the owner and the mode of the directory they are first mounted on.
RUN install -d -m 0700 /empty

# --- What runs. No shell, no package manager, no node_modules.
FROM gcr.io/distroless/nodejs24-debian13:nonroot@sha256:5fdb66b60fd1637afb585b529db7d4a3c58df77d6deecae93e6fb918844497fe AS app
WORKDIR /app
COPY --from=build /repo/apps/web/server server
COPY --from=build /repo/apps/web/dist/server dist/server
COPY --from=build /repo/apps/web/dist/commands commands
COPY --from=build /repo/apps/web/dist/client client
COPY --from=build /catalog catalog
COPY LICENSES LICENSES
COPY NOTICE NOTICE
COPY --from=build --chown=10001:10001 /empty /data
COPY --from=build --chown=10001:10001 /empty /backups
ENV NODE_ENV=production HOST=0.0.0.0 DATA_DIR=/data BACKUP_DIR=/backups
# Late, so that another version makes no layer before it anew.
ARG VERSION=""
ENV APP_VERSION=$VERSION
USER 10001:10001
EXPOSE 3000
CMD ["server/main.ts"]

# docker-bake.hcl puts the notices of the compiler's image here. A plain `docker build` leaves it empty,
# and then the next stage says what to do.
FROM scratch AS compiler-notices

# --- Every part of this image with its licence text. The base is the compiler's, so its list is too.
# The build stops here when a part has no text, or when a file belongs to no part (tools/notices).
FROM node:24.23.0-trixie-slim@sha256:83079001d4ca6bf276035aa1c7b819b9542fc87a858a4fdc52ccc014bbf92143 AS notices
COPY tools/notices /tools/notices
RUN --mount=type=bind,from=app,target=/image --mount=type=bind,from=compiler-notices,target=/compiler \
  node /tools/notices/app.ts /image /compiler /out

FROM app
COPY --from=notices /out notices
