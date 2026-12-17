import type { AppShell } from '../app-shell.js';

/**
 * Lays the shell's dock out at a size, as its `ResizeObserver` does in a browser once the page is drawn.
 *
 * jsdom lays nothing out, and its `ResizeObserver` never reports (`tests/setup/jsdom-shims.ts`): until a test does
 * this, nothing in the dock is drawn, so no panel is visible (WB-DD-3, visible means drawn).
 */
export function layOutDock(shell: AppShell, width = 1400, height = 860): void {
  const dock = (shell as unknown as { dock: { element: HTMLElement; fitToElement(): void } }).dock;
  Object.defineProperty(dock.element, 'clientWidth', { configurable: true, get: () => width });
  Object.defineProperty(dock.element, 'clientHeight', { configurable: true, get: () => height });
  dock.fitToElement();
}
