/**
 * Model Explorer — the model tree.
 *
 * Shows the model the way the store holds it, independent of what the open
 * view draws:
 *
 * ```
 * ▾ Order Platform                      (the arch:Model)
 *   ▾ Views                             every arch:View, the open one bold
 *   ▾ Elements                          grouped by type, labelled by the metamodel
 *     ▾ Application Component (3)
 *         Order Service        ●        ● = placed in the open view
 *   ▾ Relationships                     grouped by type: "Source → Target"
 *   ▸ Derived relationships             what derivation rules concluded and the model
 *     ▸ Valid                           does not state, by certainty, then type
 *     ▸ Potential                       (a potential one confirmed is a relationship)
 *   ▸ Unclassified                      types no loaded metamodel defines
 * ```
 *
 * A model with folders of its own (`arch:Folder` — made here, or the
 * organisation a converter brings over from Archi and the like) has them in
 * those groups, each kind its own, each folder starting folded:
 *
 * ```
 * ▾ ArchiSurance
 *   ▾ Views
 *     ▸ Phase A                         a group's folders first, then its
 *       Main                            concepts in none of them, as above
 *   ▾ Elements
 *     ▸ Business                        a folder is under the groups of what it
 *     ▸ Strategy                        holds; an empty one with its parent's
 *     ▸ Application Component (3)
 *   ▸ Relationships
 *   ▸ Derived relationships
 * ```
 *
 * The header's Folders | Types switch picks either, remembered per browser; on
 * a model without folders, Folders is greyed out and the tree is by type.
 * Folders are made from the right-click menu — a group's *New folder…*, a
 * folder's *New folder…*, *Rename…*, *Move to folder…* and *Delete folder* —
 * and concepts filed by their *Move to folder…*, or dragged onto a folder of
 * their group (onto the group: out of their folders). How the folders fall into
 * the groups, and the changes, are `model-manager/folders.ts`'s.
 *
 * The box under the header filters the tree by the words typed; the funnel
 * beside it, *Filter options*, says where the words are looked for and adds the
 * conditions every concept shown meets — of a type ticked, in no view, with
 * findings, a property's value — each a chip under the box (Req 10.9,
 * 10.18–10.21; `tree-filter.ts`). What the conditions read of the model beyond
 * its rows, the host gives (`filterFacts`, `findings`).

 * ## Interactions
 *
 * - click selects (`explorer-select`); Ctrl/Cmd-click adds or takes a concept,
 *   Shift-click the rows shown from the last one clicked; double-click opens a
 *   view or reveals an element on the canvas (`explorer-activate`);
 * - right-click opens a context menu whose picks are `explorer-action` events —
 *   the component does no model work itself, `mount-ui` does; on one of several
 *   selected, the menu moves those of its group to a folder;
 * - pressing on a row and dragging past a small threshold drags it — with those
 *   selected of its group — onto a folder of the group (`explorer-move`); a
 *   folder rested on unfolds. An element dragged also starts placing it on the
 *   canvas, and a view making a reference to it there (`explorer-drag-start`,
 *   carrying the row's kind and the pointer event for diagram-js's `create`
 *   gesture), which takes it if let go there. The threshold is what keeps a
 *   click a click. A row that can go somewhere shows the grab cursor; while it
 *   is dragged, a ghost by the pointer names it and says where letting go puts
 *   it, the folders that take it are outlined, and the tree scrolls at its
 *   edges. When the drag ends the folds are as they were before it — a folder
 *   rested on folds again — and the folder dropped on flashes (Req 10.23);
 * - a concept selected elsewhere — the canvas, a catalog, the graph — comes in
 *   through {@link ModelExplorer.showSelected}: revealed while *Follow the
 *   selection* (the header's crosshair, remembered per browser) is on, else
 *   marked only where its row shows, the tree left as it is (Req 10.22).
 *
 * Rows show their type as its notation draws it, from the host's
 * `typeIconProvider`: an element type's colour as a tile with its glyph on it,
 * a relationship type's line and ends; folders a folder, views their kind
 * (Req 10.24).
 *
 * The tree is rebuilt from a {@link ModelContents} snapshot the host supplies
 * (`contentsProvider`), once after the events that can change it; another
 * active view rebuilds it from the snapshot it has.
 */

import { LitElement, html, css, nothing, svg } from 'lit';
import { customElement, property, state } from 'lit/decorators.js';
import { styleMap } from 'lit/directives/style-map.js';
import type { ModelContents, ConceptSummary, FolderSummary, RelationshipSummary } from '@linked.archi/kernel/model-manager/model-queries.js';
import { FOLDER_KINDS, folderLayout, folderWithin, type FolderKind } from '@linked.archi/kernel/model-manager/folders.js';
import type { ViewInfo } from '@linked.archi/kernel/model-manager/interfaces.js';
import type { EventBus, ModelEventHandler, ModelEventType } from '../event-bus.js';
import { menuIcon } from './menu-icons.js';
import {
  DEFAULT_LOOK_IN,
  LOOK_IN,
  PROPERTY_TESTS,
  VIEW_KINDS,
  activeConditions,
  conditionChips,
  filterPlaceholder,
  filterTree,
  withoutChip,
  type ChipNames,
  type ConceptPropertyIndex,
  type LookIn,
  type PropertyCondition,
  type PropertyTest,
  type TreeConditions,
  type TreeFilter,
} from './tree-filter.js';

export { filterTree };

/** Kinds of row in the tree. */
export type TreeNodeKind = 'model' | 'folder' | 'view' | 'element' | 'relationship' | 'unclassified';

/** One row of the tree. */
export interface TreeNode {
  /** Unique key: the IRI for concepts, a synthetic id for folders. */
  id: string;
  /** IRI of the concept, absent for folders. */
  iri?: string;
  /** The model's own folder (`arch:Folder`) a folder row shows. */
  folderIri?: string;
  /** The group a group row is, or a folder row is shown in: what goes in it. */
  folderKind?: FolderKind;
  kind: TreeNodeKind;
  label: string;
  /** Secondary text: a type, a count, a view kind. */
  detail?: string;
  typeIri?: string;
  /** A concept's type, by name: what the filter's words find it by in the folders too (Req 10.9). */
  typeLabel?: string;
  /** Element or relationship drawn in the open view. */
  placed?: boolean;
  /** The view on the canvas. */
  active?: boolean;
  /** A derivation the model does not state, by its certainty. */
  derivation?: 'valid' | 'potential';
  /** Starts folded — until unfolded, or a filter is typed. */
  folded?: boolean;
  children: TreeNode[];
}

/** How the tree groups the model: in its own folders, or by kind and type. */
export type TreeGrouping = 'folders' | 'types';

/** Whether the model has folders of its own to show. */
export function hasFolders(contents: ModelContents | undefined): boolean {
  return (contents?.folders?.length ?? 0) > 0;
}

/** localStorage key of the grouping. */
const GROUPING_KEY = 'la-gram:explorer-grouping';

/** The grouping last picked in this browser; by folder when nothing is remembered. */
export function storedGrouping(): TreeGrouping {
  try {
    return globalThis.localStorage?.getItem(GROUPING_KEY) === 'types' ? 'types' : 'folders';
  } catch {
    return 'folders';
  }
}

function rememberGrouping(grouping: TreeGrouping): void {
  try {
    globalThis.localStorage?.setItem(GROUPING_KEY, grouping);
  } catch {
    /* not remembered: fine */
  }
}

/** localStorage key of whether the tree follows the selection made elsewhere (Req 10.22). */
const FOLLOW_KEY = 'la-gram:explorer-follow-selection';

/** Whether the tree follows the selection, as last switched in this browser; on by default. */
export function storedFollow(): boolean {
  try {
    return globalThis.localStorage?.getItem(FOLLOW_KEY) !== 'off';
  } catch {
    return true;
  }
}

function rememberFollow(on: boolean): void {
  try {
    globalThis.localStorage?.setItem(FOLLOW_KEY, on ? 'on' : 'off');
  } catch {
    /* not remembered: fine */
  }
}

/**
 * How a type's rows are marked (Req 10.24), as its notation draws it — the host reads it from the loaded notation: an
 * element type's fill colour as a tile with its glyph on it; or a picture drawn whole, an element type's figure when
 * it has no glyph, a relationship type's line and ends.
 */
export interface TreeTypeIcon {
  /** The tile's colour: the type's fill. */
  color?: string;
  /** The glyph on the tile. */
  glyph?: string;
  /** A picture in place of the tile. */
  picture?: string;
}

/** localStorage key of where the filter's words are looked for (Req 10.18). */
const LOOK_IN_KEY = 'la-gram:explorer-filter-in';

/** Where the filter's words were looked for last in this browser; names, types and folders, and IRIs by default. */
export function storedLookIn(): ReadonlySet<LookIn> {
  try {
    const stored = globalThis.localStorage?.getItem(LOOK_IN_KEY);
    const places = (stored ?? '').split(',').filter((id): id is LookIn => LOOK_IN.some((place) => place.id === id));
    if (places.length > 0) return new Set(places);
  } catch {
    /* the default */
  }
  return DEFAULT_LOOK_IN;
}

function rememberLookIn(lookIn: ReadonlySet<LookIn>): void {
  try {
    globalThis.localStorage?.setItem(LOOK_IN_KEY, LOOK_IN.filter((place) => lookIn.has(place.id)).map((place) => place.id).join(','));
  } catch {
    /* not remembered: fine */
  }
}

/**
 * What the filter's conditions read of the model beyond the tree's rows (Req 10.19–10.20) — the host's, read only
 * while a condition needs it, once for each time the model is read.
 */
export interface TreeFilterFactsProvider {
  /** A type and the types it is a kind of: a type ticked keeps its kinds — a Microservice, an Application Component. */
  kindsOf?(typeIri: string): readonly string[];
  /** The elements and relationships some view holds: read while *In no view* is ticked. */
  inViews?(): ReadonlySet<string>;
  /** The properties of the concepts named, as the Properties tab names them: read while a property is looked at. */
  properties?(concepts: ReadonlySet<string>): ConceptPropertyIndex;
  /** The element types, as the palette groups them: how *Show only* lists the model's. */
  typeGroups?(): ReadonlyArray<{ category: string; elements: ReadonlyArray<{ iri: string }> }>;
}

/** A type *Show only* lists: its key among the types ticked, its name, and how many of the model's concepts are of it. */
export interface TypeChoice {
  key: string;
  label: string;
  count: number;
}

/** A part of *Show only*'s list: the model's elements by the palette's groups, then its relationships, views, and unclassified concepts. */
export interface TypeSection {
  id: 'elements' | 'relationships' | 'views' | 'unclassified';
  label: string;
  /** The palette's groups, each with the model's types in it, in the palette's order. */
  categories: Array<{ label: string; types: TypeChoice[] }>;
  /** The types in no group of the palette, by name. */
  types: TypeChoice[];
}

/**
 * The types of the model's concepts, as *Show only* lists them (Req 10.19): element types under the palette's groups —
 * the rest after them, by name — then relationship types, the kinds of view, and unclassified concepts' types; each
 * with how many concepts are of it, its own and no kind of it. A part with nothing is left out.
 */
export function typeSections(
  contents: ModelContents,
  paletteGroups: ReadonlyArray<{ category: string; elements: ReadonlyArray<{ iri: string }> }> = [],
): TypeSection[] {
  const tally = (items: readonly ConceptSummary[]): Map<string, TypeChoice> => {
    const byType = new Map<string, TypeChoice>();
    for (const item of items) {
      const choice = byType.get(item.typeIri);
      if (choice) choice.count += 1;
      else byType.set(item.typeIri, { key: item.typeIri, label: item.typeLabel, count: 1 });
    }
    return byType;
  };
  const byLabel = (a: TypeChoice, b: TypeChoice) => a.label.localeCompare(b.label) || a.key.localeCompare(b.key);
  const sections: TypeSection[] = [];
  const elements = tally(contents.elements);
  if (elements.size > 0) {
    const grouped = new Set<string>();
    const categories = paletteGroups
      .map((group) => ({
        label: group.category,
        types: group.elements.flatMap((type) => {
          const choice = elements.get(type.iri);
          if (!choice || grouped.has(type.iri)) return [];
          grouped.add(type.iri);
          return [choice];
        }),
      }))
      .filter((category) => category.types.length > 0);
    const rest = [...elements.values()].filter((choice) => !grouped.has(choice.key)).sort(byLabel);
    sections.push({ id: 'elements', label: 'Elements', categories, types: rest });
  }
  const relationships = tally(contents.relationships);
  if (relationships.size > 0) {
    sections.push({ id: 'relationships', label: 'Relationships', categories: [], types: [...relationships.values()].sort(byLabel) });
  }
  const views = VIEW_KINDS.map((kind) => ({
    key: kind.key,
    label: kind.label,
    count: contents.views.filter((view) => viewKindDetail(view) === kind.detail).length,
  })).filter((kind) => kind.count > 0);
  if (views.length > 0) sections.push({ id: 'views', label: 'Views', categories: [], types: views });
  const unclassified = tally(contents.unclassified);
  if (unclassified.size > 0) {
    sections.push({ id: 'unclassified', label: 'Unclassified', categories: [], types: [...unclassified.values()].sort(byLabel) });
  }
  return sections;
}

