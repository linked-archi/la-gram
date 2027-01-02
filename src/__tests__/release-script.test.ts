/**
 * `scripts/release.sh`, run in a disposable repository with an origin beside it: what stops a release, which commit
 * it tags for each of the three products, and that the tag reaches the origin only once the checks have passed on
 * that commit. A `curl` beside the repository answers as GitHub's API would, and a `sleep` beside it notes the wait
 * and returns. Nothing here reaches a network.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { spawnSync } from 'node:child_process';
import { chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const SCRIPT = join(dirname(fileURLToPath(import.meta.url)), '../../scripts/release.sh');
/** The origin as the repository names it; git reaches the bare repository beside it (`url.<base>.insteadOf`). */
const GITHUB = 'https://github.com/linked-archi/la-gram.git';
/** The same origin, as a checkout over SSH names it. */
const GITHUB_SSH = 'git@github.com:linked-archi/la-gram.git';
const API = 'https://api.github.com/repos/linked-archi/la-gram';

type Product = 'la-gram' | 'la-gram-git' | 'rooms-server';
/** Where each product has its version. */
const MANIFEST: Record<Product, string> = {
  'la-gram': 'package.json',
  'la-gram-git': 'packages/la-gram-git/package.json',
  'rooms-server': 'packages/rooms-server/package.json',
};
/** The versions the disposable repository starts with: la-gram between two releases, the two others released. */
const START: Record<Product, string> = { 'la-gram': '0.8.0-alpha', 'la-gram-git': '0.2.0', 'rooms-server': '0.2.0' };

/**
 * The environment of every command: no git or npm setting of whoever runs the tests (a signing key, a hook, the
 * directory of a script that started them), no token, no question asked at a terminal, and no SSH: a command that
 * missed the origin beside the repository could sign in nowhere.
 */
const ENV: Record<string, string> = {
  ...Object.fromEntries(
    Object.entries(process.env).filter(
      (entry): entry is [string, string] => entry[1] !== undefined && !/^(GIT_|npm_|GH_TOKEN$|GITHUB_TOKEN$)/.test(entry[0]),
    ),
  ),
  GIT_CONFIG_GLOBAL: '/dev/null',
  GIT_CONFIG_NOSYSTEM: '1',
  GIT_TERMINAL_PROMPT: '0',
  GIT_SSH_COMMAND: 'false',
  GIT_AUTHOR_NAME: 'Release Test',
  GIT_AUTHOR_EMAIL: 'release@example.invalid',
  GIT_COMMITTER_NAME: 'Release Test',
  GIT_COMMITTER_EMAIL: 'release@example.invalid',
};

interface Repository {
  root: string;
  /** The checkout the script runs in. */
  work: string;
  /** The bare repository its origin is. */
  origin: string;
  bin: string;
  /** What the last run asked `curl`, a line a call. */
  asked: string;
  /** The seconds the last run waited between two looks at the checks, a line a wait. */
  slept: string;
}

const roots: string[] = [];
afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

function git(cwd: string, ...args: string[]): string {
  const result = spawnSync('git', args, { cwd, encoding: 'utf8', env: ENV });
  if (result.status !== 0) throw new Error(`git ${args.join(' ')}: ${result.stderr}`);
  return result.stdout.trim();
}

