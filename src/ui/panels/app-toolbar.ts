/**
 * App toolbar — the bar across the top.
 *
 * ```
 * [◭] la-gram ▾ │ Order Platform ● │ File ▾  Metamodels ▾ ↶ ↷ │ ← → [◫] Viewpoint: [— ▾] │ Presentation: [Architect ▾] │ ◉ room · 2
 *
 * The icon and name open la-gram's own menu: About, the keyboard shortcuts, the
 * guides and la-gram's pages.
 * ```
 *
 * The open views are not listed here: each has its tab over the canvas, where ＋
 * opens another (Req 24.4, 24.11; VT-DD-4).
 *
 * The bar cuts nothing off (Req 15.7): as it
 * narrows, its selectors narrow and lose their names and the panel toggles their
 * words (by the bar's own width), then it takes the steps of {@link STEPS} — la-gram's
 * menu as its icon and *Share* as its dot, then what it has no room for into
 * *More* (⋯) at its right end, in the bar's order. `fit()` takes the first step
 * that fits, measured, whenever the bar is resized or what it shows changes.
 *
 * The bar's last item is *Share*, which creates a room. In a room it is the room's
 * name, with the others' initials, and opens the room's menu: *Room details…*,
 * *Copy address* and *Leave the room* (key design decision 153). A few words after
 * the name say the room's state while the person has to know it, such as *offline*.
 * The bar leaves them out where it has no room for them (key design decision 156).
 *
 * The File menu is in sections, each entry with its icon: opening; saving, with
 * *Save as ▸* holding the formats and a module's entries in its own submenu
 * (*Git ▸*); exporting the open view, to a file or to the clipboard; the settings.
 * A submenu opens on hover, on a click, or with → / Enter, and ← / Esc closes it.
 *
 * Purely presentational: every pick is a `toolbar-command` event
 * (`{ command, value? }`) that `mount-ui` executes. The state it shows is set
 * as properties by `mount-ui` whenever the model, the views or the loaded
 * metamodels change.
 */

import { LitElement, html, css, nothing } from 'lit';
import { customElement, property, state } from 'lit/decorators.js';
import {
  CATALOGUE_KIND_LABELS,
  type CatalogueEntry,
} from '@linked.archi/kernel/metamodel-manager/catalogue.js';
import { MODEL_FORMATS } from '@linked.archi/kernel/import-export/model-io.js';
import { HELP_LINKS, helpHref, type HelpLink } from '../../help-links.js';
import { isMacPlatform, keyCombo } from '../help.js';
import { menuIcon, type MenuIconName } from './menu-icons.js';

/** *Split*'s icon: a frame of two panes. */
const SPLIT_GLYPH = html`<svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true" fill="none" stroke="currentColor"
  stroke-width="1.3" stroke-linejoin="round"><rect x="1.5" y="2.5" width="13" height="11" rx="1"></rect><path d="M8 2.5v11"></path></svg>`;

/** Commands the toolbar can issue. */
export type ToolbarCommand =
  | 'new-model'
  | 'open-model'
  | 'save'
  | 'save-as'
  | 'save-no-geometry'
  | 'import-archimate'
  /** The model as an ArchiMate exchange file (AX-12). */
  | 'export-archimate'
  | 'export-svg'
  | 'export-png'
  /** The open catalog as a CSV file (Req 12.8). */
  | 'export-csv'
  /** A CSV file read into the open catalog (Req 12.9). The catalog has the button for it. No menu of the toolbar has it. */
  | 'import-csv'
  /** The open view on the clipboard, as an SVG or a PNG (Req 14.4). */
  | 'copy-svg'
  | 'copy-png'
  | 'rename-model'
  | 'model-settings'
  | 'open-view'
  | 'view-back'
  | 'view-forward'
  | 'new-view'
  | 'set-viewpoint'
  | 'add-metamodel'
  | 'switch-metamodel'
  | 'unload-metamodel'
  | 'load-metamodel-iri'
  | 'upload-asset'
  | 'forget-uploads'
  | 'show-assets'
  | 'set-context'
  /** *Share*: a room made of the open model. */
  | 'share'
  /**
   * The room's menu (key design decision 153): what the room is, its address on the clipboard, leaving it, and having
   * the server delete it (key design decision 191).
   */
  | 'room-details'
  | 'copy-room-address'
  | 'leave-room'
  | 'delete-room'
  | 'undo'
  | 'redo'
  | 'toggle-explorer'
  | 'toggle-palette'
  | 'toggle-rdf'
  /** A module's File-menu entry; the value is `<module>:<entry>`. */
  | 'module'
  /** File › Settings…: the modules' switches and each part's settings. */
  | 'settings'
  /** The Settings dialog, by its older name. */
  | 'modules'
  /** About la-gram, in la-gram's menu (under the name). */
  | 'about'
  /** Keyboard shortcuts, in la-gram's menu. */
  | 'shortcuts'
  /**
   * *Reset the panels*, in la-gram's menu under the shortcuts: the panels' default arrangement back, asked first
   * (WB-8).
   */
  | 'reset-panels'
  /** Download the desktop app, in la-gram's menu: the latest release's, a link for each platform. */
  | 'download'
  /**
   * The *Split* menu (Req 24.1, WB-21): `side-by-side` or `stacked` opens the view in use in a pane more, beside the
   * pane in use or under it; `join` moves every tab into the pane in use's place (VT-DD-7); `sync-selection` switches
   * *Sync selection*.
   */
  | 'split'
  /**
   * The desktop app's menus (Req 24.15, VT-DD-20), on the place in use: its next or its previous tab put in use, the
   * last's next being the first; or the tab in use closed, the last tab staying.
   */
  | 'next-tab'
  | 'previous-tab'
  | 'close-tab';

/** Detail of `toolbar-command`. */
export interface ToolbarCommandDetail {
  command: ToolbarCommand;
  value?: string;
}

/** An entry a module adds to the File menu (`MountedUi.addFileMenu`). */
export interface FileMenuItem {
  /** `<module>:<entry>`, the value of the `module` command. */
  command: string;
  label: string;
  hint?: string;
  /** Beside Open (`open`) or beside Save (`save`). */
  section: 'open' | 'save';
  /** The submenu it is in, after Save; with none, it is in its section. */
  submenu?: FileSubmenu;
}

/** A module's submenu of the File menu: its entries, `open` ones first. */
export interface FileSubmenu {
  id: string;
  label: string;
  icon?: MenuIconName;
}

/** A labelled IRI for a selector. */
export interface LabelledIri {
  iri: string;
  label: string;
}

/** Collaboration state as the toolbar shows it. */
export interface CollabIndicator {
  status: 'off' | 'connecting' | 'connected' | 'disconnected';
  room?: string;
  peers: Array<{ name: string; color: string }>;
  /**
   * Set while the server cannot save the room: when the first failed save happened, as an ISO 8601 time, and the
   * last error's code (key design decision 141).
   */
  saveFailed?: { since: string; code: string };
  /**
   * A few words on the room's state for the person to notice, shown beside the room's name: that the window is
   * joining, has no connection, or that the server cannot save. Left out when there is nothing to know (key design
   * decision 156).
   *
   * The bar shows the note only where it has room for it. The dot's colour and the tooltip say the state everywhere.
   */
  note?: string;
  /**
   * What the note goes on to say, shown after the note and a comma. It is the first thing that the bar leaves out
   * when it has too little room, because the note alone names the state.
   */
  noteMore?: string;
  /** The room's state as a sentence, for the button's tooltip. Left out outside a room. */
  detail?: string;
  /**
   * The address that opens the room, to pass on to others. Left out until the server has saved the room, because the
   * address leads nowhere before that.
   */
  address?: string;
  /**
   * Set if the room's server deletes a room for somebody who is in it. The room's menu then has *Delete the room…*
   * (key design decision 191).
   */
  deletable?: boolean;
}

