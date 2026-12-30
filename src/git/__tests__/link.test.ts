/**
 * Repository links as people paste them (Req 18.2), and a bound file's, as Model settings shows it (Req 18.30).
 */
import { describe, it, expect } from 'vitest';
import { fileLink, isCommitId, parseRepositoryLink, repositoryLinkProblem, startLink } from '../link.js';

describe('GitHub links', () => {
  it('a repository, with or without .git', () => {
    for (const text of ['https://github.com/acme/arch', 'https://github.com/acme/arch.git', 'https://github.com/acme/arch/']) {
      const link = parseRepositoryLink(text);
      expect(link).toMatchObject({
        host: 'github.com',
        provider: 'github',
        providerKnown: true,
        apiBase: 'https://api.github.com',
        repository: 'acme/arch',
        webUrl: 'https://github.com/acme/arch',
      });
      expect(link.branch).toBeUndefined();
      expect(link.path).toBeUndefined();
    }
  });

  it('a branch, and a file on a branch', () => {
    expect(parseRepositoryLink('https://github.com/acme/arch/tree/dev')).toMatchObject({ branch: 'dev' });
    expect(parseRepositoryLink('https://github.com/acme/arch/blob/main/models/shop%20floor.ttl')).toMatchObject({
      repository: 'acme/arch',
      branch: 'main',
      path: 'models/shop floor.ttl',
    });
  });

  it('a page of the repository that names no branch', () => {
    const link = parseRepositoryLink('https://github.com/acme/arch/pulls');
    expect(link.repository).toBe('acme/arch');
    expect(link.branch).toBeUndefined();
  });

  it('the SSH address, read as the HTTPS one', () => {
    expect(parseRepositoryLink('git@github.com:acme/arch.git')).toMatchObject({ host: 'github.com', repository: 'acme/arch' });
  });

  it('GitHub Enterprise Server: the API under /api/v3', () => {
    const link = parseRepositoryLink('https://github.acme.example/platform/arch');
    expect(link).toMatchObject({ provider: 'github', providerKnown: false, apiBase: 'https://github.acme.example/api/v3' });
  });
});

describe('GitLab links', () => {
  it('a project in subgroups', () => {
    expect(parseRepositoryLink('https://gitlab.com/acme/platform/arch.git')).toMatchObject({
      host: 'gitlab.com',
      provider: 'gitlab',
      apiBase: 'https://gitlab.com/api/v4',
      repository: 'acme/platform/arch',
      webUrl: 'https://gitlab.com/acme/platform/arch',
    });
  });

  it('a file on a branch, after the /-/', () => {
    expect(parseRepositoryLink('https://gitlab.com/acme/platform/arch/-/blob/dev/models/shop.trig')).toMatchObject({
      repository: 'acme/platform/arch',
      branch: 'dev',
      path: 'models/shop.trig',
    });
  });

  it('a self-managed host, its port kept; the /-/ says GitLab', () => {
    expect(parseRepositoryLink('https://git.example.org:8443/acme/arch/-/tree/main')).toMatchObject({
      host: 'git.example.org:8443',
      provider: 'gitlab',
      providerKnown: true,
      apiBase: 'https://git.example.org:8443/api/v4',
      branch: 'main',
    });
  });

  it('an unknown host is GitLab unless the user says GitHub', () => {
    expect(parseRepositoryLink('https://code.example.org/acme/arch')).toMatchObject({ provider: 'gitlab', providerKnown: false });
    expect(parseRepositoryLink('https://code.example.org/acme/arch', 'github')).toMatchObject({
      provider: 'github',
      providerKnown: true,
      apiBase: 'https://code.example.org/api/v3',
    });
  });

  it('ssh:// addresses', () => {
    expect(parseRepositoryLink('ssh://git@gitlab.example.org/acme/arch.git')).toMatchObject({
      host: 'gitlab.example.org',
      repository: 'acme/arch',
    });
  });
});

