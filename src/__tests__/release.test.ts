/**
 * la-gram's release on GitHub, `.github/workflows/la-gram.yml`: the workflow publishes, with a build
 * record of each file, and app.linked.archi installs what it publishes only when that record says this
 * workflow built it (RELEASING.md, *Installed by the server*). And la-gram-git's release from the same
 * workflow, on its own tag: npm and the image; la-gram's packages for other apps, on la-gram's (key
 * design decision 90); and the room server's npm package and image, on its own tag (key design decision 169).
 * Nothing is built for release anywhere else.
 */
import { describe, it, expect } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DESKTOP_DOWNLOADS } from '../help-links.js';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const read = (path: string) => readFileSync(join(ROOT, path), 'utf8');
const workflow = read('.github/workflows/la-gram.yml');
const version = (JSON.parse(read('package.json')) as { version: string }).version;

/** A job's lines, from its name under `jobs:` up to the next job's. */
function job(name: string): string {
  const jobs = workflow.slice(workflow.indexOf('\njobs:\n'));
  const at = jobs.search(new RegExp(`^ {2}${name}:\\n`, 'm'));
  expect(at, `job ${name}`).toBeGreaterThanOrEqual(0);
  const rest = jobs.slice(at);
  const end = rest.search(/\n {2}[\w-]+:\n/);
  return end < 0 ? rest : rest.slice(0, end + 1);
}

/** The condition of a job that every run without a tag has, and of the tags only the one that releases what the job builds. */
const ofTheTagsOnly = (tag: string) => `if: \${{ !startsWith(github.ref, 'refs/tags/') || startsWith(github.ref, 'refs/tags/${tag}') }}\n`;