/**
 * What the bar gives up as it narrows, in order (Req 15.7): at step n, the first n — each kept by the steps after
 * it. `compact` shows la-gram's menu as its icon and *Share* as its dot; the others go into *More* (⋯) —
 * `navigation` is ← → and *Split* —; `model-name` leaves the model's name out, its unsaved-changes dot staying.
 */
export const STEPS = ['compact', 'presentation', 'viewpoint', 'panels', 'navigation', 'metamodels', 'model-name'] as const;

/** A step of {@link STEPS}, by its name. */
export type Step = (typeof STEPS)[number];

/** The toolbar's menus. */
type Menu = 'file' | 'metamodels' | 'split' | 'app' | 'more' | 'room';

/** What a change of these leaves the bar as wide as it was: no need to fit it again. */
const FIT_IGNORES: ReadonlySet<PropertyKey> = new Set(['_step', '_noteLeftOut', '_open', '_sub', '_moreOpen']);

/**
 * Returns whether the room's button is as wide with `next` as it was with `before`: both show the same name, the same
 * note and as many people, each of whom has a circle of one width. The tooltip's sentence, the dot's colour and the
 * room's address take no room in the bar.
 */
function asWide(before: CollabIndicator | undefined, next: CollabIndicator): boolean {
  if (!before) return false;
  return (
    (before.status === 'off') === (next.status === 'off') &&
    before.room === next.room &&
    before.note === next.note &&
    before.noteMore === next.noteMore &&
    before.peers.length === next.peers.length
  );
}

@customElement('app-toolbar')
export class AppToolbar extends LitElement {
  static override styles = css`
    :host {
      display: flex;
      align-items: center;
      gap: 6px;
      height: 40px;
      padding: 0 10px;
      background: #fff;
      border-bottom: 1px solid #dadce0;
      font-family: system-ui, -apple-system, 'Segoe UI', sans-serif;
      font-size: 13px;
      box-sizing: border-box;
      position: relative;
      z-index: 20;
      /* Its steps go by its own width, not the window's: a host may give la-gram part of a window. */
      container-type: inline-size;
    }
    .brand {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      border: 0;
      background: none;
      padding: 3px 6px 3px 2px;
      border-radius: 4px;
      cursor: pointer;
      font: inherit;
      font-weight: 700;
      color: #1a73e8;
      letter-spacing: 0.02em;
      white-space: nowrap;
      flex: none;
    }
    .brand:hover,
    .brand.open {
      background: #f1f3f4;
    }
    .brand .caret {
      font-weight: 400;
      color: #3c4043;
    }
    .brand img {
      width: 20px;
      height: 20px;
      display: block;
    }
    .sep {
      width: 1px;
      height: 22px;
      background: #e0e0e0;
      margin: 0 4px;
    }
    .model-name {
      flex: 0 1 auto;
      min-width: 64px;
      border: 0;
      background: none;
      font: inherit;
      font-weight: 600;
      cursor: pointer;
      padding: 4px 6px;
      border-radius: 4px;
      max-width: 240px;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .model-name:hover {
      background: #f1f3f4;
    }
    .dirty {
      color: #e37400;
      margin-left: 2px;
    }
    .menu-wrap {
      position: relative;
      flex: none;
    }
    /* Menus, buttons and toggles keep their size and stay on one line; when the
       bar is short of room, the model's name and the selectors give way. */
    button.menu-button,
    button.icon,
    button.toggle {
      white-space: nowrap;
      flex: none;
    }
    button.menu-button,
    button.icon {
      border: 1px solid transparent;
      background: none;
      font: inherit;
      padding: 4px 8px;
      border-radius: 4px;
      cursor: pointer;
      color: #3c4043;
    }
    button.menu-button:hover,
    button.icon:hover,
    button.menu-button.open {
      background: #f1f3f4;
    }
    button.icon:disabled {
      color: #bdc1c6;
      background: none;
      cursor: default;
    }
    .dropdown {
      position: absolute;
      top: 100%;
      left: 0;
      margin-top: 2px;
      background: #fff;
      border: 1px solid #dadce0;
      border-radius: 6px;
      box-shadow: 0 4px 16px rgba(0, 0, 0, 0.16);
      padding: 4px 0;
      min-width: 240px;
      max-width: calc(100vw - 16px);
      max-height: 70vh;
      overflow: auto;
    }
    /* A menu by the window's right edge opens leftwards from its button (Req 15.7). */
    .dropdown.to-left {
      left: auto;
      right: 0;
    }
    .dropdown button {
      display: flex;
      justify-content: space-between;
      width: 100%;
      text-align: left;
      border: 0;
      background: none;
      padding: 6px 14px;
      font: inherit;
      cursor: pointer;
      gap: 12px;
    }
    .dropdown button:hover,
    .dropdown a:hover {
      background: #eef3fd;
    }
    /* A page la-gram's menu opens: as an entry, marked as leaving the app. */
    .dropdown a {
      display: flex;
      justify-content: space-between;
      gap: 12px;
      padding: 6px 14px;
      color: inherit;
      text-decoration: none;
    }
    .dropdown a .hint {
      flex: none;
    }
    .dropdown a {
      white-space: nowrap;
    }
    .dropdown button:disabled {
      color: #9aa0a6;
      cursor: default;
      background: none;
    }
    .dropdown .group {
      padding: 6px 14px 2px;
      font-size: 11px;
      font-weight: 600;
      color: #5f6368;
      text-transform: uppercase;
      letter-spacing: 0.04em;
    }
    /* The Split menu: a column for the mark of what is in force, then the entry. */
    .dropdown.split {
      min-width: 210px;
    }
    .dropdown.split button {
      justify-content: flex-start;
      gap: 8px;
    }
    .dropdown.split .check {
      width: 1em;
      flex: none;
      color: #1a73e8;
    }
    button.split-button {
      display: inline-flex;
      align-items: center;
    }
    button.split-button[aria-pressed='true'] {
      color: #1a73e8;
      background: #e8f0fe;
    }
    .dropdown hr {
      border: 0;
      border-top: 1px solid #eee;
      margin: 4px 0;
    }
    .hint {
      color: #80868b;
      font-size: 11px;
    }
    /* The File menu: an icon, the entry, its hint and its keys; submenus beside it, so it does not scroll. */
    .dropdown.file {
      overflow: visible;
      max-height: none;
      min-width: 270px;
    }
    .dropdown button.item {
      justify-content: flex-start;
      align-items: center;
      gap: 10px;
    }
    .item .icon,
    .item .chevron {
      flex: none;
      display: inline-flex;
      width: 16px;
      height: 16px;
      color: #5f6368;
    }
    .item .chevron {
      color: #9aa0a6;
      margin-left: auto;
    }
    .item .label {
      flex: 1 1 auto;
      white-space: nowrap;
    }
    .item .hint,
    .item kbd {
      flex: none;
    }
    .item kbd {
      font: inherit;
      font-size: 11px;
      color: #5f6368;
      min-width: 40px;
      text-align: right;
    }
    .dropdown button.item:hover .icon,
    .dropdown button.item.open .icon {
      color: #1a73e8;
    }
    .dropdown button.item.open {
      background: #eef3fd;
    }
    .sub-wrap {
      position: relative;
    }
    .dropdown.submenu {
      top: -5px;
      left: 100%;
      margin: 0 0 0 2px;
      min-width: 230px;
    }
    /* A submenu with no room on the right opens on the left; with room on neither side, under its entry. */
    .dropdown.submenu.to-left {
      left: auto;
      right: 100%;
      margin: 0 2px 0 0;
    }
    .dropdown.submenu.below {
      top: 100%;
      left: 16px;
      right: auto;
      margin: 2px 0 0;
    }
    /* More (⋯): what the bar has no room for, in its order; its sections open in place. */
    .dropdown.more {
      min-width: 250px;
    }
    .dropdown.more button {
      justify-content: flex-start;
      gap: 8px;
    }
    .dropdown.more .check {
      width: 1em;
      flex: none;
      color: #1a73e8;
    }
    .dropdown.more .label {
      flex: 1 1 auto;
    }
    .dropdown.more .section-chevron {
      flex: none;
      display: inline-flex;
      width: 16px;
      height: 16px;
      color: #9aa0a6;
      transition: transform 0.1s;
    }
    .dropdown.more button[aria-expanded='true'] .section-chevron {
      transform: rotate(90deg);
    }
    .dropdown.more .section-items {
      border-left: 2px solid #e8f0fe;
      margin: 0 0 4px 22px;
    }
    .dropdown.more .section-items button,
    .dropdown.more .section-items .group {
      padding-left: 10px;
    }
    /* The Metamodels section keeps its menu's layout: the name, and what a click does at the right. */
    .dropdown.more .more-section[data-section='metamodels'] .section-items button {
      justify-content: space-between;
    }
    button.more-button {
      font-size: 16px;
      line-height: 1;
      padding: 2px 8px 6px;
    }
    label.field {
      display: flex;
      align-items: center;
      gap: 4px;
      color: #5f6368;
      white-space: nowrap;
      flex: none;
    }
    /* A narrower bar, narrower selectors; then the selectors without their
       names, then the panel toggles without their words (each says it on
       hover) — so the bar holds everything down to 960 px. Narrower, it takes
       the steps of STEPS (Req 15.7). By the bar's own width: a host may give
       la-gram part of a window. */
    @container (max-width: 1680px) {
      label.field select {
        max-width: 150px;
      }
    }
    @container (max-width: 1500px) {
      .field-name {
        display: none;
      }
    }
    @container (max-width: 1340px) {
      .toggle-name {
        display: none;
      }
      label.field select {
        max-width: 120px;
      }
    }
    @container (max-width: 1150px) {
      label.field select {
        max-width: 96px;
      }
    }
    /* Step 1: la-gram's menu as its icon, Share as its dot — each named on hover and to assistive technology. */
    .brand.compact .brand-name,
    .collab.compact .collab-name {
      display: none;
    }
    .model-name.dot-only {
      min-width: 0;
      padding: 4px 2px;
    }
    select {
      font: inherit;
      padding: 2px 4px;
      border: 1px solid #dadce0;
      border-radius: 4px;
      max-width: 200px;
      background: #fff;
    }
    .spacer {
      flex: 1 1 auto;
    }
    button.toggle {
      border: 1px solid #dadce0;
      background: #fff;
      font: inherit;
      font-size: 12px;
      padding: 3px 10px;
      border-radius: 4px;
      cursor: pointer;
      color: #3c4043;
      font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
    }
    button.toggle:hover {
      background: #f1f3f4;
    }
    button.toggle[aria-pressed='true'] {
      background: #e8f0fe;
      border-color: #1a73e8;
      color: #1a73e8;
    }
    /* Share, or the room: a button, the bar's last item, never given up (Req 15.7). */
    .collab {
      display: flex;
      align-items: center;
      gap: 6px;
      flex: none;
      color: #5f6368;
      cursor: pointer;
      padding: 4px 6px;
      border: 0;
      border-radius: 4px;
      background: none;
      font: inherit;
      white-space: nowrap;
    }
    .collab:hover,
    .collab.open {
      background: #f1f3f4;
    }
    .collab .caret {
      color: #3c4043;
    }
    /* The room's menu is as wide as its longest entry: it has three short ones. */
    .dropdown.room {
      min-width: 180px;
    }
    .dot {
      width: 8px;
      height: 8px;
      border-radius: 50%;
      background: #9aa0a6;
    }
    .dot.connected {
      background: #188038;
    }
    .dot.connecting {
      background: #f9ab00;
    }
    .dot.disconnected,
    .dot.save-failed {
      background: #d93025;
    }
    /* The note on the room's state beside its name: grey while the window joins, red when something is wrong. */
    .collab-note {
      color: #5f6368;
    }
    .collab-warning {
      color: #d93025;
    }
    .peer {
      width: 20px;
      height: 20px;
      border-radius: 50%;
      color: #fff;
      font-size: 10px;
      font-weight: 700;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      margin-left: -4px;
      border: 2px solid #fff;
    }
  `;

