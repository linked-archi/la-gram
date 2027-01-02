#!/usr/bin/env bash
# Tags a release of la-gram, of la-gram-git or of the room server, once the pull request that sets its version is
# merged: checks the repository, the version and the review that GitHub asks for, then tags the commit main is on.
# The tag, pushed, starts .github/workflows/la-gram.yml, which publishes the release. RELEASING.md says who
# approves it then, and has the same release a command at a time.
#
# Usage: scripts/release.sh <product> <version> [--dry-run] [--push]
#
#   <product> is la-gram, la-gram-git or rooms-server.
#
#   scripts/release.sh la-gram 0.8.0 --dry-run   what it would do; changes nothing
#   scripts/release.sh la-gram 0.8.0             tags main's commit la-gram-v0.8.0 here, and says how to push the tag
#   scripts/release.sh la-gram 0.8.0 --push      ... then waits for that commit's checks to pass, and pushes the tag
#   --help                                       this
#
# A version with a label, such as 0.8.0-rc.1, is a pre-release: npm lists it under next, not latest.
#
# It stops at the first problem it finds; a dry run lists every problem instead. It changes no file and makes no
# commit: the version comes by a pull request, and the tag goes on the commit that main has on GitHub. Should the
# checks fail on that commit, it pushes no tag. Run with --push after a run without it, it pushes the tag that run
# made. It asks GitHub's API, which answers 60 requests an hour without a token; GH_TOKEN, if set, raises that.
set -euo pipefail
# This file, by its absolute path, taken before the directory changes: it may be started from any folder, by a
# relative path. Not by $(cd ... && pwd): with CDPATH in the environment, a cd to a relative folder looks for it in
# CDPATH's folders first, and prints the one it enters.
case $0 in /*) SELF=$0 ;; *) SELF=$PWD/$0 ;; esac
cd "$(dirname "$SELF")/.."

BRANCH=main
CI_WORKFLOW=la-gram.yml
CI_POLL=30       # seconds between two looks at the run
CI_TIMEOUT=1800  # seconds to wait for it

# The comments above, without their marks.
usage() { awk 'NR > 1 { if (!/^#/) exit; sub(/^# ?/, ""); print }' "$SELF"; }
die() { echo "release: $*" >&2; exit 1; }
step() { echo "▸ $*"; }
note() { echo "  $*"; }

DRY_RUN=false PUSH=false PRODUCT='' VERSION=''
for arg in "$@"; do
  case "$arg" in
    --dry-run) DRY_RUN=true ;;
    --push) PUSH=true ;;
    -h | --help) usage; exit 0 ;;
    -*) die "no option $arg (--help lists them)" ;;
    *)
      if [ -z "$PRODUCT" ]; then PRODUCT=$arg
      elif [ -z "$VERSION" ]; then VERSION=${arg#v}
      else die "one product and one version, not $PRODUCT, $VERSION and $arg"
      fi
      ;;
  esac
done
[ -n "$VERSION" ] || { usage >&2; exit 2; }
# Each product has its version in a package.json of its own, and its release waits for the reviewer of an
# environment on GitHub (RELEASING.md, the table at the top and Before the first release).
case $PRODUCT in
  la-gram) MANIFEST=package.json ENVIRONMENT=production ;;
  la-gram-git) MANIFEST=packages/la-gram-git/package.json ENVIRONMENT=la-gram-git ;;
  rooms-server) MANIFEST=packages/rooms-server/package.json ENVIRONMENT=rooms-server ;;
  *) die "a product is la-gram, la-gram-git or rooms-server, not $PRODUCT" ;;
esac
# What the workflow takes for a tag: a release, or with a label a pre-release.
semver='^(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)(-[0-9A-Za-z.-]+)?$'
[[ $VERSION =~ $semver ]] || die "a version is <major>.<minor>.<patch>, such as 0.8.0 or 0.8.0-rc.1, not $VERSION"
TAG=$PRODUCT-v$VERSION

# A reason not to release. It stops a release; a dry run lists every one and goes on.
problems=0
problem() {
  $DRY_RUN || die "$*"
  echo "  ✗ $*" >&2
  problems=$((problems + 1))
}

newer() {  # newer <a> <b>: the <major>.<minor>.<patch> of version a comes after that of version b
  local a b i
  IFS=. read -r -a a <<< "${1%%-*}"
  IFS=. read -r -a b <<< "${2%%-*}"
  for i in 0 1 2; do
    if [ "${a[i]}" -gt "${b[i]}" ]; then return 0; fi
    if [ "${a[i]}" -lt "${b[i]}" ]; then return 1; fi
  done
  return 1
}

# ── GitHub's API ──

github() {  # github <path>: GitHub's answer about that part of the repository, as JSON
  local token=${GH_TOKEN:-${GITHUB_TOKEN:-}} auth
  auth=()
  [ -z "$token" ] || auth=(-H "Authorization: Bearer $token")
  curl -fsS ${auth[@]+"${auth[@]}"} -H 'Accept: application/vnd.github+json' "https://api.github.com/repos/$REPO/$1"
}

ci_run() {  # ci_run <commit>: GitHub's account of the workflow's run for the push of the commit to main, as JSON
  github "actions/workflows/$CI_WORKFLOW/runs?head_sha=$1&branch=$BRANCH&event=push&per_page=1"
}

json_field() {  # json_field <name>: the first value of that name in the JSON read, a string or null
  { grep -oE "\"$1\": *(\"[^\"]*\"|null)" || true; } | sed -n '1{s/^[^:]*: *//;s/"//g;p;}'
}

