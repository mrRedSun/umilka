# Releases

A release is two container images in private packages on ghcr.io, `umilka-app` and `umilka-compiler`, with
the source code their licences ask for and a page of notes. Only
[release.yml](../.github/workflows/release.yml) publishes one. Whoever owns the repository makes it, installs
it ([DEPLOY.md](DEPLOY.md)) and decides what the scan may let through.

## Make a release

First [say what is new](#say-what-is-new), in a pull request that you merge, and then
[try the upgrade](#try-the-upgrade) from the last release. Then, on an up-to-date `main` whose CI has passed:

```sh
pnpm release 0.1.0
```

It refuses a commit that is not the newest on `main`, a version that is not higher than the last one, a
`CHANGELOG.md` that does not [say what is new](#say-what-is-new) in it, and a commit that CI has not passed.
Then it tags the commit `v0.1.0` and pushes the tag. `--check` at the end does everything but that. It needs
`git` with push rights and a signed-in `gh`.

You choose the version, three numbers:

- the first grows when an upgrade needs more than new image lines and the steps under
  [Upgrade](OPERATIONS.md#upgrade), or when going back is not possible;
- the second when a user or an operator notices something new;
- the third for everything else.

Before 1.0.0 the second number takes the place of the first. The tag decides the version.
`package.json` stays at 0.0.0, and `CHANGELOG.md` has to name the same version as the tag.

About 7 minutes later, or 9 when the checks have to run again, there is a draft under Releases on GitHub.
Read it, add what a person has to know, and publish it. The draft holds

- what is new: the lines of the version in `CHANGELOG.md`, as they are in the released commit;
- the two lines for the compose files, with version and digest;
- what an operator has to do by hand: changed files under `deploy/`, new database migrations;
- the pull requests since the last release;
- the vulnerabilities somebody accepted, with the reason and the last day.

## Say what is new

[CHANGELOG.md](../CHANGELOG.md) is the page "What's new" (`/changes`), which everybody can read. It is for
somebody who learns with umilka:

```md
# Changelog

## Next

- What is merged and in no release yet. Only development shows it.

## 0.5.0 (2026-12-25)

- One plain sentence about something that a learner can notice.
```

- A change that a learner can notice adds its line under `## Next`. Tests, CI, deployment and what an operator
  has to do are not in here: that is for the release notes.
- A pull request that prepares a release turns `## Next` into the version you [choose](#make-a-release) and the
  date of its tag, as in `## 0.6.0 (2026-12-31)`, and leaves no `## Next` behind. When nobody could notice
  anything, the version says that in one line.
- An entry is one sentence of at most 140 characters in one line, without links, code or the number of a pull
  request. A version has 8 at most, and about 5 is the aim. The newest version comes first.

[The reader](../apps/web/scripts/changelog.ts) refuses everything else. `pnpm check` and every build run it,
and `pnpm check:changelog` runs it alone. It names the line.

`pnpm release` stops with the reader's lines too. It also stops when the newest version is not the one you give
it, and when lines stand under `## Next`, such as those of a pull request that was merged after yours. Its
message says what to write; that goes to `main` in another pull request.

## Try the upgrade

Before each release, on the commit that is to be released, and again whenever `main` has moved on before the
tag. CI does not run it, because the images of the last release are in the private registry. With them on your
machine, here for 0.4.0:

```sh
docker pull ghcr.io/mrredsun/umilka-app:0.4.0
docker pull ghcr.io/mrredsun/umilka-compiler:0.4.0
OLD_APP_IMAGE=ghcr.io/mrredsun/umilka-app:0.4.0 \
OLD_COMPILER_IMAGE=ghcr.io/mrredsun/umilka-compiler:0.4.0 pnpm check:upgrade
```

It builds the new images from your checkout and removes them again. To try finished ones instead, name them in
`NEW_APP_IMAGE` and `NEW_COMPILER_IMAGE`, both, with the checkout at their commit. It needs what
`pnpm check:deploy` needs except systemd, and the tag of the old release (`git fetch --tags`). It takes about a
minute, and a few more when the images are not in Docker's cache.

[The check](../tests/deploy/from-release/upgrade.test.ts) starts the old release with the files under `deploy/`
from its tag, the compile worker on a machine of its own. A learner finishes an exercise and a quiz, leaves
four exercises typed but not checked, and turns Vim mode on. Then it makes a backup, upgrades the compile
worker and then the app as [OPERATIONS.md](OPERATIONS.md#upgrade) says, and goes back: the app first, then the
worker. After each change of the app and at the end, the learner is still signed in, has the same progress,
drafts and Vim mode, and can go on. No row of the database may be gone or changed, the old release's
migrations must begin the new list, and the upgraded schema must be that of a new installation.

It does not try a restore of the copy, the compiler on the app's machine, the backup units, a course bundle
of your own, a page that was left open during the upgrade, or a step back over more than one release. It does
the old release's lessons with the answers of your checkout, so a change to the two sample lessons since then
can make it fail before anything is upgraded.

## What happens after the tag

| Job | What it does | May write |
| --- | --- | --- |
| `version` | the tag is a version and its commit is on `main` | nothing |
| `checks` | [ci.yml](../.github/workflows/ci.yml). Its job `images` builds both images and fetches the source code. The other jobs run unless their result is [taken over](#what-a-release-takes-over) | nothing |
| `today` | asks for new advisories (`pnpm audit`), and compares the courses with their pinned sources | nothing |
| `scan` | looks for known vulnerabilities in the very files that `images` made | nothing |
| `finished` | runs the deployment suite, in four parts, and the jail suite on those files, and rehearses their push | nothing |
| `publish` | pushes those files, then checks them in the registry | packages |
| `draft` | writes the notes | releases |

A job runs only when all before it passed, and `publish` needs every one of them. Nothing is built twice: `publish` copies the scanned files, so the
digest in the notes is the digest that was scanned and tested. It installs no dependency. `images` builds them from
nothing: what CI keeps between runs ([DESIGN.md](DESIGN.md#the-pipeline)) goes into no image of a release.

### What a release takes over

The checks repeat nothing that a run of `ci.yml` passed with exactly the same files. [ci.ts](../tools/ci.ts) takes
the result of one run for all jobs but `images`, and only when all of this holds:

- it is a run of this repository, not of a fork: of a pull request that was merged with its commits, or of `main`
  at the commit of the tag;
- it had the same tree, which is git's name for all files together;
- every job ran and passed, `images` too. A run that left a job out, as that of a draft does, does not count;
- it was not started again: then its jobs are of different times;
- each of its jobs began in the last 24 hours.

When one of these does not hold, or GitHub's answer cannot be read, every check runs. The log of `checks / plan`
names the run that was taken over, or says why none was.

These always run, because their answer depends on more than the files: the build of the images, their scan with the
newest database, the advisories, the pinned sources, and the suites on the finished images.

### The tags

Each package gets these tags. None ever changes.

| Tag | What it is |
| --- | --- |
| `0.1.0` | the release. It is pushed last, so it stands for a complete one |
| the full commit | the same image |
| `0.1.0-sources`, `<commit>-sources` | the source code of the Debian packages in both images |

Each image carries a list of its packages (SPDX) and a record of how it was built (SLSA provenance):
`docker buildx imagetools inspect <image> --format '{{ json .SBOM }}'`, or `.Provenance`. They are not signed.

`publish` stops before pushing when a package is public, or when it cannot tell. It asks for each package as
a stranger would, before the push and for every pushed tag and digest after it.

A container package that already exists keeps its own visibility when a repository is public, but a **new**
package created by a workflow with `GITHUB_TOKEN` inherits the repository's visibility. So when the repository
is public, `publish` checks that both packages already exist and refuses to create a missing one. To add a new
private package by hand: push a first image from the command line with a personal access token (without an
`org.opencontainers.image.source` label, so GitHub creates it private and unlinked), check that it is private,
and grant this repository write access under "Package settings" -> "Manage Actions access" without inheriting
access from the public repository.

If `publish` ever says that a package **is public**, change its visibility or delete it on GitHub at once
("Package settings", "Danger Zone"; GitHub warns that a public package cannot always be made private again)
and treat what was in the images as published.

## What is public and what is not

The source repository is public. The two container packages on ghcr.io (`umilka-app` and `umilka-compiler`)
are private and stay private.

- **Who can start a release.** Only someone who can push a `vX.Y.Z` tag on `main`. Pull requests from forks
  run only [ci.yml](../.github/workflows/ci.yml) with `contents: read` (no package access and no secrets). A
  run uploads the name of the files it tests, and `main` ignores it when it comes from a fork. What a pull
  request writes to GitHub's cache only that pull request can read. Because the private packages grant
  Actions access to this repository, review any change under `.github/workflows/` before approving a fork
  pull request, as a fork workflow could ask for `packages: read`.
- **Workflow logs.** All logs of `ci.yml` and `release.yml` are public for GitHub's retention period (90 days
  by default). They show test output, Grype findings, pushed tags and digests, and the text of the draft
  release notes (`draft` prints them before saving the draft; the draft itself is visible only to people with
  write access). No token or secret is printed.
- **The `images` artifact.** Between `checks / images`, `scan`, `finished` and `publish`, a release run passes
  `app.tar`, `compiler.tar` and `sources.tar` as one artifact kept for **1 day** (`retention-days: 1`). On a
  public repository, any signed-in GitHub user can download workflow artifacts while they exist. Normal CI
  runs do not upload it.

None of the three archives contains a secret or private configuration. Everything in them comes from this
public repository and public upstream packages:

- `app.tar`: the distroless Node.js base image, the built web app, server and CLI commands, the compiled
  course catalogue, licence texts and notices, empty `/data` and `/backups` directories, plus OCI labels, SBOM
  and build provenance.
- `compiler.tar`: the distroless Node.js base image, the stripped Rust compiler and `wasm32-wasip1` target
  libraries, `nsjail` built from upstream source, the launcher binaries and jail config from `apps/compiler/`,
  the bundled compiler service and its licence notices, plus OCI labels, SBOM and build provenance.
- `sources.tar`: the Debian source packages for every Debian package in both images, plus `NOTICE`.

Keeping the artifact for 1 day is acceptable because anyone can already build the same files from this
repository with `docker buildx bake release`, `sources.tar` travels in the same archive so anyone who
downloads it also gets the Debian source code required by the copyleft licences, `ci.yml` never gets
`packages: write`, no repository secret is needed, and a failed `scan`, `finished` or `publish` job can still be run
again within that day. The ghcr.io packages stay private for long-term pulls.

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

A serious finding stops a release, and before that every pull request that changes what is in the images. The
Monday run finds what became known since. What Debian has not fixed is printed and stops nothing: there is no
newer package to build with.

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