  @property({ type: String }) modelLabel = 'Untitled model';
  @property({ type: Boolean }) dirty = false;
  /** The view Back would go to, by name; empty when there is none. */
  @property({ type: String }) backLabel = '';
  /** The view Forward would go to, by name; empty when there is none. */
  @property({ type: String }) forwardLabel = '';
  @property({ attribute: false }) viewpoints: LabelledIri[] = [];
  @property({ type: String }) activeViewpointIri = '';
  @property({ attribute: false }) loadedMetamodels: LabelledIri[] = [];
  @property({ attribute: false }) catalogue: readonly CatalogueEntry[] = [];
  /** Catalogue entries not offered in the Metamodels menu (File › Settings… › Metamodels); a loaded one is listed anyway. */
  @property({ attribute: false }) hiddenCatalogue: ReadonlySet<string> = new Set();
  /** The metamodels uploaded files declare, offered under *Uploaded* (Req 1.18). */
  @property({ attribute: false }) uploadedMetamodels: LabelledIri[] = [];
  /** Whether anything is uploaded: *Forget uploaded files…* is offered then. */
  @property({ type: Boolean }) hasUploads = false;
  @property({ attribute: false }) presentationContexts: LabelledIri[] = [];
  @property({ type: String }) activeContextIri = '';
  @property({ attribute: false }) collab: CollabIndicator = { status: 'off', peers: [] };
  /** Whether the RDF panel is shown (the toggle's pressed state). */
  @property({ type: Boolean }) rdfOpen = false;
  /** Whether the palette is shown (the "Palette" toggle is pressed). */
  @property({ type: Boolean }) paletteOpen = true;
  /** Whether the model tree is shown (the "Model" toggle is pressed). */
  @property({ type: Boolean }) explorerOpen = true;
  /** The modules' File-menu entries, asked each time the menu opens. */
  @property({ attribute: false }) fileMenuItems: () => FileMenuItem[] = () => [];
  /** Whether File › Settings… is offered: there is a module to switch, or a part with settings. */
  @property({ type: Boolean }) settingsMenu = false;
  /** The workspace owns the active draft and its file lifecycle. */
  @property({ type: Boolean }) editingSession = false;
  /** Why *Export ArchiMate exchange…* is greyed out — the model is not an ArchiMate 3.2 model — or empty (AX-12). */
  @property({ type: String }) archimateExportProblem = '';
  /** The channel la-gram is built for (`alpha`), whose documentation its menu opens; empty for a release. */
  @property({ type: String }) channel = '';