/** The concepts the tree shows rows for: the model, its views, elements and relationships, derived ones included. */
export function conceptIris(contents: ModelContents): Set<string> {
  return new Set([
    ...(contents.model ? [contents.model.iri] : []),
    ...contents.views.map((view) => view.iri),
    ...contents.elements.map((element) => element.iri),
    ...contents.relationships.map((relationship) => relationship.iri),
    ...contents.unclassified.map((concept) => concept.iri),
  ]);
}

/** From how many types on *Show only* has *Filter types…* over its list. */
const TYPE_FILTER_FROM = 10;

/** Detail of `explorer-select`. */
export interface ExplorerSelectDetail {
  iri: string;
  kind?: TreeNodeKind;
}

/** Detail of `explorer-activate` (double-click). */
export type ExplorerActivateDetail = ExplorerSelectDetail;

/** Context-menu actions, by row kind. */
export type ExplorerAction =
  | 'rename-model'
  | 'model-settings'
  | 'new-diagram'
  | 'new-catalog'
  | 'new-matrix'
  | 'new-element'
  | 'open-view'
  /** The view in the pane beside the pane in use, or in a pane more beside it (Req 24, WB-21). */
  | 'open-view-beside'
  /** The view in a pane more, a tab among the pane in use's (WB-21). */
  | 'open-view-in-new-tab'
  /** A view's row middle-clicked (Req 24.15): the view in a new tab behind the tab in use. In no menu. */
  | 'open-view-behind'
  | 'reference-in-view'
  | 'rename-view'
  | 'duplicate-view'
  | 'delete-view'
  | 'set-viewpoint'
  | 'add-to-view'
  | 'reveal'
  | 'rename'
  | 'delete-from-model'
  | 'show-source'
  | 'show-target'
  /** The History tab filtered to the row's concept (Req 18.33). */
  | 'show-history'
  | 'confirm-derivation'
  | 'new-folder'
  | 'rename-folder'
  | 'move-to-folder'
  | 'delete-folder'
  | 'copy'
  /** Another element like it, in the model and its folder, in no view (Req 10.27). */
  | 'duplicate';

/**
 * Detail of `explorer-action`: the row's concept — for a folder row, the
 * model's folder it shows; for the model, the model; for a group (*New
 * folder…*), none.
 */
export interface ExplorerActionDetail {
  action: ExplorerAction;
  iri: string;
  kind: TreeNodeKind;
  /** The group the row's concept or folder goes in, for the folder actions. */
  folderKind?: FolderKind;
  /** *Move to folder…* and *Copy* on several selected: all of them of the row's group, the row's first. */
  iris?: string[];
  /** *New ‹type›…* on a type's row: the element type to make one of. */
  typeIri?: string;
}

/**
 * Detail of `explorer-move`: rows dropped on a folder — or on their group, out
 * of their folders (a folder: to the top of its group).
 */
export interface ExplorerMoveDetail {
  iris: string[];
  kind: FolderKind;
  /** The folder dropped on; none for the group. */
  folderIri?: string;
}

/** The group a row's concept is filed in: an unclassified concept with the elements. */
export function folderKindOf(node: TreeNode): FolderKind | undefined {
  if (node.kind === 'folder') return node.folderIri ? node.folderKind : undefined;
  if (node.kind === 'view') return 'view';
  if (node.kind === 'element' || node.kind === 'unclassified') return 'element';
  if (node.kind === 'relationship' && !node.derivation) return 'relationship';
  return undefined;
}

/** What a group's concepts are called, one or several. */
const KIND_WORDS: Record<FolderKind, [string, string]> = {
  view: ['view', 'views'],
  element: ['element', 'elements'],
  relationship: ['relationship', 'relationships'],
};

/** Detail of `explorer-drag-start`. */
export interface ExplorerDragDetail {
  iri: string;
  /** The row's kind: an element's places it; a view's makes a reference to that view (Req 3.23). */
  kind: TreeNodeKind;
  /** The pointer event to hand to diagram-js's `create.start`. */
  sourceEvent: MouseEvent;
}

/** Pixels the pointer must travel with the button down before a press becomes a drag. */
const DRAG_THRESHOLD = 5;

/** How long a drag rests on a folded folder before it unfolds. */
const HOVER_UNFOLD_MS = 600;

/** How near the tree's top or bottom edge a drag scrolls it, in pixels (Req 10.23). */
const SCROLL_EDGE = 28;

/** How long the folder a move went into flashes (Req 10.23). */
const FLASH_MS = 1400;

/**
 * How long the filter waits after a key before it narrows the tree (Req 10.26): a large model's tree takes a while
 * to filter and draw, and each word typed letter by letter would hold the page that long for every letter.
 */
export const FILTER_DELAY_MS = 300;

/** Each group's row: what a move to the top of the group flashes. */
const GROUP_IDS: Record<FolderKind, string> = { view: 'folder:views', element: 'folder:elements', relationship: 'folder:relationships' };

/** Each group's name, as its row shows it. */
const GROUP_LABELS: Record<FolderKind, string> = { view: 'Views', element: 'Elements', relationship: 'Relationships' };

/** A drag from the tree (Req 10.14, 10.23). */
interface TreeDrag {
  /** The rows dragged, of one group — a folder's own IRI when it is one. */
  iris: string[];
  kind: FolderKind;
  /** The folder dragged, when it is one: it goes into no folder inside it. */
  folderIri?: string;
  /** The row pressed: what the ghost shows. */
  node: TreeNode;
  /** Onto a folder of the group, or the group: the tree shows the model's folders. */
  folders: boolean;
  /** Onto the open diagram: an element placed, a view referenced. */
  canvas: boolean;
}

/** The rows from the top down to the one with `id`, it last; none when no row has it. */
function rowPath(nodes: readonly TreeNode[], id: string): TreeNode[] | undefined {
  for (const node of nodes) {
    if (node.id === id) return [node];
    const inner = rowPath(node.children, id);
    if (inner) return [node, ...inner];
  }
  return undefined;
}

/** A row's drawn mark on a 16 × 16 grid: a folder closed and open, the kinds of view, the follow switch's crosshair. */
const MARKS = {
  folder: svg`<path d="M1.5 4.5a1 1 0 0 1 1-1H6l1.5 1.5h6a1 1 0 0 1 1 1v6.5a1 1 0 0 1-1 1h-11a1 1 0 0 1-1-1z" fill="#f6cd5c" stroke="#b7862a"/>`,
  'folder-open': svg`<path d="M1.5 12.5v-8a1 1 0 0 1 1-1H6l1.5 1.5h5a1 1 0 0 1 1 1v1.5" fill="#f6cd5c" stroke="#b7862a"/><path d="M1.5 12.5l2-5.5h11.5l-2 5.5z" fill="#fadf8f" stroke="#b7862a" stroke-linejoin="round"/>`,
  diagram: svg`<rect x="1.5" y="2.5" width="6" height="4.5" rx="0.8" fill="#e3ecfa" stroke="#5b6b82"/><rect x="8.5" y="9" width="6" height="4.5" rx="0.8" fill="#e3ecfa" stroke="#5b6b82"/><path d="M4.5 7v4.25h4" fill="none" stroke="#5b6b82"/>`,
  catalog: svg`<rect x="1.5" y="2.5" width="13" height="11" rx="1" fill="#e3ecfa" stroke="#5b6b82"/><path d="M1.5 6h13M1.5 9.75h13M5.5 2.5v11" fill="none" stroke="#5b6b82"/>`,
  matrix: svg`<rect x="1.5" y="1.5" width="13" height="13" rx="1" fill="#e3ecfa" stroke="#5b6b82"/><path d="M1.5 6h13M1.5 10.25h13M6 1.5v13M10.25 1.5v13" fill="none" stroke="#5b6b82"/><rect x="6" y="6" width="4.25" height="4.25" fill="#5b6b82"/>`,
  follow: svg`<circle cx="8" cy="8" r="4.5" fill="none" stroke="currentColor" stroke-width="1.4"/><circle cx="8" cy="8" r="1.3" fill="currentColor"/><path d="M8 1v2.5M8 12.5V15M1 8h2.5M12.5 8H15" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/>`,
};

/** *Follow the selection*'s tooltip, on and off (Req 10.22). */
const FOLLOW_ON = 'Follow the selection: on — the tree unfolds to what you select on the canvas. Click to keep the tree as it is.';
const FOLLOW_OFF = 'Follow the selection: off — the tree stays as it is. Click to unfold it to what you select.';

/** What letting go of a drag does, as the ghost says it (Req 10.23). */
function dragHint(drag: TreeDrag, target: TreeNode | undefined): string {
  if (target) {
    if (target.folderIri) return `Move into ${target.label}`;
    if (drag.folderIri) return `Move to the top of ${target.label}`;
    return drag.iris.length > 1 ? 'Move out of their folders' : 'Move out of its folders';
  }
  const diagram = drag.kind === 'view' ? 'the diagram to reference it' : 'the diagram to place it';
  if (drag.folders && drag.canvas) return `Drop on a folder of ${GROUP_LABELS[drag.kind]}, or on the diagram`;
  if (drag.folders) return `Drop on a folder of ${GROUP_LABELS[drag.kind]}`;
  return `Drop on ${diagram}`;
}

function mark(name: keyof typeof MARKS) {
  return html`<svg class="mark" viewBox="0 0 16 16" width="16" height="16" aria-hidden="true" focusable="false">${MARKS[name]}</svg>`;
}

/** The actions that take the folder's group along. */
const FOLDER_ACTIONS: ReadonlySet<ExplorerAction> = new Set(['new-folder', 'rename-folder', 'move-to-folder', 'delete-folder']);

/** What a folder of a group, or the group itself, offers to make in it (Req 10.16): views in Views, elements in Elements. */
const NEW_IN_GROUP: Partial<Record<FolderKind, Array<{ action: ExplorerAction; label: string }>>> = {
  view: [
    { action: 'new-diagram', label: 'New diagram view' },
    { action: 'new-catalog', label: 'New catalog view' },
    { action: 'new-matrix', label: 'New matrix view' },
  ],
  element: [{ action: 'new-element', label: 'New element…' }],
};

/** Actions that make something in a folder or a group: allowed on a row with no concept of its own. */
const NEW_ACTIONS: ReadonlySet<ExplorerAction> = new Set(['new-diagram', 'new-catalog', 'new-matrix', 'new-element']);

/** Local name of an IRI, for fallbacks. */
export function iriFragment(iri: string): string {
  const hashIdx = iri.lastIndexOf('#');
  if (hashIdx !== -1) return iri.slice(hashIdx + 1);
  const slashIdx = iri.lastIndexOf('/');
  if (slashIdx !== -1) return iri.slice(slashIdx + 1);
  return iri;
}

/** Group concepts by type label into folder nodes. */
function groupByType(
  items: ReadonlyArray<ConceptSummary & Pick<RelationshipSummary, 'derivation'>>,
  kind: 'element' | 'relationship' | 'unclassified',
  idPrefix: string,
  placed: ReadonlySet<string>,
): TreeNode[] {
  const groups = new Map<string, TreeNode>();
  for (const item of items) {
    let group = groups.get(item.typeIri);
    if (!group) {
      group = { id: `${idPrefix}:${item.typeIri}`, kind: 'folder', label: item.typeLabel, typeIri: item.typeIri, children: [] };
      groups.set(item.typeIri, group);
    }
    group.children.push({
      id: item.iri,
      iri: item.iri,
      kind,
      label: item.label,
      typeIri: item.typeIri,
      typeLabel: item.typeLabel,
      placed: placed.has(item.iri),
      ...(item.derivation ? { derivation: item.derivation.certainty, ...(item.derivation.rule ? { detail: item.derivation.rule } : {}) } : {}),
      children: [],
    });
  }
  const list = [...groups.values()].sort((a, b) => a.label.localeCompare(b.label));
  for (const g of list) g.detail = String(g.children.length);
  return list;
}

/** A short marker for a view's kind. */
function viewKindDetail(view: ViewInfo): string {
  return view.type === 'Diagram' ? 'diagram' : view.type === 'Catalog' ? 'catalog' : 'matrix';
}

/** A view's row — marked placed while the open diagram holds a reference to it, its placement there (VC-1). */
function viewNode(v: ModelContents['views'][number], activeViewIri: string | undefined, placed: ReadonlySet<string>): TreeNode {
  return {
    id: v.iri,
    iri: v.iri,
    kind: 'view',
    label: v.label || iriFragment(v.iri),
    detail: viewKindDetail(v),
    active: v.iri === activeViewIri,
    ...(placed.has(v.iri) ? { placed: true } : {}),
    children: [],
  };
}

/** What the by-type groups are made of: the views, and the concepts the model states. */
interface Stated {
  views: ModelContents['views'];
  elements: ConceptSummary[];
  relationships: RelationshipSummary[];
  unclassified: ConceptSummary[];
}

