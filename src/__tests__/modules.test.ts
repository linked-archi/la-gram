/**
 * Switchable modules (Req 18.1): on by default; off by a setting kept on this
 * machine, or by `?<id>=off` for the session; started and stopped as switched.
 */
import { describe, it, expect, vi } from 'vitest';
import { ModuleSwitchboard, moduleChosen, type ModuleDescriptor } from '../modules.js';
import { MemoryStorage } from '../git/__tests__/memory-storage.js';

function module(id = 'git') {
  const stop = vi.fn();
  const start = vi.fn(async () => ({ stop }));
  const descriptor: ModuleDescriptor = { id, label: 'Git storage', detail: 'commits', start };
  return { descriptor, start, stop };
}

/** A module that waits, while its code loads and again while it starts, until the test lets it go on. */
function slowModule(id = 'git') {
  const gate = () => {
    let open = (): void => undefined;
    const opened = new Promise<void>((resolve) => {
      open = resolve;
    });
    return { opened, open };
  };
  const loading = gate();
  const starting = gate();
  const stop = vi.fn();
  const load = vi.fn(() => loading.opened);
  const start = vi.fn(async () => {
    await starting.opened;
    return { stop };
  });
  const descriptor: ModuleDescriptor = { id, label: 'Git storage', detail: 'commits', load, start };
  return { descriptor, load, start, stop, loaded: loading.open, started: starting.open };
}

describe('the switchboard', () => {
  it('a registered module is on, and starts', async () => {
    const m = module();
    const board = new ModuleSwitchboard(new URLSearchParams(), new MemoryStorage());
    board.register(m.descriptor);
    await board.startEnabled();
    expect(m.start).toHaveBeenCalledOnce();
    expect(board.list()).toEqual([{ id: 'git', label: 'Git storage', detail: 'commits', enabled: true }]);
    expect(board.isRunning('git')).toBe(true);
  });

  it('switched off here: not started, and remembered on this machine', async () => {
    const storage = new MemoryStorage();
    const first = module();
    const board = new ModuleSwitchboard(new URLSearchParams(), storage);
    board.register(first.descriptor);
    await board.startEnabled();
    await board.set('git', false);
    expect(first.stop).toHaveBeenCalledOnce();
    expect(board.isRunning('git')).toBe(false);

    const next = module();
    const again = new ModuleSwitchboard(new URLSearchParams(), storage);
    again.register(next.descriptor);
    await again.startEnabled();
    expect(next.start).not.toHaveBeenCalled();
    expect(again.list()[0].enabled).toBe(false);

    await again.set('git', true);
    expect(next.start).toHaveBeenCalledOnce();
    expect(JSON.parse(storage.getItem('la-gram:modules')!)).toEqual({ git: true });
  });

  it('the deployment’s “off”: off until the user switches it on — and that choice is kept', async () => {
    const storage = new MemoryStorage();
    const m = module();
    const board = new ModuleSwitchboard(new URLSearchParams(), storage, undefined, { git: 'off' });
    board.register(m.descriptor);
    await board.startEnabled();
    expect(m.start).not.toHaveBeenCalled();
    expect(board.list()[0].enabled).toBe(false);
    await board.set('git', true);
    const next = module();
    const again = new ModuleSwitchboard(new URLSearchParams(), storage, undefined, { git: 'off' });
    again.register(next.descriptor);
    await again.startEnabled();
    expect(next.start).toHaveBeenCalledOnce();
  });

  it('a module off of its own (Suggested properties): off until switched on; a deployment’s “on” turns it on', async () => {
    const storage = new MemoryStorage();
    const m = module('suggestions');
    const board = new ModuleSwitchboard(new URLSearchParams(), storage);
    board.register({ ...m.descriptor, defaultOn: false });
    await board.startEnabled();
    expect(m.start).not.toHaveBeenCalled();
    expect(board.list()[0].enabled).toBe(false);
    // Switched on here: on, and kept.
    await board.set('suggestions', true);
    expect(m.start).toHaveBeenCalledOnce();
    const kept = new ModuleSwitchboard(new URLSearchParams(), storage);
    kept.register({ ...module('suggestions').descriptor, defaultOn: false });
    expect(kept.enabled('suggestions')).toBe(true);
    // A deployment that has it on, where the user has not chosen.
    const deployed = new ModuleSwitchboard(new URLSearchParams(), new MemoryStorage(), undefined, { suggestions: 'on' });
    deployed.register({ ...module('suggestions').descriptor, defaultOn: false });
    expect(deployed.enabled('suggestions')).toBe(true);
  });

  it('the deployment’s “unavailable”: not registered, not listed, nothing to switch', async () => {
    const m = module();
    const board = new ModuleSwitchboard(new URLSearchParams(), new MemoryStorage(), undefined, { git: 'unavailable' });
    board.register(m.descriptor);
    await board.startEnabled();
    expect(board.list()).toEqual([]);
    expect(m.start).not.toHaveBeenCalled();
    await board.set('git', true);
    expect(m.start).not.toHaveBeenCalled();
  });

  it('?git=off: off for the session, the setting untouched', async () => {
    const storage = new MemoryStorage();
    const m = module();
    const board = new ModuleSwitchboard(new URLSearchParams('git=off&room=shop'), storage);
    board.register(m.descriptor);
    await board.startEnabled();
    expect(m.start).not.toHaveBeenCalled();
    expect(storage.length).toBe(0);
    await board.set('git', true);
    expect(m.start).toHaveBeenCalledOnce();
  });

  it('what the session and this machine say before the deployment is read: what starts with the app asks (Req 6.16)', async () => {
    const storage = new MemoryStorage();
    expect(moduleChosen('validation', new URLSearchParams(), storage)).toBeUndefined();
    expect(moduleChosen('validation', new URLSearchParams('model=shop.ttl&validation=off'), storage)).toBe(false);
    // As the switchboard keeps a choice.
    const board = new ModuleSwitchboard(new URLSearchParams(), storage);
    board.register(module('validation').descriptor);
    board.register(module('git').descriptor);
    await board.set('validation', false);
    await board.set('git', true);
    expect(moduleChosen('validation', new URLSearchParams(), storage)).toBe(false);
    expect(moduleChosen('git', new URLSearchParams(), storage)).toBe(true);
    expect(moduleChosen('git', new URLSearchParams('git=off'), storage)).toBe(false);
    expect(moduleChosen('validation', new URLSearchParams(), undefined)).toBeUndefined();
  });

  it('a build without the module: nothing to switch, nothing on', () => {
    const board = new ModuleSwitchboard(new URLSearchParams(), new MemoryStorage());
    expect(board.list()).toEqual([]);
    expect(board.enabled('git')).toBe(false);
  });

  it('a module that fails to start is reported, and not running', async () => {
    const onError = vi.fn();
    const board = new ModuleSwitchboard(new URLSearchParams(), new MemoryStorage(), onError);
    board.register({ id: 'git', label: 'Git', detail: '', start: async () => Promise.reject(new Error('chunk failed')) });
    await board.startEnabled();
    expect(onError).toHaveBeenCalledWith('git', expect.any(Error));
    expect(board.isRunning('git')).toBe(false);
  });
});