describe('la-gram released on GitHub, installed by app.linked.archi itself', () => {
  it('releases on a tag la-gram-v<the version in package.json>, and on no other of its form', () => {
    expect(workflow).toContain("tags: ['la-gram-v*', 'la-gram-git-v*', 'rooms-server-v*']");
    // GitHub Actions only: no other pipeline builds or deploys la-gram (GH-8).
    expect(existsSync(join(ROOT, '.gitlab-ci.yml'))).toBe(false);
    const rule = new RegExp(/=~ (\^la-gram-v\S+\$) \]\]/.exec(job('version'))![1]!);
    expect(rule.test(`la-gram-v${version}`)).toBe(true);
    expect(rule.test('la-gram-v0.2.0-rc.1')).toBe(true);
    for (const other of [`v${version}`, 'la-gram-v1.2', 'la-gram-vx', 'la-gram-git-v0.1.0', 'rooms-server-v0.1.0']) expect(rule.test(other)).toBe(false);
    expect(job('version')).toContain('[ "${REF_NAME#la-gram-v}" != "$VERSION" ]');
  });

  it('holds one secret, la-gram-git’s first npm token, in its own environment; the run’s own token, read-only but where a job publishes; every action pinned to a commit', () => {
    expect([...workflow.matchAll(/\$\{\{\s*secrets\.(\w+)\s*\}\}/g)].map((m) => m[1])).toEqual(['NPM_TOKEN']);
    const npm = job('npm');
    expect(npm).toContain('NPM_TOKEN: ${{ secrets.NPM_TOKEN }}');
    expect(npm).toMatch(/environment:\n {6}name: la-gram-git\n/);
    // Only when set, for the first release; written as a reference npm resolves, never as its value.
    expect(npm).toContain(`if [ -n "$NPM_TOKEN" ]; then echo '//registry.npmjs.org/:_authToken=\${NPM_TOKEN}' > "$HOME/.npmrc"; fi`);
    expect(workflow).not.toContain('pull_request_target');
    expect(workflow).toMatch(/^permissions:\n {2}contents: read\n/m);
    for (const name of ['version', 'test', 'package', 'embedded', 'web', 'rooms', 'rooms-packages', 'docs', 'desktop']) expect(job(name)).not.toContain('permissions:');
    for (const name of ['release', 'alpha']) expect(job(name)).toMatch(/permissions:\n {6}contents: write/);
    const npmJobs = ['npm', 'embedded-npm', 'rooms-server-npm'];
    const imageJobs = ['image', 'image-tags', 'rooms-server-image', 'rooms-server-image-tags'];
    for (const name of [...npmJobs, ...imageJobs]) expect(job(name)).toMatch(/permissions:\n {6}contents: read\n/);
    for (const name of npmJobs) expect(job(name)).toContain('id-token: write');
    for (const name of imageJobs) expect(job(name)).toContain('packages: write');
    // A job that may write anything does not run the install scripts of la-gram's dependencies.
    const withoutComments = (name: string) => job(name).replace(/^ *#.*\n/gm, '');
    for (const name of ['release', 'alpha', ...npmJobs, ...imageJobs]) {
      expect(withoutComments(name)).not.toMatch(/npm (ci|install)(?! --global npm@11 )/);
    }
    const uses = [...workflow.matchAll(/^\s+(?:- )?uses: (\S+)(.*)$/gm)];
    expect(uses.length).toBeGreaterThan(0);
    for (const [, action, rest] of uses) expect(`${action}${rest}`).toMatch(/^[\w.-]+\/[\w./-]+@[0-9a-f]{40} # v\d+\.\d+\.\d+$/);
    // No job leaves the token in the checkout for the steps after it.
    const checkouts = (workflow.match(/uses: actions\/checkout@/g) ?? []).length;
    expect((workflow.match(/persist-credentials: false/g) ?? []).length).toBe(checkouts);
  });

  it('publishes the five desktop apps la-gram’s menu links, each under its name with the version in it', () => {
    const desktop = job('desktop');
    const targets = [...desktop.matchAll(/- \{ platform: (\w+), arch: (\w+) \}/g)].map((m) => `${m[1]}-${m[2]}`);
    expect(targets).toEqual(DESKTOP_DOWNLOADS.map((d) => d.id));
    expect(desktop).toContain('NAME="la-gram-$VERSION-$PLATFORM-$ARCH"');
    expect(desktop).toMatch(/if \[ "\$PLATFORM" = linux \]; then\n\s+tar -czf "\.\.\/\.\.\/release\/\$NAME\.tar\.gz"/);
    expect(desktop).toMatch(/echo "[0-9a-f]{64} {2}rcodesign\.tar\.gz" \| sha256sum --check -/);
    // The server serves la-gram-<version>-<target> as downloads/la-gram-<target>, the menu's name:
    // a tarball for Linux, a zip for the others (RELEASING.md, *Installed by the server*).
    for (const d of DESKTOP_DOWNLOADS) expect(d.file).toBe(`la-gram-${d.id}${d.id.startsWith('linux-') ? '.tar.gz' : '.zip'}`);
  });

  it('records how each published file was built, for the server to check before it installs it', () => {
    for (const name of ['release', 'alpha']) {
      const publish = job(name);
      expect(publish).toMatch(/uses: actions\/attest-build-provenance@[0-9a-f]{40}/);
      expect(publish).toContain("subject-path: 'release/la-gram-*'");
      expect(publish).toContain('id-token: write');
      expect(publish).toContain('attestations: write');
    }
  });

  it('publishes a pre-release tag as a GitHub pre-release, never the latest; the alpha only from main, built for its channel (Req 15.10)', () => {
    expect(job('release')).toContain('if [[ "$VERSION" == *-* ]]; then FLAGS=(--prerelease --latest=false)');
    expect(job('version')).toMatch(/refs\/heads\/main\)\n\s+if \[ "\$EVENT" = push \]; then\n\s+case "\$VERSION" in \*-\*\) KIND=alpha ;; esac/);
    expect(job('alpha')).toContain("if: needs.version.outputs.kind == 'alpha'");
    expect(job('alpha')).toContain('needs: [version, test, web, rooms, docs]\n');
    expect(job('alpha')).toContain('--prerelease --latest=false');
    expect(job('web')).toContain("LA_GRAM_CHANNEL: ${{ github.event_name == 'push' && github.ref == 'refs/heads/main' && 'alpha' || '' }}");
    // The version's page names the commit from GitHub's own variables, which every step has
    // (webpack.config.js, version-page.test): nothing to set here.
    expect(job('web')).not.toContain('CI_COMMIT_');
  });

  it('is served as HOSTING.md’s nginx rules say: the alpha beside the release, the downloads folder sending visitors to the documentation', () => {
    const web = read('HOSTING.md');
    expect(web).toContain('location ^~ /la-gram-alpha/ {');
    expect(web).toContain(
      'location = /la-gram/downloads/ {\n        absolute_redirect off;\n        return 302 /la-gram/docs/getting-started/desktop/#download;',
    );
    // Between releases, package.json says the next release's alpha.
    expect(version).toMatch(/^\d+\.\d+\.\d+(-alpha)?$/);
  });

  it('builds this version’s page, and publishes no web app without it (Req 9.16)', () => {
    expect(job('web')).toContain('test -f "dist/web/v$VERSION/index.html"');
    for (const name of ['release', 'alpha']) {
      expect(job(name)).toContain('test -f dist/web/index.html && test -f dist/web/docs/index.html && test -f "dist/web/v$VERSION/index.html"');
    }
  });
});