/**
 * Views, Elements, Relationships — by type — and Unclassified, when there is
 * any. `folders` puts each group's folders first ({@link folderGroups}), and
 * its count is then of everything in it.
 */
function typeGroups(
  stated: Stated,
  activeViewIri: string | undefined,
  placed: ReadonlySet<string>,
  folders?: { nodes: Record<FolderKind, TreeNode[]>; counts: Record<FolderKind, number> },
): TreeNode[] {
  const group = (folderKind: FolderKind, label: string, own: TreeNode[], count: number): TreeNode => ({
    id: GROUP_IDS[folderKind],
    kind: 'folder',
    folderKind,
    label,
    detail: String(count + (folders?.counts[folderKind] ?? 0)),
    // Relationships start folded — there are many — and unfold while the filter keeps any (Req 10.12).
    ...(folderKind === 'relationship' ? { folded: true } : {}),
    children: [...(folders?.nodes[folderKind] ?? []), ...own],
  });
  const groups: TreeNode[] = [
    group('view', 'Views', stated.views.map((v) => viewNode(v, activeViewIri, placed)), stated.views.length),
    group('element', 'Elements', groupByType(stated.elements, 'element', 'elements', placed), stated.elements.length),
    group('relationship', 'Relationships', groupByType(stated.relationships, 'relationship', 'relationships', placed), stated.relationships.length),
  ];
  if (stated.unclassified.length > 0) {
    groups.push({
      id: 'folder:unclassified',
      kind: 'folder',
      label: 'Unclassified',
      detail: String(stated.unclassified.length),
      children: groupByType(stated.unclassified, 'unclassified', 'unclassified', placed),
    });
  }
  return groups;
}

/** What derivation rules concluded and the model does not state, by certainty — when there is any. */
function derivedGroup(contents: ModelContents, placed: ReadonlySet<string>): TreeNode[] {
  const derived = (certainty: 'valid' | 'potential', label: string): TreeNode[] => {
    const list = contents.relationships.filter((r) => r.derivation?.certainty === certainty);
    if (list.length === 0) return [];
    const id = `derived-${certainty}`;
    return [{ id: `folder:${id}`, kind: 'folder', label, detail: String(list.length), children: groupByType(list, 'relationship', id, placed) }];
  };
  const byCertainty = [...derived('valid', 'Valid'), ...derived('potential', 'Potential')];
  if (byCertainty.length === 0) return [];
  const count = contents.relationships.filter((r) => r.derivation).length;
  return [{ id: 'folder:derived', kind: 'folder', label: 'Derived relationships', detail: String(count), folded: true, children: byCertainty }];
}

/** The model's stated contents: what derivation rules concluded left out. */
function statedOf(contents: ModelContents): Stated {
  return {
    views: contents.views,
    elements: contents.elements,
    relationships: contents.relationships.filter((r) => !r.derivation),
    unclassified: contents.unclassified,
  };
}

/** Order within a folder: by name; by `key` between namesakes. */
function byName<T extends { label: string }>(key: (item: T) => string): (a: T, b: T) => number {
  return (a, b) => a.label.localeCompare(b.label) || key(a).localeCompare(key(b));
}

/**
 * The groups with the model's own folders in them ({@link folderLayout}): in
 * each, its folders first — each starting folded, its folders then its concepts
 * of the group's kind, by name — then what none of them holds, by type.
 */
function folderGroups(contents: ModelContents, activeViewIri: string | undefined, placed: ReadonlySet<string>): TreeNode[] {
  const stated = statedOf(contents);
  const layout = folderLayout(contents);
  // A concept's row, made afresh where it is listed: a concept may be in two folders.
  const rows = new Map<string, () => TreeNode>();
  for (const v of stated.views) rows.set(v.iri, () => viewNode(v, activeViewIri, placed));
  const concept = (kind: 'element' | 'relationship' | 'unclassified') => (item: ConceptSummary) =>
    rows.set(item.iri, () => ({
      id: item.iri,
      iri: item.iri,
      kind,
      label: item.label,
      typeIri: item.typeIri,
      typeLabel: item.typeLabel,
      placed: placed.has(item.iri),
      children: [],
    }));
  stated.elements.forEach(concept('element'));
  stated.relationships.forEach(concept('relationship'));
  stated.unclassified.forEach(concept('unclassified'));

  const filed = new Set<string>();
  /** A folder's row in a group and how many of the group's concepts it holds, in it and below. */
  const build = (f: FolderSummary, kind: FolderKind, trail: ReadonlySet<string>): { node: TreeNode; count: number } => {
    const within = new Set([...trail, f.iri]);
    const subfolders = (layout.inside.get(f.iri) ?? [])
      .filter((s) => layout.kinds.get(s.iri)?.has(kind) && !within.has(s.iri))
      .sort(byName((s) => s.iri))
      .map((s) => build(s, kind, within));
    const members = f.members
      .filter((iri) => layout.kindOf.get(iri) === kind && rows.has(iri))
      .map((iri) => {
        filed.add(iri);
        return rows.get(iri)!();
      })
      .sort(byName((n) => n.id));
    const count = members.length + subfolders.reduce((n, b) => n + b.count, 0);
    return {
      node: {
        id: `folder-iri:${kind}:${f.iri}`,
        folderIri: f.iri,
        folderKind: kind,
        kind: 'folder',
        label: f.label,
        detail: String(count),
        folded: true,
        children: [...subfolders.map((b) => b.node), ...members],
      },
      count,
    };
  };
  const nodes = {} as Record<FolderKind, TreeNode[]>;
  const counts = {} as Record<FolderKind, number>;
  for (const kind of FOLDER_KINDS) {
    const built = layout.top[kind].slice().sort(byName((f) => f.iri)).map((f) => build(f, kind, new Set()));
    nodes[kind] = built.map((b) => b.node);
    counts[kind] = built.reduce((n, b) => n + b.count, 0);
  }
  const unfiled: Stated = {
    views: stated.views.filter((v) => !filed.has(v.iri)),
    elements: stated.elements.filter((e) => !filed.has(e.iri)),
    relationships: stated.relationships.filter((r) => !filed.has(r.iri)),
    unclassified: stated.unclassified.filter((u) => !filed.has(u.iri)),
  };
  return typeGroups(unfiled, activeViewIri, placed, { nodes, counts });
}

/**
 * Build the tree from a model snapshot.
 *
 * @param placed IRIs drawn in the open view: elements, relationships, and the views it holds a reference to.
 * @param grouping `folders` shows the model's own folders when it has any
 *   ({@link hasFolders}); otherwise, and with `types`, concepts are grouped by
 *   kind and type.
 */
export function buildModelTree(
  contents: ModelContents,
  activeViewIri: string | undefined,
  placed: ReadonlySet<string> = new Set(),
  grouping: TreeGrouping = 'types',
): TreeNode[] {
  const groups =
    grouping === 'folders' && hasFolders(contents)
      ? folderGroups(contents, activeViewIri, placed)
      : typeGroups(statedOf(contents), activeViewIri, placed);
  // Derived relationships before Unclassified.
  const unclassified = groups.findIndex((g) => g.id === 'folder:unclassified');
  const derived = derivedGroup(contents, placed);
  if (unclassified >= 0) groups.splice(unclassified, 0, ...derived);
  else groups.push(...derived);
  const root: TreeNode = {
    id: contents.model?.iri ?? 'model',
    ...(contents.model ? { iri: contents.model.iri } : {}),
    kind: 'model',
    label: contents.model?.label ?? 'Model',
    children: groups,
  };
  return [root];
}

/**
 * Context menu entries for a row.
 *
 * @param options.folders Whether the model has folders: a concept is offered
 *   *Move to folder…* only then.
 * @param options.many How many rows of the row's group are selected, it among
 *   them: more than one, and moving them is all there is.
 * @param options.openDiagram The diagram open on the canvas, when one is: every
 *   other view's row offers *Reference in the open view* (Req 3.23).
 */
export function actionsFor(
  node: TreeNode,
  options: { folders?: boolean; many?: number; openDiagram?: string } = {},
): Array<{ action: ExplorerAction; label: string; danger?: boolean }> {
  const move = options.folders ? [{ action: 'move-to-folder' as const, label: 'Move to folder…' }] : [];
  const kind = folderKindOf(node);
  // Elements and relationships are copied, to paste into a diagram — not views, nor a derivation the model does not state.
  const copy = (kind === 'element' || kind === 'relationship') && !node.derivation ? [{ action: 'copy' as const, label: 'Copy' }] : [];
  // The versions that changed it (Req 18.33), last of what does not delete — as on the canvas, where it is beside Show in model tree.
  const history = [{ action: 'show-history' as const, label: 'Show history' }];
  if (options.many && options.many > 1 && kind && (options.folders || copy.length > 0)) {
    return [
      ...(copy.length > 0 ? [{ action: 'copy' as const, label: `Copy ${options.many} ${KIND_WORDS[kind][1]}` }] : []),
      ...(options.folders ? [{ action: 'move-to-folder' as const, label: `Move ${options.many} ${KIND_WORDS[kind][1]} to folder…` }] : []),
    ];
  }
  switch (node.kind) {
    case 'model':
      return [
        { action: 'rename-model', label: 'Rename model…' },
        { action: 'model-settings', label: 'Model settings…' },
        { action: 'new-diagram', label: 'New diagram view' },
        { action: 'new-catalog', label: 'New catalog view' },
        { action: 'new-matrix', label: 'New matrix view' },
      ];
    case 'folder': {
      // The model's own folders, and the groups (Views, Elements, Relationships) folders are made in:
      // first what can be made there (Req 10.16).
      const make = node.folderKind ? (NEW_IN_GROUP[node.folderKind] ?? []) : [];
      if (node.folderIri) {
        return [
          ...make,
          { action: 'new-folder', label: 'New folder…' },
          { action: 'rename-folder', label: 'Rename…' },
          { action: 'move-to-folder', label: 'Move to folder…' },
          { action: 'delete-folder', label: 'Delete folder (keeps its contents)', danger: true },
        ];
      }
      if (node.folderKind) return [...make, { action: 'new-folder', label: 'New folder…' }];
      // An element type's row: one more of it. Other groupings have no menu.
      return node.typeIri && node.children.some((child) => child.kind === 'element')
        ? [{ action: 'new-element', label: `New ${node.label}…` }]
        : [];
    }
    case 'view':
      return [
        { action: 'open-view', label: 'Open' },
        { action: 'open-view-beside', label: 'Open beside' },
        { action: 'open-view-in-new-tab', label: 'Open in a new tab' },
        // Referenced in the open diagram: its references selected there, as an element's boxes are.
        ...(node.placed ? [{ action: 'reveal' as const, label: 'Select on canvas' }] : []),
        ...(options.openDiagram && node.iri !== options.openDiagram
          ? [{ action: 'reference-in-view' as const, label: 'Reference in the open view' }]
          : []),
        { action: 'rename-view', label: 'Rename…' },
        { action: 'set-viewpoint', label: 'Set viewpoint…' },
        { action: 'duplicate-view', label: 'Duplicate' },
        ...move,
        ...history,
        { action: 'delete-view', label: 'Delete view (keeps its elements)', danger: true },
      ];
    case 'element':
    case 'unclassified':
      return [
        node.placed
          ? { action: 'reveal', label: 'Select on canvas' }
          : { action: 'add-to-view', label: 'Add to current view' },
        { action: 'rename', label: 'Rename…' },
        ...copy,
        { action: 'duplicate', label: 'Duplicate' },
        ...move,
        ...history,
        { action: 'delete-from-model', label: 'Delete from model…', danger: true },
      ];
    case 'relationship':
      return [
        node.placed
          ? { action: 'reveal', label: 'Select on canvas' }
          : { action: 'add-to-view', label: 'Add to current view' },
        ...(node.derivation === 'potential'
          ? [{ action: 'confirm-derivation' as const, label: 'Confirm — state it in the model' }]
          : []),
        { action: 'show-source', label: 'Show source' },
        { action: 'show-target', label: 'Show target' },
        // A derivation the model does not state is in no version.
        ...(node.derivation ? [] : [{ action: 'rename' as const, label: 'Rename…' }, ...copy, ...move, ...history]),
        { action: 'delete-from-model', label: 'Delete from model…', danger: true },
      ];
    default:
      return [];
  }
}

/** Events after which the tree is re-read. */
const REFRESH_EVENTS: ModelEventType[] = [
  'element-created',
  'element-deleted',
  'element-updated',
  'relationship-created',
  'relationship-deleted',
  'model-loaded',
  'model-changed',
  'views-changed',
  'view-opened',
  'metamodel-loaded',
];

