/**
 * What la-gram draws in the dock: each panel's content, its tab, and a group's buttons right of its tabs.
 */
import type {
  DockviewGroupPanel,
  GroupPanelPartInitParameters,
  IContentRenderer,
  IGroupHeaderProps,
  IHeaderActionsRenderer,
  ITabRenderer,
  TabPartInitParameters,
} from 'dockview';
import { html, nothing, render } from 'lit';
import type { Dock } from './dock.js';

/**
 * A panel's content: the shell's template, holding the panel's slots (WB-DD-1). The panel itself stays a child of
 * `<app-shell>`; docking moves the slot, never the panel.
 */
export class SlotContent implements IContentRenderer {
  readonly element = document.createElement('div');

  constructor(
    readonly id: string,
    private readonly dock: Dock,
  ) {
    this.element.className = 'dock-part';
    this.element.dataset['panel'] = id;
  }

  init(_params: GroupPanelPartInitParameters): void {
    this.dock.parts.add(this);
    this.refresh();
  }

  refresh(): void {
    render(this.dock.host.content(this.id), this.element);
  }

  dispose(): void {
    this.dock.parts.delete(this);
    render(nothing, this.element);
  }
}

/**
 * A tab: la-gram's button (WB-DD-4), `button.tab[data-tab]` for a tab under the views and `button.dock-tab` for the
 * others, with its badge and no ×: a tab under the views is never closed (Req 11.6), and the others hide by their
 * toggles. A click on the open tab folds or unfolds its group (WB-DD-5).
 *
 * Dockview opens a tab on `pointerdown`, before the click, so whether it was open is read on the way down. Dockview's
 * tab element carries the role and `aria-selected`; la-gram's button is what Tab reaches (WB-DD-17).
 */
export class LaTab implements ITabRenderer {
  readonly element = document.createElement('div');
  private id = '';
  private title = '';
  private api: TabPartInitParameters['api'] | undefined;
  private location: TabPartInitParameters['tabLocation'] = 'header';
  private wasOpen = false;
  private readonly unsubscribe: Array<() => void> = [];

  constructor(private readonly dock: Dock) {
    this.element.className = 'dock-tab-part';
  }

  init(params: TabPartInitParameters): void {
    this.id = params.api.id;
    this.title = params.title ?? params.api.title ?? params.api.id;
    this.api = params.api;
    this.location = params.tabLocation;
    const visibility = params.api.onDidVisibilityChange(() => this.refresh());
    const title = params.api.onDidTitleChange((e) => {
      this.title = e.title;
      this.refresh();
    });
    this.unsubscribe.push(
      () => visibility.dispose(),
      () => title.dispose(),
    );
    this.dock.parts.add(this);
    this.refresh();
  }

  refresh(): void {
    if (!this.api) return;
    // A module's tab before the module adds it has only the title it was kept with.
    const { label, badge, said } = this.dock.host.label(this.id) ?? { label: this.title };
    // The overflow list draws the tab again: the copy has no hooks, so the tests find one tab per panel.
    if (this.location !== 'header') {
      render(html`<span class="dock-tab-copy">${label}</span>`, this.element);
      return;
    }
    const open = this.dock.isOpen(this.id);
    const foldable = open && this.dock.canFold(this.id);
    const folded = this.dock.isFolded(this.id);
    const isTab = this.dock.host.isTab(this.id);
    render(
      html`<button
        class=${isTab ? 'tab' : 'dock-tab'}
        data-tab=${isTab ? this.id : nothing}
        data-panel=${this.id}
        title=${foldable ? (folded ? 'Unfold the panel' : 'Fold the panel') : open ? label : `Show ${label}`}
        aria-label=${badge ? `${label}, ${said ?? badge}` : nothing}
        @pointerdown=${() => (this.wasOpen = this.dock.isOpen(this.id))}
        @click=${(e: MouseEvent) => this.onClick(e)}
        @keydown=${(e: KeyboardEvent) => this.onKey(e)}
      >
        ${label}${badge ? html`<span class="badge">${badge}</span>` : nothing}
      </button>`,
      this.element,
    );
  }