describe('la-gram’s packages for other apps, released with it, on its tag (Req 15.19)', () => {
  const needs = (name: string) => /\n {4}needs: \[([^\]]+)\]\n/.exec(job(name))?.[1];

  it('builds, packs and installs all three beside the kernel la-gram pins, on every run but another product’s tag', () => {
    const embedded = job('embedded');
    expect(embedded).toContain(ofTheTagsOnly('la-gram-v'));
    expect(embedded).toContain('npm run build:canvas && npm run build:session && npm run build:rooms-client\n');
    expect(embedded).toContain('npm pack ./dist/canvas ./dist/session ./dist/rooms-client --pack-destination dist/npm\n');
    // As a host installs them: npm refuses a peer they name that the kernel is not.
    expect(embedded).toContain(`KERNEL="$(node -p 'require("./package.json").dependencies["@linked.archi/kernel"]')"`);
    expect(embedded).toContain('npm install --save-exact "@linked.archi/kernel@$KERNEL"');
    for (const name of ['la-gram-canvas', 'la-gram-session', 'rooms-client']) {
      expect(embedded).toContain(`"$GITHUB_WORKSPACE/dist/npm/linked.archi-${name}-$VERSION.tgz"`);
    }
    expect(embedded).toContain('for NAME in la-gram-canvas la-gram-session rooms-client; do');
    expect(embedded).toContain('path: dist/npm/*.tgz');
  });

  it('stages all three on npm on la-gram’s tag only, never for the alpha, in the review that admits the Release', () => {
    const npm = job('embedded-npm');
    expect(npm).toContain("if: needs.version.outputs.kind == 'release' || needs.version.outputs.kind == 'prerelease'");
    // After the same jobs as the Release, in its environment: both wait at once, and one review admits both.
    // rooms has used la-gram's window in a room, and rooms-packages the client.
    expect(needs('release')).toBe('version, test, web, rooms, docs, desktop, embedded, rooms-packages');
    expect(needs('embedded-npm')).toBe(needs('release'));
    expect(npm).toMatch(/environment:\n {6}name: production\n/);
    expect(npm).toContain('case "$VERSION" in *-*) DIST_TAG=next ;; *) DIST_TAG=latest ;; esac');
    expect(npm).toContain('for NAME in la-gram-canvas la-gram-session rooms-client; do');
    expect(npm).toContain('npm stage publish "./linked.archi-$NAME-$VERSION.tgz" --access public --tag "$DIST_TAG" --provenance');
    expect(npm).not.toMatch(/^\s*npm publish /m);
    // No token: each package exists on npm before its first release here (RELEASING.md).
    expect(npm).not.toContain('secrets.');
  });
});

describe('the packages of rooms, checked on every run but la-gram-git’s tag', () => {
  const packages = job('rooms-packages');

  it('builds the server and the client, then installs both and uses them in a room, as the script does', () => {
    expect(packages).toContain("if: ${{ !startsWith(github.ref, 'refs/tags/la-gram-git-v') }}");
    expect(packages).toContain('- run: npm run build:rooms-server && npm run build:rooms-client\n');
    expect(packages).toContain('(cd packages/rooms-server && npm pack)\n');
    expect(packages).toContain('node scripts/check-rooms-packages.mjs --packed-server packages/rooms-server/linked.archi-rooms-server-*.tgz\n');
  });

  it('builds the server’s image from the same packed file and uses it in a room too, so a release finds no fault first', () => {
    const used = packages.indexOf('--packed-server');
    const built = packages.indexOf('docker build --tag rooms-server packages/rooms-server\n');
    expect(used).toBeGreaterThan(0);
    expect(built).toBeGreaterThan(used);
    expect(packages.indexOf('node scripts/check-rooms-packages.mjs --image rooms-server\n')).toBeGreaterThan(built);
    // Kept only after both checks: a step that fails ends the job.
    expect(packages.indexOf('path: packages/rooms-server/linked.archi-rooms-server-*.tgz')).toBeGreaterThan(built);
  });
});