describe('a file’s link, as Model settings shows it (Req 18.30)', () => {
  it('the host’s page for the file on its branch, read back as the same file', () => {
    const cases = [
      ['https://github.com/acme/arch', 'main', 'models/shop floor.ttl', 'https://github.com/acme/arch/blob/main/models/shop%20floor.ttl'],
      ['https://gitlab.com/acme/ea/arch', 'model-update', 'models/a.trig', 'https://gitlab.com/acme/ea/arch/-/blob/model-update/models/a.trig'],
      ['https://git.acme.internal:8443/ea/arch', 'main', 'a.ttl', 'https://git.acme.internal:8443/ea/arch/-/blob/main/a.ttl'],
      ['https://github.com/acme/arch', 'main', 'models/café-menu.trig', 'https://github.com/acme/arch/blob/main/models/caf%C3%A9-menu.trig'],
      ['https://gitlab.com/acme/arch', 'main', 'models/注文管理.trig', 'https://gitlab.com/acme/arch/-/blob/main/models/%E6%B3%A8%E6%96%87%E7%AE%A1%E7%90%86.trig'],
    ] as const;
    for (const [repository, branch, path, expected] of cases) {
      const link = parseRepositoryLink(repository);
      expect(fileLink(link, branch, path)).toBe(expected);
      expect(parseRepositoryLink(expected)).toMatchObject({ host: link.host, provider: link.provider, repository: link.repository, branch, path });
    }
  });
});

describe('a link to a file as a commit had it (Req 18.34)', () => {
  const COMMIT = '1f0c2d3e4a5b6c7d8e9f00112233445566778899';

  it('a commit’s id in full where the branch goes is a commit: SHA-1’s 40 digits, SHA-256’s 64 — no shorter, no other', () => {
    expect(isCommitId(COMMIT)).toBe(true);
    expect(isCommitId(COMMIT.toUpperCase())).toBe(true);
    expect(isCommitId(COMMIT + COMMIT.slice(0, 24))).toBe(true);
    // A short id may as well be a branch: `deadbeef`, `cafe`.
    for (const name of ['main', '1f0c2d3e', COMMIT.slice(0, 39), `${COMMIT}0`, `g${COMMIT.slice(1)}`, 'feature/1f0c2d3e4a5b6c7d8e9f00112233445566778899', '']) {
      expect(isCommitId(name), name).toBe(false);
    }
  });

  it('the host’s own link to the file at the commit, read back as that file at that commit', () => {
    for (const repository of ['https://github.com/acme/arch', 'https://gitlab.com/acme/ea/arch']) {
      const link = parseRepositoryLink(repository);
      const at = fileLink(link, COMMIT, 'models/shop.trig');
      expect(at).toBe(`${repository}${link.provider === 'gitlab' ? '/-' : ''}/blob/${COMMIT}/models/shop.trig`);
      const read = parseRepositoryLink(at);
      expect(read).toMatchObject({ repository: link.repository, branch: COMMIT, path: 'models/shop.trig' });
      expect(isCommitId(read.branch!)).toBe(true);
    }
  });

  it('la-gram’s own address that opens it: the page’s, with ?git= and nothing else of its query', () => {
    const file = `https://github.com/acme/arch/blob/${COMMIT}/models/shop floor.trig`;
    const link = startLink('https://app.example.org/la-gram/?room=standup&model=docs/examples/shop.ttl#x', file);
    expect(link).toBe(`https://app.example.org/la-gram/?git=${encodeURIComponent(file).replace(/%20/g, '+')}`);
    // Read as the page reads its address.
    expect(new URL(link).searchParams.get('git')).toBe(file);
    expect([...new URL(link).searchParams.keys()]).toEqual(['git']);
  });
});

describe('what is refused, and why', () => {
  it('a token in the address', () => {
    expect(repositoryLinkProblem('https://oauth2:abc123@gitlab.com/acme/arch')).toMatch(/token is given separately/);
  });

  it('plain http, but for this machine', () => {
    expect(repositoryLinkProblem('http://github.com/acme/arch')).toMatch(/https/);
    expect(repositoryLinkProblem('http://localhost:8929/acme/arch')).toBeNull();
  });

  it('too little to name a repository, or not an address', () => {
    expect(repositoryLinkProblem('https://github.com/acme')).toMatch(/owner and a repository/);
    expect(repositoryLinkProblem('https://gitlab.com/acme')).toMatch(/group and a project/);
    expect(repositoryLinkProblem('acme/arch')).toMatch(/not an address/);
    expect(repositoryLinkProblem('')).toMatch(/Give the repository/);
  });
});
