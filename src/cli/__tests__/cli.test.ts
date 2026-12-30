/**
 * la-gram-git against real Git repositories, made in a temporary folder with
 * model files la-gram writes: a good change passes; a file not as la-gram
 * writes it, a reference to what is not there, and a violation the change adds
 * each fail — one already there where the branch started does not; `fix`
 * rewrites; `diff` says the changes by element, and comments on the request a
 * CI job runs for; the merge driver merges by element; `init` sets a
 * repository up. Phase 3 of the Git collaboration plan.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DataFactory } from 'n3';
import { createApp } from '../../app.js';
import { MemoryUploadStore, newStoredUpload } from '../../upload/upload-store.js';
import { IRI } from '@linked.archi/kernel/model-manager/vocabulary.js';
import { main } from '../main.js';
import { commentTarget, postComment, COMMENT_MARKER } from '../diff.js';
import { mergeFiles } from '../merge.js';

const AM4 = 'https://meta.linked.archi/archimate4/onto#';
const PREF_LABEL = 'http://www.w3.org/2004/02/skos/core#prefLabel';

let repo: string;
/** The model as la-gram writes it: Billing serves Portal; and with Billing named otherwise. */
const versions: Record<string, string> = {};
let billing = '';
let portal = '';

const sh = (...args: string[]) => execFileSync('git', args, { cwd: repo, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
const write = (path: string, text: string) => {
  mkdirSync(join(repo, path, '..'), { recursive: true });
  writeFileSync(join(repo, path), text);
};
const commit = (message: string) => {
  sh('add', '-A');
  sh('commit', '-q', '-m', message);
};

async function run(...argv: string[]): Promise<{ code: number; out: string; err: string }> {
  return runIn(repo, ...argv);
}

async function runIn(cwd: string, ...argv: string[]): Promise<{ code: number; out: string; err: string }> {
  const out: string[] = [];
  const err: string[] = [];
  const code = await main(argv, { out: (l) => out.push(l), err: (l) => err.push(l), cwd, env: {} });
  return { code, out: out.join('\n'), err: err.join('\n') };
}

beforeAll(async () => {
  const app = await createApp({ assetMode: 'offline', validationDelayMs: 1e9, validation: 'inline' });
  const { modelIri } = app.newModel('Shop');
  const { elementManager: e, relationshipManager: r, store } = app.components;
  billing = e.createElement(AM4 + 'ApplicationComponent', modelIri, { label: 'Billing' }).value;
  portal = e.createElement(AM4 + 'ApplicationComponent', modelIri, { label: 'Portal' }).value;
  r.createQualifiedRelationship!({ typeIri: AM4 + 'Serving', sourceIri: billing, targetIri: portal });
  versions['base'] = app.saveModel('turtle').text;
  const label = store.getQuads(DataFactory.namedNode(billing) as never, DataFactory.namedNode(PREF_LABEL) as never, null);
  store.removeQuads(label);
  store.addQuads([DataFactory.quad(DataFactory.namedNode(billing), DataFactory.namedNode(PREF_LABEL), DataFactory.literal('Invoicing', 'en')) as never]);
  versions['renamed'] = app.saveModel('turtle').text;
  store.removeQuads(store.getQuads(DataFactory.namedNode(billing) as never, DataFactory.namedNode(PREF_LABEL) as never, null));
  versions['unnamed'] = app.saveModel('turtle').text;

  repo = mkdtempSync(join(tmpdir(), 'la-gram-git-'));
  sh('init', '-q', '-b', 'main');
  sh('config', 'user.email', 'test@example.org');
  sh('config', 'user.name', 'Test');
  sh('config', 'commit.gpgsign', 'false');
  write('models/shop.ttl', versions['base']!);
  write('ontology/extra.ttl', '@prefix ex: <https://example.org/ex#> .\nex:Thing a <http://www.w3.org/2000/01/rdf-schema#Class> .\n');
  commit('Shop');
}, 120_000);

afterAll(() => {
  if (repo) rmSync(repo, { recursive: true, force: true });
});

describe('la-gram-git check', () => {
  it('a file as la-gram writes it, whole and valid, passes; a folder’s files that are not models are left alone', async () => {
    const { code, out } = await run('check');
    expect(code).toBe(0);
    expect(out).toContain('✓ models/shop.ttl');
    expect(out).not.toContain('ontology/extra.ttl');
    expect(out).toContain('1 model file checked: all well.');
  }, 60_000);

  it('a file that is not a model, named: fails', async () => {
    const { code, out } = await run('check', 'ontology/extra.ttl');
    expect(code).toBe(1);
    expect(out).toContain('not a la-gram model: it has no arch:Model');
  }, 60_000);

  it('a file not as la-gram writes it fails, saying where — and fix rewrites it', async () => {
    write('models/shop.ttl', versions['base']!.replace(/\n/, '\n\n'));
    const failed = await run('check', 'models/shop.ttl');
    expect(failed.code).toBe(1);
    expect(failed.out).toMatch(/not as la-gram writes it \(from line \d+\): `la-gram-git fix models\/shop\.ttl` rewrites it/);
    const fixed = await run('fix');
    expect(fixed.out).toContain('Rewrote models/shop.ttl');
    expect(readFileSync(join(repo, 'models/shop.ttl'), 'utf8')).toBe(versions['base']);
    expect((await run('check', 'models/shop.ttl')).code).toBe(0);
  }, 60_000);

  it('a reference to what the file no longer has fails — as a text merge can leave', async () => {
    // Portal's own lines taken out — its subject's, up to the line that ends it — as one branch
    // deleting it and another keeping the relationship to it would leave the file.
    const lines = versions['base']!.split('\n');
    const local = portal.split('/').pop()!;
    const start = lines.findIndex((l) => l.startsWith(`me:${local} `));
    const end = lines.findIndex((l, i) => i >= start && l.trimEnd().endsWith('.'));
    expect(start).toBeGreaterThan(0);
    write('models/shop.ttl', [...lines.slice(0, start), ...lines.slice(end + 1)].join('\n'));
    const { code, out } = await run('check', 'models/shop.ttl');
    expect(code).toBe(1);
    expect(out).toMatch(/Its target is not in the model: .*element\//);
    write('models/shop.ttl', versions['base']!);
  }, 60_000);

  it('with --base: a violation the change adds fails; one already there where the branch started does not', async () => {
    sh('checkout', '-q', '-b', 'unnamed');
    write('models/shop.ttl', versions['unnamed']!);
    commit('Billing loses its name');
    const added = await run('check', '--base', 'main');
    expect(added.code).toBe(1);
    expect(added.out).toMatch(/✗ models\/shop\.ttl\n.*\(Application Component\) · Name: /);
    // Each finding names its shape: the label's rule is written inline, in the element shape.
    expect(added.out).toMatch(/· Name: .*\(https:\/\/meta\.linked\.archi\/archimate4\/element-shapes#ArchiMateElementShape\)/);

    sh('checkout', '-q', '-b', 'later');
    write('models/shop.ttl', versions['unnamed']!.replace('Portal', 'Web portal'));
    commit('Portal renamed');
    const already = await run('check', '--base', 'unnamed');
    expect(already.code).toBe(0);
    expect(already.out).toContain('1 violation already there where the branch started (not failed)');
    sh('checkout', '-q', 'main');
  }, 120_000);

  it('--shapes adds a folder’s shapes; a shapes file that names no graph is refused, by name, before any check', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'la-gram-git-shapes-'));
    const shapes = (header: string) =>
      `@prefix sh: <http://www.w3.org/ns/shacl#> .\n@prefix owl: <http://www.w3.org/2002/07/owl#> .\n${header}` +
      `<https://example.org/shapes#Described> a sh:NodeShape ; sh:targetClass <${AM4}ApplicationComponent> ;\n` +
      `  sh:property [ sh:path <http://purl.org/dc/terms/description> ; sh:minCount 1 ; sh:message "Every application component is described." ] .\n`;
    try {
      writeFileSync(join(dir, 'own.ttl'), shapes('<https://example.org/shapes> a owl:Ontology .\n'));
      const own = await run('check', 'models/shop.ttl', '--shapes', dir);
      expect(own.code).toBe(1);
      expect(own.out).toContain('Every application component is described. (https://example.org/shapes#Described)');

      writeFileSync(join(dir, 'own.ttl'), shapes(''));
      const unnamed = await run('check', 'models/shop.ttl', '--shapes', dir);
      expect(unnamed.code).toBe(2);
      expect(unnamed.out).toBe('');
      expect(unnamed.err).toContain('--shapes: own.ttl declares no owl:Ontology.');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }, 60_000);

  it('the shapes’ SPARQL-based rules are reported, not failed', async () => {
    const { code, out } = await run('check');
    expect(code).toBe(0);
    expect(out).toMatch(/from the shapes' SPARQL-based rules \(advisory\)/);
    expect(out).toMatch(/\(https:\/\/meta\.linked\.archi\/archimate4\/[a-z-]+shapes#\w+\)/);
  }, 60_000);

  it('IRIs outside the layout (DD-41) are reported, not failed; names given before it as legacy; a model la-gram makes has none', async () => {
    expect((await run('check', 'models/shop.ttl')).out).not.toContain('IRI layout');
    const app = await createApp({ assetMode: 'offline', validationDelayMs: 1e9, validation: 'inline' });
    await app.openModel(versions['base']!, 'shop.ttl');
    const ns = app.session.namespace()!.namespace;
    app.components.elementManager.createElement(AM4 + 'ApplicationComponent', app.session.modelIri!, { label: 'Old', iri: `${ns}element-0d8f2c64` });
    app.components.elementManager.createElement(AM4 + 'ApplicationComponent', app.session.modelIri!, { label: 'By hand', iri: `${ns}crm` });
    write('models/named.ttl', app.saveModel('turtle').text);
    try {
      const { code, out } = await run('check', 'models/named.ttl');
      expect(code).toBe(0);
      expect(out).toContain(
        [
          '  · IRI layout (DD-41), advisory:',
          '  ·   1 outside it, not model, graph/… or {kind}/{id}: crm',
          '  ·   1 named before it (legacy): element-0d8f2c64',
        ].join('\n'),
      );
    } finally {
      rmSync(join(repo, 'models/named.ttl'));
    }
  }, 60_000);
});

describe('la-gram-git diff', () => {
  it('the changes by element since the branch left main, as Markdown', async () => {
    sh('checkout', '-q', '-b', 'rename');
    write('models/shop.ttl', versions['renamed']!);
    commit('Billing becomes Invoicing');
    const { code, out } = await run('diff', 'main');
    sh('checkout', '-q', 'main');
    expect(code).toBe(0);
    expect(out).toContain(COMMENT_MARKER);
    expect(out).toContain('### `models/shop.ttl`');
    expect(out).toContain('**Changes by element:** 1 changed');
    expect(out).toContain('Name (en): “Billing” → “Invoicing”');
  }, 60_000);

  it('compares a model file whose path has letters outside ASCII, or a space', async () => {
    sh('checkout', '-q', '-b', 'other-letters');
    for (const path of ['models/café-menu.ttl', 'models/注文管理.ttl', 'models/shop floor.ttl']) write(path, versions['base']!);
    commit('Three models');
    const { code, out } = await run('diff', 'main');
    sh('checkout', '-q', 'main');
    expect(code).toBe(0);
    expect(out.match(/^### .*$/gm)).toEqual([
      '### `models/café-menu.ttl` (new)',
      '### `models/shop floor.ttl` (new)',
      '### `models/注文管理.ttl` (new)',
    ]);
  }, 60_000);

  it('where to comment, from the CI’s environment — or why not', () => {
    const event = join(repo, 'event.json');
    writeFileSync(event, JSON.stringify({ pull_request: { number: 12 } }));
    expect(commentTarget({ GITHUB_ACTIONS: 'true', GITHUB_TOKEN: 't', GITHUB_EVENT_PATH: event, GITHUB_REPOSITORY: 'acme/arch' })).toEqual({
      host: 'github', api: 'https://api.github.com', repository: 'acme/arch', number: 12, token: 't',
    });
    expect(commentTarget({ GITHUB_ACTIONS: 'true', GITHUB_EVENT_PATH: event })).toMatch(/GITHUB_TOKEN is not set/);
    expect(commentTarget({ GITLAB_CI: 'true', CI_MERGE_REQUEST_IID: '3', CI_PROJECT_ID: '42', CI_API_V4_URL: 'https://gitlab.example/api/v4', LA_GRAM_GIT_TOKEN: 'g' })).toEqual({
      host: 'gitlab', api: 'https://gitlab.example/api/v4', project: '42', iid: '3', token: 'g',
    });
    expect(commentTarget({ GITLAB_CI: 'true', CI_MERGE_REQUEST_IID: '3' })).toMatch(/LA_GRAM_GIT_TOKEN is not set/);
    expect(commentTarget({})).toMatch(/not running in GitHub Actions or GitLab CI/);
  });

  it('comments once, then updates its own comment — the token only in the header', async () => {
    const calls: Array<{ method: string; url: string; auth: string; body?: string }> = [];
    let existing: Array<{ id: number; body: string }> = [{ id: 1, body: 'someone else' }];
    const fetchFn = (async (url: string, init: RequestInit) => {
      calls.push({ method: init.method ?? 'GET', url, auth: (init.headers as Record<string, string>)['Authorization']!, ...(init.body ? { body: String(init.body) } : {}) });
      if ((init.method ?? 'GET') === 'GET') return new Response(JSON.stringify(existing), { status: 200 });
      return new Response('{}', { status: 201 });
    }) as typeof fetch;
    const target = { host: 'gitlab' as const, api: 'https://gitlab.example/api/v4', project: 'acme/arch', iid: '3', token: 'SECRET' };
    expect(await postComment(target, `${COMMENT_MARKER}\nfirst`, fetchFn)).toBe('commented on merge request !3');
    existing = [...existing, { id: 7, body: `${COMMENT_MARKER}\nfirst` }];
    expect(await postComment(target, `${COMMENT_MARKER}\nsecond`, fetchFn)).toBe('updated the comment on merge request !3');
    expect(calls.map((c) => `${c.method} ${c.url}`)).toEqual([
      'GET https://gitlab.example/api/v4/projects/acme%2Farch/merge_requests/3/notes?per_page=100&sort=desc',
      'POST https://gitlab.example/api/v4/projects/acme%2Farch/merge_requests/3/notes',
      'GET https://gitlab.example/api/v4/projects/acme%2Farch/merge_requests/3/notes?per_page=100&sort=desc',
      'PUT https://gitlab.example/api/v4/projects/acme%2Farch/merge_requests/3/notes/7',
    ]);
    expect(calls.every((c) => c.auth === 'Bearer SECRET' && !c.url.includes('SECRET') && !(c.body ?? '').includes('SECRET'))).toBe(true);
  });
});

describe('la-gram-git merge', () => {
  it('changes that do not meet: merged, as la-gram writes it', async () => {
    const theirs = versions['base']!.replace('"Portal"@en', '"Web portal"@en');
    const outcome = await mergeFiles(versions['base']!, versions['renamed']!, theirs, 'models/shop.ttl');
    expect(outcome.conflicts).toEqual([]);
    expect(outcome.text).toContain('"Invoicing"@en');
    expect(outcome.text).toContain('"Web portal"@en');
  }, 60_000);

  it('the same name changed on both sides: a conflict in words, the name as it was held', async () => {
    const theirs = versions['base']!.replace('"Billing"@en', '"Accounts"@en');
    const outcome = await mergeFiles(versions['base']!, versions['renamed']!, theirs, 'models/shop.ttl');
    expect(outcome.conflicts).toEqual(['Billing (Application Component) · Name (en) — changed differently on each side: ours “Invoicing”, theirs “Accounts”']);
    expect(outcome.text).toContain('"Billing"@en');
    expect(outcome.text).not.toMatch(/<<<<<<<|>>>>>>>/);
  }, 60_000);

  /** A new model in which Billing serves Portal, made as la-gram makes it. */
  async function servingModel() {
    const app = await createApp({ assetMode: 'offline', validationDelayMs: 1e9, validation: 'inline' });
    const { modelIri } = app.newModel('Shop');
    const element = (label: string) => app.components.elementManager.createElement(AM4 + 'ApplicationComponent', modelIri, { label }).value;
    const billing = element('Billing');
    const portal = element('Portal');
    const serving = app.components.relationshipManager.createQualifiedRelationship!({ typeIri: AM4 + 'Serving', sourceIri: billing, targetIri: portal }).iri;
    return { app, modelIri, element, billing, portal, serving };
  }

  it('a line reconnected at its source on one side and at its target on the other: one conflict, naming both ends of each side’s line', async () => {
    const { app, modelIri, billing, portal, serving } = await servingModel();
    const { viewManager: views, store } = app.components;
    const view = views.createView('Diagram', undefined, { label: 'Main', modelIri }).value;
    // Billing and Portal are each placed twice, and the line is drawn between their first placements.
    const place = (element: string, x: number, y: number, another: boolean) =>
      views.addElementToView(view, element, { x, y, width: 120, height: 55 }, { another });
    const billing1 = place(billing, 0, 0, false);
    const billing2 = place(billing, 0, 200, true);
    const portal1 = place(portal, 300, 0, false);
    const portal2 = place(portal, 300, 200, true);
    const line = views.addRelationshipToView(view, serving, undefined, { sourceNodeIri: billing1, targetNodeIri: portal1 })!;
    const end = (predicate: string, node: string) =>
      DataFactory.quad(DataFactory.namedNode(line), DataFactory.namedNode(predicate), DataFactory.namedNode(node)) as never;
    const moveEnd = (predicate: string, from: string, to: string) => {
      store.removeQuads([end(predicate, from)]);
      store.addQuads([end(predicate, to)]);
    };
    const base = app.saveModel('turtle').text;
    moveEnd(IRI.visSource, billing1, billing2);
    const ours = app.saveModel('turtle').text;
    moveEnd(IRI.visSource, billing2, billing1);
    moveEnd(IRI.visTarget, portal1, portal2);
    const theirs = app.saveModel('turtle').text;

    const outcome = await mergeFiles(base, ours, theirs, 'models/shop.ttl');
    // la-gram-git names a diagram's nodes and lines by their IRIs and classes.
    const node = (iri: string) => `${iri} (ArchNode)`;
    expect(outcome.conflicts).toEqual([
      `${line} (Link) · the shapes the line is drawn between — changed differently on each side: ours ${node(billing2)} → ${node(portal1)}, theirs ${node(billing1)} → ${node(portal2)}`,
    ]);
  }, 60_000);

  it('a relationship given another source on one side and another target on the other: a conflict naming both ends of each side’s version', async () => {
    const { app, element, billing, portal, serving } = await servingModel();
    const relationships = app.components.relationshipManager;
    const crm = element('CRM');
    const base = app.saveModel('turtle').text;
    relationships.reconnectRelationship!(serving, crm, portal);
    const ours = app.saveModel('turtle').text;
    relationships.reconnectRelationship!(serving, billing, crm);
    const theirs = app.saveModel('turtle').text;

    const outcome = await mergeFiles(base, ours, theirs, 'models/shop.ttl');
    expect(outcome.conflicts).toEqual([
      `${serving} (Serving) · Source — changed differently on each side: ours CRM (Application Component) → Portal (Application Component), theirs Billing (Application Component) → CRM (Application Component)`,
    ]);
  }, 60_000);

  it('a model moved to another namespace on one side: the other side’s change is moved after it (DD-41, S7); moved apart, not merged', async () => {
    const movedTo = async (namespace: string) => {
      const app = await createApp({ assetMode: 'offline', validationDelayMs: 1e9, validation: 'inline' });
      await app.openModel(versions['base']!, 'shop.ttl');
      app.setModelNamespace(namespace);
      return app.saveModel('turtle').text;
    };
    const before = /^@prefix m: <([^>]+)>/m.exec(versions['base']!)![1]!;
    const moved = await movedTo('https://acme.com/ea/shop/');
    const dir = mkdtempSync(join(tmpdir(), 'la-gram-git-moved-'));
    const at = (name: string, body: string) => (writeFileSync(join(dir, name), body), join(dir, name));

    for (const [ours, theirs, by] of [[moved, versions['renamed']!, 'ours'], [versions['renamed']!, moved, 'theirs']] as const) {
      const merged = await run('merge', at('base', versions['base']!), at('ours', ours), at('theirs', theirs), 'models/shop.ttl');
      expect(merged.code).toBe(0);
      expect(merged.err).toContain(`la-gram-git: models/shop.ttl: ${by} moved the model to https://acme.com/ea/shop/;`);
      const text = readFileSync(join(dir, 'ours'), 'utf8');
      expect(text).toContain('"Invoicing"@en');
      expect(text).toContain('@prefix m: <https://acme.com/ea/shop/>.');
      expect(text).not.toContain(before);
    }

    const elsewhere = await movedTo('https://acme.com/ea/store/');
    const refused = await run('merge', at('base', versions['base']!), at('ours', moved), at('theirs', elsewhere), 'models/shop.ttl');
    expect(refused.code).toBe(1);
    expect(refused.err).toContain(
      'models/shop.ttl was not merged: Both sides moved the model, ours to https://acme.com/ea/shop/ and theirs to https://acme.com/ea/store/',
    );
    expect(readFileSync(join(dir, 'ours'), 'utf8')).toBe(moved);
    rmSync(dir, { recursive: true, force: true });
  }, 120_000);

  it('a file that is not a model — an ontology, a shapes file — is merged as Git merges text', async () => {
    const lines = ['A', 'B', 'C', 'D', 'E'].map((x) => `ex:${x} a ex:Class .`);
    const text = (change: Record<number, string>) =>
      `@prefix ex: <https://example.org/ex#> .\n${lines.map((l, i) => change[i] ?? l).join('\n')}\n`;
    const files = (ours: string, theirs: string) => {
      const dir = mkdtempSync(join(tmpdir(), 'la-gram-git-merge-'));
      const at = (name: string, body: string) => (writeFileSync(join(dir, name), body), join(dir, name));
      return { base: at('base', text({})), ours: at('ours', ours), theirs: at('theirs', theirs), dir };
    };

    const apart = files(text({ 0: 'ex:A a ex:Thing .' }), text({ 4: 'ex:E a ex:Thing .' }));
    const merged = await run('merge', apart.base, apart.ours, apart.theirs, 'ontology/extra.ttl');
    expect(merged.code).toBe(0);
    expect(readFileSync(apart.ours, 'utf8')).toBe(text({ 0: 'ex:A a ex:Thing .', 4: 'ex:E a ex:Thing .' }));

    const met = files(text({ 2: 'ex:C a ex:Thing .' }), text({ 2: 'ex:C a ex:Other .' }));
    const conflicted = await run('merge', met.base, met.ours, met.theirs, 'ontology/extra.ttl');
    expect(conflicted.code).toBe(1);
    expect(conflicted.err).toContain('ontology/extra.ttl is not a la-gram model, so it was merged as text: 1 conflict');
    expect(readFileSync(met.ours, 'utf8')).toMatch(/<<<<<<< ours\nex:C a ex:Thing \.\n=======\nex:C a ex:Other \.\n>>>>>>> theirs/);
    for (const { dir } of [apart, met]) rmSync(dir, { recursive: true, force: true });
  }, 60_000);
});

describe('la-gram-git, of a concept typed with a class beside its type (Req 2.28)', () => {
  /**
   * A depot whose concepts are each of two classes of the model's own beside their type. Written by hand: each is
   * before the type of some and after that of others, one sorts before the types and one after, and a store gives a
   * concept's types in an order of its own.
   */
  const depot = readFileSync(join(__dirname, '../../__tests__/fixtures/class-beside-type.ttl'), 'utf8');

  it('diff names it by its type: an element’s after its name, a relationship without a name by its class', async () => {
    sh('checkout', '-q', '-b', 'depot');
    write('models/depot.ttl', depot);
    commit('A depot');
    const { code, out } = await run('diff', 'main');
    sh('checkout', '-q', 'main');
    expect(code).toBe(0);
    expect(out).toContain('### `models/depot.ttl` (new)');
    expect(out).toContain('- ➕ **Scanner** _Equipment_ — added');
    expect(out).toContain('- ➕ **Sorting hall** _Facility_ — added');
    expect(out).toContain('- ➕ **Sort parcels** _Process_ — added');
    expect(out).toContain('- ➕ **Assignment** Scanner → Sort parcels — added');
  }, 60_000);

  it('a conflict names it by its type', async () => {
    const renamed = (scanner: string, hall: string, sorting: string) =>
      depot.replace('"Scanner"@en', `"${scanner}"@en`).replace('"Sorting hall"@en', `"${hall}"@en`).replace('"Sort parcels"@en', `"${sorting}"@en`);
    const outcome = await mergeFiles(depot, renamed('Hand scanner', 'Hall A', 'Sort by hand'), renamed('Belt scanner', 'Hall B', 'Sort by belt'), 'models/depot.ttl');
    expect([...outcome.conflicts].sort()).toEqual([
      'Scanner (Equipment) · Name (en) — changed differently on each side: ours “Hand scanner”, theirs “Belt scanner”',
      'Sort parcels (Process) · Name (en) — changed differently on each side: ours “Sort by hand”, theirs “Sort by belt”',
      'Sorting hall (Facility) · Name (en) — changed differently on each side: ours “Hall A”, theirs “Hall B”',
    ]);
  }, 60_000);
});

describe('la-gram-git init', () => {
  it('github: the workflow; gitlab: the job, beside a .gitlab-ci.yml that is there; nothing overwritten', async () => {
    expect((await run('init', 'github')).out).toContain('Wrote .github/workflows/la-gram-git.yml');
    expect(readFileSync(join(repo, '.github/workflows/la-gram-git.yml'), 'utf8')).toContain('la-gram-git@0 check --base');
    expect((await run('init', 'github')).out).toContain('is there already: left as it is.');
    writeFileSync(join(repo, '.gitlab-ci.yml'), 'stages: [test]\n');
    const gitlab = await run('init', 'gitlab');
    expect(gitlab.out).toContain('Wrote la-gram-git.gitlab-ci.yml beside your .gitlab-ci.yml');
    expect(readFileSync(join(repo, '.gitlab-ci.yml'), 'utf8')).toBe('stages: [test]\n');
    expect(existsSync(join(repo, 'la-gram-git.gitlab-ci.yml'))).toBe(true);
  });

  it('merge-driver: the model files routed to it in .gitattributes, the driver defined in this clone', async () => {
    const { out } = await run('init', 'merge-driver');
    expect(out).toContain('Added 6 lines to .gitattributes');
    expect(readFileSync(join(repo, '.gitattributes'), 'utf8')).toContain('*.ttl merge=la-gram-git');
    expect(sh('config', 'merge.la-gram-git.driver').trim()).toBe('la-gram-git merge %O %A %B %P');
    expect((await run('init', 'merge-driver')).out).toContain('.gitattributes routes the model files already.');
  });

  it('no command, or a wrong one: the usage, and 2', async () => {
    expect((await run()).code).toBe(2);
    const wrong = await run('frobnicate');
    expect([wrong.code, wrong.err]).toEqual([2, 'la-gram-git: No command "frobnicate".\n`la-gram-git --help` lists the commands.']);
  });
});

describe('la-gram-git --metamodels <folder> (Req 20.11)', () => {
  /**
   * A repository whose models are on metamodels la-gram-git does not bundle, their documents in a folder of it. Acme
   * has a prefix of its own, a type, and a budget held to one amount, never below zero; a Ledger model is described.
   */
  const ACME = 'https://acme.example/ea/metamodel#Acme';
  const ACME_ONTO = 'https://acme.example/ea/onto#';
  const LEDGER = 'https://ledger.example/metamodel#Ledger';
  /** A metamodel neither the folder nor the bundle has. */
  const ELSEWHERE = 'https://elsewhere.example/metamodel#Elsewhere';
  const XSD_INTEGER = 'http://www.w3.org/2001/XMLSchema#integer';
  const HEAD = [
    '@prefix arch: <https://meta.linked.archi/core#> .',
    '@prefix owl: <http://www.w3.org/2002/07/owl#> .',
    '@prefix rdfs: <http://www.w3.org/2000/01/rdf-schema#> .',
    '@prefix sh: <http://www.w3.org/ns/shacl#> .',
    '@prefix skos: <http://www.w3.org/2004/02/skos/core#> .',
    '@prefix vann: <http://purl.org/vocab/vann/> .',
    '',
  ].join('\n');
  const documents: Record<string, string> = {
    'acme/metamodel.ttl': `${HEAD}<https://acme.example/ea/metamodel#> a owl:Ontology .
<${ACME}> a arch:Metamodel ; skos:prefLabel "Acme Metamodel"@en ;
  arch:modelConcepts <${ACME_ONTO}> ; arch:formalRules <https://acme.example/ea/shapes#> .
`,
    'acme/onto.ttl': `${HEAD}<https://acme.example/ea/onto> a owl:Ontology ;
  vann:preferredNamespacePrefix "acme" ; vann:preferredNamespaceUri "${ACME_ONTO}" .
<${ACME_ONTO}Squad> a owl:Class ; rdfs:subClassOf arch:Element ; rdfs:label "Delivery team"@en .
<${ACME_ONTO}budget> a owl:DatatypeProperty ; rdfs:label "Annual budget"@en .
`,
    'acme/rules/shapes.ttl': `${HEAD}<https://acme.example/ea/shapes> a owl:Ontology .
<https://acme.example/ea/shapes#SquadShape> a sh:NodeShape ; sh:targetClass <${ACME_ONTO}Squad> ;
  sh:property [ sh:path <${ACME_ONTO}budget> ; sh:maxCount 1 ; sh:minInclusive 0 ; sh:message "A budget is one amount, never below zero."@en ] .
`,
    'ledger/metamodel.ttl': `${HEAD}<https://ledger.example/metamodel> a owl:Ontology .
<${LEDGER}> a arch:Metamodel ; skos:prefLabel "Ledger"@en ;
  arch:modelConcepts <https://ledger.example/onto#> ; arch:formalRules <https://ledger.example/shapes#> .
`,
    'ledger/onto.ttl': `${HEAD}<https://ledger.example/onto> a owl:Ontology .
<https://ledger.example/onto#Account> a owl:Class ; rdfs:subClassOf arch:Element ; rdfs:label "Account"@en .
`,
    'ledger/shapes.ttl': `${HEAD}<https://ledger.example/shapes> a owl:Ontology .
<https://ledger.example/shapes#Described> a sh:NodeShape ; sh:targetClass arch:Model ;
  sh:property [ sh:path <http://purl.org/dc/terms/description> ; sh:minCount 1 ; sh:message "Every ledger model is described."@en ] .
`,
  };
  /** The Acme model as la-gram writes it, Payments's budget as it is in each. */
  const acme: Record<'base' | 'ours' | 'theirs' | 'negative' | 'elsewhere', string> = { base: '', ours: '', theirs: '', negative: '', elsewhere: '' };
  let at = '';
  const git = (...args: string[]) => execFileSync('git', args, { cwd: at, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  const put = (path: string, text: string) => {
    mkdirSync(join(at, path, '..'), { recursive: true });
    writeFileSync(join(at, path), text);
  };
  const commitHere = (message: string) => {
    git('add', '-A');
    git('commit', '-q', '-m', message);
  };

  beforeAll(async () => {
    // The models are written as la-gram writes them with the documents uploaded.
    const on = async (metamodel: string) => {
      const uploadStore = new MemoryUploadStore();
      await uploadStore.put(newStoredUpload(Object.entries(documents).map(([path, text]) => ({ path: `metamodels/${path}`, text }))));
      return createApp({ assetMode: 'offline', validationDelayMs: 1e9, validation: 'inline', uploadStore, metamodels: [metamodel] });
    };
    const app = await on(ACME);
    const { modelIri } = app.newModel('Delivery');
    const { elementManager, store } = app.components;
    const squad = DataFactory.namedNode(elementManager.createElement(ACME_ONTO + 'Squad', modelIri, { label: 'Payments' }).value);
    const budget = DataFactory.namedNode(ACME_ONTO + 'budget');
    const withBudget = (amount: number) => {
      store.removeQuads(store.getQuads(squad as never, budget as never, null));
      store.addQuads([DataFactory.quad(squad, budget, DataFactory.literal(String(amount), DataFactory.namedNode(XSD_INTEGER))) as never]);
      return app.saveModel('turtle').text;
    };
    acme.base = withBudget(120000);
    acme.ours = withBudget(150000);
    acme.theirs = withBudget(90000);
    acme.negative = withBudget(-5);
    withBudget(120000);
    store.addQuads([DataFactory.quad(DataFactory.namedNode(modelIri), DataFactory.namedNode(IRI.modelConformsToMetamodel), DataFactory.namedNode(ELSEWHERE)) as never]);
    acme.elsewhere = app.saveModel('turtle').text;
    const ledger = await on(LEDGER);
    ledger.newModel('Accounts');

    at = mkdtempSync(join(tmpdir(), 'la-gram-git-metamodels-'));
    git('init', '-q', '-b', 'main');
    git('config', 'user.email', 'test@example.org');
    git('config', 'user.name', 'Test');
    git('config', 'commit.gpgsign', 'false');
    for (const [path, text] of Object.entries(documents)) put(`metamodels/${path}`, text);
    put('models/delivery.ttl', acme.base);
    put('models/accounts.ttl', ledger.saveModel('turtle').text);
    commitHere('Delivery and accounts');
  }, 120_000);

  afterAll(() => {
    if (at) rmSync(at, { recursive: true, force: true });
  });

  it('check: each model validated with the metamodels it declares, from the folder, and no other there', async () => {
    expect(acme.base).toContain(`@prefix acme: <${ACME_ONTO}>`);
    const delivery = await runIn(at, 'check', 'models/delivery.ttl', '--metamodels', 'metamodels');
    expect(delivery.code).toBe(0);
    expect(delivery.out).toContain('✓ models/delivery.ttl');
    expect(delivery.out).toContain(`  · validated with ${ACME} from metamodels`);
    expect(delivery.out).not.toContain('Every ledger model is described.');
    const accounts = await runIn(at, 'check', 'models/accounts.ttl', '--metamodels=metamodels');
    expect(accounts.code).toBe(1);
    expect(accounts.out).toContain('Every ledger model is described.');
    expect(accounts.out).toContain(`  · validated with ${LEDGER} from metamodels`);
  }, 60_000);

  it('check without the folder: the file fails, the metamodel it lacks named as the likely reason', async () => {
    const { code, out } = await runIn(at, 'check', 'models/delivery.ttl');
    expect(code).toBe(1);
    expect(out).toMatch(/^ {4}not as la-gram writes it \(from line \d+\), likely because /m);
    expect(out).toContain(
      `, likely because la-gram-git does not have ${ACME}: give its documents with --metamodels <folder>; \`la-gram-git fix models/delivery.ttl\` writes its names in full`,
    );
    expect(out).toContain(`  · validated without ${ACME}: la-gram-git does not have it`);
  }, 60_000);

  it('a declared metamodel in neither the folder nor the bundle: validated without it, and said, as before', async () => {
    put('models/delivery.ttl', acme.elsewhere);
    try {
      const { code, out } = await runIn(at, 'check', 'models/delivery.ttl', '--metamodels', 'metamodels');
      expect(code).toBe(0);
      expect(out).toContain(`  · validated with ${ACME} from metamodels\n  · validated without ${ELSEWHERE}: la-gram-git does not have it`);
    } finally {
      put('models/delivery.ttl', acme.base);
    }
  }, 60_000);

  it('a rule of the folder’s shapes broken: fails, in the shape’s words', async () => {
    put('models/delivery.ttl', acme.negative);
    try {
      const { code, out } = await runIn(at, 'check', 'models/delivery.ttl', '--metamodels', 'metamodels');
      expect(code).toBe(1);
      expect(out).toContain(
        '    Payments (Delivery team) · Annual budget: A budget is one amount, never below zero. (https://acme.example/ea/shapes#SquadShape)',
      );
    } finally {
      put('models/delivery.ttl', acme.base);
    }
  }, 60_000);

  it('fix: with the folder, the file is left as it is; without it, its names are written in full, and that is said', async () => {
    expect((await runIn(at, 'fix', 'models/delivery.ttl', '--metamodels', 'metamodels')).out).toBe('Every model file is as la-gram writes it.');
    const without = await runIn(at, 'fix', 'models/delivery.ttl');
    expect(without.out).toContain('Rewrote models/delivery.ttl');
    expect(without.err).toBe(`models/delivery.ttl: written without ${ACME}: la-gram-git does not have it`);
    const inFull = readFileSync(join(at, 'models/delivery.ttl'), 'utf8');
    expect(inFull).not.toContain('@prefix acme:');
    expect(inFull).toContain(`<${ACME_ONTO}Squad>`);
    // The folder given again, the prefixes are written again.
    expect((await runIn(at, 'fix', '--metamodels', 'metamodels')).out).toContain('Rewrote models/delivery.ttl');
    expect(readFileSync(join(at, 'models/delivery.ttl'), 'utf8')).toBe(acme.base);
  }, 60_000);

  it('merge: with the folder, its rules hold — a budget changed on both sides conflicts; without, both kept, and that is said', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'la-gram-git-merge-'));
    const file = (name: string, body: string) => (writeFileSync(join(dir, name), body), join(dir, name));
    try {
      // As Git runs the driver `init merge-driver --metamodels` defines: the option before the four files.
      const given = await runIn(at, 'merge', '--metamodels', 'metamodels', file('base', acme.base), file('ours', acme.ours), file('theirs', acme.theirs), 'models/delivery.ttl');
      expect(given.code).toBe(1);
      expect(given.err).toContain('  Payments (Delivery team) · Annual budget — changed differently on each side: ours “150000”, theirs “90000”');
      expect(given.err).not.toContain('written without');
      expect(readFileSync(join(dir, 'ours'), 'utf8')).toBe(acme.base);

      const without = await runIn(at, 'merge', file('base', acme.base), file('ours', acme.ours), file('theirs', acme.theirs), 'models/delivery.ttl');
      expect(without.code).toBe(0);
      expect(without.err).toBe(
        `la-gram-git: models/delivery.ttl: written without ${ACME}: la-gram-git does not have it, so its rules for single values and counts were not applied.`,
      );
      const merged = readFileSync(join(dir, 'ours'), 'utf8');
      expect(merged).toContain('150000');
      expect(merged).toContain('90000');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }, 60_000);

  it('diff: the changes in the words of the folder’s metamodels', async () => {
    git('checkout', '-q', '-b', 'budget');
    put('models/delivery.ttl', acme.ours);
    commitHere('A bigger budget');
    const { code, out } = await runIn(at, 'diff', 'main', '--metamodels', 'metamodels');
    git('checkout', '-q', 'main');
    expect(code).toBe(0);
    // One budget, changed — not one added and one removed, as without the folder's rule of one value.
    expect(out).toContain('- ✏️ **Payments** _Delivery team_\n  - Annual budget: 120000 → 150000\n');
  }, 60_000);

  it('a path that is no folder, or a document in it that does not parse: refused by its path, before anything is read or written', async () => {
    const file = await runIn(at, 'check', '--metamodels', 'models/delivery.ttl');
    expect([file.code, file.out, file.err]).toEqual([
      2,
      '',
      'la-gram-git: --metamodels takes a folder: models/delivery.ttl is not one.\n`la-gram-git --help` lists the commands.',
    ]);
    put('metamodels/acme/broken.ttl', '<https://acme.example/ea/x> a ');
    try {
      for (const command of [['check'], ['fix'], ['diff', 'main'], ['merge', 'b', 'o', 't', 'models/delivery.ttl'], ['init', 'merge-driver']]) {
        const broken = await runIn(at, ...command, '--metamodels', 'metamodels');
        expect([broken.code, broken.out]).toEqual([2, '']);
        expect(broken.err).toMatch(/^la-gram-git: --metamodels: metamodels\/acme\/broken\.ttl does not parse: /);
      }
      expect(existsSync(join(at, '.gitattributes'))).toBe(false);
    } finally {
      rmSync(join(at, 'metamodels/acme/broken.ttl'));
    }
  }, 60_000);

  it('init: the folder, from the repository’s top, in the CI file’s check and diff lines and in the merge driver', async () => {
    const models = join(at, 'models');
    expect((await runIn(models, 'init', 'github', '--metamodels', '../metamodels')).out).toContain('Wrote .github/workflows/la-gram-git.yml');
    const workflow = readFileSync(join(at, '.github/workflows/la-gram-git.yml'), 'utf8');
    expect(workflow).toContain('la-gram-git@0 check --base "origin/${{ github.base_ref }}" --metamodels metamodels\n');
    expect(workflow).toContain('la-gram-git@0 diff "origin/${{ github.base_ref }}" --comment --metamodels metamodels\n');
    expect((await runIn(at, 'init', 'github', '--metamodels', 'metamodels')).out).toBe(
      '.github/workflows/la-gram-git.yml is there already: left as it is. Add --metamodels metamodels to its check and diff lines.',
    );

    expect((await runIn(at, 'init', 'gitlab', '--metamodels', 'metamodels')).out).toContain('Wrote .gitlab-ci.yml');
    expect(readFileSync(join(at, '.gitlab-ci.yml'), 'utf8').match(/la-gram-git@0 (check|diff) .* --metamodels metamodels$/gm)).toHaveLength(2);

    const driver = await runIn(models, 'init', 'merge-driver', '--metamodels', '../metamodels');
    expect(driver.out).toContain(
      "Defined the la-gram-git merge driver in this clone's Git configuration, with the metamodels in metamodels; each clone runs `la-gram-git init merge-driver --metamodels metamodels` once",
    );
    expect(git('config', 'merge.la-gram-git.driver').trim()).toBe('la-gram-git merge --metamodels metamodels %O %A %B %P');
  }, 60_000);

  it('init: a folder outside the repository, or one whose path a command line could read otherwise, is refused', async () => {
    const outside = mkdtempSync(join(tmpdir(), 'la-gram-git-outside-'));
    mkdirSync(join(at, 'meta models'));
    try {
      const away = await runIn(at, 'init', 'merge-driver', '--metamodels', outside);
      expect([away.code, away.out]).toEqual([2, '']);
      expect(away.err).toBe(`la-gram-git: --metamodels: ${outside} is outside the repository; a merge driver and a CI job find the folder from the repository's top.`);
      const spaced = await runIn(at, 'init', 'merge-driver', '--metamodels', 'meta models');
      expect([spaced.code, spaced.out]).toEqual([2, '']);
      expect(spaced.err).toContain('so its path has letters, digits, ".", "_", "-" and "/" only, not "meta models".');
    } finally {
      rmSync(outside, { recursive: true, force: true });
      rmSync(join(at, 'meta models'), { recursive: true, force: true });
    }
  }, 60_000);
});
