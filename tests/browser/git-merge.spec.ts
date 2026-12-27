/**
 * Two la-gram clients saving the same bound file (the Git collaboration plan,
 * Phase 1): the second save is refused, *Merge with the newer version* combines
 * the two, and the commit lands on the same branch — no new branch. Then a real
 * conflict, chosen in the Conflicts tab and saved. Then review (Phase 2): a
 * save to a new branch, the pull request it offers, described by element, and
 * the History tab's Git commits and the branch against main. Then a concept's
 * history (Req 18.33): *Show history* on a shape, the commits that changed its
 * element read from Git, and a link to a version, opened as that version, bound
 * to no branch (Req 18.34).
 *
 * Each client is a browser context of its own (its own storage, its own token).
 * GitHub's API is played by a repository in this process, answered through
 * Playwright's routes: no real host, no real token.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import type { Page, Route } from 'playwright';
import { startStaticServer, type StaticServer } from './static-server.js';
import { openSession, waitForAppReady, WEB_DIST, type BrowserSession } from './harness.js';
import { isVisible, openTab, tabSelector } from './shell.mjs';

const COMPONENT = 'https://meta.linked.archi/archimate4/onto#ApplicationComponent';
const PREF_LABEL = 'http://www.w3.org/2004/02/skos/core#prefLabel';
const PATH = 'models/shop.trig';
const TOKEN = 'github_pat_FAKE_for_tests_only';

/** GitHub's API for one repository and one file, in memory: branches, commits with their parents, pull requests. */
class FakeGitHub {
  readonly commits = new Map<string, { text: string; parent?: string; message: string; date: string }>();
  readonly branches = new Map<string, string>();
  readonly pulls: Array<{ number: number; title: string; body: string; head: string; base: string }> = [];
  refusals = 0;
  branchesMade = 0;
  readonly reads = { heads: 0, files: 0, history: 0, patches: 0 };
  readonly headReaders = new Map<Page, number>();
  private n = 0;

  /** main's head. */
  get head(): string {
    return this.branches.get('main') ?? '';
  }

  blob(text: string): string {
    let h = 7;
    for (const ch of text) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
    return `blob${text.length}x${h}`;
  }

  /** A colleague pushes on main while an editor is open. */
  push(text: string): string {
    // An `f` after the number: padded alone, `remote1` and `remote10` would be one id, and their parents a cycle.
    const commit = `remote${++this.n}f`.padEnd(40, '0');
    this.commits.set(commit, { text, parent: this.head, message: 'Colleague update', date: new Date(Date.UTC(2026, 10, 17, 9, this.n)).toISOString() });
    this.branches.set('main', commit);
    return commit;
  }

  /** The file on a branch (main when none is named), or at a commit. */
  file(ref = 'main'): string {
    return this.commits.get(this.branches.get(ref) ?? ref)?.text ?? '';
  }

  private ancestors(ref: string): string[] {
    const out: string[] = [];
    for (let c: string | undefined = this.branches.get(ref) ?? ref; c && this.commits.has(c); c = this.commits.get(c)!.parent) out.push(c);
    return out;
  }

  /** The commits that changed the file on a branch, newest first: what `GET /commits` answers. */
  history(ref = 'main'): string[] {
    return this.ancestors(ref).filter((c) => {
      const { text, parent } = this.commits.get(c)!;
      return !parent || this.commits.get(parent)!.text !== text;
    });
  }

