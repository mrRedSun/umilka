# syntax=docker/dockerfile:1.20
# The compile sandbox: the service, the nsjail host and the dev jail are commands of this one image.
# Build from the repository root: docker build -f apps/compiler/Dockerfile .
# Two targets of use: `sandbox` is everything that runs, for development and its tests. The last stage
# adds the licence notices of all of it, and is the only one to publish.

# --- The toolchain. The image tag and digest pin what profile rust-wasip1-v1 means.
FROM rust:1.100.1-slim-trixie@sha256:bdf548b9314415469f081d13981d641e7720fb716ca288af2006993cdf8fd819 AS toolchain
# rustup checks the download against the release manifest of this exact toolchain.
RUN rustup target add wasm32-wasip1
# The small programs around the compiler. They load the C library like rustc does: it is LGPL, and
# linking it into a program would oblige us to let anybody link that program again.
COPY apps/compiler/launcher /launcher
RUN set -eu; mkdir -p /opt/jail/bin /opt/jail/sbin; \
  build() { rustc --edition 2024 -C opt-level=s -C panic=abort -C strip=symbols -o "$1" "$2"; }; \
  build /tmp/limited /launcher/limited.rs & \
  build /opt/jail/sbin/jail-init /launcher/jail-init.rs & \
  build /opt/jail/sbin/jail-enter /launcher/jail-enter.rs & \
  build /opt/jail/bin/jail-job /launcher/jail-job.rs & \
  build /opt/jail/bin/jail-probe /launcher/jail-probe.rs & \
  wait; test "$(ls /tmp/limited /opt/jail/sbin/* /opt/jail/bin/* | wc -l)" = 5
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
# rustc and rust-lld look for these two next to themselves, and the loader learns where that is from
# /proc, which a jail does not have. So they are in the loader's own search path as well.
RUN mkdir -p /opt/jail/lib && ln -s /opt/rust/lib/libLLVM.so.* /opt/rust/lib/librustc_driver-*.so /opt/jail/lib/

# --- What the toolchain says about its licences, for the notices stage. The rust-src component has the
# standard library's crates with their licence files. rustup checks it like the compiler itself.
FROM toolchain AS toolchain-notices
RUN set -eu; rustup component add rust-src; \
  from="$(rustc --print sysroot)"; to=/notices/rust; mkdir -p "$to"; \
  rustc -vV > "$to/version"; \
  cp -r "$from/share/doc/rust" "$to/documents"; \
  cp -r "$from/lib/rustlib/src/rust/library" "$to/library"; \
  ls "$from/lib/rustlib/x86_64-unknown-linux-gnu/lib" | grep '\.rlib$' > "$to/host-libraries"

# --- nsjail, which runs each job in production (docs/adr/0002).
FROM rust:1.100.1-slim-trixie@sha256:bdf548b9314415469f081d13981d641e7720fb716ca288af2006993cdf8fd819 AS nsjail
# Without libnl (LGPL), which only serves networks that no job has.
RUN apt-get update && apt-get install -y --no-install-recommends \
  bison ca-certificates flex g++ git libprotobuf-dev make pkg-config protobuf-compiler
# A commit of 2026-12-09 and not release 3.6: since then nsjail stops, where it used to warn, when
# no_new_privs, a mount flag or the parent-death signal cannot be set. The hash covers all of the
# source, the kafel submodule included.
ENV NSJAIL_COMMIT=d86985bdfbf28669d56418ca09d99d994df70885
WORKDIR /nsjail
RUN set -eu; git init -q .; git remote add origin https://github.com/google/nsjail; \
  git fetch -q --depth 1 origin "$NSJAIL_COMMIT"; git checkout -q FETCH_HEAD; \
  test "$(git rev-parse HEAD)" = "$NSJAIL_COMMIT"; \
  git submodule update -q --init --depth 1; \
  LDFLAGS=-Wl,-Map=/tmp/nsjail.map make -j"$(nproc)" PROTOBUF_LIBS=-l:libprotobuf.a; \
  mkdir -p /opt/jail/sbin /opt/jail/share /opt/jail/lib; \
  install -s nsjail /opt/jail/sbin/nsjail; \
  cp LICENSE /opt/jail/share/LICENSE-nsjail; \
  cp kafel/LICENSE /opt/jail/share/LICENSE-kafel; \
  cp /usr/share/doc/libprotobuf-dev/copyright /opt/jail/share/LICENSE-protobuf; \
  echo "nsjail $NSJAIL_COMMIT, https://github.com/google/nsjail" > /opt/jail/share/VERSION
