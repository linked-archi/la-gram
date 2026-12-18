/**
 * What the desktop build's preload exposes to the renderer as
 * `window.laGramDesktop` (`electron-preload.ts`): the native open and save
 * dialogs, and reading or writing the file chosen in one. The main process
 * answers each call, and reads or writes only a file the user chose in a dialog.
 *
 * And secrets — the Git module's access tokens (Req 18.5): the main process
 * keeps them encrypted with the operating system's keychain (`safeStorage`),
 * under keys `git:<host>`; the renderer never sees the encrypted file.
 *
 * And the other way, what the menus ask of the page: the tabs' commands, which
 * the menus give their keys (Req 24.15, VT-DD-20).
 */
import type { FileFilter } from './interfaces.js';

/**
 * What the desktop app's menus ask of the page (Req 24.15, VT-DD-20): *Next tab*
 * (Ctrl+Tab), *Previous tab* (Ctrl+Shift+Tab) and *Close tab* (Ctrl+W, ⌘W),
 * each on the place in use. A browser keeps those keys: there, none is taken.
 */
export type DesktopMenuCommand = 'next-tab' | 'previous-tab' | 'close-tab';

const MENU_COMMANDS: ReadonlySet<string> = new Set<DesktopMenuCommand>(['next-tab', 'previous-tab', 'close-tab']);

/** Whether what the menus sent is one of their commands: anything else is left. */
export function isDesktopMenuCommand(command: unknown): command is DesktopMenuCommand {
  return typeof command === 'string' && MENU_COMMANDS.has(command);
}

export interface DesktopBridge {
  /** The native open dialog; the chosen path, or `null` when cancelled. */
  showOpenDialog(filters?: FileFilter[]): Promise<string | null>;
  /** The native save dialog, starting at `defaultPath`; the chosen path, or `null`. */
  showSaveDialog(filters?: FileFilter[], defaultPath?: string): Promise<string | null>;
  /** A file chosen in a dialog, as text, with its name. */
  readFile(file: string): Promise<{ content: string; name: string }>;
  /** Write text to a file chosen in a dialog. */
  writeFile(file: string, content: string): Promise<void>;
  /** Whether secrets can be kept encrypted here (a system keychain is there). */
  secretsAvailable?(): Promise<boolean>;
  /** A kept secret, or `null`. */
  secretGet?(key: string): Promise<string | null>;
  /** Keep a secret, encrypted. Refused where there is no keychain. */
  secretSet?(key: string, value: string): Promise<void>;
  /** Forget a secret. */
  secretDelete?(key: string): Promise<void>;
  /** The keys secrets are kept under. */
  secretKeys?(): Promise<string[]>;
  /**
   * Listen to the menus' commands (Req 24.15): each as the menus send it, to be
   * checked by {@link isDesktopMenuCommand}. Returns what stops listening.
   */
  onMenuCommand?(listener: (command: string) => void): () => void;
}

/** The bridge, when the page runs in the desktop build. */
export function desktopBridge(): DesktopBridge | undefined {
  if (typeof window === 'undefined') return undefined;
  const bridge = (window as unknown as { laGramDesktop?: DesktopBridge }).laGramDesktop;
  return typeof bridge === 'object' && bridge !== null ? bridge : undefined;
}