  readonly handle = async (route: Route): Promise<void> => {
    const request = route.request();
    const url = new URL(request.url());
    const method = request.method();
    const headers = {
      'access-control-allow-origin': '*',
      'access-control-allow-headers': '*',
      'access-control-allow-methods': 'GET, PUT, POST, PATCH, OPTIONS',
      'content-type': 'application/json',
    };
    const reply = (status: number, body?: unknown) =>
      route.fulfill({ status, headers, body: body === undefined ? '' : JSON.stringify(body) });
    if (method === 'OPTIONS') return reply(204);
    const at = decodeURIComponent(url.pathname.replace(/^\/repos\/acme\/arch/, ''));
    const body = () => JSON.parse(request.postData() ?? '{}') as Record<string, unknown>;
    if (method === 'GET' && at === '') return reply(200, { default_branch: 'main' });
    if (method === 'GET' && at.startsWith('/branches/')) {
      this.reads.heads++;
      const page = request.frame().page();
      this.headReaders.set(page, (this.headReaders.get(page) ?? 0) + 1);
      const head = this.branches.get(at.slice('/branches/'.length));
      return head ? reply(200, { commit: { sha: head } }) : reply(404, { message: 'Branch not found' });
    }
    if (at === `/contents/${PATH}` && method === 'GET') {
      this.reads.files++;
      const ref = url.searchParams.get('ref') ?? 'main';
      const text = this.commits.get(this.branches.get(ref) ?? ref)?.text;
      if (text === undefined) return reply(404, { message: 'Not Found' });
      // The raw media type: the text as it is, as GitHub gives it up to 100 MB.
      if ((request.headers()['accept'] ?? '').includes('raw')) {
        return route.fulfill({ status: 200, headers: { ...headers, 'content-type': 'text/plain; charset=utf-8' }, body: text });
      }
      return reply(200, { type: 'file', sha: this.blob(text), size: text.length, encoding: 'base64', content: Buffer.from(text).toString('base64') });
    }
    if (at === `/contents/${PATH}` && method === 'PUT') {
      const { sha, content, branch, message } = body() as { sha?: string; content: string; branch: string; message: string };
      const head = this.branches.get(branch);
      const current = head ? this.blob(this.commits.get(head)!.text) : undefined;
      if (sha !== current) {
        this.refusals++;
        return reply(409, { message: `${PATH} does not match ${sha}` });
      }
      const text = Buffer.from(content, 'base64').toString('utf8');
      // An `f` after the number, as in `push`: `c1` and `c10` would otherwise be one id. Hex, as a link to a version
      // needs (`src/git/link.ts`).
      const commit = `c${++this.n}f`.padEnd(40, '0');
      this.commits.set(commit, { text, ...(head ? { parent: head } : {}), message, date: new Date(Date.UTC(2026, 10, 5, 9, this.n)).toISOString() });
      this.branches.set(branch, commit);
      return reply(sha ? 200 : 201, { content: { sha: this.blob(text) }, commit: { sha: commit, html_url: `https://github.com/acme/arch/commit/${commit}` } });
    }
    if (at === '/git/refs' && method === 'POST') {
      const { ref, sha } = body() as { ref: string; sha: string };
      this.branchesMade++;
      this.branches.set(ref.replace(/^refs\/heads\//, ''), sha);
      return reply(201, { ref, object: { sha } });
    }
    if (at === '/commits' && method === 'GET') {
      this.reads.history++;
      const changed = this.history(url.searchParams.get('sha') ?? 'main');
      return reply(
        200,
        changed.map((c) => {
          const { parent, message, date } = this.commits.get(c)!;
          return { sha: c, html_url: `https://github.com/acme/arch/commit/${c}`, parents: parent ? [{ sha: parent }] : [], commit: { message, author: { name: 'Tester', date } } };
        }),
      );
    }
    if (at.startsWith('/commits/') && method === 'GET') {
      // One commit, with the file's patch: every line removed and added again, in one hunk.
      this.reads.patches++;
      const sha = at.slice('/commits/'.length);
      const commit = this.commits.get(sha);
      if (!commit) return reply(404, { message: 'No commit found' });
      const before = commit.parent ? this.commits.get(commit.parent)!.text : undefined;
      if (before === commit.text) return reply(200, { sha, files: [] });
      const { patch, additions, deletions } = wholeFilePatch(before ?? '', commit.text);
      return reply(200, { sha, files: [{ filename: PATH, status: before === undefined ? 'added' : 'modified', additions, deletions, patch }] });
    }
    if (at.startsWith('/compare/') && method === 'GET') {
      const [a, b] = at.slice('/compare/'.length).split('...');
      const ofA = new Set(this.ancestors(a!));
      return reply(200, { merge_base_commit: { sha: this.ancestors(b!).find((c) => ofA.has(c)) } });
    }
    if (at === '/pulls' && method === 'GET') {
      const head = (url.searchParams.get('head') ?? '').replace(/^acme:/, '');
      const base = url.searchParams.get('base');
      const open = this.pulls.filter((p) => p.head === head && p.base === base);
      return reply(200, open.map((p) => ({ number: p.number, title: p.title, html_url: `https://github.com/acme/arch/pull/${p.number}`, head: { ref: p.head }, base: { ref: p.base } })));
    }
    if (at === '/pulls' && method === 'POST') {
      const { title, head, base, body: text } = body() as { title: string; head: string; base: string; body: string };
      const pull = { number: this.pulls.length + 1, title, body: text, head, base };
      this.pulls.push(pull);
      return reply(201, { number: pull.number, title, html_url: `https://github.com/acme/arch/pull/${pull.number}`, head: { ref: head }, base: { ref: base } });
    }
    return reply(404, { message: `Not Found: ${method} ${at}` });
  };
}

/** A patch as GitHub gives one, without its last newline: one hunk, each line of `before` removed and each of `after` added. */
function wholeFilePatch(before: string, after: string): { patch: string; additions: number; deletions: number } {
  const split = (text: string) => (text === '' ? [] : (text.endsWith('\n') ? text.slice(0, -1) : text).split('\n'));
  const [old, now] = [split(before), split(after)];
  const lines = [`@@ -${old.length ? 1 : 0},${old.length} +${now.length ? 1 : 0},${now.length} @@`];
  const add = (sign: string, list: string[], text: string) =>
    list.forEach((line, i) => lines.push(`${sign}${line}`, ...(i === list.length - 1 && !text.endsWith('\n') ? ['\\ No newline at end of file'] : [])));
  add('-', old, before);
  add('+', now, after);
  return { patch: lines.join('\n'), additions: now.length, deletions: old.length };
}

let server: StaticServer;
const sessions: BrowserSession[] = [];
const github = new FakeGitHub();

async function until(fn: () => Promise<boolean>, what: string, timeoutMs = 15_000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (await fn()) return;
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error(`timed out waiting for ${what}`);
}

/** A client: a browser context of its own, the fake GitHub behind it — or another repository, `host`. */
async function client(query = '', host: FakeGitHub = github): Promise<Page> {
  const session = await openSession();
  sessions.push(session);
  await session.context.route('https://api.github.com/**', host.handle);
  await session.page.goto(`${server.baseUrl}/index.html${query}`, { waitUntil: 'load' });
  await waitForAppReady(session.page);
  return session.page;
}

/** Run a File-menu entry of the Git module without waiting: its dialogs are answered after. */
async function run(page: Page, entry: string): Promise<void> {
  await page.evaluate((value) => {
    void (window as any).__LA_GRAM_UI__.runCommand({ command: 'module', value });
  }, `git:${entry}`);
}

/** Accept the open dialog as it stands (its primary button), after filling `fields`. */
async function answer(page: Page, fields: Record<string, string> = {}): Promise<void> {
  const open = page.locator('.la-dialog').last();
  await open.waitFor({ state: 'visible' });
  // That dialog, by its title: the next may open as soon as it closes.
  const dialog = page.locator(`.la-dialog[aria-label="${await open.getAttribute('aria-label')}"]`);
  for (const [name, value] of Object.entries(fields)) await dialog.locator(`[name="${name}"]`).fill(value);
  await dialog.locator('.la-button.primary').click();
  await dialog.waitFor({ state: 'detached' });
}

/**
 * Close the messages Git actions left (Req 18.31): they stay in the corner until closed, over whatever is under them —
 * as a user closes them before choosing what they cover.
 */
async function closeMessages(page: Page): Promise<void> {
  for (let close = page.locator('.la-toast-close').first(); (await close.count()) > 0; close = page.locator('.la-toast-close').first()) {
    await close.click();
  }
}

async function rename(page: Page, iri: string, name: string): Promise<void> {
  await page.evaluate(
    ([iri, name]) => {
      (window as any).__LA_GRAM_APP__.components.eventBus.emit('property-edited', {
        elementIri: iri,
        property: 'http://www.w3.org/2004/02/skos/core#prefLabel',
        value: name,
      });
    },
    [iri, name],
  );
}

async function nameOf(page: Page, iri: string): Promise<string[]> {
  return page.evaluate(
    ([iri, label]) =>
      (window as any).__LA_GRAM_APP__.components.store
        .getQuads({ termType: 'NamedNode', value: iri }, { termType: 'NamedNode', value: label })
        .map((q: any) => q.object.value),
    [iri, PREF_LABEL],
  );
}

beforeAll(async () => {
  server = await startStaticServer(WEB_DIST);
}, 60_000);

afterAll(async () => {
  for (const s of sessions) await s.close();
  if (server) await server.close();
}, 60_000);

describe('two clients saving the same bound file (Phase 1 of the Git collaboration plan)', () => {
  let a: Page;
  let b: Page;
  let c: Page;
  let billing: string;
  let portal: string;

  it('A makes a model and saves it to Git; B opens it from Git', async () => {
    a = await client();
    [billing, portal] = await a.evaluate((type) => {
      const app = (window as any).__LA_GRAM_APP__;
      app.newModel('Shop');
      const model = app.session.modelIri;
      const elements = app.components.elementManager;
      return [elements.createElement(type, model, { label: 'Billing' }).value, elements.createElement(type, model, { label: 'Portal' }).value];
    }, COMPONENT);
    await run(a, 'save');
    await answer(a, { repository: 'https://github.com/acme/arch' });
    await answer(a, { token: TOKEN });
    await until(async () => github.head !== '', 'the first commit');
    expect(github.file()).toContain('Billing');

    b = await client(`?git=${encodeURIComponent(`https://github.com/acme/arch/blob/main/${PATH}`)}`);
    await until(async () => (await nameOf(b, billing)).includes('Billing'), 'B to open the model');
  }, 120_000);

  it('both change different things; B’s save is refused, merged with A’s, and committed on main', async () => {
    await rename(a, billing, 'Billing (A)');
    await run(a, 'save');
    await answer(a); // the commit message
    await until(async () => github.file().includes('Billing (A)'), 'A’s commit');
    const afterA = github.head;

    await rename(b, portal, 'Portal (B)');
    await run(b, 'save');
    await answer(b); // the commit message
    await answer(b, { token: TOKEN });
    // Refused: the file moved on. The first choice is the merge.
    const chooser = b.locator('.la-dialog .la-choice-list');
    await chooser.waitFor({ state: 'visible' });
    expect(await chooser.locator('.la-choice').first().getAttribute('data-value')).toBe('merge');
    await chooser.locator('.la-choice[data-value="merge"]').click();
    await b.locator('.la-dialog .la-button.primary').click();

    await until(async () => github.head !== afterA, 'B’s merged commit');
    expect(github.refusals).toBe(1);
    expect(github.branchesMade).toBe(0);
    expect(github.file()).toContain('Billing (A)');
    expect(github.file()).toContain('Portal (B)');
    expect(await nameOf(b, billing)).toEqual(['Billing (A)']);
  }, 60_000);

  it('both rename the same element: a conflict, chosen in the Conflicts tab, then saved', async () => {
    await rename(b, billing, 'Billing (B2)');
    await run(b, 'save');
    await answer(b);
    await until(async () => github.file().includes('Billing (B2)'), 'B’s commit');

    await rename(a, billing, 'Billing (A2)');
    await run(a, 'save');
    await answer(a);
    const chooser = a.locator('.la-dialog .la-choice-list');
    await chooser.waitFor({ state: 'visible' });
    await chooser.locator('.la-choice[data-value="merge"]').click();
    await a.locator('.la-dialog .la-button.primary').click();

    const tab = a.locator(tabSelector('conflicts'));
    await tab.waitFor({ state: 'visible' });
    expect((await tab.innerText()).replace(/\s+/g, ' ')).toBe('Conflicts 1');
    const panel = a.locator('git-conflicts');
    // Until chosen, the model holds the version before either change — and the row names it so.
    expect(await nameOf(a, billing)).toEqual(['Billing (A)']);
    expect(await panel.locator('.conflict .name').first().innerText()).toBe('Billing (A)');
    expect(await panel.locator('.conflict .value').allInnerTexts()).toEqual(['“Billing (A2)” (en)', '“Billing (B2)” (en)']);

    await closeMessages(a);
    await panel.locator('.conflict button[data-side="ours"]').click();
    expect(await nameOf(a, billing)).toEqual(['Billing (A2)']);
    expect(await panel.locator('.summary').innerText()).toBe('All chosen. Save to Git commits the merged model.');

    // Undo takes the choice back: the model holds the version before either change again, and the tab shows the
    // conflict as open and counts it. The same side can then be chosen again (Req 18.19).
    await a.evaluate(() => (window as any).__LA_GRAM_UI__.runCommand({ command: 'undo' }));
    expect(await nameOf(a, billing)).toEqual(['Billing (A)']);
    expect(await panel.locator('.conflict button[aria-pressed="true"]').count()).toBe(0);
    expect(await panel.locator('.summary').innerText()).toBe(
      'One change made on both sides to choose between. Until then the model holds the version before either.',
    );
    expect((await tab.innerText()).replace(/\s+/g, ' ')).toBe('Conflicts 1');
    // With the conflict open again, a save asks before it commits. Cancel commits nothing.
    const head = github.head;
    await run(a, 'save');
    const asks = a.locator('.la-dialog[aria-label="Conflicts not chosen"]');
    await asks.waitFor({ state: 'visible' });
    await asks.locator('.la-button:not(.primary)').click();
    await asks.waitFor({ state: 'detached' });
    expect(github.head).toBe(head);
    await panel.locator('.conflict button[data-side="ours"]').click();
    expect(await nameOf(a, billing)).toEqual(['Billing (A2)']);
    expect(await panel.locator('.summary').innerText()).toBe('All chosen. Save to Git commits the merged model.');

    const before = github.head;
    await run(a, 'save');
    await answer(a);
    await until(async () => github.head !== before, 'A’s commit after choosing');
    expect(github.file()).toContain('Billing (A2)');
    expect(github.file()).not.toContain('Billing (B2)');
    expect(github.branchesMade).toBe(0);
    // Committed: the tab is gone.
    await tab.waitFor({ state: 'detached' });
  }, 60_000);

  it('review: a save to a new branch offers a pull request, described by element; the History tab shows the branch against main', async () => {
    await rename(a, portal, 'Portal (A3)');
    await run(a, 'save-as');
    await answer(a, { newBranch: 'la-gram/review', message: 'Rename Portal' });
    await until(async () => github.file('la-gram/review').includes('Portal (A3)'), 'the commit to the new branch');
    expect(github.file('main')).not.toContain('Portal (A3)');

    // Offered at once; its dialog titled by the branch's last commit, described by element.
    await answer(a); // Open pull request?
    const dialog = a.locator('.la-dialog[aria-label="Open pull request"]');
    await dialog.waitFor({ state: 'visible' });
    expect(await dialog.locator('[name="title"]').inputValue()).toBe('Rename Portal');
    const description = await dialog.locator('[name="description"]').inputValue();
    expect(description).toContain('**Changes by element:** 1 changed');
    expect(description).toContain('Name (en): “Portal (B)” → “Portal (A3)”');
    await answer(a);
    await until(async () => github.pulls.length === 1, 'the pull request');
    expect(github.pulls[0]).toMatchObject({ number: 1, title: 'Rename Portal', head: 'la-gram/review', base: 'main', body: description });
    // The fake host has written it; wait for the editor to receive that reply too.
    await a.locator('.la-toast', { hasText: 'Opened pull request #1 from la-gram/review into main' }).waitFor({ state: 'visible' });

    // Asked again: the one open is named, none opened.
    await run(a, 'review');
    await a.locator('.la-toast', { hasText: 'A pull request from la-gram/review into main is open already: #1 Rename Portal' }).waitFor({ state: 'visible' });
    expect(github.pulls).toHaveLength(1);

    // The History tab: the branch against main first, then the file's commits.
    await openTab(a, 'history');
    const history = a.locator('history-panel');
    const branch = history.locator('li[data-branch]');
    await branch.waitFor({ state: 'visible' });
    expect((await branch.locator('.message').innerText()).replace(/\s+/g, ' ')).toBe('Branch la-gram/review against main');
    expect(await history.locator('li[data-git] .message').first().innerText()).toContain('Rename Portal');
    await branch.click();
    const row = history.locator('model-diff-view li.change');
    await row.first().waitFor({ state: 'visible' });
    // Who and when, as the branch's version records the edit: a time only, as nobody is named in You here.
    const edit = (await row.first().locator('.edit').innerText()).replace(/\s+/g, ' ').trim();
    expect(edit).toMatch(/\d{4}/);
    expect((await row.allInnerTexts()).map((t) => t.replace(/\s+/g, ' ').trim())).toEqual([`~ Portal (A3) Application Component ${edit} Name (en): “Portal (B)” → “Portal (A3)”`]);
    await sessions[0]!.screenshot('git-history-branch');

    // The commit before: its version read for the branch already, the one before it worked out from the
    // commit's patch — no file read.
    const [files, patches] = [github.reads.files, github.reads.patches];
    await history.locator('li[data-git]').nth(1).click();
    await until(async () => (await row.count()) === 1 && (await row.first().innerText()).includes('“Billing (B2)” → “Billing (A2)”'), 'the commit’s changes');
    expect(github.reads.patches).toBe(patches + 1);
    expect(github.reads.files).toBe(files);
    // Read with a token kept for the session: nothing of it kept on the machine. Compared in the worker, which did not fail.
    expect(await a.evaluate(async () => (await indexedDB.databases()).map((d) => d.name))).not.toContain('la-gram-git-versions');
    expect(sessions[0]!.diagnostics.console.filter((m) => /history worker/.test(m.text))).toEqual([]);
  }, 60_000);

  it('Pull from Git works from the keyboard, creates no commit, and is one undoable change; a no-op adds no undo step', async () => {
    c = await client(`?git=${encodeURIComponent(`https://github.com/acme/arch/blob/main/${PATH}`)}`);
    await until(async () => (await nameOf(c, billing)).includes('Billing (A2)'), 'C to open main');
    const head = github.push(github.file().replace('Billing (A2)', 'Billing (pulled)'));
    const commits = github.commits.size;
    await c.locator('app-toolbar button[data-menu="file"]').click();
    await c.locator('app-toolbar button[data-submenu="module-git"]').click();
    const pull = c.locator('app-toolbar button[data-value="git:pull"]');
    expect(await pull.innerText()).toContain('Pull from Git');
    await pull.focus();
    await pull.press('Enter');
    await until(async () => (await nameOf(c, billing)).includes('Billing (pulled)'), 'the pulled label');
    expect(await c.evaluate(() => (window as any).__LA_GRAM_APP__.isDirty())).toBe(false);
    expect(github.head).toBe(head);
    expect(github.commits.size).toBe(commits);
    // Await the complete command here, so undo runs after the no-op has settled.
    await c.evaluate(() => (window as any).__LA_GRAM_UI__.runCommand({ command: 'module', value: 'git:pull' }));
    await c.evaluate(() => (window as any).__LA_GRAM_UI__.runCommand({ command: 'undo' }));
    expect(await nameOf(c, billing)).toEqual(['Billing (A2)']);
    expect(await c.evaluate(() => (window as any).__LA_GRAM_APP__.isDirty())).toBe(true);
    await c.evaluate(() => (window as any).__LA_GRAM_UI__.runCommand({ command: 'redo' }));
    expect(await nameOf(c, billing)).toEqual(['Billing (pulled)']);
    expect(await c.locator('.la-dialog').count()).toBe(0); // public pull needed no token
  }, 60_000);

  it('pull preserves disjoint local changes, even after saving to disk, and refreshes the Git history source', async () => {
    await rename(c, portal, 'Portal (local pull)');
    await c.evaluate(() => (window as any).__LA_GRAM_APP__.components.eventBus.emit('model-saved', { fileName: 'local.ttl' }));
    expect(await c.evaluate(() => (window as any).__LA_GRAM_APP__.isDirty())).toBe(false);
    await openTab(c, 'history');
    const head = github.push(github.file().replace('Billing (pulled)', 'Billing (pulled again)'));
    const commits = github.commits.size;
    await c.evaluate(() => (window as any).__LA_GRAM_UI__.runCommand({ command: 'module', value: 'git:pull' }));
    expect(await nameOf(c, billing)).toEqual(['Billing (pulled again)']);
    expect(await nameOf(c, portal)).toEqual(['Portal (local pull)']);
    expect(await c.evaluate(() => (window as any).__LA_GRAM_APP__.isDirty())).toBe(true);
    expect(github.head).toBe(head);
    expect(github.commits.size).toBe(commits);
    await c.locator(`history-panel li[data-git="${head}"]`).waitFor({ state: 'visible' });
  }, 60_000);

  it('pull conflicts can be chosen without committing; a later Save to Git commits those choices on the same branch', async () => {
    const head = github.push(github.file().replace('Portal (B)', 'Portal (remote pull)'));
    const commits = github.commits.size;
    const branches = github.branchesMade;
    await c.evaluate(() => (window as any).__LA_GRAM_UI__.runCommand({ command: 'module', value: 'git:pull' }));
    const panel = c.locator('git-conflicts');
    await panel.waitFor({ state: 'visible' });
    expect(await nameOf(c, portal)).toEqual(['Portal (B)']);
    expect(await panel.locator('.conflict .value').allInnerTexts()).toEqual(['“Portal (local pull)” (en)', '“Portal (remote pull)” (en)']);
    await sessions.at(-1)!.screenshot('git-pull-conflicts');
    await closeMessages(c);
    await panel.locator('.conflict button[data-side="ours"]').click();
    expect(await nameOf(c, portal)).toEqual(['Portal (local pull)']);
    expect(github.head).toBe(head);
    expect(github.commits.size).toBe(commits);
    await run(c, 'save');
    await answer(c);
    await answer(c, { token: TOKEN });
    await until(async () => github.head !== head, 'explicit save after pull');
    expect(github.file()).toContain('Portal (local pull)');
    expect(github.branchesMade).toBe(branches);
    await panel.waitFor({ state: 'detached' });
    // The tab open before *Conflicts* opens again: *History*, which reads the history again as it opens, and lists
    // the commit just made.
    expect(await isVisible(c, 'history')).toBe(true);
    await c.locator(`history-panel li[data-git="${github.head}"]`).waitFor({ state: 'visible' });
  }, 60_000);

  it('Check for remote changes is keyboard-accessible and reports incoming changes without pulling or reading history', async () => {
    github.push(github.file().replace('Billing (pulled again)', 'Billing (checked)'));
    const commits = github.commits.size;
    const historyReads = github.reads.history;
    await c.locator('app-toolbar button[data-menu="file"]').click();
    await c.locator('app-toolbar button[data-submenu="module-git"]').click();
    const check = c.locator('app-toolbar button[data-value="git:check"]');
    await check.focus();
    await check.press('Enter');
    const status = c.locator('git-sync-status');
    await status.locator('.status[data-phase="incoming"]').waitFor({ state: 'visible' });
    expect(await status.locator('.destination').innerText()).toContain('acme/arch · main · models/shop.trig');
    expect(await nameOf(c, billing)).toEqual(['Billing (pulled again)']);
    expect(await c.evaluate(() => (window as any).__LA_GRAM_APP__.isDirty())).toBe(false);
    expect(github.reads.history).toBe(historyReads);
    expect(github.commits.size).toBe(commits);
    expect(await c.locator(tabSelector('git-sync')).innerText()).toContain('New');
  }, 60_000);

  it('settings keep checks and auto-pull off by default; scheduled check-only mode reports without applying', async () => {
    await c.clock.install({ time: new Date('2026-11-18T12:00:00Z') });
    await c.locator('git-sync-status button', { hasText: 'Git settings…' }).click();
    const dialog = c.locator('.la-dialog[aria-label="Settings"]');
    expect(await dialog.locator('[name="git.checkIntervalMinutes"]').inputValue()).toBe('0');
    expect(await dialog.locator('[name="git.autoPull"]').isChecked()).toBe(false);
    await dialog.locator('[name="git.checkIntervalMinutes"]').selectOption('1');
    await dialog.locator('.la-button.primary').click();
    await until(() => c.evaluate(() => (document.querySelector('git-sync-status') as any).status.nextCheck !== undefined), 'scheduled check');
    const reads = github.reads.heads;
    const commits = github.commits.size;
    await c.clock.fastForward(60_000);
    await until(async () => github.reads.heads > reads && await c.evaluate(() => (document.querySelector('git-sync-status') as any).status.phase === 'incoming'), 'scheduled observation');
    expect(await nameOf(c, billing)).toEqual(['Billing (pulled again)']);
    expect(github.commits.size).toBe(commits);
    await sessions.at(-1)!.screenshot('git-sync-incoming');
  }, 60_000);

  it('opt-in automatic pull updates a clean model without changing tabs, but preserves edits saved only to disk', async () => {
    await c.locator('git-sync-status button', { hasText: 'Git settings…' }).click();
    const dialog = c.locator('.la-dialog[aria-label="Settings"]');
    await dialog.locator('[name="git.autoPull"]').check();
    await dialog.locator('.la-button.primary').click();
    await openTab(c, 'properties');
    const commits = github.commits.size;
    await c.clock.fastForward(60_000);
    await until(async () => (await nameOf(c, billing)).includes('Billing (checked)'), 'automatic pull');
    expect(await isVisible(c, 'properties')).toBe(true);
    expect(await c.evaluate(() => (window as any).__LA_GRAM_APP__.isDirty())).toBe(false);
    expect(github.commits.size).toBe(commits);
    await rename(c, portal, 'Portal (local automatic)');
    await c.evaluate(() => (window as any).__LA_GRAM_APP__.components.eventBus.emit('model-saved', { fileName: 'local.ttl' }));
    github.push(github.file().replace('Billing (checked)', 'Billing (next remote)'));
    const reads = github.reads.heads;
    await c.clock.fastForward(60_000);
    await until(async () => github.reads.heads > reads && await c.evaluate(() => (document.querySelector('git-sync-status') as any).status.incoming), 'incoming changes while locally edited');
    expect(await nameOf(c, billing)).toEqual(['Billing (checked)']);
    expect(await nameOf(c, portal)).toEqual(['Portal (local automatic)']);
    expect(await c.evaluate(() => (window as any).__LA_GRAM_APP__.isDirty())).toBe(false);
    expect(await c.locator('.la-dialog').count()).toBe(0);
    await openTab(c, 'git-sync');
    expect(await c.locator('git-sync-status .status').innerText()).toContain('local changes are kept for manual pull');
    await sessions.at(-1)!.screenshot('git-sync-local-changes');
  }, 60_000);

  it('two tabs share one automatic owner, manual checks still work, and closing the owner hands over', async () => {
    const d = await c.context().newPage();
    await d.clock.install({ time: new Date('2026-11-18T12:03:00Z') });
    await d.goto(`${server.baseUrl}/index.html?git=${encodeURIComponent(`https://github.com/acme/arch/blob/main/${PATH}`)}`, { waitUntil: 'load' });
    await waitForAppReady(d);
    await until(async () => (await nameOf(d, billing)).includes('Billing (next remote)'), 'another tab to open main');
    await openTab(d, 'git-sync');
    await d.locator('git-sync-status .status', { hasText: 'Another tab is checking this file' }).waitFor({ state: 'visible' });
    const heads = github.reads.heads;
    const waitingHeads = github.headReaders.get(d) ?? 0;
    await d.clock.fastForward(60_000);
    // Playwright's clock advances the whole context: C checks, D must remain waiting.
    await until(async () => github.reads.heads > heads && await c.evaluate(() => (document.querySelector('git-sync-status') as any).status.canCheck), 'only the owner to check');
    expect(github.headReaders.get(d) ?? 0).toBe(waitingHeads);
    await d.locator('git-sync-status button', { hasText: 'Check for remote changes' }).click();
    await until(() => d.evaluate(() => (document.querySelector('git-sync-status') as any).status.lastChecked !== undefined), 'manual check in waiting tab');
    expect(github.headReaders.get(d)).toBe(waitingHeads + 1);
    await c.close();
    await until(() => d.evaluate(() => (document.querySelector('git-sync-status') as any).status.nextCheck !== undefined), 'ownership transfer');
    await d.clock.fastForward(60_000);
    await until(async () => github.headReaders.get(d) === waitingHeads + 2, 'new owner to check');
    await d.close();
  }, 60_000);

  let e: Page;
  it('auto-commit opts in for the named destination, merges before writing, and supports keyboard Pause/Resume', async () => {
    e = await client(`?git=${encodeURIComponent(`https://github.com/acme/arch/blob/main/${PATH}`)}`);
    await until(async () => (await nameOf(e, billing)).includes('Billing (next remote)'), 'auto-commit editor to open');
    const manualHead = github.head;
    await run(e, 'save');
    await answer(e);
    await answer(e, { token: TOKEN });
    await until(async () => github.head !== manualHead, 'manual save for auto-commit credentials');
    await until(() => e.evaluate(() => (document.querySelector('git-sync-status') as any).status.canCheck), 'manual save to finish');
    await e.clock.install({ time: new Date('2026-11-18T13:00:00Z') });
    await openTab(e, 'git-sync');
    await e.locator('git-sync-status button', { hasText: 'Git settings…' }).click();
    const dialog = e.locator('.la-dialog[aria-label="Settings"]');
    expect(await dialog.locator('[name="git.autoCommitMode"]').inputValue()).toBe('off');
    expect(await dialog.locator('[name="git.autoCommitDestination"]').inputValue()).toContain('github.com · acme/arch · main · models/shop.trig');
    expect(await dialog.locator('[name="git.autoCommitIdle"]').inputValue()).toBe('2');
    expect(await dialog.locator('[name="git.autoCommitInterval"]').inputValue()).toBe('10');
    expect(await dialog.locator('[name="git.checkIntervalMinutes"]').inputValue()).toBe('0');
    await dialog.locator('[name="git.autoCommitMode"]').selectOption('idle');
    await dialog.locator('[name="git.autoCommitIdle"]').selectOption('1');
    await dialog.locator('.la-button.primary').click();
    await until(() => e.evaluate(() => (document.querySelector('git-sync-status') as any).status.nextCommit !== undefined), 'auto-commit owner');
    await rename(e, portal, 'Portal (automatic)');
    github.push(github.file().replace('Billing (next remote)', 'Billing (before auto-commit)'));
    await openTab(e, 'properties');
    const before = github.commits.size;
    await e.clock.fastForward(60_000);
    await until(async () => github.file().includes('Portal (automatic)'), 'automatic commit');
    await until(() => e.evaluate(() => (document.querySelector('git-sync-status') as any).status.canCheck), 'automatic commit to settle');
    expect(github.commits.size).toBe(before + 1);
    expect(github.file()).toContain('Billing (before auto-commit)');
    expect(await nameOf(e, billing)).toEqual(['Billing (before auto-commit)']);
    expect(await e.evaluate(() => (window as any).__LA_GRAM_APP__.isDirty())).toBe(false);
    expect(await isVisible(e, 'properties')).toBe(true);
    expect(await e.locator('.la-dialog').count()).toBe(0);
    await openTab(e, 'git-sync');
    const pause = e.locator('git-sync-status button', { hasText: 'Pause auto-commit' });
    await pause.focus(); await e.keyboard.press('Enter');
    await rename(e, portal, 'Portal (after resume)');
    await e.clock.fastForward(120_000);
    expect(github.commits.size).toBe(before + 1);
    const resume = e.locator('git-sync-status button', { hasText: 'Resume auto-commit' });
    await resume.focus(); await e.keyboard.press('Enter');
    await e.clock.fastForward(60_000);
    await until(async () => github.file().includes('Portal (after resume)'), 'resumed commit');
    await until(() => e.evaluate(() => (document.querySelector('git-sync-status') as any).status.canCheck), 'resumed commit to settle');
    await sessions.at(-1)!.screenshot('git-auto-commit');
  }, 120_000);

  it('automatic conflicts leave the active tab alone and choosing them does not publish until Resume', async () => {
    await rename(e, portal, 'Portal (chosen automatic)');
    github.push(github.file().replace('Portal (after resume)', 'Portal (conflicting remote)'));
    const before = github.commits.size;
    await openTab(e, 'properties');
    await e.clock.fastForward(60_000);
    await until(() => e.evaluate(() => (document.querySelector('git-sync-status') as any).status.phase === 'conflicts'), 'automatic conflict pause');
    expect(await isVisible(e, 'properties')).toBe(true);
    expect(github.commits.size).toBe(before);
    await openTab(e, 'conflicts');
    await e.locator('git-conflicts .conflict button[data-side="ours"]').click();
    await e.clock.fastForward(300_000);
    expect(github.commits.size).toBe(before);
    await openTab(e, 'git-sync');
    await e.locator('git-sync-status button', { hasText: 'Resume auto-commit' }).click();
    await e.clock.fastForward(60_000);
    await until(async () => github.file().includes('Portal (chosen automatic)'), 'chosen conflict to commit after resume');
    expect(github.commits.size).toBe(before + 1);
    expect(await e.locator('.la-dialog').count()).toBe(0);
    await e.close();
  }, 90_000);

  it('moving the model to another namespace asks first; the refused save merges a colleague’s change into it (DD-41, S7)', async () => {
    const f = await client(`?git=${encodeURIComponent(`https://github.com/acme/arch/blob/main/${PATH}`)}`);
    await until(async () => (await nameOf(f, billing)).length === 1, 'F to open main');
    const NEW = 'https://acme.com/ea/shop/';
    const old = billing.slice(0, billing.indexOf('element/'));
    const movedBilling = `${NEW}${billing.slice(old.length)}`;

    // Model settings: where the model is kept in Git, to copy (Req 18.30); the new namespace; then the Git
    // module's question, naming the file.
    await f.evaluate(() => { void (window as any).__LA_GRAM_UI__.runCommand({ command: 'model-settings' }); });
    const settings = f.locator('.la-dialog[aria-label="Model settings"]');
    await settings.waitFor({ state: 'visible' });
    expect(await settings.locator('.la-form-section-title').allInnerTexts()).toEqual(['Git']);
    const address = settings.locator('input[name="git.address"]');
    expect(await address.inputValue()).toBe(`https://github.com/acme/arch/blob/main/${PATH}`);
    expect([await address.getAttribute('readonly'), await address.isDisabled()]).toEqual(['', false]);
    expect(await settings.locator('input[name="git.account"]').getAttribute('readonly')).toBe('');
    await answer(f, { namespace: NEW });
    const warning = f.locator('.la-dialog[aria-label="Model saved to Git"]');
    await warning.waitFor({ state: 'visible' });
    expect((await warning.innerText()).replace(/\s+/g, ' ')).toContain(`This model is saved to Git: acme/arch · main · ${PATH}. Moving it to ${NEW} renames every IRI in it`);
    await warning.locator('.la-button.primary').click();
    await warning.waitFor({ state: 'detached' });
    await until(async () => (await nameOf(f, movedBilling)).length === 1, 'the move');
    // Still bound to its file.
    const entries = await f.evaluate(() => (window as any).__LA_GRAM_UI__.appToolbar.fileMenuItems().map((i: any) => `${i.label} [${i.hint ?? ''}]`));
    expect(entries).toContain('Save to Git [acme/arch · main]');

    // A colleague renames Billing on main, in the old namespace; F's save is refused, and merged.
    const [label] = await nameOf(f, movedBilling);
    const branches = github.branchesMade;
    github.push(github.file().replace(`"${label}"@en`, '"Billing (colleague)"@en'));
    await run(f, 'save');
    await answer(f); // the commit message
    await answer(f, { token: TOKEN });
    const chooser = f.locator('.la-dialog .la-choice-list');
    await chooser.waitFor({ state: 'visible' });
    await chooser.locator('.la-choice[data-value="merge"]').click();
    await f.locator('.la-dialog .la-button.primary').click();

    await until(async () => github.file().includes(`<${NEW}>`), 'the merged commit');
    expect(github.file()).toContain('"Billing (colleague)"@en');
    expect(github.file()).not.toContain(old);
    expect(github.branchesMade).toBe(branches);
    expect(await nameOf(f, movedBilling)).toEqual(['Billing (colleague)']);
    await f.close();
  }, 90_000);

  it('a colleague moves the model to another namespace on main; Pull from Git follows it here, with the change made here and the binding (DD-41)', async () => {
    const NEW = 'https://acme.com/ea/shop/';
    const NEWER = 'https://acme.com/ea/store/';
    const old = billing.slice(0, billing.indexOf('element/'));
    const at = (ns: string, iri: string) => `${ns}${iri.slice(old.length)}`;
    const g = await client(`?git=${encodeURIComponent(`https://github.com/acme/arch/blob/main/${PATH}`)}`);
    await until(async () => (await nameOf(g, at(NEW, portal))).length === 1, 'G to open main');

    // G changes Portal; meanwhile a colleague moves the model on main.
    await rename(g, at(NEW, portal), 'Portal (G)');
    github.push(github.file().split(NEW).join(NEWER));
    const commits = github.commits.size;

    await g.evaluate(() => (window as any).__LA_GRAM_UI__.runCommand({ command: 'module', value: 'git:pull' }));
    await until(async () => (await nameOf(g, at(NEWER, portal))).length === 1, 'the open model to follow the move');
    expect(await nameOf(g, at(NEWER, portal))).toEqual(['Portal (G)']);
    expect(await nameOf(g, at(NEW, portal))).toEqual([]);
    const { modelIri, viewIri } = await g.evaluate(() => {
      const { session } = (window as any).__LA_GRAM_APP__;
      return { modelIri: session.modelIri, viewIri: session.activeViewIri };
    });
    expect(modelIri).toBe(`${NEWER}model`);
    // The canvas on the same view, under its new IRI; still bound to the file; nothing committed.
    expect(viewIri.startsWith(NEWER)).toBe(true);
    const entries = await g.evaluate(() => (window as any).__LA_GRAM_UI__.appToolbar.fileMenuItems().map((i: any) => `${i.label} [${i.hint ?? ''}]`));
    expect(entries).toContain('Save to Git [acme/arch · main]');
    expect(github.commits.size).toBe(commits);

    // Save to Git commits the change made here into the moved file.
    await run(g, 'save');
    await answer(g); // the commit message
    await answer(g, { token: TOKEN });
    await until(async () => github.file().includes('Portal (G)'), 'G’s commit');
    expect(github.file()).toContain(`<${NEWER}>`);
    expect(github.file()).not.toContain(NEW);
    await g.close();
  }, 90_000);

  it('the History tab lists every commit on main that changed the file, newest first, the saves and pulls above among them', async () => {
    // More than ten: the fake's ids are told apart past the tenth commit, and its history has no cycle to loop round.
    // Newest first by date, as the tab orders commits and checkpoints together: the colleague's pushes are dated later.
    const dated = (commit: string) => Date.parse(github.commits.get(commit)!.date);
    const want = github.history('main').sort((x, y) => dated(y) - dated(x));
    expect(want.length).toBeGreaterThan(10);
    const h = await client(`?git=${encodeURIComponent(`https://github.com/acme/arch/blob/main/${PATH}`)}`);
    await openTab(h, 'history');
    const listed = () => h.locator('history-panel li[data-git]').evaluateAll((items) => items.map((li) => li.getAttribute('data-git')));
    await until(async () => (await listed()).length === want.length, 'main’s commits in the History tab');
    expect(await listed()).toEqual(want);
    await h.close();
  });
});

describe('a concept’s history, and a link to a version (Req 18.33, 18.34)', () => {
  // A repository of its own: four commits of the file, two of them changing Billing.
  const host = new FakeGitHub();
  let a: Page;
  let billing: string;
  let portal: string;
  /** A's session: its screenshots, and what its console said. */
  let session: (typeof sessions)[number];
  const text = (value: string) => value.replace(/\s+/g, ' ').trim();
  /** Save A's bound model to Git with a message of its own, the file then having `has`; over when the save says so. */
  const commit = async (message: string, has: string) => {
    const before = host.head;
    // A bound model's save asks for the message alone, in a prompt: one field, with no name. The menu's entry
    // does nothing while the save before it is finishing, so it is chosen until the prompt is there.
    const prompt = a.locator('.la-dialog[aria-label="Save to Git"] input.la-input');
    await until(async () => {
      if ((await prompt.count()) === 0) await run(a, 'save');
      return prompt.isVisible();
    }, `the commit message of “${message}” to be asked`);
    await prompt.fill(message);
    await answer(a);
    await until(async () => host.head !== before && host.file().includes(has), `the commit “${message}”`);
    await a.locator('.la-toast', { hasText: `Committed ${host.head.slice(0, 8)} to acme/arch · main · ${PATH}` }).waitFor({ state: 'visible' });
  };

  it('Show history on a shape: the History tab lists the commits that changed its element, read from Git, and opens one at the element', async () => {
    a = await client('', host);
    session = sessions.at(-1)!;
    [billing, portal] = await a.evaluate((type) => {
      const app = (window as any).__LA_GRAM_APP__;
      app.newModel('Shop');
      const model = app.session.modelIri;
      const elements = app.components.elementManager;
      const made = [elements.createElement(type, model, { label: 'Billing' }).value, elements.createElement(type, model, { label: 'Portal' }).value];
      const view = app.session.activeViewIri ?? app.session.createView('Diagram', { label: 'Overview', open: true });
      app.components.viewManager.addElementToView(view, made[0], { x: 160, y: 120, width: 120, height: 55 });
      app.components.eventBus.emit('model-changed', { origin: 'test' });
      return made;
    }, COMPONENT);
    await run(a, 'save');
    await answer(a, { repository: 'https://github.com/acme/arch', message: 'Add the shop' });
    await answer(a, { token: TOKEN });
    await until(async () => host.head !== '', 'the first commit');
    const save = async (iri: string, name: string, message: string) => {
      await rename(a, iri, name);
      await commit(message, name);
    };
    await save(billing, 'Billing 2', 'Rename Billing');
    const second = host.head;
    await save(portal, 'Portal 2', 'Rename Portal');
    await save(billing, 'Billing 3', 'Rename Billing again');
    await closeMessages(a);

    // On the canvas, the shape's menu, beside Show in model tree.
    await a.locator(`.djs-container .djs-shape[data-element-id="${billing}"]`).click({ button: 'right' });
    const menu = a.locator('.djs-popup.la-context-menu');
    await menu.waitFor({ state: 'visible' });
    const entries = (await menu.locator('.entry').allInnerTexts()).map((t) => t.trim());
    expect(entries.slice(entries.indexOf('Show in model tree'), entries.indexOf('Show in model tree') + 2)).toEqual(['Show in model tree', 'Show history']);
    await menu.locator('.entry', { hasText: 'Show history' }).click();

    // The History tab, filtered: the element's commits, newest first, each saying what it did to it.
    const history = a.locator('history-panel');
    await history.locator('.concept').waitFor({ state: 'visible' });
    expect(text(await history.locator('.concept').innerText())).toBe('History of Billing 3 Show all');
    const status = history.locator('li.concept-status');
    await until(async () => /looked at\./.test(await status.last().innerText().catch(() => '')), 'the element’s commits to be read');
    expect(text(await status.last().innerText())).toBe('4 commits looked at. This is where it was made. Look further');
    const rows = history.locator('ul.commits li[data-git]');
    expect((await rows.locator('.message').allInnerTexts()).map(text)).toEqual(['Git Rename Billing again', 'Git Rename Billing', 'Git Add the shop']);
    expect((await rows.locator('.what').allInnerTexts()).map(text)).toEqual(['changed', 'changed', 'added']);
    await session.screenshot('git-history-concept');

    // A commit chosen: its comparison, opened at the element — the commit changed nothing else.
    await rows.nth(1).click();
    const opened = history.locator('model-diff-view li.change.opened-at');
    await opened.waitFor({ state: 'visible' });
    expect(text(await opened.innerText())).toContain('Name (en): “Billing” → “Billing 2”');
    // Each commit's change was worked out in the worker, which did not fail.
    expect(session.diagnostics.console.filter((m) => /history worker/.test(m.text))).toEqual([]);

    // Copy link to this version: la-gram's own address, with the host's link to the file at that commit.
    await a.context().grantPermissions(['clipboard-read', 'clipboard-write'], { origin: new URL(a.url()).origin });
    await history.locator('button.copy-version-link').click();
    await a.locator('.la-toast', { hasText: `Link copied: it opens ${PATH} as commit ${second.slice(0, 8)} had it.` }).waitFor({ state: 'visible' });
    const link = await a.evaluate(() => navigator.clipboard.readText());
    expect(link).toBe(`${server.baseUrl}/index.html?git=${encodeURIComponent(`https://github.com/acme/arch/blob/${second}/${PATH}`)}`);

    // Show all: the whole history again, the file's four commits.
    await history.locator('button.show-all').click();
    await until(async () => (await history.locator('ul.commits li[data-git]').count()) === 4, 'the whole history');
    expect(await history.locator('.concept').count()).toBe(0);
  }, 120_000);

  it('the link opens the file as that commit had it: a version to look at, bound to no branch', async () => {
    const second = [...host.commits.entries()].find(([, commit]) => commit.message === 'Rename Billing')![0];
    const heads = host.reads.heads;
    const b = await client(`?git=${encodeURIComponent(`https://github.com/acme/arch/blob/${second}/${PATH}`)}`, host);
    await until(async () => (await nameOf(b, billing)).includes('Billing 2'), 'the version to open');
    // As that commit had it: the renames after it are not in it.
    expect(await nameOf(b, portal)).toEqual(['Portal']);
    await b
      .locator('.la-toast', { hasText: `From acme/arch · ${PATH} as commit ${second.slice(0, 8)} had it: a version to look at, bound to no branch.` })
      .waitFor({ state: 'visible' });
    // No branch was asked about, and the model is bound to none: the History tab has no Git line for it.
    expect(host.reads.heads).toBe(heads);
    await closeMessages(b);
    await openTab(b, 'history');
    await b.locator('history-panel .status').first().waitFor({ state: 'visible' });
    expect(await b.locator('history-panel .git-status').count()).toBe(0);
    // Save to Git asks where, with the repository the version came from.
    await run(b, 'save');
    const dialog = b.locator('.la-dialog[aria-label="Save to Git"]');
    await dialog.waitFor({ state: 'visible' });
    expect(await dialog.locator('[name="repository"]').inputValue()).toBe('https://github.com/acme/arch');
    await b.close();
  }, 60_000);

  it('a history stops at the commit that moved the model to another namespace, and says which IRI the concept had before (Req 18.27)', async () => {
    const NEW = 'https://acme.example/shop/';
    const old = billing.slice(0, billing.indexOf('element/'));
    const moved = `${NEW}${billing.slice(old.length)}`;
    // Moved in Model settings, which asks first for a model saved to Git; then committed.
    await a.evaluate(() => { void (window as any).__LA_GRAM_UI__.runCommand({ command: 'model-settings' }); });
    await a.locator('.la-dialog[aria-label="Model settings"]').waitFor({ state: 'visible' });
    await answer(a, { namespace: NEW });
    const warning = a.locator('.la-dialog[aria-label="Model saved to Git"]');
    await warning.waitFor({ state: 'visible' });
    await warning.locator('.la-button.primary').click();
    await warning.waitFor({ state: 'detached' });
    await until(async () => (await nameOf(a, moved)).length === 1, 'the move');
    // The model tree's root is the model's name still, not *Model*.
    await until(
      async () => (await a.locator('model-explorer .row[data-kind="model"] .label').innerText().catch(() => '')) === 'Shop',
      'the tree’s root named Shop',
    );
    await commit('Move the shop', `<${NEW}>`);
    await closeMessages(a);

    // The element's history is its IRI's: made, under this one, by the move.
    await a.locator(`.djs-container .djs-shape[data-element-id="${moved}"]`).click({ button: 'right' });
    const menu = a.locator('.djs-popup.la-context-menu');
    await menu.waitFor({ state: 'visible' });
    await menu.locator('.entry', { hasText: 'Show history' }).click();
    const history = a.locator('history-panel');
    const status = history.locator('li.concept-status');
    await until(async () => /looked at\./.test(await status.last().innerText().catch(() => '')), 'the moved element’s commits to be read');
    expect(text(await status.last().innerText())).toBe(
      `1 commit looked at. This is where the model was moved to this namespace: the history before it is under ${billing}. Look further`,
    );
    expect(text(await history.locator('.former-iri').innerText())).toBe(billing);
    const rows = history.locator('ul.commits li[data-git]');
    expect((await rows.locator('.message').allInnerTexts()).map(text)).toEqual(['Git Move the shop']);
    expect((await rows.locator('.what').allInnerTexts()).map(text)).toEqual(['added']);
    await session.screenshot('git-history-concept-moved');
  }, 90_000);
});