wait_for_ci() {  # wait_for_ci <commit>: returns once the checks have passed on the commit; stops the release otherwise
  local sha=$1 waited=0 misses=0 seen='' run status conclusion url
  while :; do
    if run=$(ci_run "$sha" 2> /dev/null); then
      misses=0
      status=$(json_field status <<< "$run")
      conclusion=$(json_field conclusion <<< "$run")
      url=$(json_field html_url <<< "$run")
      if [ "$status" = completed ]; then
        [ "$conclusion" = success ] ||
          die "the checks on $sha: $conclusion, $url. $TAG is not pushed. Once main is fixed: git tag -d $TAG, and release again"
        note "passed: $url"
        return 0
      fi
      [ "${status:-not started}" = "$seen" ] || note "${status:-not started}${url:+: $url}"
      seen=${status:-not started}
    else
      misses=$((misses + 1))
      [ "$misses" -lt 5 ] ||
        die "GitHub's API does not answer, or its rate limit is spent (GH_TOKEN raises it). Once the checks pass: git push origin $TAG"
    fi
    [ "$waited" -lt "$CI_TIMEOUT" ] ||
      die "the checks have not finished in $((CI_TIMEOUT / 60)) minutes. Once they pass: git push origin $TAG"
    sleep "$CI_POLL"
    waited=$((waited + CI_POLL))
  done
}

# ── 1. The repository and the tag ──

step "The repository"
# Its own repository: were la-gram's .git missing, git would find a repository around it, and tag that.
[ "$(git rev-parse --show-toplevel 2> /dev/null)" = "$(pwd -P)" ] || die "$(pwd -P) is not a git repository's root"
COMMIT=$(git rev-parse HEAD)
# The address as it is written, not as a rewrite rule (url.<base>.insteadOf) would have git reach it.
ORIGIN=$(git config --get remote.origin.url) || die "the repository has no remote origin"
REPO=$(sed -E 's#.*github\.com[:/]##; s#/+$##; s#\.git$##' <<< "$ORIGIN")
repo_name='^[A-Za-z0-9._-]+/[A-Za-z0-9._-]+$'
[[ $REPO =~ $repo_name ]] || REPO=

branch=$(git rev-parse --abbrev-ref HEAD)
[ "$branch" = "$BRANCH" ] || problem "HEAD is $branch, not $BRANCH"
if [ -n "$(git status --porcelain)" ]; then
  git status --short >&2
  problem "the working tree has changes, which the release would not have"
fi
# The tag goes on what GitHub's main has: the commit its checks ran on, and the one the pull request was merged as.
# main alone is fetched, and no tag: la-gram-alpha is a tag that moves with every alpha, and a fetch of the tags
# stops at a tag that has moved.
if git fetch --quiet --no-tags origin "$BRANCH"; then
  behind=$(git rev-list --count "HEAD..origin/$BRANCH")
  [ "$behind" -eq 0 ] || problem "HEAD is $behind commit(s) behind origin/$BRANCH: pull first"
  ahead=$(git rev-list --count "origin/$BRANCH..HEAD")
  [ "$ahead" -eq 0 ] || problem "HEAD has $ahead commit(s) that origin/$BRANCH has not: a release is what a pull request has merged"
else
  problem "could not fetch $BRANCH from origin"
fi