@customElement('model-explorer')
export class ModelExplorer extends LitElement {
  static override styles = css`
    :host {
      display: flex;
      flex-direction: column;
      font-family: system-ui, -apple-system, 'Segoe UI', sans-serif;
      font-size: 13px;
      user-select: none;
      min-height: 0;
    }
    .explorer-header {
      padding: 8px 12px;
      font-weight: 600;
      font-size: 13px;
      border-bottom: 1px solid #e0e0e0;
      display: flex;
      align-items: center;
      gap: 6px;
    }
    /* Follow the selection (Req 10.22): pressed while the tree unfolds to what is selected elsewhere. */
    .follow {
      margin-left: auto;
      flex: none;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      width: 24px;
      height: 20px;
      padding: 0;
      border: 1px solid #dadce0;
      border-radius: 4px;
      background: #fff;
      color: #80868b;
      cursor: pointer;
    }
    .follow:hover {
      background: #f1f3f4;
    }
    .follow[aria-pressed='true'] {
      border-color: #aecbfa;
      background: #e8f0fe;
      color: #1a73e8;
    }
    .follow .mark {
      width: 14px;
      height: 14px;
    }
    .grouping {
      display: inline-flex;
      border: 1px solid #dadce0;
      border-radius: 4px;
      overflow: hidden;
    }
    .grouping button {
      border: 0;
      background: #fff;
      color: #3c4043;
      font: inherit;
      font-size: 11px;
      font-weight: 400;
      padding: 1px 8px;
      cursor: pointer;
    }
    .grouping button + button {
      border-left: 1px solid #dadce0;
    }
    .grouping button:hover:not(:disabled) {
      background: #f1f3f4;
    }
    .grouping button:disabled {
      color: #9aa0a6;
      cursor: default;
    }
    .grouping button[aria-pressed='true'] {
      background: #e8f0fe;
      color: #1a73e8;
    }
    .filter-row {
      display: flex;
      align-items: center;
      gap: 4px;
      margin: 6px 8px;
    }
    .filter-input {
      flex: 1 1 auto;
      min-width: 0;
      padding: 4px 8px;
      border: 1px solid #ccc;
      border-radius: 4px;
      font: inherit;
    }
    .filter-input:focus {
      outline: none;
      border-color: #1a73e8;
      box-shadow: 0 0 0 1px #1a73e8;
    }
    /* Filter options: the funnel, with how many conditions are in force (Req 10.18). */
    .filter-options-btn {
      position: relative;
      flex: none;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      width: 28px;
      height: 26px;
      padding: 0;
      border: 1px solid #ccc;
      border-radius: 4px;
      background: #fff;
      color: #5f6368;
      cursor: pointer;
    }
    .filter-options-btn:hover {
      background: #f1f3f4;
    }
    .filter-options-btn.active,
    .filter-options-btn[aria-expanded='true'] {
      color: #1a73e8;
      border-color: #1a73e8;
    }
    .filter-options-btn svg {
      width: 14px;
      height: 14px;
    }
    .filter-options-btn .badge {
      position: absolute;
      top: -6px;
      right: -6px;
      box-sizing: border-box;
      min-width: 15px;
      height: 15px;
      padding: 0 4px;
      border-radius: 8px;
      background: #1a73e8;
      color: #fff;
      font-size: 10px;
      line-height: 15px;
      text-align: center;
    }
    /* The conditions in force, each with × (Req 10.21). */
    .filter-chips {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 4px;
      margin: -2px 8px 6px;
    }
    .chip {
      display: inline-flex;
      align-items: center;
      max-width: 100%;
      padding: 1px 2px 1px 8px;
      border-radius: 10px;
      background: #e8f0fe;
      color: #174ea6;
      font-size: 11px;
    }
    .chip-text {
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .chip-remove {
      border: 0;
      border-radius: 8px;
      background: none;
      color: inherit;
      font: inherit;
      font-size: 13px;
      line-height: 1;
      padding: 0 4px;
      cursor: pointer;
    }
    .chip-remove:hover {
      background: #d2e3fc;
    }
    .chips-clear {
      border: 0;
      background: none;
      color: #1a73e8;
      font: inherit;
      font-size: 11px;
      padding: 1px 4px;
      cursor: pointer;
    }
    .chips-clear:hover {
      text-decoration: underline;
    }
    .filter-options {
      position: fixed;
      z-index: 1000;
      box-sizing: border-box;
      padding: 2px 12px 10px;
      overflow: auto;
      background: #fff;
      border: 1px solid #dadce0;
      border-radius: 6px;
      box-shadow: 0 4px 16px rgba(0, 0, 0, 0.16);
      font-size: 12px;
    }
    .filter-options h4 {
      margin: 10px 0 4px;
      font-size: 11px;
      font-weight: 600;
      color: #5f6368;
    }
    .filter-options label {
      display: flex;
      align-items: center;
      gap: 6px;
      padding: 2px 0;
      cursor: pointer;
    }
    .filter-options .look-in {
      display: flex;
      flex-wrap: wrap;
      column-gap: 14px;
    }
    .filter-options .hint {
      color: #80868b;
      font-size: 11px;
    }
    .filter-options .count {
      margin-left: auto;
      padding-left: 8px;
      color: #80868b;
      font-size: 11px;
    }
    .filter-options .type-filter {
      width: 100%;
      box-sizing: border-box;
      margin: 4px 0;
      padding: 3px 6px;
      border: 1px solid #ccc;
      border-radius: 4px;
      font: inherit;
    }
    .filter-options .type-section > label[data-group] {
      font-weight: 600;
    }
    .filter-options .type-category > label[data-group] {
      color: #3c4043;
      font-weight: 500;
    }
    .filter-options .type-category,
    .filter-options .type-choice {
      padding-left: 16px;
    }
    .filter-options .type-category > .type-choice {
      padding-left: 16px;
    }
    .filter-options .none {
      padding: 2px 0;
      color: #80868b;
      font-style: italic;
    }
    .filter-options .condition {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 4px;
      margin: 4px 0;
    }
    .filter-options select,
    .filter-options .condition input {
      max-width: 100%;
      font: inherit;
      font-size: 12px;
    }
    /* The property, its test and × on a line; the value *is* and *contains* ask for under them. */
    .filter-options .condition-property {
      flex: 1 1 120px;
      min-width: 0;
    }
    .filter-options .condition-test {
      flex: none;
    }
    .filter-options .condition-value,
    .filter-options .condition-text {
      flex: 1 1 100%;
      min-width: 0;
      box-sizing: border-box;
    }
    .filter-options .condition-remove {
      border: 0;
      background: none;
      color: #5f6368;
      font-size: 14px;
      padding: 0 4px;
      cursor: pointer;
    }
    .filter-options .add-condition {
      border: 0;
      background: none;
      color: #1a73e8;
      font: inherit;
      padding: 2px 0;
      cursor: pointer;
    }
    .filter-options footer {
      display: flex;
      justify-content: space-between;
      margin-top: 12px;
    }
    .filter-options footer button {
      padding: 3px 12px;
      border: 1px solid #dadce0;
      border-radius: 4px;
      background: #fff;
      font: inherit;
      cursor: pointer;
    }
    .filter-options footer .done {
      border-color: #1a73e8;
      background: #1a73e8;
      color: #fff;
    }
    .tree-scroll {
      overflow: auto;
      flex: 1 1 auto;
      min-height: 0;
    }
    ul {
      list-style: none;
      margin: 0;
      padding: 0;
    }
    ul ul {
      padding-left: 14px;
    }
    .row {
      display: flex;
      align-items: center;
      gap: 4px;
      padding: 2px 8px;
      cursor: pointer;
      white-space: nowrap;
    }
    .row:hover {
      background: #eef3fd;
    }
    .row.selected {
      background: #d2e3fc;
    }
    /* Dragging (Req 10.23): a row that can go somewhere shows the grab cursor; while it goes, the rows dragged fade,
       the folders that take them are outlined, the one under the pointer filled. */
    .row.can-drag {
      cursor: grab;
    }
    :host([dragging]),
    :host([dragging]) .row {
      cursor: grabbing;
    }
    .row.dragged {
      opacity: 0.45;
    }
    .row.can-drop {
      outline: 1px dashed #8ab4f8;
      outline-offset: -2px;
    }
    .row.drop-target {
      background: #e8f0fe;
      box-shadow: inset 0 0 0 2px #1a73e8;
      outline: none;
    }
    /* The folder a move went into, the tree left as it was. */
    .row.flash {
      animation: moved-into ${FLASH_MS}ms ease-out;
    }
    @keyframes moved-into {
      0%,
      35% {
        background: #fde7a4;
      }
      100% {
        background: transparent;
      }
    }
    .toggle {
      width: 12px;
      flex: none;
      text-align: center;
      font-size: 9px;
      color: #666;
    }
    /* A row's icon (Req 10.24): its type's tile or picture, a folder, a view's kind. */
    .icon {
      width: 16px;
      height: 16px;
      flex: none;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      font-size: 11px;
      color: #5f6368;
    }
    .icon .mark {
      width: 15px;
      height: 15px;
    }
    .type-tile {
      box-sizing: border-box;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      width: 16px;
      height: 13px;
      border: 1px solid rgba(0, 0, 0, 0.3);
      border-radius: 3px;
      background-color: #f1f3f4;
    }
    .type-tile img {
      width: 10px;
      height: 10px;
    }
    .icon-picture {
      width: 16px;
      height: 16px;
      object-fit: contain;
      vertical-align: middle;
    }
    .row.derived .icon {
      opacity: 0.6;
    }
    /* What is dragged, by the pointer, and where letting go puts it (Req 10.23). */
    .drag-ghost {
      position: fixed;
      left: 0;
      top: 0;
      z-index: 1001;
      pointer-events: none;
      display: flex;
      flex-direction: column;
      gap: 2px;
      max-width: 240px;
      padding: 4px 8px;
      background: #fff;
      border: 1px solid #dadce0;
      border-radius: 6px;
      box-shadow: 0 4px 12px rgba(0, 0, 0, 0.18);
      font-size: 12px;
    }
    .ghost-what {
      display: flex;
      align-items: center;
      gap: 4px;
      white-space: nowrap;
    }
    .ghost-label {
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .ghost-more {
      flex: none;
      padding: 0 5px;
      border-radius: 8px;
      background: #1a73e8;
      color: #fff;
      font-size: 10px;
      line-height: 15px;
    }
    .ghost-hint {
      color: #5f6368;
      font-size: 11px;
    }
    .drag-ghost.over .ghost-hint {
      color: #1a73e8;
    }
    .label {
      overflow: hidden;
      text-overflow: ellipsis;
      flex: 1 1 auto;
    }
    .row.active .label {
      font-weight: 600;
      color: #1a73e8;
    }
    .row.folder > .label {
      color: #3c4043;
    }
    /* A derivation the model does not state: italic; a potential one, fainter still. */
    .row.derived .label {
      font-style: italic;
      color: #5f6368;
    }
    .row.derived.potential .label,
    .row.derived.potential .icon {
      color: #80868b;
    }
    .detail {
      font-size: 11px;
      color: #80868b;
      flex: none;
    }
    .placed {
      width: 6px;
      height: 6px;
      border-radius: 50%;
      background: #1a73e8;
      flex: none;
    }
    .empty {
      padding: 12px;
      color: #80868b;
      font-style: italic;
    }
    .menu {
      position: fixed;
      z-index: 1000;
      background: #fff;
      border: 1px solid #dadce0;
      border-radius: 6px;
      box-shadow: 0 4px 16px rgba(0, 0, 0, 0.16);
      padding: 4px 0;
      min-width: 190px;
    }
    .menu button {
      display: block;
      width: 100%;
      text-align: left;
      border: 0;
      background: none;
      padding: 6px 14px;
      font: inherit;
      cursor: pointer;
    }
    .menu button:hover {
      background: #eef3fd;
    }
    .menu button.danger {
      color: #c5221f;
    }
  `;

  /** Supplies the model snapshot; called on every refresh. */
  @property({ attribute: false })
  contentsProvider?: () => ModelContents;

  /**
   * Whether it lies in the workbench's dock, where its tab says *Model*: its header's title goes, its buttons stay
   * (WB-DD-15). Lying over the canvas in a narrow window, it has no tab, and the title.
   */
  @property({ type: Boolean, reflect: true }) docked = false;

  /** IRIs drawn in the open view, for the placed marker and the menus. */
  @property({ attribute: false })
  placedProvider?: () => ReadonlySet<string>;

  /**
   * An element's own picture for the presentation chosen, else for every one
   * (core 0.5.0: `arch:altVisNotation`, `arch:prefVisNotation`): its row's icon,
   * in place of the type's mark. The host sets it again — or asks for an update
   * — when the presentation changes.
   */
  @property({ attribute: false })
  pictureProvider?: (iri: string) => string | undefined;

  /**
   * How a type's rows are marked, as its notation draws it (Req 10.24): the host's, which keeps what it read. The host
   * asks for an update when the notation changes — another presentation, a metamodel loaded.
   */
  @property({ attribute: false })
  typeIconProvider?: (typeIri: string) => TreeTypeIcon | undefined;

  /** The view on the canvas. */
  @property({ attribute: false })
  activeViewIri?: string;

  @property({ attribute: false })
  eventBus?: EventBus;

  @property({ type: String })
  selectedIri = '';

  /**
   * What the filter's conditions read of the model beyond its rows, the host's (Req 10.19–10.20): the types a type is
   * a kind of, the concepts some view holds, the concepts' properties, the palette's groups.
   */
  @property({ attribute: false })
  filterFacts?: TreeFilterFactsProvider;