describe('the room server released from the same workflow, on its own tag (key design decision 169)', () => {
  const server = JSON.parse(read('packages/rooms-server/package.json')) as { name: string; version: string };

  it('on a tag rooms-server-v<the version in its package.json>, and on no other of its form', () => {
    const check = job('version');
    const rule = new RegExp(/=~ (\^rooms-server-v\S+\$) \]\]/.exec(check)![1]!);
    expect(rule.test(`rooms-server-v${server.version}`)).toBe(true);
    expect(rule.test('rooms-server-v0.2.0-rc.1')).toBe(true);
    for (const other of [`la-gram-v${version}`, 'la-gram-git-v0.1.0', 'rooms-server-v1.2', 'rooms-server-vx']) expect(rule.test(other)).toBe(false);
    expect(check).toContain(`ROOMS_SERVER_VERSION="$(node -p 'require("./packages/rooms-server/package.json").version')"`);
    expect(check).toContain('[ "${REF_NAME#rooms-server-v}" != "$ROOMS_SERVER_VERSION" ]');
    // Its case before every other tag's, which would refuse it as not la-gram-v<version>.
    expect(check.indexOf('refs/tags/rooms-server-v*)')).toBeGreaterThan(0);
    expect(check.indexOf('refs/tags/rooms-server-v*)')).toBeLessThan(check.indexOf('refs/tags/*)'));
  });

  it('releases nothing of la-gram’s or la-gram-git’s on its tag, and nothing of the server on theirs', () => {
    for (const name of ['embedded', 'web', 'rooms', 'docs']) expect(job(name)).toContain(ofTheTagsOnly('la-gram-v'));
    expect(job('package')).toContain(ofTheTagsOnly('la-gram-git-v'));
    for (const name of ['rooms-server-npm', 'rooms-server-image', 'rooms-server-image-tags']) {
      expect(job(name)).toContain("if: needs.version.outputs.rooms-server != 'none'");
      expect(job(name)).toContain('VERSION: ${{ needs.version.outputs.rooms-server-version }}');
    }
  });

  it('stages on npm the one file that rooms-packages used, in an environment of its own and without a token', () => {
    const npm = job('rooms-server-npm');
    expect(npm).toContain('needs: [version, test, rooms-packages]');
    expect(npm).toMatch(/environment:\n {6}name: rooms-server\n/);
    expect(npm).toMatch(/uses: actions\/download-artifact@.*\n {8}with:\n {10}name: rooms-server\n/);
    expect(npm).toContain('case "$VERSION" in *-*) DIST_TAG=next ;; *) DIST_TAG=latest ;; esac');
    const packed = `${server.name.replace('@', '').replace('/', '-')}-$VERSION.tgz`;
    expect(npm).toContain(`npm stage publish "./${packed}" --access public --tag "$DIST_TAG" --provenance`);
    expect(npm).not.toMatch(/^\s*npm publish /m);
    // No token: the package exists on npm before its first release here (RELEASING.md).
    expect(npm).not.toContain('secrets.');
  });

  it('publishes the image from that file, for both platforms, once a container of it is healthy', () => {
    const image = job('rooms-server-image');
    // After npm's staging: the one approval in GitHub releases the image and stages the package.
    expect(image).toContain('needs: [version, rooms-packages, rooms-server-npm]');
    expect(image).toContain('- { arch: amd64, runner: ubuntu-24.04 }');
    expect(image).toContain('- { arch: arm64, runner: ubuntu-24.04-arm }');
    expect(image).toMatch(/name: rooms-server\n {10}path: packages\/rooms-server\n/);
    expect(image).toContain('IMAGE: ghcr.io/linked-archi/rooms-server\n');
    // Tried before it is pushed.
    const push = image.indexOf('docker push');
    for (const tried of ['rooms-server --version)" = "$VERSION"', 'test "$HEALTH" = healthy']) {
      expect(image.indexOf(tried)).toBeGreaterThan(0);
      expect(image.indexOf(tried)).toBeLessThan(push);
    }
    const tags = job('rooms-server-image-tags');
    expect(tags).toContain('needs: [version, rooms-server-image]');
    expect(tags).toContain('IMAGE: ghcr.io/linked-archi/rooms-server\n');
    expect(tags).toContain('case "$VERSION" in *-*) TAGS="$VERSION" ;; *) TAGS="$VERSION ${VERSION%%.*} latest" ;; esac');
    expect(tags).toContain('"$IMAGE:$VERSION-amd64" "$IMAGE:$VERSION-arm64"');
  });
});