# The product's tags as the origin has them, the newest version first: what is released is what is there.
RESUME=false
if released=$(git ls-remote --refs --tags --sort=-v:refname origin "refs/tags/$PRODUCT-v*" 2> /dev/null | sed 's#^.*refs/tags/##'); then
  if grep -qxF "$TAG" <<< "$released"; then
    problem "$TAG is on origin already: $PRODUCT $VERSION is released"
  elif git rev-parse -q --verify "refs/tags/$TAG" > /dev/null; then
    if [ "$(git rev-parse "$TAG^{commit}")" = "$COMMIT" ]; then
      RESUME=true
      note "$TAG is on HEAD already, made by an earlier run: it is pushed as it is"
    else
      problem "$TAG is on $(git rev-parse --short "$TAG^{commit}") already, not on HEAD (git tag -d $TAG, if it is a leftover)"
    fi
  fi

  # The last release of this product, not its last pre-release: 0.8.0 comes after 0.8.0-rc.1, and so does 0.8.0-rc.2.
  LAST=$(awk -v tag="$TAG" -v prefix="$PRODUCT-v" '
    !found && index($0, prefix) == 1 && $0 != tag {
      version = substr($0, length(prefix) + 1)
      if (version ~ /^[0-9]+\.[0-9]+\.[0-9]+$/) { print version; found = 1 }
    }' <<< "$released")
  if [ -z "$LAST" ]; then
    note "the first release of $PRODUCT"
  elif newer "$VERSION" "$LAST"; then
    note "the last release of $PRODUCT is $LAST"
  else
    problem "$VERSION is not newer than the last release of $PRODUCT, $LAST"
  fi
else
  problem "could not ask origin for the tags of $PRODUCT"
fi

# ── 2. The version: a pull request has set it, and this script changes no file ──

step "The version"
is=$(node -p 'require(require("node:path").resolve(process.argv[1])).version' "$MANIFEST")
if [ "$is" != "$VERSION" ]; then
  problem "$MANIFEST says $is, not $VERSION: the release's pull request sets the version, and is merged first (RELEASING.md, Each release)"
elif [ "$PRODUCT" = la-gram ]; then
  # package-lock.json has la-gram's version twice: both, where they differ.
  locked=$(node -p 'const lock = require("./package-lock.json");
    [...new Set([lock.version, lock.packages[""].version])].join(" and ")')
  if [ "$locked" = "$VERSION" ]; then
    note "$VERSION, in package.json and package-lock.json"
  else
    problem "package.json says $VERSION, and package-lock.json $locked: npm version sets both, by a pull request"
  fi
else
  note "$VERSION, in $MANIFEST"
fi
# Between releases la-gram's version is the next release's alpha, which every push to main publishes. A tag of it
# would publish it once more, as a pre-release, and stage its packages on npm.
case $PRODUCT:$VERSION in
  la-gram:*-alpha) problem "$VERSION is the version between releases, which main publishes as the alpha: it gets no tag (RELEASING.md, The alpha)" ;;
esac

# ── 3. The review: the tag's run publishes once the reviewer of the product's environment approves it ──

step "The review on GitHub"
if [ -z "$REPO" ]; then
  if $PUSH; then
    problem "--push asks GitHub about the review and the checks, and origin ($ORIGIN) is not on GitHub"
  else
    note "not asked: origin ($ORIGIN) is not on GitHub"
  fi
elif ! command -v curl > /dev/null; then
  problem "curl is needed, to ask GitHub's API about the review and the checks"
elif environment=$(github "environments/$ENVIRONMENT" 2> /dev/null); then
  # GitHub makes an environment that a job names and the repository has not, with no reviewer, and the job runs.
  if grep -qE '"type": *"required_reviewers"' <<< "$environment"; then
    note "the environment $ENVIRONMENT has a required reviewer: the tag's run waits for the review"
  else
    problem "the environment $ENVIRONMENT has no required reviewer on GitHub: the tag's run would publish without a review (RELEASING.md, Before the first release)"
  fi
else
  problem "GitHub does not answer about the environment $ENVIRONMENT, or the repository has none of that name: the tag's run would publish without a review (RELEASING.md, Before the first release)"
fi

# ── 4. The tag ──

step "Tagging"
if $RESUME; then
  note "$TAG is on $(git log -1 --format='%h %s')"
elif $DRY_RUN; then
  note "would tag $(git log -1 --format='%h %s') as $TAG"
else
  git tag -a "$TAG" -m "$PRODUCT $VERSION"
  note "$TAG is on $(git log -1 --format='%h %s')"
fi

# ── 5. Pushing ──

step "Pushing"
if $DRY_RUN; then
  if $PUSH; then note "would wait for the checks on $(git rev-parse --short HEAD) to pass, and push $TAG"; else note "not without --push"; fi
  echo
  if [ "$problems" -gt 0 ]; then
    echo "Dry run, nothing changed. The $problems problem(s) above would stop the release."
    exit 1
  fi
  echo "Dry run, nothing changed. The release would go through."
  exit 0
fi
if ! $PUSH; then
  note "nothing is pushed. To publish $TAG: scripts/release.sh $PRODUCT $VERSION --push"
  note "or by hand, once the checks on $BRANCH have passed${REPO:+ (https://github.com/$REPO/actions/workflows/$CI_WORKFLOW)}: git push origin $TAG"
  $RESUME || note "to undo it instead: git tag -d $TAG"
  exit 0
fi
step "Waiting for the checks on $(git rev-parse --short HEAD)"
wait_for_ci "$COMMIT"
git push origin "$TAG"
echo
case $PRODUCT in
  la-gram)
    echo "$TAG is pushed. Its run publishes la-gram $VERSION once the reviewer of the environment $ENVIRONMENT approves it:"
    note "https://github.com/$REPO/actions/workflows/$CI_WORKFLOW"
    note "then npm's approval of the three staged packages, and the next alpha's pull request: RELEASING.md, Each release"
    ;;
  *)
    echo "$TAG is pushed. Its run stages @linked.archi/$PRODUCT@$VERSION on npm and publishes its image once the reviewer of the environment $ENVIRONMENT approves it:"
    note "https://github.com/$REPO/actions/workflows/$CI_WORKFLOW"
    note "then npm's approval of the staged version: RELEASING.md, Each release"
    ;;
esac
