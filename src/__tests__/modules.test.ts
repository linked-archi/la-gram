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

  describe('a module not offered unless asked for (a test feature: ArchiMate 4 exchange (draft), AX4-2)', () => {
    const draft = () => {
      const m = module('archimate4-exchange');
      return { ...m, descriptor: { ...m.descriptor, defaultOn: false, offered: false } };
    };

    it('nothing asks for it: not registered, not listed, nothing to switch', async () => {
      const m = draft();
      const board = new ModuleSwitchboard(new URLSearchParams(), new MemoryStorage());
      board.register(m.descriptor);
      await board.startEnabled();
      expect(board.list()).toEqual([]);
      await board.set('archimate4-exchange', true);
      expect(m.start).not.toHaveBeenCalled();
    });

    it('the deployment names it: offered, as it says — “off” off until switched on, “on” on', async () => {
      const off = new ModuleSwitchboard(new URLSearchParams(), new MemoryStorage(), undefined, { 'archimate4-exchange': 'off' });
      off.register(draft().descriptor);
      expect(off.list().map((s) => [s.id, s.enabled])).toEqual([['archimate4-exchange', false]]);
      const on = new ModuleSwitchboard(new URLSearchParams(), new MemoryStorage(), undefined, { 'archimate4-exchange': 'on' });
      on.register(draft().descriptor);
      expect(on.enabled('archimate4-exchange')).toBe(true);
    });

    it('?<id>=on: offered and on, kept on this machine; switched off there, still offered, off', async () => {
      const storage = new MemoryStorage();
      const m = draft();
      const board = new ModuleSwitchboard(new URLSearchParams('archimate4-exchange=on'), storage);
      board.register(m.descriptor);
      await board.startEnabled();
      expect(m.start).toHaveBeenCalledOnce();
      expect(JSON.parse(storage.getItem('la-gram:modules')!)).toEqual({ 'archimate4-exchange': true });

      // Next time, without the address: offered and on, as chosen.
      const next = new ModuleSwitchboard(new URLSearchParams(), storage);
      next.register(draft().descriptor);
      expect(next.enabled('archimate4-exchange')).toBe(true);
      await next.set('archimate4-exchange', false);
      const after = new ModuleSwitchboard(new URLSearchParams(), storage);
      after.register(draft().descriptor);
      expect(after.list().map((s) => [s.id, s.enabled])).toEqual([['archimate4-exchange', false]]);
    });

    it('?<id>=on, storage refused: on for the session; switched off, off', async () => {
      const m = draft();
      const board = new ModuleSwitchboard(new URLSearchParams('archimate4-exchange=on'), undefined);
      board.register(m.descriptor);
      expect(board.enabled('archimate4-exchange')).toBe(true);
      await board.set('archimate4-exchange', false);
      expect(board.enabled('archimate4-exchange')).toBe(false);
    });

    it('?<id>=on is read for such a module only, and the deployment’s “unavailable” wins', () => {
      const git = module('git');
      const board = new ModuleSwitchboard(new URLSearchParams('git=on'), new MemoryStorage(), undefined, { git: 'off' });
      board.register(git.descriptor);
      expect(board.enabled('git')).toBe(false);
      const none = new ModuleSwitchboard(new URLSearchParams('archimate4-exchange=on'), new MemoryStorage(), undefined, {
        'archimate4-exchange': 'unavailable',
      });
      none.register(draft().descriptor);
      expect(none.list()).toEqual([]);
    });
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