  /** The concepts the Validation tab has findings for: what *With findings* keeps (Req 10.19). */
  get findings(): ReadonlySet<string> {
    return this._findings;
  }

  set findings(iris: ReadonlySet<string>) {
    this._findings = iris;
    // Validation follows every edit: the tree is drawn again only when the findings show in it.
    if (this._conditions.withFindings) this.requestUpdate();
  }

  @state() private _tree: TreeNode[] = [];
  /** The words the tree is filtered by: what the box holds once typing pauses (Req 10.26). */
  @state() private _filterQuery = '';
  /** The box's words waiting for typing to pause (Req 10.26). */
  private _filterTimer?: ReturnType<typeof setTimeout>;
  /** Where the filter's words are looked for, remembered in this browser (Req 10.18). */
  @state() private _lookIn: ReadonlySet<LookIn> = storedLookIn();
  /** The conditions every concept shown meets — the model's: another model starts without them (Req 10.21). */
  @state() private _conditions: TreeConditions = {};
  /** *Filter options*, while open: where. */
  @state() private _options: { left: number; top: number; width: number; maxHeight: number } | null = null;
  /** What *Filter types…* holds. */
  @state() private _typeQuery = '';
  /** What the conditions read of the model as last read: each read when one first needs it (Req 10.19–10.20). */
  private _facts: { inViews?: ReadonlySet<string>; properties?: ConceptPropertyIndex } = {};
  /** The model the conditions are for, by its IRI. */
  private _conditionsModel?: string;
  private _findings: ReadonlySet<string> = new Set();
  /** Rows folded by hand; the Relationships group and the model's folders start folded ({@link TreeNode.folded}). */
  @state() private _collapsed: Set<string> = new Set();
  /** Rows that start folded ({@link TreeNode.folded}) and were unfolded. */
  @state() private _expanded: Set<string> = new Set();
  @state() private _grouping: TreeGrouping = storedGrouping();
  @state() private _menu: { x: number; y: number; node: TreeNode; iris?: string[] } | null = null;
  /** Concepts selected together — Ctrl/Cmd-click adds or takes one, Shift-click a range. */
  @state() private _selection: Set<string> = new Set();
  /** Rows being dragged: to a folder of their group, to the diagram, or both. */
  @state() private _drag: TreeDrag | null = null;
  /** The row a drag would drop on: a folder of the group, or the group. */
  @state() private _dropTarget: string | null = null;
  /** Whether the tree follows the selection made elsewhere, remembered in this browser (Req 10.22). */
  @state() private _follow = storedFollow();
  /** The row the last move went into — or the nearest row shown around it — flashing a moment (Req 10.23). */
  @state() private _flash: string | null = null;
  private _flashTimer?: ReturnType<typeof setTimeout>;
  /** The folds before a drag, put back when it ends (Req 10.23). */
  private _foldsBefore?: { collapsed: Set<string>; expanded: Set<string> };
  /** Where the pointer is in a drag, and whether over the tree: what the ghost follows and the tree scrolls by. */
  private _pointer = { x: 0, y: 0, inside: false };
  /** The tree scrolling at an edge in a drag: its frame, and by how many pixels a frame. */
  private _scrollFrame?: number;
  private _scrollStep = 0;
  /** What a row can be dragged onto, the same for every row of one rendering. */
  private _dragPlaces?: { folders: boolean; diagram?: string };
  /** Where a Shift-click's range starts. */
  private _anchor?: string;
  private _hoverTimer?: ReturnType<typeof setTimeout>;
  /** Rows by id, as last rendered: what the pointer is over in a drag. */
  private _rowNodes = new Map<string, TreeNode>();
  /** The model's folders as last laid out. */
  private _layout?: ReturnType<typeof folderLayout>;

  /**
   * A model event re-reads the model once, at the end of the task that changed
   * it: opening a model fires several, and reading a large one takes a while
   * (Task 22). A {@link refresh} meanwhile makes it unneeded.
   */
  private _refresh: ModelEventHandler = () => {
    if (this._stale) return;
    this._stale = true;
    setTimeout(() => {
      if (this._stale) this.refresh();
    }, 0);
  };
  /** Whether the model changed since it was read. */
  private _stale = false;
  /** The model as last read. */
  private _contents?: ModelContents;
  private _press: { node: TreeNode; x: number; y: number } | null = null;
  private _subscribed?: EventBus;

  override connectedCallback(): void {
    super.connectedCallback();
    this._subscribe();
    this.refresh();
    document.addEventListener('mousemove', this._onDocumentMove);
    // In the capture phase: an element dragged also starts the canvas's drag, whose end stops the release going further
    // (diagram-js's `Dragging`, itself on the document's capture phase) — a drop in the tree went unseen until the next
    // click anywhere (Req 10.23).
    document.addEventListener('mouseup', this._onDocumentUp, true);
    document.addEventListener('mousedown', this._onDocumentDown, true);
    document.addEventListener('keydown', this._onDocumentKey);
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    this._unsubscribe();
    document.removeEventListener('mousemove', this._onDocumentMove);
    document.removeEventListener('mouseup', this._onDocumentUp, true);
    document.removeEventListener('mousedown', this._onDocumentDown, true);
    document.removeEventListener('keydown', this._onDocumentKey);
    clearTimeout(this._hoverTimer);
    clearTimeout(this._flashTimer);
    clearTimeout(this._filterTimer);
    this._filterTimer = undefined;
    this._stopScrolling();
  }

  override willUpdate(changed: Map<string, unknown>): void {
    if (changed.has('eventBus')) {
      this._unsubscribe();
      this._subscribe();
    }
    if (changed.has('contentsProvider') || !this._contents || this._stale) {
      if (changed.has('contentsProvider') || changed.has('activeViewIri') || changed.has('placedProvider')) this.refresh();
    } else if (changed.has('activeViewIri') || changed.has('placedProvider')) {
      // Another view: the same model, marked for it.
      this._build();
    }
    // Selected from outside — the canvas, a reveal: that one alone.
    if (changed.has('selectedIri') && !this._selection.has(this.selectedIri)) {
      this._selection = new Set(this.selectedIri ? [this.selectedIri] : []);
    }
  }

  override updated(changed: Map<string, unknown>): void {
    // While a drag goes, the cursor grabs over the whole tree, and the ghost is where the pointer is.
    if (changed.has('_drag')) this.toggleAttribute('dragging', this._drag !== null);
    if (this._drag) this._placeGhost();
  }

  /** Re-read the model and rebuild the tree. */
  refresh(): void {
    this._stale = false;
    this._contents = this.contentsProvider?.();
    this._facts = {};
    // The conditions name the model's types and properties: another model starts without them (Req 10.21).
    const model = this._contents?.model?.iri ?? '';
    if (this._conditionsModel !== undefined && model !== this._conditionsModel) this._conditions = {};
    this._conditionsModel = model;
    this._build();
  }

  /** Build the tree from the model as last read. */
  private _build(): void {
    if (!this._contents) {
      this._tree = [];
      this._layout = undefined;
      return;
    }
    const placed = this.placedProvider?.() ?? new Set<string>();
    this._layout = folderLayout(this._contents);
    this._tree = buildModelTree(this._contents, this.activeViewIri, placed, this._grouping);
  }

  /** Show the model in its own folders or by type, and remember it. */
  private _setGrouping(grouping: TreeGrouping): void {
    if (grouping === this._grouping) return;
    this._grouping = grouping;
    rememberGrouping(grouping);
    this._build();
  }

  /**
   * Expand the ancestors of a concept — or of one of the model's folders — and
   * scroll it into view. A folder is shown only in the folders: the tree
   * switches to them for one.
   */
  revealIri(iri: string): void {
    if (!this._unfoldTo([iri])) return;
    this.selectedIri = iri;
    this._scrollTo(iri);
  }

  /**
   * Unfold the rows around each of `iris` — a concept or one of the model's folders, the first row it has, as a
   * concept may be in two folders — in one pass over the tree, and say whether the first is in it. A folder is shown
   * only in the folders: the tree switches to them for one.
   */
  private _unfoldTo(iris: readonly string[]): boolean {
    const find = (): { around: Set<string>; first: boolean } => {
      const wanted = new Set(iris);
      const around = new Set<string>();
      let first = false;
      const walk = (nodes: readonly TreeNode[], trail: readonly string[]): void => {
        for (const n of nodes) {
          if (wanted.size === 0) return;
          const key = n.iri ?? (n.kind === 'folder' ? n.folderIri : undefined);
          if (key !== undefined && wanted.delete(key)) {
            for (const id of trail) around.add(id);
            if (key === iris[0]) first = true;
          }
          if (n.children.length > 0) walk(n.children, [...trail, n.id]);
        }
      };
      walk(this._tree, []);
      return { around, first };
    };
    let found = find();
    if (!found.first && this._grouping === 'types' && this._contents?.folders?.some((f) => f.iri === iris[0])) {
      this._setGrouping('folders');
      found = find();
    }
    if (found.around.size > 0) {
      const collapsed = new Set(this._collapsed);
      const expanded = new Set(this._expanded);
      for (const id of found.around) {
        collapsed.delete(id);
        expanded.add(id);
      }
      this._collapsed = collapsed;
      this._expanded = expanded;
    }
    return found.first;
  }

  /** Scroll a row into sight, once the tree is drawn. */
  private _scrollTo(iri: string): void {
    void this.updateComplete.then(() => {
      this.renderRoot.querySelector<HTMLElement>(`[data-iri="${CSS.escape(iri)}"]`)?.scrollIntoView({ block: 'nearest' });
    });
  }

  /** Whether the tree follows the selection made elsewhere (Req 10.22). */
  get followsSelection(): boolean {
    return this._follow;
  }

  /** Follow the selection, or keep the tree as it is — remembered in this browser; switched on, it shows what is selected. */
  set followsSelection(on: boolean) {
    if (on === this._follow) return;
    this._follow = on;
    rememberFollow(on);
    if (!on || !this.selectedIri) return;
    // All that is selected, the first scrolled to.
    const iris = [this.selectedIri, ...[...this._selection].filter((iri) => iri !== this.selectedIri)];
    if (this._unfoldTo(iris)) this._scrollTo(this.selectedIri);
  }

  /**
   * What is selected elsewhere — one concept or several on the canvas, one in a catalog or the graph (Req 10.6,
   * 10.22): each marked, `iri` first, as several selected in the tree are. While the tree follows the selection, the
   * folders around each are unfolded and the first scrolled to; otherwise each is marked where its row shows, the
   * folds and the scroll left as they are.
   */
  showSelected(iri: string, together: readonly string[] = []): void {
    const iris = [iri, ...together.filter((other) => other !== iri)];
    this._selection = new Set(iris);
    this._anchor = iri;
    this.selectedIri = iri;
    if (this._follow && this._unfoldTo(iris)) this._scrollTo(iri);
  }

  /**
   * Rows moved into a folder — or to the top of their group — shown without unfolding the tree (Req 10.23): the
   * folder flashes, or the nearest row shown around it when it is inside a folded one.
   */
  showMoved(kind: FolderKind, folderIri?: string): void {
    this._flashRow(folderIri ? `folder-iri:${kind}:${folderIri}` : GROUP_IDS[kind]);
  }

  private _flashRow(id: string): void {
    const path = rowPath(this._tree, id);
    if (!path) return;
    // The first folded row on the way down is the one in sight.
    const shown = path.find((node, i) => i < path.length - 1 && this._isFolded(node)) ?? path[path.length - 1];
    clearTimeout(this._flashTimer);
    this._flash = shown.id;
    this._flashTimer = setTimeout(() => (this._flash = null), FLASH_MS);
  }

  private _subscribe(): void {
    if (!this.eventBus) return;
    for (const type of REFRESH_EVENTS) this.eventBus.on(type, this._refresh);
    this._subscribed = this.eventBus;
  }

  private _unsubscribe(): void {
    if (!this._subscribed) return;
    for (const type of REFRESH_EVENTS) this._subscribed.off(type, this._refresh);
    this._subscribed = undefined;
  }

  /**
   * Focus the filter, its text selected — set to `query` first when one is given: Ctrl/⌘+F in the tree (Req 23.7),
   * and what a search finds in other views (Req 23.4), which clears the conditions so that the tree shows what the
   * search counted (Req 10.21).
   */
  async focusFilter(query?: string): Promise<void> {
    if (query !== undefined) {
      // At once, over what the box was waiting to filter by.
      this._applyFilter(query);
      this._conditions = {};
    }
    await this.updateComplete;
    const input = this.renderRoot.querySelector<HTMLInputElement>('.filter-input');
    // The box may hold words typed since the filter last took them: those are dropped for the query.
    if (input && query !== undefined) input.value = query;
    input?.focus();
    input?.select();
  }

  /** What the tree is filtered by. */
  get filterQuery(): string {
    return this._filterQuery;
  }

  /** Filter by these words now, over any the box was waiting with. */
  private _applyFilter(query: string): void {
    clearTimeout(this._filterTimer);
    this._filterTimer = undefined;
    this._filterQuery = query;
  }

