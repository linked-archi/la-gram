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
 * A module can be one not offered unless asked for (`offered: false`, a test feature: *ArchiMate 4 exchange (draft)*):
 * registered only where the deployment names it (`on` or `off`), where the address asks for it — `?<id>=on`, which
 * switches it on as a choice in File › Settings… does, kept on this machine — or where the user has switched it on
 * or off here before. Elsewhere nothing of it is shown.
 *
 * A module's code is imported when it starts, so one that stays off is never
 * fetched. *Validation* is the app's own code, started with it unless switched
 * off here (`moduleChosen`), before the deployment's say is known (Req 6.16).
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
   * Whether it is offered where neither the deployment, the address nor the user asks for it: offered unless `false`
   * (a test feature).
   */
  offered?: boolean;
  /** Import and start it. */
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

const KEY = 'la-gram:modules';

/** The registered modules, which of them run, and the setting. */
export class ModuleSwitchboard {
  private readonly modules: ModuleDescriptor[] = [];
  private readonly running = new Map<string, StartedModule>();
  private readonly sessionOff: Set<string>;
  /** `?<id>=on`: a module not offered unless asked for, asked for. */
  private readonly askedFor: Set<string>;

  constructor(
    params: URLSearchParams = new URLSearchParams(),
    private readonly storage: Storage | undefined = safeLocalStorage(),
    private readonly onError: (id: string, err: unknown) => void = (id, err) =>
      console.error(`[la-gram] The ${id} module did not start`, err),
    /** The deployment's availability per module (`config.ts`); absent: `on`. */
    private readonly availability: Record<string, ModuleAvailability> = {},
  ) {
    this.sessionOff = new Set([...params.entries()].filter(([, v]) => v === 'off').map(([k]) => k));
    this.askedFor = new Set([...params.entries()].filter(([, v]) => v === 'on').map(([k]) => k));
  }

  /**
   * Register a module — unless the deployment makes it unavailable, or it is one not offered unless asked for and
   * nothing asks for it.
   */
  register(module: ModuleDescriptor): void {
    if (this.availability[module.id] === 'unavailable') return;
    if (module.offered === false) {
      // `?<id>=on` is read for such a module only: `?git=<link>` names a file to open.
      const asked = this.askedFor.has(module.id) && !this.sessionOff.has(module.id);
      if (!asked && this.availability[module.id] === undefined && this.setting()[module.id] === undefined) return;
      if (asked) this.keep(module.id, true);
    }
    this.modules.push(module);
  }

  /**
   * Whether a module is on: not off for the session; else the user's choice; else the deployment's default; else the
   * module's own.
   */
  enabled(id: string): boolean {
    const module = this.modules.find((m) => m.id === id);
    if (!module || this.sessionOff.has(id)) return false;
    // Asked for in the address: on, though storage refused to keep the choice.
    if (module.offered === false && this.askedFor.has(id)) return true;
    const chosen = this.setting()[id];
    if (chosen !== undefined) return chosen;
    const deployed = this.availability[id];
    return deployed !== undefined ? deployed !== 'off' : module.defaultOn !== false;
  }

  /** Whether it is running. */
  isRunning(id: string): boolean {
    return this.running.has(id);
  }

  /** The registered modules, for File › Settings…. */
  list(): ModuleSwitch[] {
    return this.modules.map((m) => ({ id: m.id, label: m.label, detail: m.detail, enabled: this.enabled(m.id) }));
  }

  /** Start every module that is on. */
  async startEnabled(): Promise<void> {
    for (const module of this.modules) if (this.enabled(module.id)) await this.start(module);
  }

  /** Switch a module on or off, here, and start or stop it now. */
  async set(id: string, on: boolean): Promise<void> {
    const module = this.modules.find((m) => m.id === id);
    if (!module) return;
    this.sessionOff.delete(id);
    this.askedFor.delete(id);
    // The choice is kept either way: a module the deployment has off by default stays on once switched on.
    this.keep(id, on);
    if (on && !this.running.has(id)) await this.start(module);
    if (!on) {
      this.running.get(id)?.stop();
      this.running.delete(id);
    }
  }

  private async start(module: ModuleDescriptor): Promise<void> {
    try {
      this.running.set(module.id, await module.start());
    } catch (err: unknown) {
      this.onError(module.id, err);
    }
  }

  private setting(): Record<string, boolean> {
    return readSetting(this.storage);
  }

  /** Keep the user's choice for a module on this machine; storage refused, nothing is kept. */
  private keep(id: string, on: boolean): void {
    try {
      this.storage?.setItem(KEY, JSON.stringify({ ...this.setting(), [id]: on }));
    } catch {
      // Storage refused: the switch holds for the session.
    }
  }
}

/**
 * What this session and this machine say of a module before the deployment's configuration is read: `false` for
 * `?<id>=off`, else the user's choice kept here, else `undefined`. What starts with the app — validation (Req 6.16) —
 * asks it, so as not to start what the user has switched off; the deployment's say comes with its configuration.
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