  /** Whether the views are split (Req 24.1): their tabs in more than one place. */
  @property({ type: Boolean }) split = false;
  /** Whether the selection in the pane in use is outlined in the other panes. */
  @property({ type: Boolean }) syncSelection = true;
  @state() private _open: Menu | null = null;
  /** The File menu's open submenu, by id. */
  @state() private _sub: string | null = null;
  /** The section of *More* (⋯) open, by id. */
  @state() private _moreOpen: string | null = null;
  /** How many of {@link STEPS} the bar has taken to fit (Req 15.7). */
  @state() private _step = 0;
  /**
   * How much of the room's note the bar leaves out to fit: 0 for nothing, 1 for its second half
   * ({@link CollabIndicator.noteMore}), 2 for all of it.
   */
  @state() private _noteLeftOut: 0 | 1 | 2 = 0;
  private _subTimer: ReturnType<typeof setTimeout> | undefined;
  private _resizeObserver: ResizeObserver | undefined;
  /** The fit under way, which every caller meanwhile awaits; it fits again when asked to meanwhile. */
  private _fitRun: Promise<void> | undefined;
  private _fitAgain = false;

  override connectedCallback(): void {
    super.connectedCallback();
    document.addEventListener('mousedown', this._onOutside, true);
    this.addEventListener('keydown', this._onKey);
    // The bar is 40 px high and as wide as what holds it: what fit() draws never changes the size observed.
    if (typeof ResizeObserver !== 'undefined') {
      this._resizeObserver = new ResizeObserver(() => void this.fit());
      this._resizeObserver.observe(this);
    }
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    document.removeEventListener('mousedown', this._onOutside, true);
    this.removeEventListener('keydown', this._onKey);
    this._resizeObserver?.disconnect();
    this._resizeObserver = undefined;
    clearTimeout(this._subTimer);
  }

  /** The steps the bar has taken to fit, by name, in order (Req 15.7). */
  get steps(): readonly Step[] {
    return STEPS.slice(0, this._step);
  }

  /**
   * Take the first of {@link STEPS} that makes the bar fit (Req 15.7): everything first, then one step more while its
   * content is wider than it. Before the first step, the bar leaves out the note on the room's state. Each step is
   * drawn and measured in a microtask, so nothing is painted between them.
   * A keyboard focus that the drawing took from the bar is put back in it.
   */
  fit(): Promise<void> {
    if (this._fitRun) {
      this._fitAgain = true;
      return this._fitRun;
    }
    const run = (async () => {
      try {
        do {
          this._fitAgain = false;
          const focused = this.shadowRoot?.activeElement;
          let step = 0;
          this._step = step;
          this._noteLeftOut = 0;
          await this.updateComplete;
          // The room's note never costs the bar a step: the bar leaves out the note's second half, then all of it,
          // before it takes the first step. A note would otherwise take the room's name from a bar that has room
          // for the name (key design decision 156).
          if (this.scrollWidth > this.clientWidth + 1 && this.collab.note && this.collab.noteMore) {
            this._noteLeftOut = 1;
            await this.updateComplete;
          }
          if (this.scrollWidth > this.clientWidth + 1 && this.collab.note) {
            this._noteLeftOut = 2;
            await this.updateComplete;
          }
          while (this.scrollWidth > this.clientWidth + 1 && step < STEPS.length) {
            step += 1;
            this._step = step;
            await this.updateComplete;
          }
          if (focused && !focused.isConnected) this._focusAgain(focused);
        } while (this._fitAgain);
        this._closeMenuWithoutButton();
      } finally {
        this._fitRun = undefined;
      }
    })();
    this._fitRun = run;
    return run;
  }

  /**
   * Puts the keyboard focus back in the bar after a fit removed the control that had it. A fit first draws the bar
   * without ⋯, so ⋯ and its open menu are removed and then created again, and a focus on either is on nothing
   * afterwards. Esc would then no longer reach the bar to close the open menu (Req 15.7). If the control was a menu's
   * button, the focus goes to that button as it is drawn now. Otherwise it goes to the button of the open menu. The
   * focus stays lost when the bar has neither.
   */
  private _focusAgain(lost: Element): void {
    const menu = (lost instanceof HTMLElement ? lost.dataset['menu'] : undefined) ?? this._open;
    if (menu) this.renderRoot.querySelector<HTMLElement>(`button[data-menu="${menu}"]`)?.focus();
  }

  /** Whether the bar has taken a step: what it gives up is then out of it, in ⋯ or shown smaller. */
  private _took(step: Step): boolean {
    return this._step > STEPS.indexOf(step);
  }

  /**
   * Closes the room's menu when the window is no longer in a room. The button is *Share* again then, which has no
   * menu, and the menu would otherwise be open as soon as the window is in its next room.
   */
  override willUpdate(changed: Map<PropertyKey, unknown>): void {
    if (changed.has('collab') && this.collab.status === 'off' && this._open === 'room') this._closeMenus();
  }

  /**
   * Set each select's value after the options exist. A `.value` binding is
   * evaluated before Lit renders a select's new options, so switching to a view
   * that was not an option a moment ago would leave the select blank. Then a
   * menu just opened is kept in the window, and the bar fits again when what it
   * shows changed.
   */
  override updated(changed: Map<PropertyKey, unknown>): void {
    const set = (label: string, value: string) => {
      const select = this.renderRoot.querySelector<HTMLSelectElement>(`select[aria-label="${label}"]`);
      if (select && select.value !== value) select.value = value;
    };
    set('Viewpoint of the open view', this.activeViewpointIri);
    set('Presentation context', this.activeContextIri);
    if (changed.has('_open') || changed.has('_sub') || changed.has('_moreOpen')) this._keepInView();
    // The room's tooltip says how far the person's changes have got, so it changes with every change that the person
    // makes (key design decision 156). The bar is not fitted again for that. A fit draws the bar anew, which takes ⋯
    // and the menu under it away for a moment, and the keyboard focus from an entry of that menu.
    const keepsWidth = (key: PropertyKey) =>
      FIT_IGNORES.has(key) || (key === 'collab' && asWide(changed.get('collab') as CollabIndicator | undefined, this.collab));
    if ([...changed.keys()].some((key) => !keepsWidth(key))) void this.fit();
  }

  /**
   * The open menus inside the window (Req 15.7): one past its right edge opens leftwards from its button; a submenu,
   * on the left of its menu — or, with room on neither side, under its entry.
   */
  private _keepInView(): void {
    const width = globalThis.innerWidth ?? 0;
    for (const menu of this.renderRoot.querySelectorAll<HTMLElement>('.dropdown:not(.more)')) {
      menu.classList.remove('to-left', 'below');
      const box = menu.getBoundingClientRect();
      if (box.width === 0 || box.right <= width - 8) continue;
      menu.classList.add('to-left');
      if (menu.classList.contains('submenu') && menu.getBoundingClientRect().left < 8) {
        menu.classList.remove('to-left');
        menu.classList.add('below');
      }
    }
  }

  private _onOutside = (e: MouseEvent): void => {
    if (!this._open) return;
    if (e.composedPath().includes(this)) return;
    this._closeMenus();
  };

  /** Esc closes the menu open — a submenu or a section of ⋯ closes first, on its own — and focuses its button. */
  private _onKey = (e: KeyboardEvent): void => {
    if (e.key !== 'Escape' || !this._open || e.defaultPrevented) return;
    e.preventDefault();
    const menu = this._open;
    this._closeMenus();
    void this.updateComplete.then(() => this.renderRoot.querySelector<HTMLElement>(`button[data-menu="${menu}"]`)?.focus());
  };