describe('la-gram-git released from the same workflow, on its own tag', () => {
  const cli = (JSON.parse(read('packages/la-gram-git/package.json')) as { version: string; repository: { url: string } });

  it('on a tag la-gram-git-v<the version in its package.json>, and on no other of its form; nothing of la-gram’s, and la-gram’s tag nothing of its', () => {
    const rule = new RegExp(/=~ (\^la-gram-git-v\S+\$) \]\]/.exec(job('version'))![1]!);
    expect(rule.test(`la-gram-git-v${cli.version}`)).toBe(true);
    expect(rule.test('la-gram-git-v0.2.0-rc.1')).toBe(true);
    for (const other of [`la-gram-v${version}`, 'la-gram-git-v1.2', 'la-gram-git-vx']) expect(rule.test(other)).toBe(false);
    expect(job('version')).toContain('[ "${REF_NAME#la-gram-git-v}" != "$CLI_VERSION" ]');
    // Its case before every other tag's, which would refuse it as not la-gram-v<version>.
    expect(job('version').indexOf('refs/tags/la-gram-git-v*)')).toBeLessThan(job('version').indexOf('refs/tags/*)'));
    for (const name of ['npm', 'image', 'image-tags']) expect(job(name)).toContain("if: needs.version.outputs.cli != 'none'");
    expect(job('package')).toContain(ofTheTagsOnly('la-gram-git-v'));
    for (const name of ['web', 'docs']) expect(job(name)).toContain(ofTheTagsOnly('la-gram-v'));
  });

  it('stages the one file the package job packed on npm, with provenance, a pre-release under next; publishes it as the image, for both platforms', () => {
    expect(job('package')).toContain('path: packages/la-gram-git/linked.archi-la-gram-git-*.tgz');
    const npm = job('npm');
    expect(npm).toContain('needs: [version, test, package]');
    expect(npm).toContain('npm install --global npm@11');
    expect(npm).toContain('case "$VERSION" in *-*) DIST_TAG=next ;; *) DIST_TAG=latest ;; esac');
    // Staged: the trusted publisher may not publish, and the version is public once a maintainer approves it on npm.
    expect(npm).toContain('npm stage publish "./linked.archi-la-gram-git-$VERSION.tgz" --access public --tag "$DIST_TAG" --provenance');
    expect(npm).not.toMatch(/^\s*npm publish /m);
    const image = job('image');
    // After npm's staging: the one approval in GitHub releases the image and stages the package.
    expect(image).toContain('needs: [version, package, npm]');
    expect(image).toContain('- { arch: amd64, runner: ubuntu-24.04 }');
    expect(image).toContain('- { arch: arm64, runner: ubuntu-24.04-arm }');
    expect(image).toContain('IMAGE: ghcr.io/linked-archi/la-gram-git');
    // Tried before it is pushed.
    expect(image.indexOf('la-gram-git --version')).toBeGreaterThan(0);
    expect(image.indexOf('la-gram-git check shop.ttl')).toBeLessThan(image.indexOf('docker push'));
    expect(job('image-tags')).toContain('case "$VERSION" in *-*) TAGS="$VERSION" ;; *) TAGS="$VERSION ${VERSION%%.*} latest" ;; esac');
    expect(job('image-tags')).toContain('"$IMAGE:$VERSION-amd64" "$IMAGE:$VERSION-arm64"');
  });

  it('names this repository where npm’s provenance and ghcr.io’s link to it look for it', () => {
    expect(cli.repository.url).toBe('git+https://github.com/linked-archi/la-gram.git');
    expect(read('packages/la-gram-git/Dockerfile')).toContain('org.opencontainers.image.source="https://github.com/linked-archi/la-gram"');
  });
});
