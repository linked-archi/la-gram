// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from 'vitest';
import { isElectronEnvironment, createPlatformService } from '../platform-factory.js';
import { WebPlatformService } from '../web-platform-service.js';

const BRIDGE = {
  showOpenDialog: async () => null,
  showSaveDialog: async () => null,
  readFile: async () => ({ content: '', name: '' }),
  writeFile: async () => undefined,
};

/** The page's window, where the desktop preload puts its bridge. */
const desktopWindow = window as unknown as { laGramDesktop?: typeof BRIDGE };

describe('isElectronEnvironment', () => {
  afterEach(() => {
    delete desktopWindow.laGramDesktop;
    // The real process back: the test runner's own messaging needs it.
    vi.unstubAllGlobals();
  });

  it('returns false in a normal browser environment', () => {
    expect(isElectronEnvironment()).toBe(false);
  });

  it('returns true when the desktop preload exposes its bridge', () => {
    desktopWindow.laGramDesktop = BRIDGE;
    expect(isElectronEnvironment()).toBe(true);
  });

  it('does not go by process.versions.electron: the desktop renderer has no Node', () => {
    vi.stubGlobal('process', { versions: { electron: '44.9.0' } });
    expect(isElectronEnvironment()).toBe(false);
  });
});

describe('createPlatformService', () => {
  afterEach(() => {
    delete desktopWindow.laGramDesktop;
  });

  it('returns WebPlatformService in a browser environment', async () => {
    const service = await createPlatformService();
    expect(service).toBeInstanceOf(WebPlatformService);
    expect(service.isDesktop()).toBe(false);
  });

  it('returns the desktop service when the bridge is there', async () => {
    desktopWindow.laGramDesktop = BRIDGE;
    const service = await createPlatformService();
    expect(service.isDesktop()).toBe(true);
  });
});