  /**
   * A key in the box (Req 10.26): the tree is filtered once typing pauses for {@link FILTER_DELAY_MS}; a box emptied —
   * by hand, or by its × — shows the whole tree at once.
   */
  private _onFilterInput(e: Event): void {
    const query = (e.target as HTMLInputElement).value;
    if (query === '') {
      this._applyFilter(query);
      return;
    }
    clearTimeout(this._filterTimer);
    this._filterTimer = setTimeout(() => this._applyFilter(query), FILTER_DELAY_MS);
  }

  /** Enter filters by the box's words at once (Req 10.26). */
  private _onFilterKey(e: KeyboardEvent): void {
    if (e.key === 'Enter') this._applyFilter((e.target as HTMLInputElement).value);
  }

  /** The conditions every concept shown meets (Req 10.19–10.20). */
  get filterConditions(): TreeConditions {
    return this._conditions;
  }

  /** Narrow the tree to these conditions — what *Filter options* sets. */
  set filterConditions(conditions: TreeConditions) {
    this._conditions = conditions;
  }

  /** Where the filter's words are looked for (Req 10.18). */
  get lookIn(): ReadonlySet<LookIn> {
    return this._lookIn;
  }

  /** Look for the words there, and remember it in this browser; never nowhere. */
  set lookIn(places: ReadonlySet<LookIn>) {
    if (places.size === 0) return;
    this._lookIn = new Set(places);
    rememberLookIn(this._lookIn);
  }

  /** Whether the filter narrows the tree: words typed, or a condition in force. */
  private _filtering(): boolean {
    return this._filterQuery.trim() !== '' || activeConditions(this._conditions) !== undefined;
  }

  /** The filter as it stands, with what it reads of the model, each read once for each time the model is read. */
  private _treeFilter(): TreeFilter {
    const conditions = activeConditions(this._conditions);
    const provider = this.filterFacts;
    const words = this._filterQuery.trim() !== '';
    const readsProperties =
      (conditions?.properties.length ?? 0) > 0 || (words && (this._lookIn.has('definitions') || this._lookIn.has('values')));
    const properties = readsProperties ? this._propertyIndex() : undefined;
    return {
      lookIn: this._lookIn,
      conditions: this._conditions,
      facts: {
        ...(provider?.kindsOf ? { kindsOf: (type: string) => provider.kindsOf!(type) } : {}),
        ...(conditions?.inNoView ? { inViews: this._inViews() } : {}),
        findings: this._findings,
        ...(properties ? { properties } : {}),
      },
    };
  }

  /** The elements and relationships some view holds, as last read. */
  private _inViews(): ReadonlySet<string> {
    this._facts.inViews ??= this.filterFacts?.inViews?.() ?? new Set<string>();
    return this._facts.inViews;
  }

  /** The concepts' properties, as last read; none without a host to read them. */
  private _propertyIndex(): ConceptPropertyIndex | undefined {
    if (!this._facts.properties && this.filterFacts?.properties && this._contents) {
      this._facts.properties = this.filterFacts.properties(conceptIris(this._contents));
    }
    return this._facts.properties;
  }

  /** The tree as the filter leaves it. */
  private _filtered(): TreeNode[] {
    return filterTree(this._tree, this._filterQuery, this._treeFilter());
  }

  private _emit<T>(name: string, detail: T): void {
    this.dispatchEvent(new CustomEvent<T>(name, { detail, bubbles: true, composed: true }));
  }

  /** Whether a row's children are hidden: folded by hand, or folded from the start and not unfolded — unless filtering. */
  private _isFolded(node: TreeNode): boolean {
    if (this._collapsed.has(node.id)) return true;
    if (this._expanded.has(node.id)) return false;
    return node.folded === true && !this._filtering();
  }

  private _toggle(node: TreeNode): void {
    const collapsed = new Set(this._collapsed);
    const expanded = new Set(this._expanded);
    if (this._isFolded(node)) {
      collapsed.delete(node.id);
      expanded.add(node.id);
    } else {
      collapsed.add(node.id);
      expanded.delete(node.id);
    }
    this._collapsed = collapsed;
    this._expanded = expanded;
  }

  private _select(node: TreeNode): void {
    if (!node.iri) return;
    this._selection = new Set([node.iri]);
    this._anchor = node.iri;
    this.selectedIri = node.iri;
    this._emit<ExplorerSelectDetail>('explorer-select', { iri: node.iri, kind: node.kind });
  }

  /** A click on a concept: selects it — or, with Ctrl/Cmd, adds or takes it; with Shift, the rows from the last one clicked. */
  private _click(e: MouseEvent, node: TreeNode): void {
    if (!node.iri) return;
    const together = folderKindOf(node) !== undefined;
    if (together && (e.metaKey || e.ctrlKey)) {
      const next = new Set(this._selection);
      if (next.has(node.iri)) next.delete(node.iri);
      else next.add(node.iri);
      this._selection = next;
      this._anchor = node.iri;
      return;
    }
    if (together && e.shiftKey && this._anchor) {
      const order = this._shownConcepts();
      const from = order.indexOf(this._anchor);
      const to = order.indexOf(node.iri);
      if (from >= 0 && to >= 0) {
        this._selection = new Set(order.slice(Math.min(from, to), Math.max(from, to) + 1));
        return;
      }
    }
    this._select(node);
  }

  /** The concepts shown — in unfolded rows, through the filter — in order: what a Shift-click's range runs over. */
  private _shownConcepts(): string[] {
    const out: string[] = [];
    const walk = (nodes: TreeNode[]): void => {
      for (const n of nodes) {
        if (n.iri && folderKindOf(n)) out.push(n.iri);
        if (!this._isFolded(n)) walk(n.children);
      }
    };
    walk(this._filtered());
    return out;
  }

  /** The elements and relationships selected in the tree — what Ctrl/⌘+C there copies. */
  selectedConcepts(): string[] {
    const kindOf = this._layout?.kindOf;
    return [...this._selection].filter((iri) => {
      const kind = kindOf?.get(iri);
      return kind === 'element' || kind === 'relationship';
    });
  }

  /** A row's concept with the others selected of its group — the row's first — or the row's alone. */
  private _selectedWith(node: TreeNode): string[] {
    const kind = folderKindOf(node);
    if (!node.iri || !kind || !this._selection.has(node.iri) || this._selection.size < 2) return node.iri ? [node.iri] : [];
    const kindOf = this._layout?.kindOf;
    return [node.iri, ...[...this._selection].filter((iri) => iri !== node.iri && kindOf?.get(iri) === kind)];
  }

  private _activate(node: TreeNode): void {
    if (node.kind === 'folder') {
      this._toggle(node);
      return;
    }
    if (!node.iri) return;
    this._emit<ExplorerActivateDetail>('explorer-activate', { iri: node.iri, kind: node.kind });
  }

  /** The view on the canvas when it is a diagram: what a view's row can be referenced in. */
  private _openDiagram(): string | undefined {
    const open = this.activeViewIri;
    return open && this._contents?.views.some((view) => view.iri === open && view.type === 'Diagram') ? open : undefined;
  }

  private _openMenu(e: MouseEvent, node: TreeNode): void {
    e.preventDefault();
    // Right-clicked among several selected: the menu is for all of them, and they stay selected.
    const iris = this._selectedWith(node);
    const options = { folders: hasFolders(this._contents), many: iris.length, openDiagram: this._openDiagram() };
    if (actionsFor(node, options).length === 0) return;
    if (iris.length < 2) this._select(node);
    this._menu = { x: e.clientX, y: e.clientY, node, ...(iris.length > 1 ? { iris } : {}) };
  }

  private _pick(action: ExplorerAction): void {
    const menu = this._menu;
    this._menu = null;
    if (!menu) return;
    const { node, iris } = menu;
    const iri = node.iri ?? node.folderIri;
    const folderKind = FOLDER_ACTIONS.has(action) || NEW_ACTIONS.has(action) ? (node.folderKind ?? folderKindOf(node)) : undefined;
    // A type's row makes one of its type, in no folder.
    const typeIri = action === 'new-element' && node.kind === 'folder' && !node.folderKind ? node.typeIri : undefined;
    if (!iri && node.kind !== 'model' && !folderKind && !typeIri) return;
    this._emit<ExplorerActionDetail>('explorer-action', {
      action,
      iri: iri ?? '',
      kind: node.kind,
      ...(folderKind ? { folderKind } : {}),
      ...(iris && (action === 'move-to-folder' || action === 'copy') ? { iris } : {}),
      ...(typeIri ? { typeIri } : {}),
    });
  }

  /** Whether the tree shows the model's folders: rows can then be dropped on them. */
  private _showsFolders(): boolean {
    return this._grouping === 'folders' && hasFolders(this._contents);
  }

  /** What rows can be dragged onto now: the folders, while the tree shows them; the diagram open, when one is. */
  private _places(): { folders: boolean; diagram?: string } {
    const diagram = this._openDiagram();
    return { folders: this._showsFolders(), ...(diagram ? { diagram } : {}) };
  }

  /**
   * Where a row can be dragged (Req 10.14, 10.23): onto a folder of its group, or the group, while the tree shows the
   * model's folders; onto the open diagram, an element to place it and a view to reference it there — the open view's
   * own row too, which the canvas refuses and says why.
   */
  private _dragTargets(node: TreeNode, places = this._places()): { folders: boolean; canvas: boolean } {
    const folders = places.folders && folderKindOf(node) !== undefined;
    const canvas = !!node.iri && !!places.diagram && (node.kind === 'element' || node.kind === 'unclassified' || node.kind === 'view');
    return { folders, canvas };
  }

  private _onRowDown(e: MouseEvent, node: TreeNode): void {
    // A view's row takes the middle button (`_onRowAuxClick`): its press starts no autoscroll, where there is one.
    if (e.button === 1 && node.kind === 'view' && node.iri) e.preventDefault();
    if (e.button !== 0) return;
    const targets = this._dragTargets(node);
    if (targets.folders || targets.canvas) this._press = { node, x: e.clientX, y: e.clientY };
  }

  /** A view's row middle-clicked (Req 24.15, VT-DD-20): the view opened in a new tab behind the tab in use. */
  private _onRowAuxClick(e: MouseEvent, node: TreeNode): void {
    if (e.button !== 1 || node.kind !== 'view' || !node.iri) return;
    e.preventDefault();
    this._emit<ExplorerActionDetail>('explorer-action', { action: 'open-view-behind', iri: node.iri, kind: node.kind });
  }

  private _onDocumentMove = (e: MouseEvent): void => {
    if (this._drag) {
      this._pointerAt(e);
      this._dragOver(e);
      return;
    }
    const press = this._press;
    if (!press) return;
    if (Math.hypot(e.clientX - press.x, e.clientY - press.y) < DRAG_THRESHOLD) return;
    this._press = null;
    const { node } = press;
    const kind = folderKindOf(node);
    const { folders, canvas } = this._dragTargets(node);
    if (!kind || !(folders || canvas)) return;
    // Into a folder of the tree: what is selected with it, of its group; onto the diagram, the row's alone.
    this._foldsBefore = { collapsed: this._collapsed, expanded: this._expanded };
    this._drag = {
      iris: node.folderIri ? [node.folderIri] : folders ? this._selectedWith(node) : [node.iri!],
      kind,
      ...(node.folderIri ? { folderIri: node.folderIri } : {}),
      node,
      folders,
      canvas,
    };
    this._pointerAt(e);
    // An element onto the canvas, and a view — a reference to it: the canvas takes it if it is let go there.
    if (canvas) this._emit<ExplorerDragDetail>('explorer-drag-start', { iri: node.iri!, kind: node.kind, sourceEvent: e });
  };

  /** Whether the dragged rows go in a row: a folder of their group — not one inside a folder dragged — or the group, out of their folders. */
  private _accepts(target: TreeNode): boolean {
    const drag = this._drag;
    if (!drag?.folders || target.kind !== 'folder' || target.folderKind !== drag.kind) return false;
    if (!target.folderIri) return true;
    return !(drag.folderIri && this._layout && folderWithin(this._layout, target.folderIri, drag.folderIri));
  }

  private _dragOver(e: MouseEvent): void {
    this._overRow(
      e.composedPath().find((t): t is HTMLElement => t instanceof HTMLElement && t.classList.contains('row')),
    );
  }

  /** The row under the pointer in a drag: the drop target when it takes the rows dragged. */
  private _overRow(row: HTMLElement | undefined): void {
    const target = row?.dataset.id ? this._rowNodes.get(row.dataset.id) : undefined;
    const id = target && this._accepts(target) ? target.id : null;
    if (id === this._dropTarget) return;
    this._dropTarget = id;
    clearTimeout(this._hoverTimer);
    // Resting on a folded folder unfolds it, to go further in — folded again when the drag ends.
    if (target && id && target.folderIri && this._isFolded(target)) {
      this._hoverTimer = setTimeout(() => {
        if (this._dropTarget === id && this._isFolded(target)) this._toggle(target);
      }, HOVER_UNFOLD_MS);
    }
  }