  private _closeMenus(): void {
    this._open = null;
    this._sub = null;
    this._moreOpen = null;
    clearTimeout(this._subTimer);
  }

  /**
   * Closes the open menu if the bar no longer shows the button that opens it. The bar stops showing a button when it
   * gives the button up into ⋯, and it stops showing ⋯ when everything fits again. A menu left open would be open
   * again, without a click, as soon as its button came back (Req 15.7).
   */
  private _closeMenuWithoutButton(): void {
    if (this._open && !this.renderRoot.querySelector(`button[data-menu="${this._open}"]`)) this._closeMenus();
  }

  private _cmd(command: ToolbarCommand, value?: string): void {
    this._closeMenus();
    this.dispatchEvent(
      new CustomEvent<ToolbarCommandDetail>('toolbar-command', {
        detail: { command, ...(value !== undefined ? { value } : {}) },
        bubbles: true,
        composed: true,
      }),
    );
  }

  private _toggle(menu: Menu): void {
    this._open = this._open === menu ? null : menu;
    this._sub = null;
    this._moreOpen = null;
    clearTimeout(this._subTimer);
  }

  /** An entry of the File menu: its icon, its name, then what it saves as or its keys. */
  private _item(
    command: ToolbarCommand,
    icon: MenuIconName | undefined,
    label: string,
    options: { value?: string; hint?: string; keys?: string; disabled?: string } = {},
  ) {
    return html`<button
      class="item"
      role="menuitem"
      data-command=${command}
      data-value=${options.value ?? nothing}
      title=${options.disabled ?? nothing}
      ?disabled=${Boolean(options.disabled)}
      @click=${() => this._cmd(command, options.value)}
    >
      <span class="icon">${icon ? menuIcon(icon) : nothing}</span><span class="label">${label}</span>${options.hint
        ? html`<span class="hint">${options.hint}</span>`
        : nothing}${options.keys ? html`<kbd>${options.keys}</kbd>` : nothing}
    </button>`;
  }

  /** A module's entry: its command is `<module>:<entry>`. */
  private _moduleItem(i: FileMenuItem, icon?: MenuIconName) {
    return html`<button
      class="item"
      role="menuitem"
      data-command="module"
      data-value=${i.command}
      @click=${() => this._cmd('module', i.command)}
    >
      <span class="icon">${icon ? menuIcon(icon) : nothing}</span><span class="label">${i.label}</span>${i.hint
        ? html`<span class="hint">${i.hint}</span>`
        : nothing}
    </button>`;
  }

  /** An entry that opens a submenu beside it. */
  private _submenu(id: string, icon: MenuIconName | undefined, label: string, content: unknown) {
    const open = this._sub === id;
    return html`<div class="sub-wrap" data-sub=${id}>
      <button
        class="item has-sub ${open ? 'open' : ''}"
        role="menuitem"
        data-submenu=${id}
        aria-haspopup="menu"
        aria-expanded=${open ? 'true' : 'false'}
        @click=${() => this._openSub(id)}
        @keydown=${(e: KeyboardEvent) => {
          if (e.key !== 'ArrowRight' && e.key !== 'Enter' && e.key !== ' ') return;
          e.preventDefault();
          void this._openSub(id, true);
        }}
      >
        <span class="icon">${icon ? menuIcon(icon) : nothing}</span><span class="label">${label}</span
        ><span class="chevron">${menuIcon('chevron')}</span>
      </button>
      ${open
        ? html`<div class="dropdown submenu" role="menu" @keydown=${(e: KeyboardEvent) => this._subKey(e, id)}>${content}</div>`
        : nothing}
    </div>`;
  }

  /** Open a submenu; from the keyboard, with its first entry focused. */
  private async _openSub(id: string, focus = false): Promise<void> {
    clearTimeout(this._subTimer);
    this._sub = id;
    if (!focus) return;
    await this.updateComplete;
    this.renderRoot.querySelector<HTMLElement>(`.sub-wrap[data-sub="${id}"] .submenu button:not(:disabled)`)?.focus();
  }

  /** ← or Esc in a submenu: closed, its entry focused again. */
  private _subKey(e: KeyboardEvent, id: string): void {
    if (e.key !== 'ArrowLeft' && e.key !== 'Escape') return;
    e.preventDefault();
    e.stopPropagation();
    this._sub = null;
    this.renderRoot.querySelector<HTMLElement>(`button[data-submenu="${id}"]`)?.focus();
  }

  /**
   * The pointer over the File menu: the submenu of the entry under it opens at once when none is open; another
   * replaces it, or none closes it, after a moment, so that crossing an entry on the way to an open submenu
   * leaves it open.
   */
  private _onMenuHover = (e: MouseEvent): void => {
    const wrap = e
      .composedPath()
      .find((n): n is HTMLElement => n instanceof HTMLElement && n.classList.contains('sub-wrap'));
    const id = wrap?.dataset['sub'] ?? null;
    clearTimeout(this._subTimer);
    if (id === this._sub) return;
    if (this._sub === null) {
      this._sub = id;
      return;
    }
    this._subTimer = setTimeout(() => (this._sub = id), 250);
  };

  private _fileMenu() {
    const items = this.fileMenuItems();
    const keys = (combo: string) => keyCombo(combo, isMacPlatform());
    const loose = (section: FileMenuItem['section']) =>
      items.filter((i) => !i.submenu && i.section === section).map((i) => this._moduleItem(i));
    // The modules' submenus, in the order their first entries come, each with its open entries first.
    const submenus = new Map<string, { menu: FileSubmenu; entries: FileMenuItem[] }>();
    for (const i of items) {
      if (!i.submenu) continue;
      const sub = submenus.get(i.submenu.id) ?? { menu: i.submenu, entries: [] };
      sub.entries.push(i);
      submenus.set(i.submenu.id, sub);
    }
    const moduleSubmenu = ({ menu, entries }: { menu: FileSubmenu; entries: FileMenuItem[] }) => {
      const opening = entries.filter((i) => i.section === 'open');
      const saving = entries.filter((i) => i.section === 'save');
      return this._submenu(
        `module-${menu.id}`,
        menu.icon,
        menu.label,
        html`${opening.map((i) => this._moduleItem(i, 'open'))}${opening.length > 0 && saving.length > 0
          ? html`<hr />`
          : nothing}${saving.map((i) => this._moduleItem(i))}`,
      );
    };
    return html`<div class="dropdown file" role="menu" @mouseover=${this._onMenuHover}>
      ${this.editingSession
        ? this._item('save-as', 'save-as', 'Download session RDF…', { value: 'trig', hint: '.trig' })
        : html`${this._item('new-model', 'new', 'New model')}
      ${this._item('open-model', 'open', 'Open…', { keys: keys('Mod+O') })}
      ${this._item('import-archimate', 'import', 'Import ArchiMate exchange…', { hint: '.xml' })}
      ${this._item('export-archimate', 'save-as', 'Export ArchiMate exchange…', {
        hint: '.xml',
        ...(this.archimateExportProblem ? { disabled: this.archimateExportProblem } : {}),
      })}
      ${loose('open')}
      <hr />
      ${this._item('save', 'save', 'Save', { hint: 'TriG', keys: keys('Mod+S') })}
      ${this._submenu(
        'save-as',
        'save-as',
        'Save as',
        html`${MODEL_FORMATS.map((f) =>
            this._item('save-as', undefined, f.label, { value: f.id, hint: `.${f.extension}` }),
          )}
          <hr />
          ${this._item('save-no-geometry', undefined, 'Turtle without diagram geometry', { hint: '.ttl' })}`,
      )}
      ${loose('save')} ${[...submenus.values()].map(moduleSubmenu)}`}
      <hr />
      ${this._submenu(
        'export',
        'image',
        'Export view',
        html`${this._item('export-svg', 'save-as', 'Save as SVG…', { hint: '.svg' })}
          ${this._item('export-png', 'save-as', 'Save as PNG…', { hint: '.png' })}
          ${this._item('export-csv', 'save-as', 'Save as CSV…', { hint: '.csv, a catalog' })}
          <hr />
          ${this._item('copy-png', 'copy', 'Copy as PNG', { hint: 'paste as a picture' })}
          ${this._item('copy-svg', 'copy', 'Copy as SVG', { hint: 'vector, or its markup' })}`,
      )}
      <hr />
      ${this.editingSession ? nothing : this._item('model-settings', 'model', 'Model settings…', { hint: 'name, namespace' })}
      ${this.settingsMenu ? this._item('settings', 'settings', 'Settings…', { hint: 'modules, defaults' }) : nothing}
    </div>`;
  }

