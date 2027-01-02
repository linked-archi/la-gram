# Releasing

How la-gram and its three packages for other apps, la-gram-git, and the room server are released: the GitHub
workflow, job by job; how app.linked.archi installs what it publishes; the one-time setup; and the steps of each
release. For maintainers, so kept with the code rather than in the documentation site.

One workflow, `.github/workflows/la-gram.yml`, tests every pull request and releases three products from
their own tags:

| Tag | Releases |
|---|---|
| `la-gram-git-v<version>`, the version in `packages/la-gram-git/package.json` | la-gram-git: the npm package and the container image |
| `rooms-server-v<version>`, the version in `packages/rooms-server/package.json` | the room server: the npm package and the container image ([The room server](#the-room-server)) |
| `la-gram-v<version>`, the version in `package.json` | la-gram: the GitHub Release, with the desktop apps and the web app with its documentation, which app.linked.archi then installs; and its three packages for other apps on npm, with the same version ([The packages on npm](#the-packages-on-npm)) |

Between releases, each push to `main` publishes the **alpha** — the next release as it is being made —
which app.linked.archi installs at https://app.linked.archi/la-gram-alpha/ ([The alpha](#the-alpha)).

Nothing in the workflow reaches app.linked.archi: the server fetches what the workflow publishes, and
installs it only when its build record says this workflow built it ([Installed by the
server](#installed-by-the-server)).

The excerpts below are copied from `.github/workflows/la-gram.yml`; `# …` marks lines left out.

## When the workflow runs

| Event | Jobs |
|---|---|
| a pull request | `version`, `test`, `package`, `embedded`, `web`, `rooms`, `rooms-packages`, `docs` |
| a push to `main` | the same, `web` built as the alpha; then `alpha`, while `package.json` says a pre-release |
| a tag `la-gram-v*` | `version`, `test`, `embedded`, `web`, `rooms`, `rooms-packages`, `docs`, the five `desktop` jobs, then `release` and `embedded-npm` |
| a tag `la-gram-git-v*` | `version`, `test`, `package`, then `npm`, the two `image` jobs and `image-tags` |
| a tag `rooms-server-v*` | `version`, `test`, `rooms-packages`, then `rooms-server-npm`, the two `rooms-server-image` jobs and `rooms-server-image-tags` |
| *Run workflow*, by hand | as a pull request; with *desktop* ticked, the five `desktop` jobs too |

A push to any other branch, and any other tag, starts nothing.

```yaml
on:
  pull_request:
  push:
    branches: [main]
    tags: ['la-gram-v*', 'la-gram-git-v*', 'rooms-server-v*']
  workflow_dispatch:
    inputs:
      desktop:
        description: Package the five desktop apps too, to try (kept three days)
        type: boolean
        default: false
```

## Defaults

The run's token, `GITHUB_TOKEN`, may only read; the jobs that publish ask for more, each for itself. A
newer push to the same pull request cancels what is still running; `main` and tags run to the end. No job
runs Electron: the desktop jobs' packager downloads each target's own
([Building](DEVELOPING.md#electron_skip_binary_download)). Every action is pinned to a commit, its
version beside it, and Dependabot proposes their updates (`.github/dependabot.yml`). No job leaves the
token in the checkout for the steps after it (`persist-credentials: false`).

```yaml
permissions:
  contents: read

concurrency:
  group: la-gram-${{ github.ref }}
  cancel-in-progress: ${{ github.event_name == 'pull_request' }}

env:
  ELECTRON_SKIP_BINARY_DOWNLOAD: "1"
  npm_config_audit: "false"
  npm_config_fund: "false"
```

## Jobs

The jobs every pull request runs. The `main` ruleset needs `test`, `web`, `docs` and `rooms` to pass before a
pull request merges.

**`version`** says what the run is. On la-gram's tag, the tag's version must be `package.json`'s; on
la-gram-git's, `packages/la-gram-git/package.json`'s; on the room server's,
`packages/rooms-server/package.json`'s. The run stops here when they differ, before anything is built. On a
push to `main`, a pre-release version (`0.5.0-alpha`) makes it the alpha. Its outputs say what is released:
`kind` for la-gram (`release`, `prerelease`, `alpha` or `none`), `cli` for la-gram-git and `rooms-server` for the
room server (each `release`, `prerelease` or `none`).

```yaml
          case "$REF" in
            refs/tags/la-gram-git-v*)
              # …
              if [ "${REF_NAME#la-gram-git-v}" != "$CLI_VERSION" ]; then
                echo "::error::The tag $REF_NAME says ${REF_NAME#la-gram-git-v}; packages/la-gram-git/package.json says $CLI_VERSION."
                exit 1
              fi
              case "$CLI_VERSION" in *-*) CLI=prerelease ;; *) CLI=release ;; esac
              ;;
            refs/tags/rooms-server-v*)
              # …
              case "$ROOMS_SERVER_VERSION" in *-*) ROOMS_SERVER=prerelease ;; *) ROOMS_SERVER=release ;; esac
              ;;
            refs/tags/*)
              # …
              if [ "${REF_NAME#la-gram-v}" != "$VERSION" ]; then
                echo "::error::The tag $REF_NAME says ${REF_NAME#la-gram-v}; package.json says $VERSION."
                exit 1
              fi
              case "$VERSION" in *-*) KIND=prerelease ;; *) KIND=release ;; esac
              ;;
            refs/heads/main)
              if [ "$EVENT" = push ]; then
                case "$VERSION" in *-*) KIND=alpha ;; esac
              fi
              ;;
          esac
```

**`test`**: the type check and Vitest, without the benchmarks, which time the machine they run on. Of the
browser suite, CI runs the tests of rooms alone (`rooms`, below); the rest of it and the Electron test are
not run in CI ([Testing](DEVELOPING.md#npm-run-testbrowser)).

```yaml
      - run: npm ci --prefer-offline
      - run: npm run typecheck
      - run: npx vitest run --exclude '**/{*-bench,bench-*}.test.ts'
```

**`package`** (of the tags, on `la-gram-git-v*` only): la-gram-git as npm will have it. It builds, packs, installs the
packed file globally, checks the installed version, and runs `check` on the smoke model and on the documentation's
example model. Its artifact, `la-gram-git`, is the `.tgz`, kept a week, which `npm` and the image jobs
publish.

```yaml
      - run: npm ci --prefer-offline
      - run: npm run build:cli
      - run: |
          PACKAGE_VERSION="$(node -p 'require("./packages/la-gram-git/package.json").version')"
          (cd packages/la-gram-git && npm pack)
          npm install --global "./packages/la-gram-git/linked.archi-la-gram-git-$PACKAGE_VERSION.tgz"
          test "$(la-gram-git --version)" = "$PACKAGE_VERSION"
          la-gram-git check packages/la-gram-git/smoke
          # …
          la-gram-git check docs-site/examples
```

The example model's check runs on la-gram-git's release tags too, on purpose: a la-gram-git whose writer
or findings change fails there until the example is brought up to date
([the example model](DEVELOPING.md#the-example-model)).

**`embedded`** (of the tags, on `la-gram-v*` only): la-gram's three packages for other apps as npm will have
them — `@linked.archi/la-gram-canvas`, which draws a saved diagram in a host's page,
`@linked.archi/la-gram-session`, the workbench a host opens on its draft, and `@linked.archi/rooms-client`,
with which a program joins a room ([Building](DEVELOPING.md#npm-run-buildcanvas)). It builds them with
la-gram's version, which each build writes into the manifest, and packs them. It then installs them into an
empty project beside the kernel version la-gram pins, from npm, as a host installs them: npm refuses a peer
they name that the kernel is not. Last, it checks each one's version, licence and notice, and its entry. Its
artifact, `embedded`, is the three `.tgz` files, kept a week, which `embedded-npm` stages on la-gram's tag.

```yaml
      - run: npm run build:canvas && npm run build:session && npm run build:rooms-client
      - run: |
          mkdir -p dist/npm
          npm pack ./dist/canvas ./dist/session ./dist/rooms-client --pack-destination dist/npm
          KERNEL="$(node -p 'require("./package.json").dependencies["@linked.archi/kernel"]')"
          # …
          npm install --save-exact "@linked.archi/kernel@$KERNEL" \
            "$GITHUB_WORKSPACE/dist/npm/linked.archi-la-gram-canvas-$VERSION.tgz" \
            "$GITHUB_WORKSPACE/dist/npm/linked.archi-la-gram-session-$VERSION.tgz" \
            "$GITHUB_WORKSPACE/dist/npm/linked.archi-rooms-client-$VERSION.tgz"
```

**`web`** (of the tags, on `la-gram-v*` only): the web app, `npm run build:web`. It checks that the build has its
page, its icon, its WebAssembly and its version's page, and keeps `dist/web/` a week as its artifact. On a
push to `main` it builds the alpha, `LA_GRAM_CHANNEL=alpha` ([The alpha](#the-alpha)). The version's page
names the commit it was built from, from GitHub's `GITHUB_SHA`, and none on a tag.

```yaml
    env:
      LA_GRAM_CHANNEL: ${{ github.event_name == 'push' && github.ref == 'refs/heads/main' && 'alpha' || '' }}
      VERSION: ${{ needs.version.outputs.version }}
    steps:
      # …
      - run: npm ci --prefer-offline
      - run: npm run build:web
      - run: |
          test -f dist/web/index.html && test -f dist/web/favicon.svg && ls dist/web/*.wasm
          # This version's page: the IRI the edits it records name as their agent (scripts/version-page.mjs).
          test -f "dist/web/v$VERSION/index.html"
```

**`rooms`** (of the tags, on `la-gram-v*` only): the tests of rooms, `tests/browser/rooms.spec.ts`, in the runner's
Google Chrome. It builds the web app itself, so it does not wait for `web`, and runs that one file of the
browser suite: two pages edit together through the room server, which each case starts on a free port. A test
of a fault that rooms still have is marked `it.fails`, so the job also fails when a change repairs the fault
and leaves its test marked ([Testing](DEVELOPING.md#npm-run-testbrowser)). `release`, `embedded-npm` and
`alpha` wait for this job.

```yaml
      - run: npm ci --prefer-offline
      - run: npm run build:web
      - run: npm run test:browser -- tests/browser/rooms.spec.ts
```

**`rooms-packages`** (never on `la-gram-git-v*`): the packages of rooms, `@linked.archi/rooms-server` and
`@linked.archi/rooms-client`, as npm will have them, and the room server's image. It builds both packages and packs
the server. A script then installs the packed server and the client, each in an empty project, and uses them: Ana
creates a room on the installed server with the installed client, Ben joins it, and what Ben makes while the server is
stopped reaches Ana once it runs again ([The rooms packages](DEVELOPING.md#the-rooms-packages)). Last, the job builds
the image from the same packed file, and Ana and Ben do the same on a container of it. So a fault in the `Dockerfile`
shows on a pull request, not first in a release. Its artifact, `rooms-server`, is the server's `.tgz`, kept a week,
which the jobs of [the room server](#the-room-server) publish on its tag. On la-gram's tag, `release` and
`embedded-npm` wait for this job, because la-gram's release brings the client.

```yaml
      - run: npm ci --prefer-offline
      - run: npm run build:rooms-server && npm run build:rooms-client
      - run: |
          (cd packages/rooms-server && npm pack)
          node scripts/check-rooms-packages.mjs --packed-server packages/rooms-server/linked.archi-rooms-server-*.tgz
      - run: |
          docker build --tag rooms-server packages/rooms-server
          node scripts/check-rooms-packages.mjs --image rooms-server
```

**`docs`** (of the tags, on `la-gram-v*` only): the documentation, `docs-site/` built by MkDocs and Material for MkDocs
in Python's own image, `python:3.14.10-slim-trixie`, with exactly the versions `requirements-docs.txt`
pins: `--no-deps` installs only what the file names, and `pip check` fails the job if a package needs one
it does not. `mkdocs build --strict` fails on a broken link or anchor, a page left out of the navigation,
a page without a description, or a script the server's Content-Security-Policy would block. It needs
nothing from other jobs, so it starts at once, and its artifact is `dist/web/docs/`, inside the web app's
folder.

```yaml
  docs:
    if: ${{ !startsWith(github.ref, 'refs/tags/') || startsWith(github.ref, 'refs/tags/la-gram-v') }}
    runs-on: ubuntu-latest
    container: python:3.14.10-slim-trixie
    # …
      - run: python -m venv /tmp/venv
      - run: /tmp/venv/bin/pip install --quiet --no-deps --requirement requirements-docs.txt
      - run: /tmp/venv/bin/python -m pip check
      - run: /tmp/venv/bin/mkdocs build --strict
```

`npm run docs:build` runs the same build locally ([Writing the documentation](DEVELOPING.md#commands)).

## Desktop apps

**`desktop`** packages the app for five targets, a job each, on GitHub's Linux runners: macOS on Apple
silicon and Intel, Windows x64, Linux x64 and arm64. On a `la-gram-v*` tag the jobs run for the Release;
by hand, *Run workflow* with *desktop* ticked, they keep their `release/` folder three days as the run's
artifacts, to try a build before a release.

Each job:

1. runs `npm run package -- --platform "$PLATFORM" --arch "$ARCH"`, up to three times, waiting 60 and then
   120 seconds between tries, since Electron's downloads from GitHub fail now and then;
2. on macOS, signs the app ad hoc again with `rcodesign` 0.29.0, whose download's SHA-256 is checked,
   so that macOS calls a downloaded copy an app from an unidentified developer, which *Open Anyway*
   opens, rather than "damaged";
3. zips the app, `la-gram-<version>-<platform>-<arch>.zip`, or a `.tar.gz` for Linux, which keeps the
   files' modes.

```yaml
    strategy:
      fail-fast: false
      matrix:
        include:
          - { platform: darwin, arch: arm64 }
          - { platform: darwin, arch: x64 }
          - { platform: win32, arch: x64 }
          - { platform: linux, arch: x64 }
          - { platform: linux, arch: arm64 }
```

The apps are not signed by a developer: the first open of a downloaded copy asks to be allowed
([Desktop app](https://app.linked.archi/la-gram/docs/getting-started/desktop/)).

## The Release

**`release`** (on `la-gram-v*`, after `test`, `embedded`, `rooms`, `rooms-packages`, `web`, `docs` and the five
`desktop` jobs) makes the GitHub Release *la-gram &lt;version&gt;*:

- the five desktop apps;
- the web app with its documentation as one file, `la-gram-web-<version>.tar.gz`, after checking that it
  has both pages and its version's page;
- `SHA256SUMS.txt`;
- the build record, an attestation of every file (`actions/attest-build-provenance`), signed with the
  run's short-lived OIDC token, beside them as `la-gram-<version>.attestation.*`. Anyone can check a file
  with `gh attestation verify <file> --repo linked-archi/la-gram`.

It runs in the environment `production`, whose deployment rule admits `la-gram-v*` tags only and whose
required reviewer approves it: publishing the Release is deploying it, since app.linked.archi installs the
newest release by itself. A pre-release tag (`la-gram-v0.5.0-rc.1`) makes a GitHub pre-release, which the
server never installs.

```yaml
    environment:
      name: production
      url: https://github.com/${{ github.repository }}/releases/tag/${{ github.ref_name }}
    permissions:
      contents: write # the Release
      id-token: write # the OIDC token the build record is signed with
      attestations: write # the build record
```

## The packages on npm

**`embedded-npm`** (on `la-gram-v*`, after the same jobs as `release`) stages la-gram's three packages for other
apps on npm, from the three files `embedded` packed. They are la-gram's own builds, its renderer, its workbench
and the client with which its window joins a room, so they carry its version: `@linked.archi/la-gram-session@0.6.0`
is la-gram 0.6.0's workbench. Each names the kernel version la-gram pins, exactly, as its peer, so a host installs
that kernel with them.

- **Staged, as la-gram-git is** ([npm](#npm)): by trusted publishing, `--access public`, with provenance; a
  pre-release (`la-gram-v0.6.0-rc.1`) under the dist-tag `next`, any other under `latest`. Each version is
  public once a maintainer approves it on npm, with two-factor authentication.
- **In the environment `production`**, as `release` is, and after the same jobs: both wait at once, and one
  review in GitHub admits both. Each package's trusted publisher names that environment.
- **No secret:** each package exists on npm before its first release here, staged once by hand
  ([Before the first release](#before-the-first-release)).
- **Never for the alpha:** a push to `main` builds and checks all three packages, and publishes none.

```yaml
  embedded-npm:
    needs: [version, test, web, rooms, docs, desktop, embedded, rooms-packages]
    if: needs.version.outputs.kind == 'release' || needs.version.outputs.kind == 'prerelease'
    # …
    environment:
      name: production
      # …
    permissions:
      contents: read
      id-token: write # the OIDC token npm takes, and signs the provenance with
    # …
      - run: |
          case "$VERSION" in *-*) DIST_TAG=next ;; *) DIST_TAG=latest ;; esac
          for NAME in la-gram-canvas la-gram-session rooms-client; do
            npm stage publish "./linked.archi-$NAME-$VERSION.tgz" --access public --tag "$DIST_TAG" --provenance
          done
```

## The alpha

Between releases, `package.json` says the next release's alpha, `0.5.0-alpha`, and each push to `main`
publishes it, to try what the next release will have. `alpha` because pre-release labels sort as text:
`0.5.0-alpha` comes before `0.5.0-beta.1`, `0.5.0-rc.1` and `0.5.0`, as it should, where a label such as
`snapshot` would come after `rc`.

**`web`**, on a push to `main`, builds it for its channel, `LA_GRAM_CHANNEL=alpha`:

- **Its browser storage is its own.** The alpha and the release are one site, app.linked.archi, whose
  pages share what the browser keeps; the alpha keeps its settings, its Git tokens, the files its models
  are bound to and its checkpoints under its own names, so that what it writes — in a form the release
  may not read yet — and what the release writes stay apart. A token given to the release is asked for
  again in the alpha.
- **Its version's page** names the commit it was built from, and the alpha's app and documentation,
  instead of a Release: `https://app.linked.archi/la-gram/v0.5.0-alpha`, which the edits made in the alpha
  name as their agent, says which build of the alpha it is now — the last pushed.

**`alpha`** (on a push to `main`, while `package.json` says a pre-release) then publishes the web app with
its documentation, as one file named after the version and the commit, as the GitHub pre-release
`la-gram-alpha`, which it deletes and makes again each time, with its sums and its build record. It runs in
the environment `alpha`, which admits `main` only. When `package.json` says a release (`0.5.0`), it does
not run: from the release's merge until the next alpha's, the alpha stays as it was.

## Installed by the server

app.linked.archi installs what the workflow publishes by itself, each channel within five minutes of its
publication:

| | Production | Alpha |
|---|---|---|
| Takes | the newest release `la-gram-v<x.y.z>`: never a draft, a pre-release or la-gram-git's | the pre-release `la-gram-alpha` |
| Its build record must name | its tag | `main` |
| Serves it at | `/la-gram/`, with the desktop apps in `downloads/` | `/la-gram-alpha/` |

Before anything is served, each file it downloads must have the SHA-256 that the release's
`SHA256SUMS.txt` gives, and a build record that `gh attestation verify` accepts: signed for
`.github/workflows/la-gram.yml` in this repository, on a GitHub-hosted runner, from the ref above. A file
uploaded by hand, or built in another workflow, on another branch or in a fork, has none, and is refused.

A release's desktop apps go into its `downloads/` under names without the version
(`la-gram-darwin-arm64.zip`…), with their `SHA256SUMS.txt`: the links in la-gram's menu and in its
documentation stay. Every version's page stays served, so that every version a model names as its agent
resolves. The new folder replaces the old in one rename, and the server checks the site serves it; if not,
it puts the old one back.

No CI job connects to the server, and no key to it is kept anywhere: a compromised workflow, action or
account can at most publish a release, and the server installs only a file whose build record says this
workflow built it, from a release tag or from `main`.

## npm

**`npm`** (on `la-gram-git-v*` only, after `test` and `package`) stages the packed file on npm, as
`@linked.archi/la-gram-git`, `--access public`, with provenance. A pre-release version (`0.2.0-rc.1`) goes
under the dist-tag `next`, any other under `latest`. It runs in the environment `la-gram-git`, whose
deployment rule admits `la-gram-git-v*` tags only and whose required reviewer approves it. The staged
version is public once a maintainer approves it on npm too, with two-factor authentication: what npm has
published cannot be taken back.

- **By trusted publishing:** npm takes the run's OIDC token for this repository, this workflow and the
  environment `la-gram-git`, and needs no secret. The trusted publisher may only stage
  (`npm stage publish`), not publish nor change dist-tags, so neither a changed workflow nor a GitHub
  account alone can publish a version. The dist-tag goes with the staged version. It needs npm 11.15.0 or
  later, which the job installs.
- **The first release**, before the package exists on npm to set trusted publishing up on, takes
  `NPM_TOKEN`, a secret of the environment `la-gram-git`, written to `.npmrc` as a reference that npm
  resolves, never as its value. It is deleted after ([Before the first release](#before-the-first-release)).
  la-gram-git's first release, 0.1.0, was published by hand on 2026-12-01 instead, without provenance and without
  the image; its tag `la-gram-git-v0.1.0`, on the commit it was built from, is a record, its run not approved.
  0.1.1, the same day, was the first through the workflow: staged by trusted publishing, approved on npm, and
  the first image.

```yaml
    environment:
      name: la-gram-git
      # …
    permissions:
      contents: read
      id-token: write # the OIDC token npm takes, and signs the provenance with
    # …
      - run: npm install --global npm@11 # staging needs npm 11.15.0 or later
      - env:
          NPM_TOKEN: ${{ secrets.NPM_TOKEN }}
        run: |
          case "$VERSION" in *-*) DIST_TAG=next ;; *) DIST_TAG=latest ;; esac
          if [ -n "$NPM_TOKEN" ]; then echo '//registry.npmjs.org/:_authToken=${NPM_TOKEN}' > "$HOME/.npmrc"; fi
          npm stage publish "./linked.archi-la-gram-git-$VERSION.tgz" --access public --tag "$DIST_TAG" --provenance
```

## Container image

**`image`** (on `la-gram-git-v*`, after `npm`, so that the one approval in GitHub stages the package and
releases the image; a staged version rejected on npm leaves its image tags to delete by hand, in the
organization's *Packages*) builds the image from
the same packed file, a job per platform, each natively on its own runner: GitHub's amd64 runner, and its
arm64 runner, free for public repositories, so nothing is emulated. Each runs `--version` and checks the
smoke model, then pushes `ghcr.io/linked-archi/la-gram-git:<version>-<arch>` with the run's token.

**`image-tags`**, after both, makes each published tag name both platforms with
`docker buildx imagetools create`: the version, and for a release also its major version and `latest`
([Container image](https://app.linked.archi/la-gram/docs/reference/container-image/#tags)).

```yaml
    strategy:
      matrix:
        include:
          - { arch: amd64, runner: ubuntu-24.04 }
          - { arch: arm64, runner: ubuntu-24.04-arm }
    permissions:
      contents: read
      packages: write # the image
    # …
      - run: |
          docker build --build-arg VERSION="$VERSION" --tag "$IMAGE:$VERSION-$ARCH" packages/la-gram-git
          test "$(docker run --rm "$IMAGE:$VERSION-$ARCH" la-gram-git --version)" = "$VERSION"
          docker run --rm --interactive "$IMAGE:$VERSION-$ARCH" sh -c 'cat > shop.ttl && la-gram-git check shop.ttl' < packages/la-gram-git/smoke/shop.ttl
          docker push "$IMAGE:$VERSION-$ARCH"
```

## The room server

The room server, `@linked.archi/rooms-server`, has a version and a tag of its own, `rooms-server-v*`. Three jobs
release it as la-gram-git is released, from the one packed file that `rooms-packages` has used in a room:

- **`rooms-server-npm`** (after `test` and `rooms-packages`) stages the file on npm, as [`npm`](#npm) does with
  la-gram-git's: by trusted publishing, `--access public`, with provenance, a pre-release version (`0.2.0-rc.1`)
  under the dist-tag `next` and any other under `latest`. It runs in the environment `rooms-server`, whose
  deployment rule admits `rooms-server-v*` tags only and whose required reviewer approves it. It holds no secret:
  the package exists on npm before its first release here, staged once by hand
  ([Before the first release](#before-the-first-release)).
- **`rooms-server-image`** (after `rooms-server-npm`, so that the one approval in GitHub stages the package and
  releases the image) builds the image from the same file, a job per platform, each on its own runner. It starts
  a container, and pushes `ghcr.io/linked-archi/rooms-server:<version>-<arch>` once the container is healthy.
  Two people have worked in a room on the image before, on amd64, in `rooms-packages`. That check needs `npm ci`,
  and a job that may write packages should not run the install scripts of la-gram's dependencies.
- **`rooms-server-image-tags`**, after both, makes each published tag name both platforms: the version, and for a
  release also its major version and `latest`.

As with la-gram-git, a staged version rejected on npm leaves its image tags to delete by hand, in the
organization's *Packages*.

```yaml
      - run: |
          docker build --build-arg VERSION="$VERSION" --tag "$IMAGE:$VERSION-$ARCH" packages/rooms-server
          test "$(docker run --rm "$IMAGE:$VERSION-$ARCH" rooms-server --version)" = "$VERSION"
          docker run --detach --name rooms --health-interval 1s "$IMAGE:$VERSION-$ARCH"
          # …
          docker logs rooms
          test "$HEALTH" = healthy
          docker push "$IMAGE:$VERSION-$ARCH"
```

## Before the first release

Once, on GitHub, in the repository's *Settings*, by a maintainer:

1. **Actions › General:** *Workflow permissions*, *Read repository contents and packages permissions*;
   *Allow GitHub Actions to create and approve pull requests* cleared.
2. **Environments:** `production`, with a required reviewer and the deployment tag pattern `la-gram-v*`
   only; `alpha`, the deployment branch `main` only; `la-gram-git`, with a required reviewer and the tag
   pattern `la-gram-git-v*` only; `rooms-server`, with a required reviewer and the tag pattern
   `rooms-server-v*` only. With one maintainer, clear *Prevent self-review*. Make each of them before the first
   tag that needs it: GitHub makes an environment that a job names and that is missing, without a reviewer
   ([Managing environments](https://docs.github.com/en/actions/how-tos/deploy/configure-and-manage-deployments/manage-environments)).
3. **Rules › Rulesets:** `main`, pull requests with the status checks `test`, `web`, `docs` and `rooms`, and
   no force-push or deletion; `release tags`, the tags `la-gram-v*`, `la-gram-git-v*` and `rooms-server-v*`, which
   only maintainers may create, move or delete. Not `la-gram-alpha`, which the `alpha` job deletes and makes.
4. **Advanced Security:** secret scanning and push protection.

For la-gram on app.linked.archi: set the server up to install each release itself
([Installed by the server](#installed-by-the-server)), and serve its folders with the rules of
[Hosting the web app](HOSTING.md#hosting-the-web-app).

For the first CLI release, create a short-lived npm granular token. Grant it publishing access
to `@linked.archi` in *Packages and scopes* and enable *Bypass 2FA* for the automated upload.
Store it as `NPM_TOKEN` in the `la-gram-git` GitHub environment. After that release, delete the
secret and revoke the token. [npm access tokens](https://docs.npmjs.com/creating-and-viewing-access-tokens/)
(Done otherwise: 0.1.0 was published by hand, so the package exists and trusted publishing is what is left.)

Before the next release, open the published package's *Settings › Trusted publishing* on npm.
Select GitHub Actions and enter the GitHub organization `linked-archi`, repository `la-gram`,
workflow `la-gram.yml` and environment `la-gram-git`. Under *Allowed actions*, leave
*Allow npm publish* and *Allow npm dist-tag* unchecked: `npm stage publish`, always allowed, is all
the workflow runs. A configuration no release has used expires 48 hours after it is made: add it just
before the release, or delete it and add it again.
[npm trusted publishing](https://docs.npmjs.com/trusted-publishers/),
[staged publishing](https://docs.npmjs.com/staged-publishing)
(Done for 0.1.1, on 2026-12-01.)

After the first image, make it public: a package the workflow creates in the organization is private.
The organization has to allow public packages first, in its *Settings › Packages*, under *Package
Creation*; until it does, the package's *Package settings › Change visibility* says *Setting is disabled by
organization administrators*. Then *Change visibility › Public*. A public package cannot be made private
again. Check with an anonymous pull, an empty Docker configuration standing in for your login:
`DOCKER_CONFIG="$(mktemp -d)" docker pull ghcr.io/linked-archi/la-gram-git:0`.
(Done for 0.1.1's image, on 2026-12-02.)

For la-gram-canvas and la-gram-session, before their first release with la-gram, 0.6.0: trusted publishing is set up
on a package npm has, so create each first, by staging the alpha's file by hand. From the last run on `main`,
download the artifact `embedded` (*Actions*, the run, *Artifacts*; or `gh run download <run-id> --name
embedded`). Stage both from an npm session signed in as a maintainer of `@linked.archi`: staging a package
npm does not have yet creates it, with a public placeholder version, `0.0.0-stage`. Then approve the staged
alpha on npm, under `next`. Do not reject it: rejecting a package's only version removes the package from npm.

```bash
npm stage publish ./linked.archi-la-gram-canvas-0.6.0-alpha.tgz --access public --tag next
npm stage publish ./linked.archi-la-gram-session-0.6.0-alpha.tgz --access public --tag next
```

Then, just before the release, set up each package's trusted publisher as la-gram-git's above, with the
environment `production` in place of `la-gram-git`.

For the room client and the room server, before their first release, with la-gram 0.7.0, the same: create each
package by staging a file by hand and approving it. The file's version has to be one that no release will use,
because npm takes a version number only once, and a staged version that waits holds its number as a published one
does. The client's file from the last run on `main` is an alpha's, so it will do. The server's version on `main`
is the release's own, so pack the server with an alpha's version:

```bash
gh run download <run-id> --name embedded
npm stage publish ./linked.archi-rooms-client-0.7.0-alpha.tgz --access public --tag next
(cd packages/rooms-server && npm version 0.1.0-alpha.1 --no-git-tag-version)
npm run build:rooms-server && (cd packages/rooms-server && npm pack)
npm stage publish packages/rooms-server/linked.archi-rooms-server-0.1.0-alpha.1.tgz --access public --tag next
git restore packages/rooms-server/package.json
```

**Approve both on npm, under `next`, and reject neither.** Two things go wrong otherwise:

- **The server's own `0.1.0` staged by hand.** While it waits, the workflow cannot stage the release. npm answers
  `409 Conflict` and `Cannot stage previously published version "0.1.0".`
- **A package's only version rejected.** npm removes the package, and its trusted publisher with it. The
  workflow's job then fails with `ENEEDAUTH`, and its message says nothing of the package:
  `This command requires you to be logged in to https://registry.npmjs.org/`. Stage a file by hand again, approve
  it, set up the trusted publisher again, and re-run the failed jobs.

(Both happened on 2026-12-31. The packages were made again that day with `rooms-server` `0.1.0-alpha.1` and
`rooms-client` `0.7.0-alpha.2`, and the workflow then staged `0.1.0`.)

Then, just before the releases, set up both trusted publishers as la-gram-git's above: the client's with the
environment `production`, the server's with the environment `rooms-server`. After the server's first image, check
that it is public with `DOCKER_CONFIG="$(mktemp -d)" docker pull ghcr.io/linked-archi/rooms-server:0`, and make it
public as la-gram-git's if it is not. (0.1.0's image was public at once, on 2026-12-31.)

## Each release

A release is a version set by a pull request, then an annotated tag on the merged commit, pushed by a
maintainer, then an approval. Between releases `package.json` says the next one's alpha
([The alpha](#the-alpha)): the release's pull request sets the release's version, `0.5.0`, and once it is
tagged, a pull request sets the next alpha's, `npm version 0.6.0-alpha --no-git-tag-version`. For la-gram
0.5.0:

1. On a branch from an up-to-date `main`, set the version with `npm version 0.5.0 --no-git-tag-version`
   (it writes `package.json` and `package-lock.json`, and without the option would also commit and tag,
   with its own tag name), run `npm run typecheck && npm test`, commit, push, and open the pull request.
   To try a desktop app first, run the workflow on the branch with *desktop* ticked and download the
   run's artifact. Merge when its checks pass.
2. On `main`, pulled, tag and push with `scripts/release.sh la-gram 0.5.0 --push`
   ([The script for the tag](#the-script-for-the-tag)). By hand it is: check the version with
   `node -p 'require("./package.json").version'`, then `git tag -a la-gram-v0.5.0 -m "la-gram 0.5.0"` and
   `git push origin la-gram-v0.5.0`.
3. In *Actions*, the run waits at `release` and `embedded-npm` for the environment `production`'s reviewer:
   *Review deployments*, then approve; one review admits both. When it is done, *Releases* lists *la-gram
   0.5.0*; within five minutes, https://app.linked.archi/la-gram/, reloaded, says *Version 0.5.0* in *About
   la-gram*.
4. Approve the three staged packages on npm, with two-factor authentication: each package's *Staged Packages*
   tab on npmjs.com, *Approve*; or `npm stage list` for each one's id, then `npm stage approve <stage-id>`.
   Until then `npm install @linked.archi/la-gram-session@0.5.0` finds nothing.

For la-gram-git, the same with its own version: `npm version 0.2.0 --no-git-tag-version` in
`packages/la-gram-git/`, the tag `la-gram-git-v0.2.0`, and the approval of `npm` in the environment
`la-gram-git`, which stages the package and releases the image. Then approve the staged version on npm,
with two-factor authentication: the package's *Staged Packages* tab on npmjs.com, *Approve*; or
`npm stage list @linked.archi/la-gram-git` for its id, then `npm stage approve <stage-id>`. Until then
`npm install @linked.archi/la-gram-git@0.2.0` finds nothing.

For the room server, the same with its own version: `npm version 0.2.0 --no-git-tag-version` in
`packages/rooms-server/`, a line for the version in the table
[Which la-gram works with it](packages/rooms-server/README.md#which-la-gram-works-with-it), which a test asks for,
the tag `rooms-server-v0.2.0`, and the approval of `rooms-server-npm` in the environment `rooms-server`, which
stages the package and releases the image. Then approve the staged version on npm.

**Release the room server before a la-gram that needs it.** A server and a la-gram work together when they speak
the same protocol. app.linked.archi brings a new la-gram to everybody within five minutes, while a team updates its
own server when it can. So a server that speaks a new protocol is released with the la-gram before the one that
uses it. The first time is different: `rooms-server-v0.1.0` and `la-gram-v0.7.0` are tags on the same commit, and
the server is released first.

```console
$ node -p 'require("./package.json").version'
0.5.0-alpha
$ node -p 'require("./packages/la-gram-git/package.json").version'
0.1.0
$ node -p 'require("./packages/rooms-server/package.json").version'
0.1.0
```

To copy, **la-gram 0.5.0**, the version in `package.json`:

```bash
git switch main && git pull && git switch -c release-0.5.0
npm version 0.5.0 --no-git-tag-version
npm run typecheck && npm test
git commit -am "la-gram 0.5.0"
git push -u origin release-0.5.0
gh pr create --base main --title "la-gram 0.5.0" --body "la-gram 0.5.0"

# Merge the pull request when its checks pass, then:
git switch main && git pull
scripts/release.sh la-gram 0.5.0 --push
# By hand, in its place: git tag -a la-gram-v0.5.0 -m "la-gram 0.5.0" && git push origin la-gram-v0.5.0
# Then approve release and embedded-npm in Actions (Review deployments, one review); app.linked.archi
# installs la-gram within five minutes. Then approve the three staged packages on npm, with 2FA:
npm stage list @linked.archi/la-gram-canvas     # its stage id
npm stage list @linked.archi/la-gram-session
npm stage list @linked.archi/rooms-client
npm stage approve <stage-id>                    # each; or npmjs.com › the package › Staged Packages › Approve

# Then the next release's alpha, by a pull request:
git switch main && git pull && git switch -c next-alpha-0.6.0
npm version 0.6.0-alpha --no-git-tag-version
git commit -am "la-gram 0.6.0-alpha"
git push -u origin next-alpha-0.6.0
gh pr create --base main --title "la-gram 0.6.0-alpha" --body "la-gram 0.6.0-alpha"
```

**la-gram-git 0.2.0**, whose version is its own, in `packages/la-gram-git/package.json`:

```bash
git switch main && git pull && git switch -c release-la-gram-git-0.2.0
(cd packages/la-gram-git && npm version 0.2.0 --no-git-tag-version)
npm run typecheck && npm test
git commit -am "la-gram-git 0.2.0"
git push -u origin release-la-gram-git-0.2.0
gh pr create --base main --title "la-gram-git 0.2.0" --body "la-gram-git 0.2.0"

# Merge the pull request when its checks pass, then:
git switch main && git pull
scripts/release.sh la-gram-git 0.2.0 --push
# By hand, in its place: git tag -a la-gram-git-v0.2.0 -m "la-gram-git 0.2.0" && git push origin la-gram-git-v0.2.0
# Then approve the npm job in Actions (Review deployments): it stages the package and releases the image.
# Then approve the staged version on npm, with 2FA:
npm stage list @linked.archi/la-gram-git      # its stage id
npm stage approve <stage-id>                  # or npmjs.com › the package › Staged Packages › Approve
```

**rooms-server 0.2.0**, whose version is its own, in `packages/rooms-server/package.json`:

```bash
git switch main && git pull && git switch -c release-rooms-server-0.2.0
(cd packages/rooms-server && npm version 0.2.0 --no-git-tag-version)
# Add the version to the table "Which la-gram works with it" in packages/rooms-server/README.md, then:
npm run typecheck && npm test
git commit -am "rooms-server 0.2.0"
git push -u origin release-rooms-server-0.2.0
gh pr create --base main --title "rooms-server 0.2.0" --body "rooms-server 0.2.0"

# Merge the pull request when its checks pass, then:
git switch main && git pull
scripts/release.sh rooms-server 0.2.0 --push
# By hand, in its place: git tag -a rooms-server-v0.2.0 -m "rooms-server 0.2.0" && git push origin rooms-server-v0.2.0
# Then approve the rooms-server-npm job in Actions (Review deployments): it stages the package and releases the
# image. Then approve the staged version on npm, with 2FA:
npm stage list @linked.archi/rooms-server     # its stage id
npm stage approve <stage-id>                  # or npmjs.com › the package › Staged Packages › Approve
```

When something goes wrong:

- **A job fails on something passing**, a download or the network: *Re-run failed jobs*. Do not tag again.
- **The tag's version is not the package's:** `version` stops the run before anything is built. Delete
  the tag on GitHub and locally (`git push origin :refs/tags/la-gram-v0.5.0`, `git tag -d
  la-gram-v0.5.0`); set the version, merge, and tag again.
- **Something is wrong in what was released:** do not move the tag. Fix it by a pull request, and
  release the next version. To serve the release before it meanwhile, roll back on the server.

### The script for the tag

`scripts/release.sh <product> <version>` tags the commit that `main` is on, for `la-gram`, `la-gram-git` or
`rooms-server`. With `--push` it then waits until the checks of that commit have passed on `main`, and pushes the
tag. With `--dry-run` it says what it would do, and changes nothing. It changes no file and makes no commit: the
version comes by the release's pull request. Before it tags, it checks that:

- the checkout is on `main`, has no changes, and is at the commit that GitHub's `main` has;
- the product's `package.json` says the version, which means that the release's pull request is merged; for
  la-gram, `package-lock.json` has to say it too;
- the tag is not on GitHub yet, and the version is newer than the product's last release;
- the version is not la-gram's alpha, which `main` publishes without a tag ([The alpha](#the-alpha));
- the product's environment on GitHub has a required reviewer, because without one the tag's run publishes
  without a review ([Before the first release](#before-the-first-release)).

It stops at the first of these that does not hold, and a dry run lists them all. Run for a version that is
released already, it says:

```console
$ scripts/release.sh la-gram 0.7.1 --dry-run
▸ The repository
  ✗ la-gram-v0.7.1 is on origin already: la-gram 0.7.1 is released
  the last release of la-gram is 0.7.0
▸ The version
  ✗ package.json says 0.8.0-alpha, not 0.7.1: the release's pull request sets the version, and is merged first (RELEASING.md, Each release)
▸ The review on GitHub
  the environment production has a required reviewer: the tag's run waits for the review
▸ Tagging
  would tag 48da787 Merge pull request #131 from linked-archi/next-alpha-0.8.0 as la-gram-v0.7.1
▸ Pushing
  not without --push

Dry run, nothing changed. The 2 problem(s) above would stop the release.
```

Without `--push` it makes the tag in the checkout only, and says how to push it or take it away. It asks GitHub's
API about the environment and the checks, which answers 60 requests an hour without a token; `GH_TOKEN`, if set,
raises that. It needs `bash`, `git`, `node` and `curl`.