  /** Where the pointer is in a drag: the ghost follows it, over the tree, and the tree scrolls at its edges. */
  private _pointerAt(e: MouseEvent): void {
    this._pointer = { x: e.clientX, y: e.clientY, inside: e.composedPath().includes(this) };
    this._placeGhost();
    this._scrollAtEdge();
  }

  /** The ghost beside the pointer — set here, not rendered, so that a move draws no row again; off the tree, hidden. */
  private _placeGhost(): void {
    const ghost = this.renderRoot.querySelector<HTMLElement>('.drag-ghost');
    if (!ghost) return;
    ghost.style.transform = `translate(${this._pointer.x + 14}px, ${this._pointer.y + 12}px)`;
    ghost.style.visibility = this._pointer.inside ? 'visible' : 'hidden';
  }

  /**
   * While a drag rests near the tree's top or bottom edge, scroll it — the nearer, the faster — and take the row then
   * under the still pointer as the one it is over, to reach a folder out of sight.
   */
  private _scrollAtEdge(): void {
    const scroller = this.renderRoot.querySelector<HTMLElement>('.tree-scroll');
    const box = scroller?.getBoundingClientRect();
    const { x, y } = this._pointer;
    let step = 0;
    if (scroller && box && box.height > 0 && x >= box.left && x <= box.right) {
      if (y < box.top + SCROLL_EDGE && y > box.top - SCROLL_EDGE) step = -Math.ceil((box.top + SCROLL_EDGE - y) / 4);
      else if (y > box.bottom - SCROLL_EDGE && y < box.bottom + SCROLL_EDGE) step = Math.ceil((y - box.bottom + SCROLL_EDGE) / 4);
    }
    this._scrollStep = step;
    if (step === 0) {
      this._stopScrolling();
      return;
    }
    if (this._scrollFrame !== undefined || !scroller) return;
    const tick = (): void => {
      if (!this._drag || this._scrollStep === 0) {
        this._scrollFrame = undefined;
        return;
      }
      scroller.scrollTop += this._scrollStep;
      const hit = (this.renderRoot as ShadowRoot).elementFromPoint?.(this._pointer.x, this._pointer.y);
      this._overRow(hit?.closest<HTMLElement>('.row') ?? undefined);
      this._scrollFrame = requestAnimationFrame(tick);
    };
    this._scrollFrame = requestAnimationFrame(tick);
  }

  private _stopScrolling(): void {
    if (this._scrollFrame !== undefined) cancelAnimationFrame(this._scrollFrame);
    this._scrollFrame = undefined;
    this._scrollStep = 0;
  }

  /** The drag over: nothing marked, and the folds as they were before it — a folder rested on folds again. */
  private _endDrag(): void {
    this._drag = null;
    this._dropTarget = null;
    clearTimeout(this._hoverTimer);
    this._stopScrolling();
    if (this._foldsBefore) {
      this._collapsed = this._foldsBefore.collapsed;
      this._expanded = this._foldsBefore.expanded;
      this._foldsBefore = undefined;
    }
  }

  private _onDocumentUp = (): void => {
    this._press = null;
    const drag = this._drag;
    if (!drag) return;
    const target = this._dropTarget ? this._rowNodes.get(this._dropTarget) : undefined;
    this._endDrag();
    if (!target) return;
    this._emit<ExplorerMoveDetail>('explorer-move', {
      iris: drag.iris,
      kind: drag.kind,
      ...(target.folderIri ? { folderIri: target.folderIri } : {}),
    });
    // The tree stays as it was: the folder dropped on flashes — or the row shown around it — and nothing unfolds.
    this._flashRow(target.id);
  };

  private _onDocumentKey = (e: KeyboardEvent): void => {
    if (e.key === 'Escape' && this._drag) this._endDrag();
  };

  /**
   * Close the menu on any press outside it; *Filter options* on a press outside the tree — it stays open while the
   * tree it narrows is used.
   */
  private _onDocumentDown = (e: MouseEvent): void => {
    const path = e.composedPath();
    if (this._menu) {
      const menu = this.renderRoot.querySelector('.menu');
      if (!(menu && path.includes(menu))) this._menu = null;
    }
    if (this._options && !path.includes(this)) this._closeOptions();
  };

  // ── Filter options (Req 10.18–10.21) ────────────────────────────────

  /**
   * Open *Filter options* beside the tree, level with the filter — under it when there is no room beside — its first
   * choice focused; or close it. Beside, it leaves the tree and the chips in sight, narrowing as choices are made.
   */
  private _toggleOptions(e: Event): void {
    if (this._options) {
      this._closeOptions();
      return;
    }
    const row = (e.currentTarget as HTMLElement).closest('.filter-row')?.getBoundingClientRect();
    const tree = this.getBoundingClientRect();
    const width = 320;
    let left = tree.right + 6;
    let top = row?.top ?? 0;
    if (left + width > globalThis.innerWidth - 8) {
      left = Math.max(8, Math.min(row?.left ?? 0, globalThis.innerWidth - width - 8));
      top = (row?.bottom ?? 0) + 4;
    }
    this._options = { left, top, width, maxHeight: Math.max(160, globalThis.innerHeight - top - 12) };
    void this.updateComplete.then(() => this.renderRoot.querySelector<HTMLElement>('.filter-options input')?.focus());
  }

  /** Close *Filter options* — with *Done* or Esc, the focus back on the funnel. */
  private _closeOptions(refocus = false): void {
    this._options = null;
    this._typeQuery = '';
    if (refocus) void this.updateComplete.then(() => this.renderRoot.querySelector<HTMLElement>('.filter-options-btn')?.focus());
  }

  /** Look for the words in a place too, or not; one place stays. */
  private _setLookIn(place: LookIn, on: boolean): void {
    const next = new Set(this._lookIn);
    if (on) next.add(place);
    else next.delete(place);
    this.lookIn = next;
  }

  /** Tick types, or untick them. */
  private _setTypes(keys: readonly string[], on: boolean): void {
    const types = new Set(this._conditions.types ?? []);
    for (const key of keys) {
      if (on) types.add(key);
      else types.delete(key);
    }
    this._conditions = { ...this._conditions, types: [...types] };
  }

  /** Change a property condition: another property, or another test, asks for its value again. */
  private _setCondition(index: number, change: Partial<PropertyCondition>): void {
    const properties = [...(this._conditions.properties ?? [])];
    const before = properties[index];
    if (!before) return;
    const next = { ...before, ...change };
    if ((change.property !== undefined && change.property !== before.property) || (change.test !== undefined && change.test !== before.test)) {
      delete next.value;
    }
    properties[index] = next;
    this._conditions = { ...this._conditions, properties };
  }

  /** A new property condition, its property to choose — focused. */
  private _addCondition(): void {
    const properties = [...(this._conditions.properties ?? []), { property: '', test: 'any' as PropertyTest }];
    this._conditions = { ...this._conditions, properties };
    void this.updateComplete.then(() => {
      const selects = this.renderRoot.querySelectorAll<HTMLSelectElement>('.filter-options .condition-property');
      selects[selects.length - 1]?.focus();
    });
  }

  private _removeCondition(index: number): void {
    this._conditions = { ...this._conditions, properties: (this._conditions.properties ?? []).filter((_, i) => i !== index) };
  }

  /** *Reset*: no condition, and the words looked for where they are by default. */
  private _resetFilter(): void {
    this._conditions = {};
    this._typeQuery = '';
    this.lookIn = DEFAULT_LOOK_IN;
  }

  /** What the chips name: the model's types, the properties and their values, as the options list them. */
  private _chipNames(): ChipNames {
    const types = new Map<string, string>(VIEW_KINDS.map((kind) => [kind.key, kind.label]));
    if ((this._conditions.types ?? []).length > 0) {
      const contents = this._contents;
      for (const concept of [...(contents?.elements ?? []), ...(contents?.relationships ?? []), ...(contents?.unclassified ?? [])]) {
        types.set(concept.typeIri, concept.typeLabel);
      }
    }
    const index = (this._conditions.properties ?? []).length > 0 ? this._propertyIndex() : undefined;
    const property = (key: string) => index?.properties.find((p) => p.key === key);
    return {
      typeLabel: (key) => types.get(key) ?? iriFragment(key),
      propertyLabel: (key) => property(key)?.label ?? iriFragment(key),
      valueLabel: (key, value) => property(key)?.values.find((v) => v.value === value)?.label ?? value,
    };
  }

  /** A checkbox standing for several: ticked when all are, half when some are; a click ticks all, or none. */
  private _renderGroupBox(keys: readonly string[], label: string, count: number, kind: string) {
    const ticked = new Set(this._conditions.types ?? []);
    const on = keys.filter((key) => ticked.has(key)).length;
    return html`<label data-group=${kind}>
      <input
        type="checkbox"
        .checked=${on > 0 && on === keys.length}
        .indeterminate=${on > 0 && on < keys.length}
        @change=${() => this._setTypes(keys, on < keys.length)}
      />${label}<span class="count">${count}</span>
    </label>`;
  }

  private _renderTypeBox(choice: { key: string; label: string; count: number }) {
    const ticked = (this._conditions.types ?? []).includes(choice.key);
    return html`<label class="type-choice" data-type=${choice.key} title=${choice.key.startsWith('view:') ? choice.label : choice.key}>
      <input type="checkbox" .checked=${ticked} @change=${(e: Event) => this._setTypes([choice.key], (e.target as HTMLInputElement).checked)} />${choice.label}<span
        class="count"
        >${choice.count}</span
      >
    </label>`;
  }

  /** *Show only*'s types: the model's, by part and the palette's groups — narrowed by *Filter types…* when it is there. */
  private _renderTypes() {
    if (!this._contents) return nothing;
    const sections = typeSections(this._contents, this.filterFacts?.typeGroups?.() ?? []);
    const all = sections.flatMap((s) => [...s.categories.flatMap((c) => c.types), ...s.types]);
    const words = this._typeQuery.trim().toLowerCase().split(/\s+/).filter(Boolean);
    const keeps = (choice: TypeChoice, ...within: string[]) => {
      const text = [choice.label, ...within].join('\n').toLowerCase();
      return words.every((word) => text.includes(word));
    };
    const shown = sections
      .map((section) => ({
        ...section,
        categories: section.categories
          .map((category) => ({ ...category, types: category.types.filter((t) => keeps(t, category.label, section.label)) }))
          .filter((category) => category.types.length > 0),
        types: section.types.filter((t) => keeps(t, section.label)),
      }))
      .filter((section) => section.categories.length > 0 || section.types.length > 0);
    const total = (types: readonly TypeChoice[]) => types.reduce((n, t) => n + t.count, 0);
    return html`
      ${all.length > TYPE_FILTER_FROM
        ? html`<input
            class="type-filter"
            type="search"
            placeholder="Filter types…"
            aria-label="Filter types"
            .value=${this._typeQuery}
            @input=${(e: Event) => (this._typeQuery = (e.target as HTMLInputElement).value)}
          />`
        : nothing}
      ${shown.length === 0 ? html`<div class="none">${all.length === 0 ? 'The model has nothing yet.' : 'No type matches.'}</div>` : nothing}
      ${shown.map((section) => {
        const types = [...section.categories.flatMap((c) => c.types), ...section.types];
        return html`<div class="type-section" data-section=${section.id}>
          ${this._renderGroupBox(types.map((t) => t.key), section.label, total(types), section.id)}
          ${section.categories.map(
            (category) => html`<div class="type-category">
              ${this._renderGroupBox(category.types.map((t) => t.key), category.label, total(category.types), `category:${category.label}`)}
              ${category.types.map((t) => this._renderTypeBox(t))}
            </div>`,
          )}
          ${section.types.map((t) => this._renderTypeBox(t))}
        </div>`;
      })}
    `;
  }

  /** A property condition's row: the property, the test, and the value *is* and *contains* ask for. */
  private _renderCondition(condition: PropertyCondition, index: number, propertyIndex: ConceptPropertyIndex | undefined) {
    const properties = propertyIndex?.properties ?? [];
    const chosen = properties.find((p) => p.key === condition.property);
    const values = chosen?.values ?? [];
    return html`<div class="condition" data-index=${index}>
      <select class="condition-property" aria-label="Property" @change=${(e: Event) => this._setCondition(index, { property: (e.target as HTMLSelectElement).value })}>
        <option value="" ?selected=${!condition.property}>Choose a property…</option>
        ${properties.map((p) => {
          const title = p.customName !== undefined ? `Custom property: ${p.customName}` : p.iri;
          return html`<option value=${p.key} ?selected=${p.key === condition.property} title=${title}>${p.label} (${p.count})</option>`;
        })}
      </select>
      <select class="condition-test" aria-label="Test" ?disabled=${!condition.property} @change=${(e: Event) => this._setCondition(index, { test: (e.target as HTMLSelectElement).value as PropertyTest })}>
        ${PROPERTY_TESTS.map((test) => html`<option value=${test.id} ?selected=${test.id === condition.test}>${test.label}</option>`)}
      </select>
      <button type="button" class="condition-remove" title="Remove this condition" aria-label="Remove this condition" @click=${() => this._removeCondition(index)}>×</button>
      ${condition.property && condition.test === 'is'
        ? html`<select class="condition-value" aria-label="Value" @change=${(e: Event) => this._setCondition(index, { value: (e.target as HTMLSelectElement).value })}>
            <option value="" ?selected=${!condition.value}>${values.length > 0 ? 'Choose a value…' : 'No values'}</option>
            ${values.map((v) => html`<option value=${v.value} ?selected=${v.value === condition.value}>${v.label} (${v.count})</option>`)}
          </select>`
        : nothing}
      ${condition.property && condition.test === 'contains'
        ? html`<input
            class="condition-text"
            type="text"
            aria-label="Text"
            placeholder="Words…"
            .value=${condition.value ?? ''}
            @input=${(e: Event) => this._setCondition(index, { value: (e.target as HTMLInputElement).value })}
          />`
        : nothing}
    </div>`;
  }