  private onClick(e: MouseEvent): void {
    // A click from the keyboard (Enter, Space) has no press before it: whether it was open is read now.
    const wasOpen = e.detail === 0 ? this.dock.isOpen(this.id) : this.wasOpen;
    this.wasOpen = false;
    if (wasOpen && this.dock.canFold(this.id)) this.dock.fold(this.id, !this.dock.isFolded(this.id));
    else this.dock.open(this.id);
  }

  /**
   * ← and → (↑ and ↓), Home and End move along the row's tabs (WB-11): dockview's own move the focus to its tab
   * elements, which take none (WB-DD-17).
   */
  private onKey(e: KeyboardEvent): void {
    const keys = ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End'];
    if (!keys.includes(e.key)) return;
    const row = this.element.closest('.dv-tabs-container');
    const buttons = row ? [...row.querySelectorAll<HTMLButtonElement>('.dock-tab-part > button')] : [];
    const at = buttons.indexOf(e.currentTarget as HTMLButtonElement);
    if (at < 0 || buttons.length === 0) return;
    const next =
      e.key === 'Home' ? 0 : e.key === 'End' ? buttons.length - 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? Math.max(0, at - 1) : Math.min(buttons.length - 1, at + 1);
    e.preventDefault();
    e.stopPropagation();
    buttons[next]?.focus();
  }

  dispose(): void {
    for (const off of this.unsubscribe.splice(0)) off();
    this.dock.parts.delete(this);
    render(nothing, this.element);
  }
}

/** A group's buttons, right of its tabs: maximize or restore (⤢ ⤡), fold (▾ ▴) and float (⧉) (WB-DD-5, 9, 10). */
export class GroupActions implements IHeaderActionsRenderer {
  readonly element = document.createElement('div');

  constructor(
    private readonly dock: Dock,
    readonly group: DockviewGroupPanel,
  ) {
    this.element.className = 'dock-actions';
  }

  init(_params: IGroupHeaderProps): void {
    this.dock.parts.add(this);
    this.refresh();
  }

  refresh(): void {
    const open = this.group.activePanel?.id;
    if (!open) {
      render(nothing, this.element);
      return;
    }
    const maximized = this.group.api.isMaximized();
    const folded = this.dock.isFolded(open);
    const floating = this.group.api.location.type === 'floating';
    render(
      html`${floating
        ? nothing
        : html`<button
            class="group-action"
            data-action="maximize"
            title=${maximized ? 'Restore the panel (Esc)' : 'Maximize the panel over the workspace'}
            aria-label=${maximized ? 'Restore the panel' : 'Maximize the panel'}
            aria-pressed=${maximized ? 'true' : 'false'}
            @click=${() => (maximized ? this.dock.restore() : this.dock.maximize(open))}
          >
            ${maximized ? '⤡' : '⤢'}
          </button>`}
      ${this.dock.canFold(open)
        ? html`<button
            class="group-action"
            data-action="fold"
            title=${folded ? 'Unfold the panel' : 'Fold the panel'}
            aria-label=${folded ? 'Unfold the panel' : 'Fold the panel'}
            @click=${() => this.dock.fold(open, !folded)}
          >
            ${folded ? '▴' : '▾'}
          </button>`
        : nothing}
      ${floating || maximized
        ? nothing
        : html`<button class="group-action" data-action="float" title="Float the panel over the workspace" aria-label="Float the panel" @click=${() => this.dock.float(open)}>
            ⧉
          </button>`}`,
      this.element,
    );
  }

  dispose(): void {
    this.dock.parts.delete(this);
    render(nothing, this.element);
  }
}

/** What the dock draws again when the shell's state changes: every part. */
export type Part = SlotContent | LaTab | GroupActions;
