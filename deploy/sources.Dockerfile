# syntax=docker/dockerfile:1.20
# The source code of the Debian packages in the two images. Not to run: a release pushes it next to them as
# <version>-sources, because the GPL and the LGPL ask for it. Build: docker buildx bake sources
FROM scratch AS app

FROM node:24.24.0-trixie-slim@sha256:fc3d17e5f2086c620cceb5410af6a7b1e44e6e3079865fbd991101784c896fe6 AS fetch
COPY tools/notices /tools/notices
COPY tools/release/sources.ts /tools/release/sources.ts
COPY --from=app /app/notices /notices
RUN node /tools/release/sources.ts /notices /sources

FROM scratch
COPY --from=fetch /sources /sources
COPY --from=app /app/NOTICE /NOTICE
