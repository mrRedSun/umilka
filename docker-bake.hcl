# Both images from one checkout: docker buildx bake
#
# The app's image has the licence notices of the compiler's image in it, because /credits shows both. The
# `contexts` line below takes them from the same build, so the two can never be of different releases.

variable "REGISTRY" { default = "umilka" }
variable "TAG" { default = "local" }
# Set by CI for a release: what the images say about themselves.
variable "VERSION" { default = "" }
variable "REVISION" { default = "" }

function "labels" {
  params = [title]
  result = {
    "org.opencontainers.image.title"    = title
    "org.opencontainers.image.source"   = "https://github.com/mrRedSun/umilka"
    "org.opencontainers.image.version"  = VERSION
    "org.opencontainers.image.revision" = REVISION
  }
}

group "default" { targets = ["app", "compiler"] }

target "compiler" {
  dockerfile = "apps/compiler/Dockerfile"
  tags       = ["${REGISTRY}/umilka-compiler:${TAG}"]
  labels     = labels("umilka compiler")
}

target "compiler-notices" {
  dockerfile = "apps/compiler/Dockerfile"
  target     = "notices"
}

target "app" {
  dockerfile = "apps/web/Dockerfile"
  contexts   = { compiler-notices = "target:compiler-notices" }
  args       = { VERSION = VERSION }
  tags       = ["${REGISTRY}/umilka-app:${TAG}"]
  labels     = labels("umilka app")
}

# The source code of the Debian packages in both, which their licences ask us to pass on.
target "sources" {
  dockerfile = "deploy/sources.Dockerfile"
  contexts   = { app = "target:app" }
  tags       = ["${REGISTRY}/umilka-sources:${TAG}"]
  labels     = labels("Source code of the Debian packages in umilka's images")
}

# What CI scans, tests and pushes: one archive for each image, never built again after that. Each has
# where it came from and what is in it as attestations next to it. Needs a docker-container builder.
variable "OUT" { default = "images" }
group "release" { targets = ["release-app", "release-compiler", "release-sources"] }

target "release-app" {
  inherits = ["app"]
  output   = ["type=oci,dest=${OUT}/app.tar"]
  attest   = attestations
}

target "release-compiler" {
  inherits = ["compiler"]
  output   = ["type=oci,dest=${OUT}/compiler.tar"]
  attest   = attestations
}

target "release-sources" {
  inherits = ["sources"]
  # Without the time of the build the layer is the same in every release that has the same packages, and
  # a registry keeps its 175 MB once.
  args   = { SOURCE_DATE_EPOCH = "0" }
  output = ["type=oci,dest=${OUT}/sources.tar,rewrite-timestamp=true"]
}

variable "attestations" {
  default = [
    "type=provenance,mode=max",
    "type=sbom,generator=docker/buildkit-syft-scanner:stable-1@sha256:a190379321cf51fba8c284a1834555b55e7bf58d577d574db23370461defc430",
  ]
}
