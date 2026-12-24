# Releases

A release is two container images in private packages on ghcr.io, `umilka-app` and `umilka-compiler`, with
the source code their licences ask for and a page of notes. Only
[release.yml](../.github/workflows/release.yml) publishes one. Whoever owns the repository makes it, installs
it ([OPERATIONS.md](OPERATIONS.md)) and decides what the scan may let through.

## Make a release

On an up-to-date `main` whose CI has passed:

```sh
pnpm release 0.1.0
```

It refuses a commit that is not the newest on `main`, a version that is not higher than the last one, and a
commit that CI has not passed. Then it tags the commit `v0.1.0` and pushes the tag. `--check` at the end does
everything but that. It needs `git` with push rights and a signed-in `gh`.

You choose the version, three numbers:

- the first grows when an upgrade needs more than new image lines and the steps under
  [Upgrade](OPERATIONS.md#upgrade), or when going back is not possible;
- the second when a user or an operator notices something new;
- the third for everything else.

Before 1.0.0 the second number takes the place of the first. The tag is the only place with the version.
`package.json` stays at 0.0.0.

About 20 minutes later there is a draft under Releases on GitHub. Read it, add what a person has to know, and
publish it. The draft holds

- the two lines for the compose files, with version and digest;
- what an operator has to do by hand: changed files under `deploy/`, new database migrations;
- the pull requests since the last release;
- the vulnerabilities somebody accepted, with the reason and the last day.

## What happens after the tag

| Job | What it does | May write |
| --- | --- | --- |
| `version` | the tag is a version and its commit is on `main` | nothing |
| `checks` | all of [ci.yml](../.github/workflows/ci.yml). Its job `images` builds both images, fetches the source code, scans, and rehearses the push | nothing |
| `finished` | runs the deployment and the jail suite on the very files that `images` made | nothing |
| `publish` | pushes those files, then checks them in the registry | packages |
| `draft` | writes the notes | releases |

A job runs only when all before it passed. Nothing is built twice: `publish` copies the scanned files, so the
digest in the notes is the digest that was scanned and tested. It installs no dependency.

Each package gets these tags. None ever changes.

| Tag | What it is |
| --- | --- |
| `0.1.0` | the release. It is pushed last, so it stands for a complete one |
| the full commit | the same image |
| `0.1.0-sources`, `<commit>-sources` | the source code of the Debian packages in both images |

Each image carries a list of its packages (SPDX) and a record of how it was built (SLSA provenance):
`docker buildx imagetools inspect <image> --format '{{ json .SBOM }}'`, or `.Provenance`. They are not signed.

`publish` stops when the repository or a package is public, or when it cannot tell. It asks for each image as
a stranger would, before the push and after it. GitHub makes a new package private; the first
push is still the one to look at. If the job says that a package **is public**, make it
private on GitHub at once (the package, "Package settings", "Change visibility"), and treat what was in the
images as published.

## When it fails

- **A check or the scan.** Nothing was published. Fix it on `main` and release the next version, or run the
  failed jobs again if the cause was outside. Images are kept for one day between jobs.
- **`publish`, half way.** Run the failed job again: it goes on where it stopped. It never replaces a tag
  that has another image.
- **A release that turns out bad.** Go back as [OPERATIONS.md](OPERATIONS.md#go-back) says, then fix it and
  release the next version. Leave the tag and the packages: somebody may run them.

## The scan

[scan.ts](../tools/release/scan.ts) looks for known vulnerabilities with Grype, pinned by digest. Its
database is fetched each time, and the scan fails when that is over five days old. **Serious** is

- high or critical, when a fixed version exists;
- anything known to be exploited (CISA's list), with a fix or without.

A serious finding stops a pull request, `main` and a release alike, and the Monday run finds what became known
since. What Debian has not fixed is printed and stops nothing: there is no newer package to build with.

To fix one, take a newer base image: Dependabot proposes them each week. The two images have to share theirs.
To live with one for a while, add it to `accepted` in that file with a reason and a last day. After that day, or once
nothing matches it, the scan fails until somebody decides again.

The scan does not see the Node that builds the images. That one moves by hand, in `.nvmrc`, `package.json` and
the build stages together: a Dependabot pull request for the stages alone fails
[a test](../tools/node-version.test.ts) until the other two follow.

## Whose work is in the images

Both images are built from files that name their authors, and [tools/notices](../tools/notices) turns those
into two lists while the images are built. The app shows them at `/credits`. Every file in an image has to
belong to an entry, and every entry needs its licence text, or the build fails. So does the deployment suite when a
file was added after the list was made.

When a build says that something is missing, find where the authors put the licence of that very version and
teach the tool to read it from there. Two lists are kept by hand, because nothing in the files says it: what LLVM
has in it, and which directories of Node's sources are not compiled. Look at both when Rust or Node changes its
major version.

What the licences ask of us when we hand somebody an image:

| Licence | Where | What we do |
| --- | --- | --- |
| Apache-2.0, MIT, BSD, ISC, Zlib, Unicode and the like | nearly everything | the text and the copyright notices, in the image and at `/credits` |
| LGPL-2.1 or later | glibc, linked dynamically and unchanged | the text, and the source code |
| GPL-2, GPL-2 or later | Debian's base-files, netbase, part of ca-certificates | the text, and the source code |
| GPL-3 with the GCC exception | libgcc, libstdc++, libgomp | the text, and the source code. The exception keeps it from reaching the programs that use them |
| MPL-2.0 | the certificates in ca-certificates | the text, and the source code |

The source code is the exact Debian source package of every Debian package, not only of those that ask for it.
It is in the same two packages for the same people. So whoever may pull an image may pull its source, and it has to
stay as long as the image does: **never delete a `-sources` tag before the image of the same version.** To read it:

```sh
docker create --name sources ghcr.io/mrredsun/umilka-app:0.1.0-sources none
docker cp sources:/sources . && docker rm sources
```

## Try it without publishing

```sh
docker buildx create --name umilka-release --driver docker-container
mkdir images && VERSION=0.0.0 REVISION=$(git rev-parse HEAD) docker buildx bake --builder umilka-release release
node tools/release/scan.ts images/app.tar images/compiler.tar
RELEASE_IMAGES=$PWD/images VERSION=0.0.0 REVISION=$(git rev-parse HEAD) pnpm check:release
docker buildx rm umilka-release
```

`check:release` pushes to registries that it starts on this machine and removes again. The database of the scan is
about 4 GB in the temporary directory; set `TMPDIR` where that is memory.