  private _metamodelMenu() {
    return html`<div class="dropdown" role="menu">${this._metamodelEntries()}</div>`;
  }

  /** The Metamodels menu's entries: in its own menu, or in a section of ⋯ (Req 15.7). */
  private _metamodelEntries() {
    const loaded = new Set(this.loadedMetamodels.map((m) => m.iri));
    // What the settings leave in the menu; the loaded ones are listed above anyway.
    const offered = this.catalogue.filter((e) => !this.hiddenCatalogue.has(e.iri));
    const hidden = this.catalogue.length - offered.length;
    // The catalogue's sections that offer something, in this order.
    const kinds = (['core', 'language', 'framework', 'extension'] as const).filter((kind) =>
      offered.some((e) => e.kind === kind),
    );
    return html`
      <div class="group">Loaded</div>
      ${this.loadedMetamodels.length === 0
        ? html`<button disabled>None</button>`
        : this.loadedMetamodels.map(
            (m) => html`<button
              data-command="unload-metamodel"
              data-value=${m.iri}
              title="Unload ${m.label} (the model is kept)"
              @click=${() => this._cmd('unload-metamodel', m.iri)}
            >
              ✓ ${m.label} <span class="hint">unload</span>
            </button>`,
          )}
      ${kinds.map(
        (kind) => html`<div class="group">${CATALOGUE_KIND_LABELS[kind]}</div>
          ${offered.filter((e) => e.kind === kind).map((e) => this._metamodelEntry(e, loaded.has(e.iri)))}`,
      )}
      ${this.uploadedMetamodels.length > 0
        ? html`<div class="group">Uploaded</div>
            ${this.uploadedMetamodels.map((m) => this._metamodelEntry(m, loaded.has(m.iri)))}`
        : nothing}
      <hr />
      <button data-command="load-metamodel-iri" @click=${() => this._cmd('load-metamodel-iri')}>Load by IRI…</button>
      <button data-command="upload-asset" @click=${() => this._cmd('upload-asset')}>
        Upload metamodel or asset files…
      </button>
      ${this.hasUploads
        ? html`<button
            data-command="forget-uploads"
            title="Remove the uploaded files from this browser; what is loaded stays loaded"
            @click=${() => this._cmd('forget-uploads')}
          >
            Forget uploaded files…
          </button>`
        : nothing}
      <button data-command="show-assets" @click=${() => this._cmd('show-assets')}>Show loaded assets…</button>
      <button
        data-command="settings"
        data-value="metamodels"
        title="File › Settings… › Metamodels: which metamodels this menu offers"
        @click=${() => this._cmd('settings', 'metamodels')}
      >
        Choose which to show…${hidden > 0 ? html` <span class="hint">${hidden} hidden</span>` : nothing}
      </button>
    `;
  }

  /** A metamodel the menu offers — the catalogue's or an uploaded one: itself adds it; *switch to* replaces the loaded. */
  private _metamodelEntry(e: LabelledIri, isLoaded: boolean) {
    return html`<button
      data-command="add-metamodel"
      data-value=${e.iri}
      ?disabled=${isLoaded}
      title=${e.iri}
      @click=${() => this._cmd('add-metamodel', e.iri)}
    >
      ${e.label}
      <span class="hint"
        >${isLoaded
          ? 'loaded'
          : html`<span
              @click=${(ev: Event) => {
                ev.stopPropagation();
                this._cmd('switch-metamodel', e.iri);
              }}
              title="Replace the loaded metamodels with this one"
              >switch to</span
            > · add`}</span
      >
    </button>`;
  }

  /** The *Split* menu (Req 24.1): the two orientations; all the tabs in one place; *Sync selection*. */
  private _splitMenu() {
    return html`<div class="dropdown split" role="menu">${this._splitEntries()}</div>`;
  }

  /** *Split*'s entries: in its own menu, or in a section of ⋯. */
  private _splitEntries() {
    // Each opens a pane more, from the pane in use (WB-21): actions, not a choice of one way to split, so no mark.
    const open = (value: 'side-by-side' | 'stacked', label: string, title: string) =>
      html`<button role="menuitem" data-command="split" data-value=${value} title=${title} @click=${() => this._cmd('split', value)}>
        <span class="check"></span><span class="label">${label}</span>
      </button>`;
    return html`
      ${open('side-by-side', 'Side by side', 'Open the view in use again, in a place beside it')}
      ${open('stacked', 'One above the other', 'Open the view in use again, in a place under it')}
      <button
        role="menuitem"
        data-command="split"
        data-value="join"
        title="Move every tab into the place of the tab in use, closing none"
        ?disabled=${!this.split}
        @click=${() => this._cmd('split', 'join')}
      >
        <span class="check"></span><span class="label">All tabs in one place</span>
      </button>
      <hr />
      <button
        role="menuitemcheckbox"
        aria-checked=${this.syncSelection ? 'true' : 'false'}
        data-command="split"
        data-value="sync-selection"
        title="Outline what is selected in the tab in use in the other tabs too"
        @click=${() => this._cmd('split', 'sync-selection')}
      >
        <span class="check">${this.syncSelection ? '✓' : ''}</span><span class="label">Sync selection</span>
      </button>
    `;
  }

  /** A section of ⋯: its entry, and under it, open, its entries (Req 15.7). → or Enter opens it, ← or Esc closes it. */
  private _moreSection(id: string, label: string, content: unknown) {
    const open = this._moreOpen === id;
    const toggle = async (focus: boolean) => {
      this._moreOpen = open ? null : id;
      if (!focus || open) return;
      await this.updateComplete;
      this.renderRoot.querySelector<HTMLElement>(`.more-section[data-section="${id}"] .section-items button:not(:disabled)`)?.focus();
    };
    return html`<div class="more-section" data-section=${id}>
      <button
        role="menuitem"
        data-more=${id}
        aria-haspopup="menu"
        aria-expanded=${open ? 'true' : 'false'}
        @click=${() => void toggle(false)}
        @keydown=${(e: KeyboardEvent) => {
          if (e.key !== 'ArrowRight' && e.key !== 'Enter' && e.key !== ' ') return;
          e.preventDefault();
          if (!open) void toggle(true);
        }}
      >
        <span class="check"></span><span class="label">${label}</span><span class="section-chevron">${menuIcon('chevron')}</span>
      </button>
      ${open
        ? html`<div
            class="section-items"
            role="menu"
            aria-label=${label}
            @keydown=${(e: KeyboardEvent) => {
              if (e.key !== 'ArrowLeft' && e.key !== 'Escape') return;
              e.preventDefault();
              e.stopPropagation();
              this._moreOpen = null;
              this.renderRoot.querySelector<HTMLElement>(`button[data-more="${id}"]`)?.focus();
            }}
          >
            ${content}
          </div>`
        : nothing}
    </div>`;
  }