describe('a module switched while la-gram is still starting its modules (Req 18.1)', () => {
  function boardWith(...descriptors: ModuleDescriptor[]) {
    const board = new ModuleSwitchboard(new URLSearchParams(), new MemoryStorage());
    for (const descriptor of descriptors) board.register(descriptor);
    return board;
  }

  it('starts once when it is switched on while a module before it is still starting', async () => {
    const git = slowModule();
    const suggestions = module('suggestions');
    const board = boardWith(git.descriptor, { ...suggestions.descriptor, defaultOn: false });
    const allStarted = board.startEnabled();
    await board.set('suggestions', true);
    expect(board.isRunning('suggestions')).toBe(true);
    git.loaded();
    git.started();
    await allStarted;
    expect(suggestions.start).toHaveBeenCalledOnce();
    await board.set('suggestions', false);
    expect(suggestions.stop).toHaveBeenCalledOnce();
    expect(board.isRunning('suggestions')).toBe(false);
  });

  it('does not start when it is switched off while its code is loading, and starts when it is switched on later', async () => {
    const git = slowModule();
    const board = boardWith(git.descriptor);
    const allStarted = board.startEnabled();
    // Resolves although the code has not arrived: File › Settings… does not wait for it.
    await board.set('git', false);
    git.loaded();
    git.started();
    await allStarted;
    expect(git.start).not.toHaveBeenCalled();
    expect(board.isRunning('git')).toBe(false);

    await board.set('git', true);
    expect(git.start).toHaveBeenCalledOnce();
    expect(board.isRunning('git')).toBe(true);
  });

  it('stops as soon as it has started when it is switched off while it starts', async () => {
    const git = slowModule();
    git.loaded();
    const board = boardWith(git.descriptor);
    const allStarted = board.startEnabled();
    await vi.waitFor(() => expect(git.start).toHaveBeenCalledOnce());
    await board.set('git', false);
    expect(git.stop).not.toHaveBeenCalled();
    git.started();
    await allStarted;
    expect(git.stop).toHaveBeenCalledOnce();
    expect(board.isRunning('git')).toBe(false);
  });

  it.each([
    ['while its code is loading', false],
    ['while it starts', true],
  ])('runs once when it is switched off and on again %s, and switching it off then stops it', async (_when, codeLoaded) => {
    const git = slowModule();
    const board = boardWith(git.descriptor);
    if (codeLoaded) git.loaded();
    const allStarted = board.startEnabled();
    if (codeLoaded) await vi.waitFor(() => expect(git.start).toHaveBeenCalledOnce());
    await board.set('git', false);
    let switchedOn = false;
    const on = board.set('git', true).then(() => {
      switchedOn = true;
    });
    git.loaded();
    await vi.waitFor(() => expect(git.start).toHaveBeenCalled());
    // Switching it on takes until the module has started.
    expect([switchedOn, board.isRunning('git')]).toEqual([false, false]);
    git.started();
    await Promise.all([allStarted, on]);
    expect([git.load.mock.calls.length, git.start.mock.calls.length, git.stop.mock.calls.length]).toEqual([1, 1, 0]);
    expect(board.isRunning('git')).toBe(true);
    await board.set('git', false);
    expect(git.stop).toHaveBeenCalledOnce();
    expect(board.isRunning('git')).toBe(false);
  });

  it('is reported when its code cannot be loaded, and can be switched on again', async () => {
    const onError = vi.fn();
    const git = module();
    const load = vi.fn<() => Promise<unknown>>().mockRejectedValueOnce(new Error('chunk failed')).mockResolvedValue(undefined);
    const board = new ModuleSwitchboard(new URLSearchParams(), new MemoryStorage(), onError);
    board.register({ ...git.descriptor, load });
    await board.startEnabled();
    expect(onError).toHaveBeenCalledExactlyOnceWith('git', expect.any(Error));
    expect([git.start.mock.calls.length, board.isRunning('git')]).toEqual([0, false]);
    await board.set('git', true);
    expect([git.start.mock.calls.length, board.isRunning('git')]).toEqual([1, true]);
  });
});
