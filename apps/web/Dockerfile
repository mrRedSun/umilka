# syntax=docker/dockerfile:1.20
# The app, with the courses, licence texts and notices in it. The owner's commands and the nightly
# backup are other commands of this one image.
# Build from the repository root: docker build -f apps/web/Dockerfile .

FROM node:24.19.0-trixie-slim@sha256:ab3eebe934147fee049b5eb83c570f68c849a13c930bdfa482de99fcdfa3b3de AS build
WORKDIR /repo
RUN corepack enable
COPY package.json pnpm-workspace.yaml pnpm-lock.yaml .npmrc ./
COPY --parents packages/*/package.json apps/web/package.json ./
RUN pnpm install --frozen-lockfile --filter @workspace/web...
COPY --parents packages/*/src apps/web courses ./
# React's development half is slower and says more.
ENV NODE_ENV=production
RUN pnpm --filter @workspace/web build && node apps/web/scripts/content.ts build --out /catalog
# Volumes take over the owner and the mode of the directory they are first mounted on.
RUN install -d -m 0700 /empty

# --- What runs. No shell, no package manager, no node_modules.
FROM gcr.io/distroless/nodejs24-debian13:nonroot@sha256:5fdb66b60fd1637afb585b529db7d4a3c58df77d6deecae93e6fb918844497fe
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
USER 10001:10001
EXPOSE 3000
CMD ["server/main.ts"]
