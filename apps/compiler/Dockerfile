# syntax=docker/dockerfile:1.20
# The compile sandbox: the service and the dev jail are two commands of this one image.
# Build from the repository root: docker build -f apps/compiler/Dockerfile .

# --- The toolchain. The image tag and digest pin what profile rust-wasip1-v1 means.
FROM rust:1.100.1-slim-trixie@sha256:bdf548b9314415469f081d13981d641e7720fb716ca288af2006993cdf8fd819 AS toolchain
# rustup checks the download against the release manifest of this exact toolchain.
RUN rustup target add wasm32-wasip1
COPY apps/compiler/launcher/limited.rs /tmp/limited.rs
RUN rustc --edition 2024 -C opt-level=s -C panic=abort -C strip=symbols -o /tmp/limited /tmp/limited.rs
# rustc, LLVM, the linker and the wasm32-wasip1 libraries. Left behind: cargo, rustdoc, the host's
# standard library, the other linkers, docs and rustup. Stripping symbol tables saves 50 MB.
RUN set -eu; \
  from="$(rustc --print sysroot)"; to=/opt/rust; tools=lib/rustlib/x86_64-unknown-linux-gnu/bin; \
  mkdir -p "$to/bin" "$to/$tools" "$to/share"; \
  cp "$from/bin/rustc" "$to/bin/"; \
  cp -a "$from"/lib/*.so* "$to/lib/"; \
  cp "$from/$tools/rust-lld" "$to/$tools/"; \
  strip --strip-unneeded "$to/bin/rustc" "$to"/lib/libLLVM.so.* "$to"/lib/librustc_driver-*.so "$to/$tools/rust-lld"; \
  cp -r "$from/lib/rustlib/wasm32-wasip1" "$to/lib/rustlib/"; \
  cp -r "$from/share/doc/rust" "$to/share/licenses"; \
  rm -rf "$to/share/licenses/html"; \
  chmod -R a+rX,go-w "$to"

# --- The service, bundled into three files.
FROM node:24.19.0-trixie-slim@sha256:ab3eebe934147fee049b5eb83c570f68c849a13c930bdfa482de99fcdfa3b3de AS service
WORKDIR /repo
RUN corepack enable
COPY package.json pnpm-workspace.yaml pnpm-lock.yaml .npmrc ./
COPY packages/brand/package.json packages/brand/
COPY packages/domain/package.json packages/domain/
COPY packages/compiler-protocol/package.json packages/compiler-protocol/
COPY apps/compiler/package.json apps/compiler/
RUN pnpm install --frozen-lockfile --filter @workspace/compiler...
COPY packages/domain/src packages/domain/src
COPY packages/compiler-protocol/src packages/compiler-protocol/src
COPY apps/compiler/src apps/compiler/src
RUN pnpm --filter @workspace/compiler build

# --- What runs. No shell, no package manager.
FROM gcr.io/distroless/nodejs24-debian13:nonroot@sha256:5fdb66b60fd1637afb585b529db7d4a3c58df77d6deecae93e6fb918844497fe
LABEL codepath-dev="true"
COPY --from=toolchain /opt/rust /opt/rust
COPY --from=toolchain /tmp/limited /opt/limited
COPY --from=service /repo/apps/compiler/dist /app
ENV NODE_ENV=production
# The service. The dev jail runs as 65534 with the command /app/dev-jail-main.mjs (deploy/dev).
USER 10001:10001
EXPOSE 8080
CMD ["/app/main.mjs"]