  /** A choice of a selector in ⋯, the one in force ticked. */
  private _moreChoice(command: ToolbarCommand, value: string, label: string, current: string) {
    const on = value === current;
    return html`<button role="menuitemradio" aria-checked=${on ? 'true' : 'false'} data-command=${command} data-value=${value} @click=${() => this._cmd(command, value)}>
      <span class="check">${on ? '✓' : ''}</span><span class="label">${label}</span>
    </button>`;
  }

  /** A panel's toggle in ⋯, ticked while the panel is shown. */
  private _moreToggle(command: 'toggle-explorer' | 'toggle-palette' | 'toggle-rdf', label: string, on: boolean) {
    return html`<button role="menuitemcheckbox" aria-checked=${on ? 'true' : 'false'} data-command=${command} @click=${() => this._cmd(command)}>
      <span class="check">${on ? '✓' : ''}</span><span class="label">${label}</span>
    </button>`;
  }

  /** What ⋯ holds at the step taken, in the bar's order; empty while the bar holds everything. */
  private _moreContent(): unknown[] {
    const content: unknown[] = [];
    if (this._took('metamodels') && !this.editingSession) {
      content.push(this._moreSection('metamodels', 'Metamodels', this._metamodelEntries()));
    }
    if (this._took('navigation')) {
      content.push(html`<button role="menuitem" data-command="view-back" ?disabled=${!this.backLabel} @click=${() => this._cmd('view-back')}>
          <span class="check">←</span><span class="label">${this.backLabel ? `Back to ${this.backLabel}` : 'Back'}</span>
        </button>
        <button role="menuitem" data-command="view-forward" ?disabled=${!this.forwardLabel} @click=${() => this._cmd('view-forward')}>
          <span class="check">→</span><span class="label">${this.forwardLabel ? `Forward to ${this.forwardLabel}` : 'Forward'}</span>
        </button>`);
      content.push(this._moreSection('split', 'Split', this._splitEntries()));
    }
    if (this._took('viewpoint')) {
      content.push(
        this._moreSection(
          'viewpoint',
          'Viewpoint',
          html`${this._moreChoice('set-viewpoint', '', '— none —', this.activeViewpointIri)}${this.viewpoints.map((v) =>
            this._moreChoice('set-viewpoint', v.iri, v.label, this.activeViewpointIri),
          )}`,
        ),
      );
    }
    if (this._took('presentation') && this.presentationContexts.length > 0) {
      content.push(
        this._moreSection(
          'presentation',
          'Presentation',
          html`${this._moreChoice('set-context', '', 'Default notation', this.activeContextIri)}${this.presentationContexts.map((c) =>
            this._moreChoice('set-context', c.iri, c.label, this.activeContextIri),
          )}`,
        ),
      );
    }
    if (this._took('panels')) {
      content.push(html`${content.length > 0 ? html`<hr />` : nothing}${this._moreToggle('toggle-explorer', 'Model tree', this.explorerOpen)}
        ${this._moreToggle('toggle-palette', 'Palette', this.paletteOpen)} ${this._moreToggle('toggle-rdf', 'RDF panel', this.rdfOpen)}`);
    }
    return content;
  }

  /**
   * la-gram's menu, under its icon and name: About, the keyboard shortcuts, *Reset the panels*, the guides, la-gram's
   * own pages.
   */
  private _appMenu() {
    const link = (l: HelpLink) =>
      html`<a href=${helpHref(l, this.channel)} target="_blank" rel="noopener noreferrer" data-link=${l.id} role="menuitem" @click=${() => (this._open = null)}
        >${l.label}<span class="hint">↗</span></a
      >`;
    return html`<div class="dropdown" role="menu">
      <button data-command="about" role="menuitem" @click=${() => this._cmd('about')}>About la-gram</button>
      <button data-command="shortcuts" role="menuitem" @click=${() => this._cmd('shortcuts')}>Keyboard shortcuts</button>
      <button data-command="reset-panels" role="menuitem" @click=${() => this._cmd('reset-panels')}>Reset the panels…</button>
      <hr />
      <div class="group">Guides</div>
      ${HELP_LINKS.filter((l) => l.group === 'guides').map(link)}
      <hr />
      <button data-command="download" role="menuitem" @click=${() => this._cmd('download')}>Download the desktop app…</button>
      ${HELP_LINKS.filter((l) => l.group === 'la-gram').map(link)}
    </div>`;
  }

  /**
   * *Share*, or the room and who is in it: a button, never given up; at the first step, its dot and initials alone.
   * Outside a room it creates one. In a room it opens the room's menu (key design decision 153).
   */
  private _collab() {
    const c = this.collab;
    const compact = this._took('compact') ? 'compact' : '';
    if (c.status === 'off') {
      const title = 'Not shared — click to collaborate';
      return html`<button type="button" class="collab ${compact}" data-command="share" title=${title} aria-label=${title} @click=${() => this._cmd('share')}>
        <span class="dot off"></span>
        <span class="collab-name">Share</span>
      </button>`;
    }
    const failed = c.saveFailed;
    // The others are counted only while the window is connected, because it does not know who is there otherwise.
    const title =
      `Room "${c.room}"` + (c.status === 'connected' ? ` — ${c.peers.length} other(s)` : '') + (c.detail ? `. ${c.detail}` : '');
    // A window that is joining has nothing wrong with it, so its note is not a warning.
    const noteClass = c.status === 'connecting' ? 'collab-note' : 'collab-note collab-warning';
    const note = c.note && this._noteLeftOut < 2 ? `${c.note}${c.noteMore && this._noteLeftOut < 1 ? `, ${c.noteMore}` : ''}` : '';
    const open = this._open === 'room';
    return html`<div class="menu-wrap">
      <button
        type="button"
        class="collab ${compact} ${open ? 'open' : ''}"
        data-menu="room"
        title=${title}
        aria-label=${title}
        aria-haspopup="menu"
        aria-expanded=${open ? 'true' : 'false'}
        @click=${() => this._toggle('room')}
      >
        <span class="dot ${failed ? 'save-failed' : c.status}"></span>
        <span class="collab-name">${c.room}${note ? html` <span class=${noteClass}>${note}</span>` : nothing}</span>
        ${c.peers.map(
          (p) => html`<span class="peer" style="background:${p.color}" title=${p.name}
            >${p.name.slice(0, 1).toUpperCase()}</span
          >`,
        )}
        <span class="caret">▾</span>
      </button>
      ${open ? this._roomMenu() : nothing}
    </div>`;
  }

