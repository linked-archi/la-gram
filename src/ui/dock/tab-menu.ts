/**
 * A view's tab's menu (Req 24.15, VT-DD-20): *Close*, *Close the other tabs* and *Close the tabs to the right*, those of
 * its place. Opened by a right-click on the tab, or, on Windows and Linux, by the menu key or Shift+F10 on it.
 *
 * La-gram's own, not dockview's (VT-DD-20): dockview's items close tabs with no word to `mount-ui`, and its rows take
 * neither the focus nor the keys. Dockview's is kept empty (`getTabContextMenuItems`, WB-DD-11).
 *
 * Opened, its first entry has the focus; ↑ ↓ Home End move along it; Enter or Space chooses; Esc or Tab closes it and
 * puts the focus back on the tab. A press outside closes it, as does the focus moving elsewhere in the page, the focus
 * left where it went. An entry that cannot be chosen now is said so (`aria-disabled`), and keeps its place in the keys.
 *
 * It is drawn in the document, over everything (`position: fixed`), as the list of views is: inside the views' dock,
 * the views' panel would clip it. Purely presentational: a choice is a `tab-menu-choose` event, `{ action }`, which
 * `<la-views>` executes; the menu closes itself first.
 */

import { LitElement, css, html } from 'lit';
import { customElement, property } from 'lit/decorators.js';

/** What a tab's menu does: closes the tab, the other tabs of its place, or those after it there. */
export type TabMenuAction = 'close' | 'close-others' | 'close-right';

/** An entry of the menu: what it does, its name, and whether it can be chosen now. */
export interface TabMenuEntry {
  readonly action: TabMenuAction;
  readonly label: string;
  readonly disabled: boolean;
}

/** How near the window's edges it may come. */
const MARGIN = 8;

@customElement('la-tab-menu')
export class LaTabMenu extends LitElement {
  static override styles = css`
    :host {
      position: fixed;
      z-index: 1000;
      display: block;
      box-sizing: border-box;
      min-width: 200px;
      padding: 4px 0;
      background: #fff;
      border: 1px solid #dadce0;
      border-radius: 6px;
      box-shadow: 0 4px 16px rgba(0, 0, 0, 0.16);
      font-family: system-ui, -apple-system, 'Segoe UI', sans-serif;
      font-size: 13px;
      color: #202124;
    }
    button {
      display: block;
      width: 100%;
      text-align: left;
      border: 0;
      background: none;
      padding: 6px 14px;
      font: inherit;
      color: inherit;
      cursor: pointer;
    }
    button:hover,
    button:focus-visible {
      background: #eef3fd;
      outline: none;
    }
    button[aria-disabled='true'] {
      color: #80868b;
      cursor: default;
    }
    button[aria-disabled='true']:hover {
      background: none;
    }
  `;

  /** Its entries, in order. */
  @property({ attribute: false }) entries: readonly TabMenuEntry[] = [];
  /** The tab's name, which the menu bears. */
  @property() label = '';
  /** The tab it is the menu of, which takes the focus back. */
  anchor: HTMLElement | undefined;

  /**
   * Open at `at`, the pointer, else under `anchor`, inside the window; its first entry focused. Appended to the document;
   * closed again by {@link close}, a choice, Esc, Tab, a press outside or the focus moving elsewhere.
   */
  open(anchor: HTMLElement, at?: { x: number; y: number }): void {
    this.anchor = anchor;
    if (!this.isConnected) document.body.append(this);
    const box = anchor.getBoundingClientRect?.();
    const from = at ?? { x: box?.left ?? 0, y: box?.bottom ?? 0 };
    this.style.left = `${from.x}px`;
    this.style.top = `${from.y}px`;
    document.addEventListener('pointerdown', this.onOutside, true);
    void this.updateComplete.then(() => {
      if (!this.isConnected) return;
      this.keepInWindow(from);
      this.items()[0]?.focus();
    });
  }

  /** Closed: out of the document — and the focus back on the tab, unless `refocus` is false. */
  close(refocus = true): void {
    if (!this.isConnected) return;
    document.removeEventListener('pointerdown', this.onOutside, true);
    this.remove();
    if (refocus && this.anchor?.isConnected) this.anchor.focus();
    this.dispatchEvent(new CustomEvent('tab-menu-closed'));
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    document.removeEventListener('pointerdown', this.onOutside, true);
  }

  /** Moved left, or above the point it opens at, so that the whole menu is in the window. */
  private keepInWindow(from: { x: number; y: number }): void {
    const box = this.getBoundingClientRect();
    const width = globalThis.innerWidth ?? 1200;
    const height = globalThis.innerHeight ?? 800;
    const left = Math.max(MARGIN, Math.min(from.x, width - box.width - MARGIN));
    const top = from.y + box.height > height - MARGIN ? Math.max(MARGIN, from.y - box.height) : from.y;
    this.style.left = `${left}px`;
    this.style.top = `${top}px`;
  }

  /** A press outside the menu closes it, the focus left where it goes. */
  private onOutside = (e: Event): void => {
    if (!e.composedPath().includes(this)) this.close(false);
  };

  /** The entries' buttons, in order. */
  private items(): HTMLButtonElement[] {
    return [...this.renderRoot.querySelectorAll<HTMLButtonElement>('button[role="menuitem"]')];
  }

  private choose(entry: TabMenuEntry): void {
    if (entry.disabled) return;
    this.close();
    this.dispatchEvent(new CustomEvent<{ action: TabMenuAction }>('tab-menu-choose', { detail: { action: entry.action } }));
  }

  private onKeyDown(e: KeyboardEvent): void {
    const items = this.items();
    const at = items.indexOf(this.shadowRoot?.activeElement as HTMLButtonElement);
    const to =
      e.key === 'ArrowDown'
        ? (at + 1) % items.length
        : e.key === 'ArrowUp'
          ? (at - 1 + items.length) % items.length
          : e.key === 'Home'
            ? 0
            : e.key === 'End'
              ? items.length - 1
              : undefined;
    if (to !== undefined) {
      e.preventDefault();
      e.stopPropagation();
      items[to]?.focus();
      return;
    }
    if (e.key === 'Escape' || e.key === 'Tab') {
      // Only the menu closes: not the page's Esc too (a maximized panel restored, a selection dropped).
      e.preventDefault();
      e.stopPropagation();
      this.close();
    }
  }

  /** The focus gone elsewhere in the page: closed, the focus left there. */
  private onFocusOut(e: FocusEvent): void {
    const to = e.relatedTarget;
    if (to instanceof Node && !this.shadowRoot?.contains(to) && !this.contains(to)) this.close(false);
  }

  override render() {
    return html`<div
      role="menu"
      aria-label=${this.label}
      @keydown=${(e: KeyboardEvent) => this.onKeyDown(e)}
      @focusout=${(e: FocusEvent) => this.onFocusOut(e)}
    >
      ${this.entries.map(
        (entry) => html`<button
          type="button"
          role="menuitem"
          tabindex="-1"
          data-action=${entry.action}
          aria-disabled=${entry.disabled ? 'true' : 'false'}
          @click=${() => this.choose(entry)}
        >
          ${entry.label}
        </button>`,
      )}
    </div>`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'la-tab-menu': LaTabMenu;
  }
}