# The shared libraries rustc and rust-lld load, under the names they ask for: all a job sees of a system.
RUN set -eu; for library in ld-linux-x86-64.so.2 libc.so.6 libdl.so.2 libgcc_s.so.1 libm.so.6 libpthread.so.0 librt.so.1 libz.so.1; \
  do cp -L "/lib/x86_64-linux-gnu/$library" /opt/jail/lib/; done
# For the notices stage: the Debian packages those libraries came from, and those with an archive or an
# object that the linker put into nsjail. The linker's own map says which, so a new one cannot hide.
RUN set -eu; mkdir -p /notices/nsjail; cd /notices/nsjail; \
  cp /opt/jail/share/LICENSE-nsjail /opt/jail/share/LICENSE-kafel .; echo "$NSJAIL_COMMIT" > COMMIT; \
  note() { \
    path="$(readlink -f "$2")"; package="$(dpkg -S "$path" | cut -d: -f1)"; test -n "$package"; mkdir -p "$1/$package"; \
    dpkg-query -W -f '${Version}\n${source:Package} ${source:Version}\n' "$package" > "$1/$package/status"; \
    cp -L "/usr/share/doc/$package/copyright" "$1/$package/copyright"; \
  }; \
  for library in /opt/jail/lib/*.so.*; do note libraries "/lib/x86_64-linux-gnu/$(basename "$library")"; done; \
  grep -oE '^(LOAD )?/[^ ()]+\.(a|o)' /tmp/nsjail.map | sed 's/^LOAD //' | sort -u > /tmp/linked; \
  grep -q '/libprotobuf\.a$' /tmp/linked; while read -r file; do note linked "$file"; done < /tmp/linked

# --- The service, bundled.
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
COPY tools/notices tools/notices
COPY apps/compiler/licences.ts apps/compiler/
COPY apps/compiler/src apps/compiler/src
RUN pnpm --filter @workspace/compiler build

# --- What runs. No shell, no package manager.
FROM gcr.io/distroless/nodejs24-debian13:nonroot@sha256:5fdb66b60fd1637afb585b529db7d4a3c58df77d6deecae93e6fb918844497fe AS sandbox
COPY --from=toolchain /opt/rust /opt/rust
COPY --from=toolchain /tmp/limited /opt/limited
COPY --from=toolchain /opt/jail /opt/jail
COPY --from=nsjail /opt/jail /opt/jail
COPY apps/compiler/jail /opt/jail
COPY --from=service /repo/apps/compiler/dist /app
ENV NODE_ENV=production
# The service. The jails are other commands: /app/dev-jail-main.mjs as 65534 (deploy/dev), and
# /app/nsjail-main.mjs through jail-init (deploy/compiler).
USER 10001:10001
EXPOSE 8080
CMD ["/app/main.mjs"]

# --- Every part of the image with its licence text, made from the files of these very versions. The
# build stops here when a part has no text, or when a file belongs to no part (tools/notices).
FROM node:24.19.0-trixie-slim@sha256:ab3eebe934147fee049b5eb83c570f68c849a13c930bdfa482de99fcdfa3b3de AS notices-build
COPY tools/notices /tools/notices
COPY --from=toolchain-notices /notices /notices
COPY --from=nsjail /notices /notices
COPY --from=service /repo/apps/compiler/licences.json /notices/npm.json
RUN --mount=type=bind,from=sandbox,target=/image node /tools/notices/compiler.ts /image /notices /out

# The lists alone. The app's image takes them from here (docker-bake.hcl).
FROM scratch AS notices
COPY --from=notices-build /out /

FROM sandbox
COPY --from=notices /compiler.json /opt/notices/compiler.json
COPY NOTICE /opt/notices/NOTICE