  /**
   * The room's menu: what the room is, its address on the clipboard, and leaving it. On a server that deletes a room
   * for somebody who is in it, the menu also has *Delete the room…*, greyed out while the server cannot be asked.
   */
  private _roomMenu() {
    const { address, deletable, status } = this.collab;
    // The server deletes only a room that it has saved, and a window can ask it only over a connection.
    const cannotDelete = !address
      ? 'The room is being created. It can be deleted once the server has saved the room.'
      : status !== 'connected'
        ? 'This window has no connection to the room at the moment, so it cannot delete the room.'
        : undefined;
    return html`<div class="dropdown room" role="menu" aria-label="Room">
      <button data-command="room-details" role="menuitem" @click=${() => this._cmd('room-details')}>Room details…</button>
      <button
        data-command="copy-room-address"
        role="menuitem"
        title=${address ?? 'The room is being created. Its address can be copied once the server has saved the room.'}
        ?disabled=${!address}
        @click=${() => this._cmd('copy-room-address')}
      >
        Copy address
      </button>
      <hr />
      <button data-command="leave-room" role="menuitem" @click=${() => this._cmd('leave-room')}>Leave the room</button>
      ${deletable
        ? html`<button
            data-command="delete-room"
            role="menuitem"
            title=${cannotDelete ?? nothing}
            ?disabled=${cannotDelete !== undefined}
            @click=${() => this._cmd('delete-room')}
          >
            Delete the room…
          </button>`
        : nothing}
    </div>`;
  }

  /** *More* (⋯): shown while the bar has given something up into it (Req 15.7). */
  private _more(content: unknown[]) {
    if (content.length === 0) return nothing;
    return html`<div class="menu-wrap">
      <button
        class="icon more-button ${this._open === 'more' ? 'open' : ''}"
        data-menu="more"
        title="More: what the toolbar has no room for"
        aria-label="More"
        aria-haspopup="menu"
        aria-expanded=${this._open === 'more' ? 'true' : 'false'}
        @click=${() => this._toggle('more')}
      >
        ⋯
      </button>
      ${this._open === 'more' ? html`<div class="dropdown more to-left" role="menu" aria-label="More">${content}</div>` : nothing}
    </div>`;
  }

  override render() {
    const compact = this._took('compact');
    const navigation = !this._took('navigation');
    const nameShown = !this._took('model-name');
    return html`
      <div class="menu-wrap">
        <button
          class="brand ${this._open === 'app' ? 'open' : ''} ${compact ? 'compact' : ''}"
          data-menu="app"
          title="la-gram: About, keyboard shortcuts, guides"
          aria-label="la-gram"
          aria-haspopup="menu"
          aria-expanded=${this._open === 'app' ? 'true' : 'false'}
          @click=${() => this._toggle('app')}
        >
          <img src="favicon.svg" alt="" /><span class="brand-name">la-gram</span><span class="caret">▾</span>
        </button>
        ${this._open === 'app' ? this._appMenu() : nothing}
      </div>
      ${nameShown || this.dirty
        ? html`<span class="sep"></span>
            <button
              class="model-name ${nameShown ? '' : 'dot-only'}"
              ?disabled=${this.editingSession}
              title=${nameShown ? 'Model settings: name, namespace' : `${this.modelLabel}: unsaved changes — model settings`}
              @click=${() => this._cmd('model-settings')}
            >
              ${nameShown ? this.modelLabel : nothing}${this.dirty ? html`<span class="dirty" title="Unsaved changes">●</span>` : nothing}
            </button>`
        : nothing}
      <div class="menu-wrap">
        <button class="menu-button ${this._open === 'file' ? 'open' : ''}" data-menu="file" @click=${() => this._toggle('file')}>
          File ▾
        </button>
        ${this._open === 'file' ? this._fileMenu() : nothing}
      </div>
      ${this.editingSession || this._took('metamodels') ? nothing : html`<div class="menu-wrap">
        <button
          class="menu-button ${this._open === 'metamodels' ? 'open' : ''}"
          data-menu="metamodels"
          @click=${() => this._toggle('metamodels')}
        >
          Metamodels ▾
        </button>
        ${this._open === 'metamodels' ? this._metamodelMenu() : nothing}
      </div>`}
      <button class="icon" data-command="undo" title="Undo (Ctrl+Z)" aria-label="Undo" @click=${() => this._cmd('undo')}>↶</button>
      <button class="icon" data-command="redo" title="Redo (Ctrl+Y)" aria-label="Redo" @click=${() => this._cmd('redo')}>↷</button>
      <span class="sep"></span>
      ${navigation
        ? html`<button
              class="icon"
              data-command="view-back"
              title=${this.backLabel ? `Back to ${this.backLabel} (Alt+←)` : 'Back (no earlier view)'}
              aria-label="Back to the previous view"
              ?disabled=${!this.backLabel}
              @click=${() => this._cmd('view-back')}
            >
              ←
            </button>
            <button
              class="icon"
              data-command="view-forward"
              title=${this.forwardLabel ? `Forward to ${this.forwardLabel} (Alt+→)` : 'Forward (no later view)'}
              aria-label="Forward to the next view"
              ?disabled=${!this.forwardLabel}
              @click=${() => this._cmd('view-forward')}
            >
              →
            </button>
            <div class="menu-wrap">
              <button
                class="icon split-button"
                title="Split: several views at once"
                aria-label="Split"
                aria-pressed=${this.split ? 'true' : 'false'}
                data-menu="split"
                @click=${() => this._toggle('split')}
              >
                ${SPLIT_GLYPH}
              </button>
              ${this._open === 'split' ? this._splitMenu() : nothing}
            </div>`
        : nothing}
      ${this._took('viewpoint')
        ? nothing
        : html`<label class="field" title="Viewpoint of the open view"
            ><span class="field-name">Viewpoint</span>
            <select
              aria-label="Viewpoint of the open view"
              @change=${(e: Event) => this._cmd('set-viewpoint', (e.target as HTMLSelectElement).value)}
            >
              <option value="" ?selected=${!this.activeViewpointIri}>— none —</option>
              ${this.viewpoints.map(
                (v) => html`<option value=${v.iri} ?selected=${v.iri === this.activeViewpointIri}>${v.label}</option>`,
              )}
            </select>
          </label>`}
      ${this.presentationContexts.length > 0 && !this._took('presentation')
        ? html`<label class="field" title="Presentation: the audience the diagram is drawn for"
            ><span class="field-name">Presentation</span>
            <select
              aria-label="Presentation context"
              @change=${(e: Event) => this._cmd('set-context', (e.target as HTMLSelectElement).value)}
            >
              <option value="" ?selected=${!this.activeContextIri}>Default notation</option>
              ${this.presentationContexts.map(
                (c) => html`<option value=${c.iri} ?selected=${c.iri === this.activeContextIri}>${c.label}</option>`,
              )}
            </select>
          </label>`
        : nothing}
      <span class="spacer"></span>
      ${this._took('panels')
        ? nothing
        : html`<button
              class="toggle"
              data-command="toggle-explorer"
              aria-pressed=${this.explorerOpen ? 'true' : 'false'}
              title=${this.explorerOpen ? 'Hide the model tree' : 'Show the model tree on the left'}
              @click=${() => this._cmd('toggle-explorer')}
            >
              ☰<span class="toggle-name"> Model</span>
            </button>
            <button
              class="toggle"
              data-command="toggle-palette"
              aria-pressed=${this.paletteOpen ? 'true' : 'false'}
              title=${this.paletteOpen ? 'Hide the palette' : 'Show the palette on the right'}
              @click=${() => this._cmd('toggle-palette')}
            >
              ▦<span class="toggle-name"> Palette</span>
            </button>
            <button
              class="toggle"
              data-command="toggle-rdf"
              aria-pressed=${this.rdfOpen ? 'true' : 'false'}
              title=${this.rdfOpen ? 'Hide the RDF panel' : 'Show the model as RDF (Turtle) on the right'}
              @click=${() => this._cmd('toggle-rdf')}
            >
              { }<span class="toggle-name"> RDF</span>
            </button>`}
      ${this._more(this._moreContent())} ${this.editingSession ? nothing : this._collab()}
    `;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'app-toolbar': AppToolbar;
  }
}