function json(file: string, value: unknown): void {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`);
}

/** A product's package.json at a version, and for la-gram its package-lock.json, as `npm version` leaves them. */
function setVersion(work: string, product: Product, version: string, locked = version): void {
  const name = product === 'la-gram' ? 'la-gram' : `@linked.archi/${product}`;
  json(join(work, MANIFEST[product]), { name, version, private: true });
  if (product !== 'la-gram') return;
  json(join(work, 'package-lock.json'), { name, version: locked, lockfileVersion: 3, requires: true, packages: { '': { name, version: locked } } });
}

/**
 * A checkout of `main` with its origin: la-gram 0.7.1, la-gram-git 0.2.0 and rooms-server 0.2.0 are released, and
 * la-gram's version is the next release's alpha again.
 */
function repository(): Repository {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'la-gram-release-')));
  roots.push(root);
  const repo = {
    root,
    work: join(root, 'la-gram'),
    origin: join(root, 'origin.git'),
    bin: join(root, 'bin'),
    asked: join(root, 'curl.log'),
    slept: join(root, 'sleep.log'),
  };
  mkdirSync(join(repo.work, 'scripts'), { recursive: true });
  mkdirSync(repo.bin);
  copyFileSync(SCRIPT, join(repo.work, 'scripts/release.sh'));
  // GitHub's API. About an environment it gives the answer the test names ($GITHUB_ENVIRONMENT). About the checks,
  // the first call gets the first of the answers the test gives ($GITHUB_SAYS, a line of %% between two), and so on;
  // the last one stays. An empty answer is the API not answering, which curl reports by failing.
  writeFileSync(
    join(repo.bin, 'curl'),
    `#!/bin/sh
echo "$*" >> "$CURL_LOG"
case "$*" in
  */environments/*) answer=$GITHUB_ENVIRONMENT ;;
  *)
    answer=$(printf '%s\\n' "$GITHUB_SAYS" | awk -v n="$(grep -c '/actions/workflows/' "$CURL_LOG")" '
      BEGIN { i = 1 } $0 == "%%" { i++; next } { a[i] = a[i] $0 "\\n" } END { printf "%s", a[n < i ? n + 0 : i] }')
    ;;
esac
[ -n "$answer" ] || exit 22
printf '%s\\n' "$answer"
`,
  );
  writeFileSync(join(repo.bin, 'sleep'), '#!/bin/sh\necho "$*" >> "$SLEEP_LOG"\n');
  for (const stub of ['curl', 'sleep']) chmodSync(join(repo.bin, stub), 0o755);

  git(repo.work, 'init', '--quiet', '-b', 'main');
  setVersion(repo.work, 'la-gram', '0.7.1');
  setVersion(repo.work, 'la-gram-git', START['la-gram-git']);
  setVersion(repo.work, 'rooms-server', START['rooms-server']);
  git(repo.work, 'add', '.');
  git(repo.work, 'commit', '--quiet', '-m', 'la-gram 0.7.1');
  git(repo.work, 'tag', '-a', 'la-gram-v0.7.1', '-m', 'la-gram 0.7.1');
  git(repo.work, 'tag', '-a', 'la-gram-git-v0.2.0', '-m', 'la-gram-git 0.2.0');
  git(repo.work, 'tag', '-a', 'rooms-server-v0.2.0', '-m', 'rooms-server 0.2.0');
  setVersion(repo.work, 'la-gram', START['la-gram']);
  git(repo.work, 'commit', '--quiet', '-am', 'la-gram 0.8.0-alpha');
  git(root, 'init', '--quiet', '--bare', '-b', 'main', repo.origin);
  git(repo.work, 'remote', 'add', 'origin', GITHUB);
  git(repo.work, 'config', `url.${repo.origin}.insteadOf`, GITHUB);
  git(repo.work, 'push', '--quiet', 'origin', 'main', '--tags');
  return repo;
}

/** The pull request that sets a product's version, merged: `main` has its commit here and on the origin. */
function merged(repo: Repository, product: Product, version: string): string {
  setVersion(repo.work, product, version);
  git(repo.work, 'commit', '--quiet', '-am', `${product} ${version}`);
  git(repo.work, 'push', '--quiet', 'origin', 'main');
  return head(repo);
}

const RUN = 'https://github.com/linked-archi/la-gram/actions/runs/1';
/** GitHub's answer for a commit's run, as far as the script reads it. */
function run(status: string, conclusion: string | null = null): string {
  return JSON.stringify({ total_count: 1, workflow_runs: [{ id: 1, status, conclusion, html_url: RUN }] }, null, 2);
}
/** Its answer for a commit whose run has not started. */
const NO_RUN = JSON.stringify({ total_count: 0, workflow_runs: [] }, null, 2);
/** Its API not answering, or answering that there is no such thing. */
const NO_ANSWER = '';
/** What GitHub answers about the checks, a call after the other. */
const says = (...answers: string[]) => answers.join('\n%%\n');
/** Its answer for an environment with these protection rules. */
const environmentWith = (...rules: string[]) =>
  JSON.stringify({ id: 1, name: 'an environment', protection_rules: rules.map((type, id) => ({ id, type })) }, null, 2);
/** An environment whose reviewer a run waits for, and that admits the release's tags only. */
const REVIEWED = environmentWith('required_reviewers', 'branch_policy');
/** An environment as GitHub makes it for a job that names one the repository has not: no rule at all. */
const UNREVIEWED = environmentWith();

/**
 * The script's environment for one run, the calls and waits of the run before forgotten. Unless a test says what
 * GitHub answers about the checks, the run the script would wait for has ended and not passed: a tag that reaches
 * GitHub unasked stops there.
 */
function environment(repo: Repository, env: Record<string, string> = {}): Record<string, string> {
  for (const log of [repo.asked, repo.slept]) rmSync(log, { force: true });
  return {
    ...ENV,
    PATH: `${repo.bin}:${ENV.PATH}`,
    CURL_LOG: repo.asked,
    SLEEP_LOG: repo.slept,
    GITHUB_ENVIRONMENT: REVIEWED,
    GITHUB_SAYS: says(run('completed', 'not_asked')),
    ...env,
  };
}

/** The script, run to its end. The time limit is for a script that waits where it should have stopped. */
function release(repo: Repository, args: string[], env: Record<string, string> = {}) {
  const result = spawnSync('bash', ['scripts/release.sh', ...args], {
    cwd: repo.work,
    encoding: 'utf8',
    timeout: 60_000,
    killSignal: 'SIGKILL',
    env: environment(repo, env),
  });
  return { status: result.status, out: result.stdout, err: result.stderr };
}

const head = (repo: Repository) => git(repo.work, 'rev-parse', 'HEAD');
const read = (file: string) => (existsSync(file) ? readFileSync(file, 'utf8') : '');
/** The commit a branch or a tag of the origin is on, or '' when the origin has none of that name. */
function onOrigin(repo: Repository, ref: string): string {
  const result = spawnSync('git', ['rev-parse', '-q', '--verify', `${ref}^{commit}`], { cwd: repo.origin, encoding: 'utf8', env: ENV });
  return result.status === 0 ? result.stdout.trim() : '';
}
/** Everything a run could change, here and on the origin. */
function state(repo: Repository) {
  return {
    head: head(repo),
    tags: git(repo.work, 'tag', '--list'),
    changes: git(repo.work, 'status', '--porcelain'),
    manifests: Object.values(MANIFEST).map((file) => read(join(repo.work, file))),
    lock: read(join(repo.work, 'package-lock.json')),
    origin: git(repo.origin, 'for-each-ref', '--format=%(refname) %(objectname)'),
  };
}
/** The lines of a run's output that say how far the checks are. */
const progress = (out: string) => out.split('\n').filter((line) => /^ {2}(not started|queued|in_progress|passed)/.test(line));

// Each test starts the script and git some dozens of times: seconds, on a machine that is busy with the rest of the
// suite. The limit is for one test; a script that waits where it should have stopped is ended by its own.
describe.skipIf(process.platform === 'win32')('scripts/release.sh', { timeout: 60_000 }, () => {
  it('says how it is used, works from whatever folder it is started in, and refuses what is no product and no version', () => {
    const repo = repository();
    merged(repo, 'la-gram', '0.8.0');
    const before = state(repo);
    const inScripts = (...args: string[]) =>
      spawnSync('bash', ['release.sh', ...args], { cwd: join(repo.work, 'scripts'), encoding: 'utf8', env: environment(repo) });

    const help = inScripts('--help');
    expect(help.status).toBe(0);
    expect(help.stdout).toContain('Usage: scripts/release.sh <product> <version> [--dry-run] [--push]');
    expect(help.stdout).toContain('<product> is la-gram, la-gram-git or rooms-server.');
    expect(help.stdout).not.toMatch(/^#/m);
    const dry = inScripts('la-gram', '0.8.0', '--dry-run');
    expect(dry.stdout).toContain('Dry run, nothing changed. The release would go through.');
    expect(dry.status).toBe(0);

    for (const args of [[], ['la-gram']]) {
      const few = release(repo, args);
      expect(few.err).toContain('Usage: scripts/release.sh <product> <version>');
      expect(few.status).toBe(2);
    }
    expect(release(repo, ['kernel', '0.8.0']).err).toContain('a product is la-gram, la-gram-git or rooms-server, not kernel');
    expect(release(repo, ['la-gram', '8.0']).err).toContain('a version is <major>.<minor>.<patch>, such as 0.8.0 or 0.8.0-rc.1, not 8.0');
    expect(release(repo, ['la-gram', '0.8.0', '0.9.0']).err).toContain('one product and one version, not la-gram, 0.8.0 and 0.9.0');
    expect(release(repo, ['la-gram', '0.8.0', '--force']).err).toContain('no option --force');
    // The version may be written as the tag has it, with its v.
    expect(release(repo, ['la-gram', 'v0.8.0', '--dry-run']).out).toContain('as la-gram-v0.8.0');
    expect(state(repo)).toEqual(before);
  });

  it('finds itself and its repository where CDPATH is set', () => {
    const repo = repository();
    merged(repo, 'la-gram', '0.8.0');
    const before = state(repo);
    const dry = release(repo, ['la-gram', '0.8.0', '--dry-run']);
    expect(dry.status).toBe(0);

    // With CDPATH in the environment, a cd to a relative folder goes to the first one of that name in CDPATH's
    // folders, and prints where it went: the repository's own scripts/, and one that is somewhere else.
    mkdirSync(join(repo.root, 'elsewhere/scripts'), { recursive: true });
    for (const CDPATH of ['.', join(repo.root, 'elsewhere')]) {
      expect(release(repo, ['la-gram', '0.8.0', '--dry-run'], { CDPATH })).toEqual(dry);
      const help = release(repo, ['--help'], { CDPATH });
      expect(help.out).toContain('Usage: scripts/release.sh <product> <version> [--dry-run] [--push]');
      expect(help.status).toBe(0);
    }
    expect(state(repo)).toEqual(before);
  });

  it('lists every reason not to release in a dry run, and changes nothing', () => {
    const repo = repository();
    // Not committed, a version that is released already and that no pull request has set, and nobody to review it.
    writeFileSync(join(repo.work, 'notes.txt'), 'not committed\n');
    const before = state(repo);

    const dry = release(repo, ['la-gram', '0.7.0', '--dry-run', '--push'], { GITHUB_ENVIRONMENT: UNREVIEWED });

    expect(dry.err).toContain('the working tree has changes, which the release would not have');
    expect(dry.err).toContain('0.7.0 is not newer than the last release of la-gram, 0.7.1');
    expect(dry.err).toContain('package.json says 0.8.0-alpha, not 0.7.0: the release\'s pull request sets the version');
    expect(dry.err).toContain('the environment production has no required reviewer on GitHub');
    expect(dry.out).toContain('The 4 problem(s) above would stop the release.');
    expect(dry.status).toBe(1);
    expect(state(repo)).toEqual(before);
  });

  it('says in a dry run which commit it would tag, for each product and for a pre-release, and changes nothing', () => {
    const repo = repository();
    const release08 = merged(repo, 'la-gram', '0.8.0');
    const before = state(repo);

    const dry = release(repo, ['la-gram', '0.8.0', '--dry-run', '--push']);
    expect(dry.out).toContain('the last release of la-gram is 0.7.1');
    expect(dry.out).toContain('0.8.0, in package.json and package-lock.json');
    expect(dry.out).toContain('the environment production has a required reviewer');
    expect(dry.out).toContain(`would tag ${release08.slice(0, 7)} la-gram 0.8.0 as la-gram-v0.8.0`);
    expect(dry.out).toContain(`would wait for the checks on ${release08.slice(0, 7)} to pass, and push la-gram-v0.8.0`);
    expect(dry.out).toContain('Dry run, nothing changed. The release would go through.');
    expect(dry.status).toBe(0);
    // It asked about the review, and not yet about the checks.
    expect(read(repo.asked)).toContain(`${API}/environments/production`);
    expect(read(repo.asked)).not.toContain('/actions/workflows/');
    expect(state(repo)).toEqual(before);

    // The two other products have their own package.json, their own environment and their own tags.
    merged(repo, 'la-gram-git', '0.2.1');
    const cli = release(repo, ['la-gram-git', '0.2.1', '--dry-run']);
    expect(cli.out).toContain('the last release of la-gram-git is 0.2.0');
    expect(cli.out).toContain('0.2.1, in packages/la-gram-git/package.json');
    expect(cli.out).toContain('as la-gram-git-v0.2.1');
    expect(cli.status).toBe(0);
    expect(read(repo.asked)).toContain(`${API}/environments/la-gram-git`);

    merged(repo, 'rooms-server', '0.3.0-rc.1');
    const server = release(repo, ['rooms-server', '0.3.0-rc.1', '--dry-run']);
    expect(server.out).toContain('0.3.0-rc.1, in packages/rooms-server/package.json');
    expect(server.out).toContain('as rooms-server-v0.3.0-rc.1');
    expect(server.out).toContain('not without --push');
    expect(server.status).toBe(0);
    expect(read(repo.asked)).toContain(`${API}/environments/rooms-server`);
  });

  it('takes the last release of a product from that product\'s tags', () => {
    const repo = repository();
    // la-gram-git is ahead of la-gram in its numbers, and a pre-release of la-gram is not a release.
    git(repo.work, 'tag', '-a', 'la-gram-git-v0.9.0', '-m', 'la-gram-git 0.9.0');
    git(repo.work, 'tag', '-a', 'la-gram-v0.8.0-rc.1', '-m', 'la-gram 0.8.0-rc.1');
    git(repo.work, 'tag', '-a', 'la-gram-v0.7.10', '-m', 'la-gram 0.7.10');
    git(repo.work, 'push', '--quiet', 'origin', '--tags');
    merged(repo, 'la-gram', '0.8.0');

    const dry = release(repo, ['la-gram', '0.8.0', '--dry-run']);
    expect(dry.out).toContain('the last release of la-gram is 0.7.10');
    expect(dry.status).toBe(0);

    merged(repo, 'la-gram-git', '0.8.0');
    expect(release(repo, ['la-gram-git', '0.8.0']).err).toContain('0.8.0 is not newer than the last release of la-gram-git, 0.9.0');

    // A product that has no tag yet.
    const first = repository();
    git(first.work, 'tag', '-d', 'rooms-server-v0.2.0');
    git(first.work, 'push', '--quiet', 'origin', ':refs/tags/rooms-server-v0.2.0');
    const none = release(first, ['rooms-server', '0.2.0', '--dry-run']);
    expect(none.out).toContain('the first release of rooms-server');
    expect(none.status).toBe(0);
  });

  it('leaves the tags of the checkout alone, so that one the origin has moved since does not stop a release', () => {
    const repo = repository();
    // The alpha's tag, which the origin puts on each new alpha: the checkout has it from an earlier fetch.
    git(repo.work, 'tag', 'la-gram-alpha');
    git(repo.work, 'push', '--quiet', 'origin', 'la-gram-alpha');
    const old = head(repo);
    const release08 = merged(repo, 'la-gram', '0.8.0');
    git(repo.origin, 'update-ref', 'refs/tags/la-gram-alpha', release08);
    // A tag of the product that this checkout never fetched is a release all the same.
    git(repo.origin, 'tag', 'la-gram-v0.7.2', release08);

    const pushed = release(repo, ['la-gram', '0.8.0', '--push'], { GITHUB_SAYS: says(run('completed', 'success')) });

    expect(pushed.status).toBe(0);
    expect(pushed.out).toContain('the last release of la-gram is 0.7.2');
    expect(onOrigin(repo, 'refs/tags/la-gram-v0.8.0')).toBe(release08);
    expect(git(repo.work, 'rev-parse', 'la-gram-alpha')).toBe(old);
    expect(git(repo.work, 'tag', '--list', 'la-gram-v0.7.2')).toBe('');
  });

  it('refuses another branch, a released version, an origin that does not answer, and a push to one that is not on GitHub', () => {
    const repo = repository();
    merged(repo, 'la-gram', '0.8.0');
    const before = state(repo);

    const released = release(repo, ['rooms-server', '0.2.0']);
    expect(released.err).toContain('rooms-server-v0.2.0 is on origin already: rooms-server 0.2.0 is released');
    expect(released.status).toBe(1);

    git(repo.work, 'remote', 'set-url', 'origin', repo.origin);
    expect(release(repo, ['la-gram', '0.8.0', '--push']).err).toContain('is not on GitHub');
    // Whether a version is released, the origin says: without its answer there is no release.
    git(repo.work, 'remote', 'set-url', 'origin', join(repo.root, 'nowhere.git'));
    expect(release(repo, ['la-gram', '0.8.0']).err).toContain('could not fetch main from origin');
    git(repo.work, 'remote', 'set-url', 'origin', GITHUB);

    git(repo.work, 'checkout', '--quiet', '-b', 'work');
    expect(release(repo, ['la-gram', '0.8.0']).err).toContain('HEAD is work, not main');
    git(repo.work, 'checkout', '--quiet', 'main');
    git(repo.work, 'branch', '--quiet', '-D', 'work');

    expect(state(repo)).toEqual(before);
  });

  it('refuses a checkout that lacks a commit of its origin, one with a commit its origin lacks, and a tag that is not an earlier run\'s', () => {
    const behind = repository();
    const other = join(behind.root, 'other');
    git(behind.root, 'clone', '--quiet', behind.origin, other);
    setVersion(other, 'la-gram', '0.8.0');
    git(other, 'commit', '--quiet', '-am', 'la-gram 0.8.0');
    git(other, 'push', '--quiet', 'origin', 'main');
    const lacking = release(behind, ['la-gram', '0.8.0']);
    expect(lacking.err).toContain('HEAD is 1 commit(s) behind origin/main: pull first');
    expect(lacking.status).toBe(1);

    // The version set here and not merged: nothing of it is on the origin to release.
    const ahead = repository();
    setVersion(ahead.work, 'la-gram', '0.8.0');
    git(ahead.work, 'commit', '--quiet', '-am', 'la-gram 0.8.0');
    const unmerged = release(ahead, ['la-gram', '0.8.0', '--push'], { GITHUB_SAYS: says(run('completed', 'success')) });
    expect(unmerged.err).toContain('HEAD has 1 commit(s) that origin/main has not: a release is what a pull request has merged');
    expect(unmerged.status).toBe(1);
    expect(git(ahead.work, 'tag', '--list', 'la-gram-v0.8.0')).toBe('');
    expect(onOrigin(ahead, 'refs/heads/main')).not.toBe(head(ahead));

    const leftover = repository();
    const tagged = merged(leftover, 'la-gram', '0.8.0');
    git(leftover.work, 'tag', '-a', 'la-gram-v0.8.0', '-m', 'la-gram 0.8.0');
    writeFileSync(join(leftover.work, 'change.txt'), 'after the tag\n');
    git(leftover.work, 'add', '.');
    git(leftover.work, 'commit', '--quiet', '-m', 'A change after the tag');
    git(leftover.work, 'push', '--quiet', 'origin', 'main');
    const moved = release(leftover, ['la-gram', '0.8.0']);
    expect(moved.err).toContain(`la-gram-v0.8.0 is on ${tagged.slice(0, 7)} already, not on HEAD`);
    expect(moved.status).toBe(1);
    expect(onOrigin(leftover, 'refs/tags/la-gram-v0.8.0')).toBe('');
  });

  it('refuses a version the package does not have, the alpha\'s version, and a lock file that says another', () => {
    const repo = repository();
    const before = state(repo);

    // No pull request has set 0.8.0 yet: main still says the alpha.
    const unset = release(repo, ['la-gram', '0.8.0', '--push'], { GITHUB_SAYS: says(run('completed', 'success')) });
    expect(unset.err).toContain('package.json says 0.8.0-alpha, not 0.8.0: the release\'s pull request sets the version, and is merged first');
    expect(unset.status).toBe(1);
    // The version of another product is not this one's.
    expect(release(repo, ['rooms-server', '0.8.0-alpha']).err).toContain('packages/rooms-server/package.json says 0.2.0, not 0.8.0-alpha');
    // What main says between releases is published as the alpha, and never tagged.
    const alpha = release(repo, ['la-gram', '0.8.0-alpha', '--push'], { GITHUB_SAYS: says(run('completed', 'success')) });
    expect(alpha.err).toContain('0.8.0-alpha is the version between releases, which main publishes as the alpha: it gets no tag');
    expect(alpha.status).toBe(1);
    expect(state(repo)).toEqual(before);

    setVersion(repo.work, 'la-gram', '0.8.0', '0.8.0-alpha');
    git(repo.work, 'commit', '--quiet', '-am', 'la-gram 0.8.0, in package.json alone');
    git(repo.work, 'push', '--quiet', 'origin', 'main');
    const half = release(repo, ['la-gram', '0.8.0']);
    expect(half.err).toContain('package.json says 0.8.0, and package-lock.json 0.8.0-alpha');
    expect(half.status).toBe(1);
    expect(git(repo.work, 'tag', '--list', 'la-gram-v0.8.0')).toBe('');
  });

  it('refuses an environment that has no required reviewer, and one GitHub does not know', () => {
    const repo = repository();
    merged(repo, 'rooms-server', '0.3.0');
    const before = state(repo);

    const unreviewed = release(repo, ['rooms-server', '0.3.0', '--push'], {
      GITHUB_ENVIRONMENT: UNREVIEWED,
      GITHUB_SAYS: says(run('completed', 'success')),
    });
    expect(unreviewed.err).toContain('the environment rooms-server has no required reviewer on GitHub: the tag\'s run would publish without a review');
    expect(unreviewed.status).toBe(1);
    // A rule for the tags alone makes nobody review the run.
    expect(release(repo, ['rooms-server', '0.3.0'], { GITHUB_ENVIRONMENT: environmentWith('branch_policy') }).err).toContain(
      'the environment rooms-server has no required reviewer on GitHub',
    );

    const unknown = release(repo, ['rooms-server', '0.3.0', '--push'], {
      GITHUB_ENVIRONMENT: NO_ANSWER,
      GITHUB_SAYS: says(run('completed', 'success')),
    });
    expect(unknown.err).toContain('GitHub does not answer about the environment rooms-server, or the repository has none of that name');
    expect(unknown.status).toBe(1);
    expect(read(repo.asked)).toBe(`-fsS -H Accept: application/vnd.github+json ${API}/environments/rooms-server\n`);
    expect(state(repo)).toEqual(before);
  });

  it('tags the commit main is on, changes no file, and pushes nothing until asked', () => {
    const repo = repository();
    const release08 = merged(repo, 'la-gram', '0.8.0');
    const before = state(repo);

    const made = release(repo, ['la-gram', '0.8.0']);

    expect(made.status).toBe(0);
    // An annotated tag, on the commit the pull request was merged as.
    expect(git(repo.work, 'cat-file', '-t', 'la-gram-v0.8.0')).toBe('tag');
    expect(git(repo.work, 'rev-parse', 'la-gram-v0.8.0^{commit}')).toBe(release08);
    expect(git(repo.work, 'tag', '-l', '--format=%(contents:subject)', 'la-gram-v0.8.0')).toBe('la-gram 0.8.0');
    expect(state(repo)).toEqual({ ...before, tags: `${before.tags}\nla-gram-v0.8.0`.split('\n').sort().join('\n') });
    expect(made.out).toContain('nothing is pushed. To publish la-gram-v0.8.0: scripts/release.sh la-gram 0.8.0 --push');
    expect(made.out).toContain('git push origin la-gram-v0.8.0');
    expect(made.out).toContain('to undo it instead: git tag -d la-gram-v0.8.0');
    expect(onOrigin(repo, 'refs/tags/la-gram-v0.8.0')).toBe('');
    expect(read(repo.asked)).not.toContain('/actions/workflows/');

    // Run again with --push, it pushes the tag that run made, once the checks have passed on its commit.
    const tag = git(repo.work, 'rev-parse', 'la-gram-v0.8.0');
    const pushed = release(repo, ['la-gram', '0.8.0', '--push'], { GITHUB_SAYS: says(run('completed', 'success')) });

    expect(pushed.status).toBe(0);
    expect(pushed.out).toContain('la-gram-v0.8.0 is on HEAD already');
    expect(git(repo.work, 'rev-parse', 'la-gram-v0.8.0')).toBe(tag);
    expect(git(repo.origin, 'rev-parse', 'la-gram-v0.8.0')).toBe(tag);
    expect(onOrigin(repo, 'refs/heads/main')).toBe(release08);
    expect(read(repo.asked)).toContain(`${API}/actions/workflows/la-gram.yml/runs?head_sha=${release08}&branch=main&event=push`);
    expect(pushed.out).toContain('la-gram-v0.8.0 is pushed. Its run publishes la-gram 0.8.0 once the reviewer of the environment production approves it');
    expect(pushed.out).toContain("npm's approval of the three staged packages, and the next alpha's pull request");
  });

  it('waits for the checks on that commit, from before they have started, and then pushes the tag', () => {
    const repo = repository();
    const server03 = merged(repo, 'rooms-server', '0.3.0');
    // The origin over SSH: the same repository on GitHub.
    git(repo.work, 'remote', 'set-url', 'origin', GITHUB_SSH);
    git(repo.work, 'config', `url.${repo.origin}.insteadOf`, GITHUB_SSH);

    const pushed = release(repo, ['rooms-server', '0.3.0', '--push'], {
      GITHUB_SAYS: says(NO_RUN, run('queued'), run('in_progress'), run('in_progress'), run('completed', 'success')),
    });

    expect(pushed.status).toBe(0);
    // Each state said once, and a wait before each further look.
    expect(progress(pushed.out)).toEqual(['  not started', `  queued: ${RUN}`, `  in_progress: ${RUN}`, `  passed: ${RUN}`]);
    expect(read(repo.slept)).toBe('30\n'.repeat(4));
    expect(onOrigin(repo, 'refs/tags/rooms-server-v0.3.0')).toBe(server03);
    expect(read(repo.asked)).toContain(`${API}/actions/workflows/la-gram.yml/runs?head_sha=${server03}&branch=main&event=push`);
    expect(pushed.out).toContain(
      'rooms-server-v0.3.0 is pushed. Its run stages @linked.archi/rooms-server@0.3.0 on npm and publishes its image once the reviewer of the environment rooms-server approves it',
    );
  });

  it('pushes no tag when the checks on that commit cannot be asked about, or fail', () => {
    const repo = repository();
    const cli = merged(repo, 'la-gram-git', '0.2.1');

    // One call that fails is not the API gone: the look after it counts.
    const unanswered = release(repo, ['la-gram-git', '0.2.1', '--push'], { GITHUB_SAYS: says(NO_ANSWER, run('queued'), NO_ANSWER) });

    expect(unanswered.status).toBe(1);
    expect(unanswered.err).toContain("GitHub's API does not answer");
    expect(unanswered.err).toContain('Once the checks pass: git push origin la-gram-git-v0.2.1');
    expect(unanswered.out).toContain(`queued: ${RUN}`);
    // One question about the environment, and seven about the checks.
    expect(read(repo.asked).trim().split('\n')).toHaveLength(8);
    expect(onOrigin(repo, 'refs/tags/la-gram-git-v0.2.1')).toBe('');

    // Asked again, and the checks have failed.
    const failed = release(repo, ['la-gram-git', '0.2.1', '--push'], { GITHUB_SAYS: says(run('completed', 'failure')) });

    expect(failed.status).toBe(1);
    expect(failed.err).toContain('failure');
    expect(failed.err).toContain('la-gram-git-v0.2.1 is not pushed');
    expect(onOrigin(repo, 'refs/tags/la-gram-git-v0.2.1')).toBe('');
    // The tag is still here, for whoever releases to take away.
    expect(git(repo.work, 'rev-parse', 'la-gram-git-v0.2.1^{commit}')).toBe(cli);
  });
});
