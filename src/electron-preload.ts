/**
 * Electron preload: the renderer's one way to the desktop.
 *
 * The renderer runs sandboxed and without Node (`electron-main.ts`). What it
 * needs from the desktop — the native open and save dialogs, and reading or
 * writing the file chosen in one — this exposes as `window.laGramDesktop`, each
 * call a message to the main process, which reads or writes only a file the user
 * chose in a dialog. `ElectronPlatformService` is its one user. And secrets — the
 * Git module's tokens — which the main process keeps encrypted with the system
 * keychain (`git/credentials.ts`). And the menus' commands for the page — the
 * tabs' (Req 24.15) — which `mount-ui` listens to.
 */
import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron';
import type { DesktopBridge } from './platform/desktop-bridge.js';

const bridge: DesktopBridge = {
  showOpenDialog: (filters) => ipcRenderer.invoke('la-gram:show-open-dialog', filters),
  showSaveDialog: (filters, defaultPath) => ipcRenderer.invoke('la-gram:show-save-dialog', filters, defaultPath),
  readFile: (file) => ipcRenderer.invoke('la-gram:read-file', file),
  writeFile: (file, content) => ipcRenderer.invoke('la-gram:write-file', file, content),
  secretsAvailable: () => ipcRenderer.invoke('la-gram:secrets-available'),
  secretGet: (key) => ipcRenderer.invoke('la-gram:secret-get', key),
  secretSet: (key, value) => ipcRenderer.invoke('la-gram:secret-set', key, value),
  secretDelete: (key) => ipcRenderer.invoke('la-gram:secret-delete', key),
  secretKeys: () => ipcRenderer.invoke('la-gram:secret-keys'),
  onMenuCommand: (listener) => {
    const forward = (_event: IpcRendererEvent, command: unknown): void => {
      if (typeof command === 'string') listener(command);
    };
    ipcRenderer.on('la-gram:menu-command', forward);
    return () => void ipcRenderer.removeListener('la-gram:menu-command', forward);
  },
};

contextBridge.exposeInMainWorld('laGramDesktop', bridge);
