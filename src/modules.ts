/**
 * Switchable modules (Req 18.1): parts of la-gram that can be turned off. Off,
 * a module shows nothing, loads none of its code and talks to no one.
 *
 * Switched in these places, the first winning (Req 19.7):
 *
 * - the build — a module the build leaves out is never registered
 *   (`LA_GRAM_GIT=off` for Git storage; `index.ts`);
 * - the deployment's configuration (`config.ts`): `unavailable` — not
 *   registered either;
 * - `?<id>=off` in the address — off for the session;
 * - the user's choice, kept on this machine (`localStorage`) — File › Settings…;
 * - the deployment's default: `on`, or `off` until the user switches it on;
 * - the module's own default: on, unless it says otherwise (`defaultOn`);
 *
 * A module's code is imported when it starts, so one that stays off is never
 * fetched. *Validation* is the app's own code, started with it unless switched
 * off here (`moduleChosen`), before the deployment's say is known (Req 6.16).
 * The interface draws annotations itself. `index.ts` asks `moduleChosen` in
 * the same way before it mounts the interface (Req 3.50).
 */

import type { ModuleAvailability } from './config.js';

/** A module la-gram can switch. */
export interface ModuleDescriptor {
  id: string;
  label: string;
  /** What it does, in a line, for File › Settings…. */
  detail: string;
  /** Whether it is on where neither the user nor the deployment says: on unless `false` (*Suggested properties*). */
  defaultOn?: boolean;
  /**
   * Loads the module's code, for a module whose code is not part of the app's own. The switchboard waits for it before
   * it calls `start`, and does not call `start` if the module was switched off in the meantime.
   */
  load?(): Promise<unknown>;
  /** Starts the module. */
  start(): Promise<StartedModule>;
}

/** A started module. */
export interface StartedModule {
  stop(): void;
}

/** A module as File › Settings… shows it. */
export interface ModuleSwitch {
  id: string;
  label: string;
  detail: string;
  enabled: boolean;
}

/** A start that has not finished yet. */
interface StartUnderWay {
  /** Whether the module is to run when the start has finished. `false` once it is switched off in the meantime. */
  wanted: boolean;
  /** Resolves when the start has finished. It never rejects, because a start that fails is reported. */
  finished: Promise<void>;
}

const KEY = 'la-gram:modules';

/** The registered modules, which of them run, and the setting. */
export class ModuleSwitchboard {
  private readonly modules: ModuleDescriptor[] = [];
  private readonly running = new Map<string, StartedModule>();
  /** The starts that have not finished yet, by module. A module is in this map or in `running`, never in both. */
  private readonly starting = new Map<string, StartUnderWay>();
  private readonly sessionOff: Set<string>;

  constructor(
    params: URLSearchParams = new URLSearchParams(),
    private readonly storage: Storage | undefined = safeLocalStorage(),
    private readonly onError: (id: string, err: unknown) => void = (id, err) =>
      console.error(`[la-gram] The ${id} module did not start`, err),
    /** The deployment's availability per module (`config.ts`); absent: `on`. */
    private readonly availability: Record<string, ModuleAvailability> = {},
  ) {
    this.sessionOff = new Set([...params.entries()].filter(([, v]) => v === 'off').map(([k]) => k));
  }

  /** Register a module — unless the deployment makes it unavailable. */
  register(module: ModuleDescriptor): void {
    if (this.availability[module.id] === 'unavailable') return;
    this.modules.push(module);
  }

  /**
   * Whether a module is on: not off for the session; else the user's choice; else the deployment's default; else the
   * module's own.
   */
  enabled(id: string): boolean {
    const module = this.modules.find((m) => m.id === id);
    if (!module || this.sessionOff.has(id)) return false;
    const chosen = this.setting()[id];
    if (chosen !== undefined) return chosen;
    const deployed = this.availability[id];
    return deployed !== undefined ? deployed !== 'off' : module.defaultOn !== false;
  }