  /** *Filter options*: where the words are looked for, *Show only*, *Properties*, then *Reset* and *Done*. */
  private _renderOptions() {
    const at = this._options;
    if (!at) return nothing;
    const conditions = this._conditions;
    const index = this._propertyIndex();
    return html`<div
      class="filter-options"
      role="dialog"
      aria-label="Filter options"
      style="left:${at.left}px;top:${at.top}px;width:${at.width}px;max-height:${at.maxHeight}px"
      @keydown=${(e: KeyboardEvent) => {
        if (e.key !== 'Escape') return;
        e.stopPropagation();
        this._closeOptions(true);
      }}
    >
      <h4>Look for the words in</h4>
      <div class="look-in">
        ${LOOK_IN.map((place) => {
          const on = this._lookIn.has(place.id);
          return html`<label data-look-in=${place.id}>
            <input
              type="checkbox"
              .checked=${on}
              ?disabled=${on && this._lookIn.size === 1}
              @change=${(e: Event) => this._setLookIn(place.id, (e.target as HTMLInputElement).checked)}
            />${place.label}
          </label>`;
        })}
      </div>
      <h4>Show only</h4>
      <label data-condition="in-no-view" title="Elements and relationships no view holds">
        <input
          type="checkbox"
          .checked=${conditions.inNoView === true}
          @change=${(e: Event) => (this._conditions = { ...this._conditions, inNoView: (e.target as HTMLInputElement).checked })}
        />In no view <span class="hint">elements and relationships</span>
      </label>
      <label data-condition="with-findings" title="What the Validation tab has a finding for">
        <input
          type="checkbox"
          .checked=${conditions.withFindings === true}
          @change=${(e: Event) => (this._conditions = { ...this._conditions, withFindings: (e.target as HTMLInputElement).checked })}
        />With findings <span class="hint">in the Validation tab</span>
      </label>
      ${this._renderTypes()}
      <h4>Properties</h4>
      ${(conditions.properties ?? []).map((condition, i) => this._renderCondition(condition, i, index))}
      ${this.filterFacts?.properties
        ? html`<button type="button" class="add-condition" @click=${() => this._addCondition()}>+ Add a condition</button>`
        : html`<div class="none">No properties to filter by.</div>`}
      <footer>
        <button type="button" class="reset" @click=${() => this._resetFilter()}>Reset</button>
        <button type="button" class="done" @click=${() => this._closeOptions(true)}>Done</button>
      </footer>
    </div>`;
  }

  /** The filter's box, the funnel with how many conditions are in force, and the chips under them. */
  private _renderFilter() {
    const chips = activeConditions(this._conditions) ? conditionChips(this._conditions, this._chipNames()) : [];
    const placeholder = filterPlaceholder(this._lookIn);
    return html`
      <div class="filter-row">
        <input
          class="filter-input"
          type="search"
          placeholder=${placeholder}
          aria-label=${placeholder.replace(/…$/, '')}
          .value=${this._filterQuery}
          @input=${(e: Event) => this._onFilterInput(e)}
          @keydown=${(e: KeyboardEvent) => this._onFilterKey(e)}
        />
        <button
          type="button"
          class="filter-options-btn ${chips.length > 0 ? 'active' : ''}"
          title="Filter options"
          aria-label=${chips.length > 0 ? `Filter options: ${chips.length} in force` : 'Filter options'}
          aria-haspopup="dialog"
          aria-expanded=${this._options ? 'true' : 'false'}
          @click=${(e: Event) => this._toggleOptions(e)}
        >
          ${menuIcon('filter')}${chips.length > 0 ? html`<span class="badge">${chips.length}</span>` : nothing}
        </button>
      </div>
      ${chips.length > 0
        ? html`<div class="filter-chips">
            ${chips.map(
              (chip) => html`<span class="chip" data-chip=${chip.id} title=${chip.label}>
                <span class="chip-text">${chip.label}</span>
                <button type="button" class="chip-remove" aria-label="Remove: ${chip.label}" @click=${() => (this._conditions = withoutChip(this._conditions, chip.id))}>
                  ×
                </button>
              </span>`,
            )}
            <button type="button" class="chips-clear" @click=${() => (this._conditions = {})}>Clear</button>
          </div>`
        : nothing}
    `;
  }

  /**
   * A row's icon (Req 10.24): an element's own picture when it has one; else its type's, as the notation draws it; a
   * folder of the model's, closed or open; a view's kind; else its kind's mark.
   */
  private _renderIcon(node: TreeNode, folded: boolean) {
    const picture = node.kind === 'element' && node.iri ? this.pictureProvider?.(node.iri) : undefined;
    if (picture) return html`<span class="icon"><img class="icon-picture" src=${picture} alt="" /></span>`;
    return html`<span class="icon">${this._icon(node, folded)}</span>`;
  }

  private _icon(node: TreeNode, folded: boolean): unknown {
    switch (node.kind) {
      case 'model':
        return '◆';
      case 'view':
        return mark(node.detail === 'diagram' ? 'diagram' : node.detail === 'catalog' ? 'catalog' : 'matrix');
      case 'folder':
        // A type's row is marked as its concepts are; a group, Derived relationships and its parts, not at all.
        if (node.folderIri) return mark(folded ? 'folder' : 'folder-open');
        return node.typeIri ? (this._typeIcon(node.typeIri) ?? nothing) : nothing;
      case 'element':
        return this._typeIcon(node.typeIri) ?? '■';
      case 'relationship':
        return this._typeIcon(node.typeIri) ?? (node.derivation ? '⇢' : '→');
      case 'unclassified':
        return this._typeIcon(node.typeIri) ?? '?';
      default:
        return nothing;
    }
  }

  /** A type's icon as the host reads it from the notation: its colour as a tile with its glyph, or its picture. */
  private _typeIcon(typeIri: string | undefined): unknown {
    const icon = typeIri ? this.typeIconProvider?.(typeIri) : undefined;
    if (!icon) return undefined;
    if (icon.glyph || (icon.color && !icon.picture)) {
      // A glyph that does not load leaves the tile its colour.
      const hide = (e: Event) => ((e.target as HTMLElement).style.visibility = 'hidden');
      return html`<span class="type-tile" style=${styleMap(icon.color ? { backgroundColor: icon.color } : {})}
        >${icon.glyph ? html`<img src=${icon.glyph} alt="" @error=${hide} />` : nothing}</span
      >`;
    }
    return icon.picture ? html`<img class="icon-picture" src=${icon.picture} alt="" />` : undefined;
  }

  /** The ghost by the pointer while rows are dragged (Req 10.23): what is dragged, and where letting go puts it. */
  private _renderGhost() {
    const drag = this._drag;
    if (!drag) return nothing;
    const target = this._dropTarget ? this._rowNodes.get(this._dropTarget) : undefined;
    const more = drag.iris.length - 1;
    return html`<div class="drag-ghost ${target ? 'over' : ''}" aria-hidden="true">
      <div class="ghost-what">
        ${this._renderIcon(drag.node, true)}<span class="ghost-label">${drag.node.label}</span>${more > 0
          ? html`<span class="ghost-more">+${more}</span>`
          : nothing}
      </div>
      <div class="ghost-hint">${dragHint(drag, target)}</div>
    </div>`;
  }

  private _renderNode(node: TreeNode): unknown {
    const collapsed = this._isFolded(node);
    const hasChildren = node.children.length > 0;
    const shown = node.iri ?? (node.kind === 'folder' ? node.folderIri : undefined);
    const selected = shown !== undefined && (this._selection.size > 0 ? this._selection.has(shown) : shown === this.selectedIri);
    this._rowNodes.set(node.id, node);
    const drag = this._drag;
    const targets = drag ? undefined : this._dragTargets(node, this._dragPlaces);
    const dragClasses = drag
      ? `${shown !== undefined && drag.iris.includes(shown) ? 'dragged' : ''} ${this._accepts(node) ? (this._dropTarget === node.id ? 'drop-target' : 'can-drop') : ''}`
      : targets!.folders || targets!.canvas
        ? 'can-drag'
        : '';
    return html`
      <li>
        <div
          class="row ${node.kind} ${selected ? 'selected' : ''} ${node.active ? 'active' : ''} ${node.derivation ? `derived ${node.derivation}` : ''} ${dragClasses} ${this._flash === node.id ? 'flash' : ''}"
          data-id=${node.id}
          data-iri=${node.iri ?? node.folderIri ?? nothing}
          data-kind=${node.kind}
          title=${node.derivation
            ? `${node.derivation === 'valid' ? 'Derived (valid)' : 'Potential derivation, not confirmed'}${node.detail ? ` by ${node.detail}` : ''} — ${node.iri ?? node.label}`
            : (node.iri ?? node.label)}
          @click=${(e: MouseEvent) => (node.kind === 'folder' ? this._toggle(node) : this._click(e, node))}
          @dblclick=${() => this._activate(node)}
          @contextmenu=${(e: MouseEvent) => this._openMenu(e, node)}
          @mousedown=${(e: MouseEvent) => this._onRowDown(e, node)}
          @auxclick=${(e: MouseEvent) => this._onRowAuxClick(e, node)}
        >
          <span
            class="toggle"
            @click=${(e: Event) => {
              e.stopPropagation();
              this._toggle(node);
            }}
            >${hasChildren ? (collapsed ? '▶' : '▼') : ''}</span
          >
          ${this._renderIcon(node, collapsed)}
          <span class="label">${node.label}</span>
          ${node.placed ? html`<span class="placed" title="In the open view"></span>` : nothing}
          ${node.detail ? html`<span class="detail">${node.detail}</span>` : nothing}
        </div>
        ${hasChildren && !collapsed ? html`<ul>${node.children.map((c) => this._renderNode(c))}</ul>` : nothing}
      </li>
    `;
  }

  override render() {
    const tree = this._filtered();
    this._rowNodes.clear();
    // Read once for every row: whether rows can go into folders, and onto which diagram.
    this._dragPlaces = this._places();
    // What the tree shows: by type when the model has no folders, whatever was picked.
    const folders = hasFolders(this._contents);
    const shown: TreeGrouping = folders ? this._grouping : 'types';
    const grouping = (value: TreeGrouping, label: string, title: string, disabled = false) => html`<button
      type="button"
      data-grouping=${value}
      aria-pressed=${shown === value ? 'true' : 'false'}
      title=${title}
      ?disabled=${disabled}
      @click=${() => this._setGrouping(value)}
    >
      ${label}
    </button>`;
    return html`
      <div class="explorer-header">
        ${this.docked ? nothing : html`<span>Model</span>`}
        <button
          type="button"
          class="follow"
          aria-label="Follow the selection"
          aria-pressed=${this._follow ? 'true' : 'false'}
          title=${this._follow ? FOLLOW_ON : FOLLOW_OFF}
          @click=${() => (this.followsSelection = !this._follow)}
        >
          ${mark('follow')}
        </button>
        <span class="grouping" role="group" aria-label="Group the model">
          ${folders
            ? grouping('folders', 'Folders', "In the model's own folders")
            : grouping('folders', 'Folders', 'This model has no folders', true)}${grouping('types', 'Types', 'By kind and type')}
        </span>
      </div>
      ${this._renderFilter()}
      <div class="tree-scroll">
        ${tree.length === 0
          ? html`<div class="empty">${this._filtering() ? 'Nothing matches.' : 'No model loaded.'}</div>`
          : html`<ul class="tree">${tree.map((n) => this._renderNode(n))}</ul>`}
      </div>
      ${this._renderGhost()} ${this._renderOptions()}
      ${this._menu
        ? html`<div class="menu" style="left:${this._menu.x}px;top:${this._menu.y}px" role="menu">
            ${actionsFor(this._menu.node, {
              folders: hasFolders(this._contents),
              many: this._menu.iris?.length,
              openDiagram: this._openDiagram(),
            }).map(
              (entry) => html`<button
                role="menuitem"
                class=${entry.danger ? 'danger' : ''}
                data-action=${entry.action}
                @click=${() => this._pick(entry.action)}
              >
                ${entry.label}
              </button>`,
            )}
          </div>`
        : nothing}
    `;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'model-explorer': ModelExplorer;
  }
}