  /** Whether the module is running. `false` while it is still starting. */
  isRunning(id: string): boolean {
    return this.running.has(id);
  }

  /** The registered modules, for File › Settings…. */
  list(): ModuleSwitch[] {
    return this.modules.map((m) => ({ id: m.id, label: m.label, detail: m.detail, enabled: this.enabled(m.id) }));
  }

  /** Starts every module that is on, one after another. Resolves when the last of them has started. */
  async startEnabled(): Promise<void> {
    for (const module of this.modules) if (this.enabled(module.id)) await this.start(module);
  }

  /**
   * Switches a module on or off on this machine, and starts or stops it.
   *
   * Switched on, it resolves when the module has started. Switched off while the module is still starting, it resolves
   * at once: the module then does not start, or stops as soon as its start has finished.
   */
  async set(id: string, on: boolean): Promise<void> {
    const module = this.modules.find((m) => m.id === id);
    if (!module) return;
    this.sessionOff.delete(id);
    // The choice is kept either way: a module the deployment has off by default stays on once switched on.
    const setting = { ...this.setting(), [id]: on };
    try {
      this.storage?.setItem(KEY, JSON.stringify(setting));
    } catch {
      // Storage refused: the switch holds for the session.
    }
    if (on) {
      await this.start(module);
      return;
    }
    const underWay = this.starting.get(id);
    if (underWay) underWay.wanted = false;
    this.running.get(id)?.stop();
    this.running.delete(id);
  }

  /**
   * Starts a module that is not running. Resolves when it has started.
   *
   * If the module is starting already, this waits for that start. A second start would run the module twice, and only
   * one of the two could be stopped later. Loading a module's code can take seconds, and File › Settings… can be used
   * during that time (Req 18.1).
   */
  private start(module: ModuleDescriptor): Promise<void> {
    if (this.running.has(module.id)) return Promise.resolve();
    let underWay = this.starting.get(module.id);
    if (underWay) {
      underWay.wanted = true;
    } else {
      underWay = { wanted: true, finished: Promise.resolve() };
      this.starting.set(module.id, underWay);
      underWay.finished = this.runStart(module, underWay);
    }
    return underWay.finished;
  }

  /** Loads and starts a module, unless it is switched off in the meantime. Reports a module that fails to start. */
  private async runStart(module: ModuleDescriptor, underWay: StartUnderWay): Promise<void> {
    try {
      if (module.load) await module.load();
      if (!underWay.wanted) return;
      const started = await module.start();
      if (underWay.wanted) this.running.set(module.id, started);
      else started.stop();
    } catch (err: unknown) {
      this.onError(module.id, err);
    } finally {
      this.starting.delete(module.id);
    }
  }

  private setting(): Record<string, boolean> {
    return readSetting(this.storage);
  }
}

/**
 * What this session and this machine say of a module before the deployment's configuration is read: `false` for
 * `?<id>=off`, else the user's choice kept here, else `undefined`. `index.ts` asks this function before it creates
 * the app, so as not to start validation that the user has switched off (Req 6.16). `index.ts` asks it again before
 * it mounts the interface, so as not to draw annotations while the user has the *Annotations* module off
 * (Req 3.50). The deployment's say comes with its configuration.
 */
export function moduleChosen(id: string, params: URLSearchParams, storage: Storage | undefined = safeLocalStorage()): boolean | undefined {
  if (params.getAll(id).includes('off')) return false;
  const chosen = readSetting(storage)[id];
  return typeof chosen === 'boolean' ? chosen : undefined;
}

function readSetting(storage: Storage | undefined): Record<string, boolean> {
  try {
    const raw = storage?.getItem(KEY);
    const parsed: unknown = raw ? JSON.parse(raw) : {};
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, boolean>) : {};
  } catch {
    return {};
  }
}

function safeLocalStorage(): Storage | undefined {
  try {
    return typeof localStorage === 'undefined' ? undefined : localStorage;
  } catch {
    return undefined;
  }
}
