// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import type { ModelContents } from '@linked.archi/kernel/model-manager/model-queries.js';
import {
  FILTER_DELAY_MS,
  ModelExplorer,
  actionsFor,
  buildModelTree,
  filterTree,
  iriFragment,
  type ExplorerActionDetail,
  type ExplorerDragDetail,
  type ExplorerMoveDetail,
  type ExplorerSelectDetail,
  type TreeNode,
} from '../model-explorer.js';
import { EventBus } from '../../event-bus.js';
import { modelFolderOf } from '@linked.archi/kernel/model-manager/folders.js';
import { customPropertyKey } from '../tree-filter.js';

const M = 'urn:m';
const contents = (): ModelContents => ({
  model: { iri: M, label: 'Shop' },
  views: [
    { iri: `${M}/view/1`, label: 'Main', type: 'Diagram' },
    { iri: `${M}/view/2`, label: 'Inventory', type: 'Catalog' },
  ],
  elements: [
    { iri: `${M}/element/a`, typeIri: 'urn:t#AppComponent', typeLabel: 'Application Component', label: 'Web' },
    { iri: `${M}/element/b`, typeIri: 'urn:t#AppComponent', typeLabel: 'Application Component', label: 'API' },
    { iri: `${M}/element/c`, typeIri: 'urn:t#Actor', typeLabel: 'Business Actor', label: 'Customer' },
  ],
  relationships: [
    { iri: `${M}/rel/1`, typeIri: 'urn:t#Serving', typeLabel: 'Serving', label: 'API → Web', sourceIri: `${M}/element/b`, targetIri: `${M}/element/a` },
  ],
  unclassified: [],
});

/** The same model, kept in folders of its own as a converter brings them over from Archi. */
const withFolders = (): ModelContents => ({
  ...contents(),
  folders: [
    { iri: `${M}/folder/apps`, label: 'Applications', members: [`${M}/element/a`, `${M}/element/b`] },
    { iri: `${M}/folder/business`, label: 'Business', members: [] },
    { iri: `${M}/folder/actors`, label: 'Actors', parentIri: `${M}/folder/business`, members: [`${M}/element/c`] },
    // A member no longer in the model is not listed.
    { iri: `${M}/folder/views`, label: 'Views', members: [`${M}/view/1`, `${M}/element/deleted`] },
  ],
});

/** Labels, nested: a row with children as `[label, children]`. */
const outline = (nodes: TreeNode[]): unknown[] => nodes.map((n) => (n.children.length > 0 ? [n.label, outline(n.children)] : n.label));

function find(nodes: TreeNode[], pred: (n: TreeNode) => boolean): TreeNode | undefined {
  for (const n of nodes) {
    if (pred(n)) return n;
    const inner = find(n.children, pred);
    if (inner) return inner;
  }
  return undefined;
}

describe('buildModelTree', () => {
  it('roots the tree at the model, with Views, Elements and Relationships folders', () => {
    const [root] = buildModelTree(contents(), `${M}/view/1`);
    expect(root).toMatchObject({ kind: 'model', label: 'Shop', iri: M });
    expect(root.children.map((c) => [c.label, c.detail])).toEqual([
      ['Views', '2'],
      ['Elements', '3'],
      ['Relationships', '1'],
    ]);
  });

  it('marks the open view and groups elements by type label', () => {
    const tree = buildModelTree(contents(), `${M}/view/1`, new Set([`${M}/element/a`]));
    expect(find(tree, (n) => n.iri === `${M}/view/1`)?.active).toBe(true);
    const elements = tree[0].children[1];
    expect(elements.children.map((g) => [g.label, g.detail])).toEqual([
      ['Application Component', '2'],
      ['Business Actor', '1'],
    ]);
    expect(find(tree, (n) => n.iri === `${M}/element/a`)?.placed).toBe(true);
    expect(find(tree, (n) => n.iri === `${M}/element/b`)?.placed).toBe(false);
  });

  it('lists derivations the model does not state apart, by certainty, with their rule, and offers to confirm a potential one', () => {
    const c = contents();
    c.relationships.push(
      { iri: `${M}/d/1`, typeIri: 'urn:t#Serving', typeLabel: 'Serving', label: 'Customer → Web', derivation: { certainty: 'valid', rule: 'DR3' } },
      { iri: `${M}/d/2`, typeIri: 'urn:t#Flow', typeLabel: 'Flow', label: 'API → Customer', derivation: { certainty: 'potential', rule: 'PDR8' } },
    );
    const [root] = buildModelTree(c, undefined);
    expect(root.children.map((f) => [f.label, f.detail])).toEqual([
      ['Views', '2'],
      ['Elements', '3'],
      ['Relationships', '1'],
      ['Derived relationships', '2'],
    ]);
    const derived = root.children[3];
    expect(derived.children.map((f) => [f.label, f.detail])).toEqual([
      ['Valid', '1'],
      ['Potential', '1'],
    ]);
    const valid = find(derived.children, (n) => n.iri === `${M}/d/1`)!;
    const potential = find(derived.children, (n) => n.iri === `${M}/d/2`)!;
    expect([valid.derivation, valid.detail]).toEqual(['valid', 'DR3']);
    expect([potential.derivation, potential.detail]).toEqual(['potential', 'PDR8']);
    expect(find(root.children[2].children, (n) => n.iri === `${M}/d/1`)).toBeUndefined();

    const actions = (n: TreeNode) => actionsFor(n).map((a) => a.action);
    expect(actions(potential)).toContain('confirm-derivation');
    expect(actions(valid)).not.toContain('confirm-derivation');
    expect(actions(valid)).not.toContain('rename');
    // A derivation the model does not state is in no version; a relationship it states has a history (Req 18.33).
    expect(actions(valid)).not.toContain('show-history');
    expect(actions(potential)).not.toContain('show-history');
    expect(actions(find(root.children[2].children, (n) => n.iri === `${M}/rel/1`)!)).toContain('show-history');
    expect(actions(find(root.children[2].children, (n) => n.iri === `${M}/rel/1`)!)).not.toContain('confirm-derivation');
  });

  it('adds an Unclassified folder only when there is something in it', () => {
    const c = contents();
    expect(buildModelTree(c, undefined)[0].children).toHaveLength(3);
    c.unclassified.push({ iri: 'urn:x', typeIri: 'urn:u#T', typeLabel: 'T', label: 'x' });
    expect(buildModelTree(c, undefined)[0].children.map((f) => f.label)).toContain('Unclassified');
  });
});

describe('buildModelTree, by folder', () => {
  it("puts each group's folders first — by name, each folded — then what none of them holds, by type", () => {
    const [root] = buildModelTree(withFolders(), `${M}/view/1`, new Set([`${M}/element/a`]), 'folders');
    expect(outline(root.children)).toEqual([
      // A top folder named as a group — "Views" — is the group: what it holds directly is in no folder of it.
      ['Views', ['Main', 'Inventory']],
      ['Elements', [['Applications', ['API', 'Web']], ['Business', [['Actors', ['Customer']]]]]],
      ['Relationships', [['Serving', ['API → Web']]]],
    ]);
    expect(root.children.map((g) => [g.detail, g.folderKind])).toEqual([
      ['2', 'view'],
      ['3', 'element'],
      ['1', 'relationship'],
    ]);
    const elements = root.children[1];
    expect(elements.children.map((f) => [f.label, f.detail, f.folded, f.folderKind])).toEqual([
      ['Applications', '2', true, 'element'],
      ['Business', '1', true, 'element'],
    ]);
    expect(find(elements.children, (n) => n.label === 'Actors')).toMatchObject({ folded: true, folderIri: `${M}/folder/actors` });
    // A concept's row is the same as by type: the open view marked, placement shown.
    expect(find(root.children, (n) => n.iri === `${M}/view/1`)?.active).toBe(true);
    expect(find(root.children, (n) => n.iri === `${M}/element/a`)).toMatchObject({ kind: 'element', placed: true });
  });

  it('files a folder under the groups of what it holds, at any depth — an empty one with the folder around it, or with the elements', () => {
    const c = contents();
    c.folders = [
      // No names it knows: what they hold decides.
      { iri: `${M}/f/layer`, label: 'Layer', members: [`${M}/element/a`] },
      { iri: `${M}/f/links`, label: 'Links', members: [] },
      { iri: `${M}/f/later`, label: 'Later', parentIri: `${M}/f/links`, members: [] },
      { iri: `${M}/f/deeper`, label: 'Deeper', parentIri: `${M}/f/links`, members: [`${M}/rel/1`] },
      { iri: `${M}/f/diagrams`, label: 'Diagrams', members: [`${M}/view/2`] },
      { iri: `${M}/f/mixed`, label: 'Mixed', members: [`${M}/element/b`, `${M}/view/1`] },
      { iri: `${M}/f/empty`, label: 'Empty', members: [] },
    ];
    const [root] = buildModelTree(c, undefined, new Set(), 'folders');
    expect(outline(root.children)).toEqual([
      ['Views', [['Diagrams', ['Inventory']], ['Mixed', ['Main']]]],
      ['Elements', ['Empty', ['Layer', ['Web']], ['Mixed', ['API']], ['Business Actor', ['Customer']]]],
      ['Relationships', [['Links', [['Deeper', ['API → Web']], 'Later']]]],
    ]);
  });

  it('keeps derivations apart, last', () => {
    const c = withFolders();
    c.relationships.push({ iri: `${M}/d/1`, typeIri: 'urn:t#Serving', typeLabel: 'Serving', label: 'Customer → Web', derivation: { certainty: 'valid' } });
    const [root] = buildModelTree(c, undefined, new Set(), 'folders');
    expect(root.children.map((f) => f.label)).toEqual(['Views', 'Elements', 'Relationships', 'Derived relationships']);
  });

  it("shows a converter's folder for the model itself as the model, and its Elements, Relationships and Views as the groups", () => {
    const c = contents();
    c.folders = [
      { iri: `${M}/folder`, label: 'shop', members: [] },
      { iri: `${M}/folder/Elements`, label: 'Elements', parentIri: `${M}/folder`, members: [`${M}/element/a`, `${M}/element/b`, `${M}/element/c`] },
      { iri: `${M}/folder/Relationships`, label: 'Relationships', parentIri: `${M}/folder`, members: [`${M}/rel/1`] },
      { iri: `${M}/folder/Views`, label: 'Views', parentIri: `${M}/folder`, members: [`${M}/view/1`, `${M}/view/2`] },
    ];
    expect(modelFolderOf(c)?.iri).toBe(`${M}/folder`);
    expect(outline(buildModelTree(c, undefined, new Set(), 'folders'))).toEqual(outline(buildModelTree(contents(), undefined)));
  });

  it("keeps a folder of the user's own that holds only folders: it is not named after the model", () => {
    const c = contents();
    c.folders = [
      { iri: `${M}/folder/business`, label: 'Business', members: [] },
      { iri: `${M}/folder/actors`, label: 'Actors', parentIri: `${M}/folder/business`, members: [`${M}/element/c`] },
    ];
    expect(modelFolderOf(c)).toBeUndefined();
    const elements = () => buildModelTree(c, undefined, new Set(), 'folders')[0].children[1].children.map((f) => f.label);
    expect(elements()).toEqual(['Business', 'Application Component']);
    // Named as the model is: the converter's, shown as the model.
    c.folders[0].label = 'shop';
    expect(modelFolderOf(c)?.iri).toBe(`${M}/folder/business`);
    expect(elements()).toEqual(['Actors', 'Application Component']);
  });

  it('lists what folders in a cycle hold as in no folder', () => {
    const c = contents();
    c.folders = [
      { iri: `${M}/folder/x`, label: 'X', parentIri: `${M}/folder/y`, members: [`${M}/element/a`] },
      { iri: `${M}/folder/y`, label: 'Y', parentIri: `${M}/folder/x`, members: [] },
    ];
    const [root] = buildModelTree(c, undefined, new Set(), 'folders');
    expect(outline(root.children)).toEqual(outline(buildModelTree(contents(), undefined)[0].children));
  });

  it('groups by type when asked, or when the model has no folders', () => {
    const byType = outline(buildModelTree(contents(), undefined));
    expect(outline(buildModelTree(withFolders(), undefined, new Set(), 'types'))).toEqual(byType);
    expect(outline(buildModelTree(contents(), undefined, new Set(), 'folders'))).toEqual(byType);
  });

  it('filters through folders', () => {
    const tree = filterTree(buildModelTree(withFolders(), undefined, new Set(), 'folders'), 'cust');
    expect(outline(tree[0].children)).toEqual([['Elements', [['Business', [['Actors', ['Customer']]]]]]]);
  });
});

describe('filterTree', () => {
  it('keeps matches with their ancestors', () => {
    const tree = filterTree(buildModelTree(contents(), undefined), 'cust');
    expect(find(tree, (n) => n.label === 'Customer')).toBeDefined();
    expect(find(tree, (n) => n.label === 'Web')).toBeUndefined();
  });

  it('keeps a whole folder whose label matches', () => {
    const tree = filterTree(buildModelTree(contents(), undefined), 'application component');
    const group = find(tree, (n) => n.label === 'Application Component');
    expect(group?.children).toHaveLength(2);
  });

  it('returns everything for an empty query', () => {
    const tree = buildModelTree(contents(), undefined);
    expect(filterTree(tree, '  ')).toBe(tree);
  });

  it('keeps the rows holding every word, in their name or the type or folder they are in (Req 10.9)', () => {
    const labels = (query: string, model = contents()) => {
      const out: string[] = [];
      const walk = (nodes: TreeNode[]) => {
        for (const n of nodes) {
          if (n.iri && n.kind !== 'model' && n.children.length === 0) out.push(n.label);
          walk(n.children);
        }
      };
      walk(filterTree(buildModelTree(model, undefined), query));
      return out.sort();
    };
    // A word of the name and a word of the type, in any order.
    expect(labels('web component')).toEqual(['Web']);
    expect(labels('actor cust')).toEqual(['Customer']);
    // Every word: none holds both.
    expect(labels('web actor')).toEqual([]);
    // And through the model's own folders: a word of the folder, a word of the name.
    const inFolders = filterTree(buildModelTree(withFolders(), undefined, new Set(), 'folders'), 'applications api');
    expect(find(inFolders, (n) => n.label === 'API')).toBeDefined();
    expect(find(inFolders, (n) => n.label === 'Web')).toBeUndefined();
  });

  it("finds a concept by its IRI's last part, and by the whole IRI pasted; not everything by a word of the namespace (Req 10.9)", () => {
    const NS = 'https://example.org/acme/shop/';
    const shop: ModelContents = {
      model: { iri: `${NS}model`, label: 'Acme' },
      views: [],
      elements: [
        { iri: `${NS}web-shop`, typeIri: 'urn:t#AppComponent', typeLabel: 'Application Component', label: 'Online store' },
        { iri: `${NS}payments`, typeIri: 'urn:t#AppComponent', typeLabel: 'Application Component', label: 'Card handling' },
      ],
      relationships: [],
      unclassified: [],
    };
    const names = (query: string) => {
      const tree = filterTree(buildModelTree(shop, undefined), query);
      return ['Online store', 'Card handling'].filter((label) => find(tree, (n) => n.label === label));
    };
    expect(names('web-shop')).toEqual(['Online store']);
    expect(names('payments')).toEqual(['Card handling']);
    // "shop" is in web-shop's own last part, and only in Card handling's namespace.
    expect(names('shop')).toEqual(['Online store']);
    expect(names('https://example.org/acme/shop/payments')).toEqual(['Card handling']);
    expect(names('acme/shop')).toEqual(['Online store', 'Card handling']);
  });
});

describe('actionsFor', () => {
  it('offers add-to-view for an unplaced element and reveal for a placed one', () => {
    const unplaced = actionsFor({ id: 'a', iri: 'a', kind: 'element', label: 'A', placed: false, children: [] });
    const placed = actionsFor({ id: 'a', iri: 'a', kind: 'element', label: 'A', placed: true, children: [] });
    expect(unplaced.map((a) => a.action)).toContain('add-to-view');
    expect(placed.map((a) => a.action)).toContain('reveal');
    expect(placed.find((a) => a.action === 'delete-from-model')?.danger).toBe(true);
  });

  it('duplicates an element, after Copy — not a relationship, nor several selected (Req 10.27)', () => {
    const element: TreeNode = { id: 'a', iri: 'a', kind: 'element', label: 'A', children: [] };
    expect(actionsFor(element, { folders: true }).map((a) => a.action)).toEqual([
      'add-to-view',
      'rename',
      'copy',
      'duplicate',
      'move-to-folder',
      // The versions that changed it (Req 18.33): last of what does not delete.
      'show-history',
      'delete-from-model',
    ]);
    expect(actionsFor(element).find((a) => a.action === 'show-history')?.label).toBe('Show history');
    expect(actionsFor(element).find((a) => a.action === 'duplicate')?.label).toBe('Duplicate');
    expect(actionsFor({ ...element, kind: 'unclassified' }).map((a) => a.action)).toContain('duplicate');
    expect(actionsFor({ ...element, kind: 'relationship' }).map((a) => a.action)).not.toContain('duplicate');
    expect(actionsFor(element, { folders: true, many: 2 }).map((a) => a.action)).toEqual(['copy', 'move-to-folder']);
  });

  it('offers view management on a view and view creation on the model', () => {
    expect(actionsFor({ id: 'v', iri: 'v', kind: 'view', label: 'V', children: [] }).map((a) => a.action)).toEqual([
      'open-view',
      // In the pane beside the pane in use, or in a pane more; or in a pane more, a tab among its (Req 24, WB-21).
      'open-view-beside',
      'open-view-in-new-tab',
      'rename-view',
      'set-viewpoint',
      'duplicate-view',
      'show-history',
      'delete-view',
    ]);
    expect(actionsFor({ id: 'm', iri: 'm', kind: 'model', label: 'M', children: [] }).map((a) => a.action)).toContain(
      'new-diagram',
    );
  });

  it('offers to reference a view in the open diagram — another view, with a diagram open (VR-2)', () => {
    const view = (iri: string): TreeNode => ({ id: iri, iri, kind: 'view', label: iri, children: [] });
    expect(actionsFor(view('v'), { openDiagram: 'd' }).slice(0, 4)).toEqual([
      { action: 'open-view', label: 'Open' },
      { action: 'open-view-beside', label: 'Open beside' },
      { action: 'open-view-in-new-tab', label: 'Open in a new tab' },
      { action: 'reference-in-view', label: 'Reference in the open view' },
    ]);
    // Its own row, or with no diagram open — a catalog or a matrix, or nothing — no.
    expect(actionsFor(view('d'), { openDiagram: 'd' }).map((a) => a.action)).not.toContain('reference-in-view');
    expect(actionsFor(view('v')).map((a) => a.action)).not.toContain('reference-in-view');
  });

  it('marks a view referenced in the open diagram as placed there, and selects its references on the canvas (VC-1)', () => {
    const tree = buildModelTree(contents(), `${M}/view/1`, new Set([`${M}/view/2`]));
    expect(find(tree, (n) => n.iri === `${M}/view/2`)?.placed).toBe(true);
    expect(find(tree, (n) => n.iri === `${M}/view/1`)?.placed).toBeUndefined();
    const placed: TreeNode = { id: 'v', iri: 'v', kind: 'view', label: 'v', placed: true, children: [] };
    expect(actionsFor(placed, { openDiagram: 'd' }).slice(0, 5).map((a) => a.action)).toEqual([
      'open-view',
      'open-view-beside',
      'open-view-in-new-tab',
      'reveal',
      'reference-in-view',
    ]);
    expect(actionsFor({ ...placed, placed: undefined }).map((a) => a.action)).not.toContain('reveal');
  });

  it('makes a folder in a group and in a folder of the model; moves a concept only when there are folders', () => {
    const actions = (n: TreeNode, folders = false) => actionsFor(n, { folders }).map((a) => a.action);
    expect(actions({ id: 'm', iri: 'm', kind: 'model', label: 'M', children: [] })).not.toContain('new-folder');
    // What can be made there first (Req 10.16): elements in Elements, views in Views; nothing in Relationships.
    expect(actions({ id: 'folder:elements', kind: 'folder', folderKind: 'element', label: 'Elements', children: [] })).toEqual(['new-element', 'new-folder']);
    expect(actions({ id: 'folder:views', kind: 'folder', folderKind: 'view', label: 'Views', children: [] })).toEqual([
      'new-diagram',
      'new-catalog',
      'new-matrix',
      'new-folder',
    ]);
    expect(actions({ id: 'folder:relationships', kind: 'folder', folderKind: 'relationship', label: 'Relationships', children: [] })).toEqual(['new-folder']);
    expect(actions({ id: 'folder-iri:element:f', folderIri: 'f', folderKind: 'element', kind: 'folder', label: 'F', children: [] }, true)).toEqual([
      'new-element',
      'new-folder',
      'rename-folder',
      'move-to-folder',
      'delete-folder',
    ]);
    expect(actions({ id: 'folder-iri:view:f', folderIri: 'f', folderKind: 'view', kind: 'folder', label: 'F', children: [] }, true).slice(0, 3)).toEqual([
      'new-diagram',
      'new-catalog',
      'new-matrix',
    ]);
    // A type's grouping is no folder of the model's: an element type's makes one more of it; a relationship type's, nothing.
    const actorRow: TreeNode = {
      id: 'elements:urn:t',
      kind: 'folder',
      label: 'Actor',
      typeIri: 'urn:t',
      children: [{ id: 'a', iri: 'a', kind: 'element', label: 'A', children: [] }],
    };
    expect(actionsFor(actorRow, { folders: true })).toEqual([{ action: 'new-element', label: 'New Actor…' }]);
    const servingRow: TreeNode = {
      id: 'relationships:urn:s',
      kind: 'folder',
      label: 'Serving',
      typeIri: 'urn:s',
      children: [{ id: 'r', iri: 'r', kind: 'relationship', label: 'R', children: [] }],
    };
    expect(actions(servingRow, true)).toEqual([]);
    const element: TreeNode = { id: 'a', iri: 'a', kind: 'element', label: 'A', children: [] };
    expect(actions(element)).not.toContain('move-to-folder');
    expect(actions(element, true)).toContain('move-to-folder');
    expect(actions({ id: 'v', iri: 'v', kind: 'view', label: 'V', children: [] }, true)).toContain('move-to-folder');
    expect(actions({ id: 'r', iri: 'r', kind: 'relationship', label: 'R', children: [] }, true)).toContain('move-to-folder');
    // A derivation is not the model's: nothing to file.
    expect(actions({ id: 'd', iri: 'd', kind: 'relationship', label: 'D', derivation: 'potential', children: [] }, true)).not.toContain('move-to-folder');
    // Copied to paste into a diagram — an element or a relationship, not a view, nor a derivation the model does not state.
    expect(actions(element)).toContain('copy');
    expect(actions({ id: 'r', iri: 'r', kind: 'relationship', label: 'R', children: [] })).toContain('copy');
    expect(actions({ id: 'v', iri: 'v', kind: 'view', label: 'V', children: [] }, true)).not.toContain('copy');
    expect(actions({ id: 'd', iri: 'd', kind: 'relationship', label: 'D', derivation: 'potential', children: [] }, true)).not.toContain('copy');
    // Several selected: copying them and moving them is all there is.
    expect(actionsFor(element, { folders: true, many: 3 })).toEqual([
      { action: 'copy', label: 'Copy 3 elements' },
      { action: 'move-to-folder', label: 'Move 3 elements to folder…' },
    ]);
    expect(actionsFor(element, { many: 3 })).toEqual([{ action: 'copy', label: 'Copy 3 elements' }]);
  });
});

describe('iriFragment', () => {
  it('takes the part after # or the last /', () => {
    expect(iriFragment('https://e.org/x#Y')).toBe('Y');
    expect(iriFragment('https://e.org/x/y')).toBe('y');
  });
});

describe('<model-explorer>', () => {
  // Node's own localStorage stub shadows jsdom's: remembered choices go here.
  const remembered = new Map<string, string>();
  beforeEach(() => {
    remembered.clear();
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => remembered.get(key) ?? null,
      setItem: (key: string, value: string) => void remembered.set(key, value),
      removeItem: (key: string) => void remembered.delete(key),
    });
    // jsdom has no CSS.escape, which revealing a row uses to find it.
    vi.stubGlobal('CSS', { escape: (value: string) => value.replace(/["\\]/g, '\\$&') });
  });

  afterEach(() => {
    document.body.innerHTML = '';
    vi.unstubAllGlobals();
  });

  async function mount(provider: () => ModelContents = contents): Promise<ModelExplorer> {
    const el = document.createElement('model-explorer');
    el.contentsProvider = provider;
    el.activeViewIri = `${M}/view/1`;
    el.eventBus = new EventBus();
    document.body.appendChild(el);
    await el.updateComplete;
    return el;
  }

  const row = (el: ModelExplorer, iri: string) =>
    el.shadowRoot!.querySelector<HTMLElement>(`.row[data-iri="${iri}"]`)!;

  it('titles its header Model, except in the dock, where its tab does; its buttons stay (WB-DD-15)', async () => {
    const el = await mount();
    const header = () => [...el.shadowRoot!.querySelector('.explorer-header')!.children].map((c) => c.tagName === 'SPAN' ? c.className || c.textContent : c.className);
    expect(header()).toEqual(['Model', 'follow', 'grouping']);
    el.docked = true;
    await el.updateComplete;
    expect(header()).toEqual(['follow', 'grouping']);
  });

  it('focusFilter: the filter set from outside, focused with its text selected (Req 23.4, 23.7)', async () => {
    const el = await mount();
    await el.focusFilter('cust');
    const input = el.shadowRoot!.querySelector<HTMLInputElement>('.filter-input')!;
    expect(el.filterQuery).toBe('cust');
    expect(input.value).toBe('cust');
    expect(el.shadowRoot!.activeElement).toBe(input);
    expect([input.selectionStart, input.selectionEnd]).toEqual([0, 4]);
    expect(row(el, `${M}/element/c`)).not.toBeNull();
    expect(row(el, `${M}/element/a`)).toBeNull();
    // Without a text, the filter keeps its own.
    await el.focusFilter();
    expect(el.filterQuery).toBe('cust');
  });

  describe('the filter waits for typing to pause (Req 10.26)', () => {
    beforeEach(() => void vi.useFakeTimers());
    afterEach(() => void vi.useRealTimers());

    const type = (el: ModelExplorer, text: string) => {
      const input = el.shadowRoot!.querySelector<HTMLInputElement>('.filter-input')!;
      input.value = text;
      input.dispatchEvent(new Event('input'));
      return input;
    };

    it('narrows the tree once the keys stop, for the words the box holds then', async () => {
      const el = await mount();
      type(el, 'c');
      await vi.advanceTimersByTimeAsync(FILTER_DELAY_MS - 50);
      type(el, 'cu');
      await vi.advanceTimersByTimeAsync(FILTER_DELAY_MS - 50);
      const input = type(el, 'cust');
      await el.updateComplete;
      // Still the whole tree while the keys come.
      expect(el.filterQuery).toBe('');
      expect(row(el, `${M}/element/a`)).not.toBeNull();
      await vi.advanceTimersByTimeAsync(FILTER_DELAY_MS);
      await el.updateComplete;
      expect(el.filterQuery).toBe('cust');
      expect(row(el, `${M}/element/c`)).not.toBeNull();
      expect(row(el, `${M}/element/a`)).toBeNull();
      // The box keeps what was typed through the redraws.
      expect(input.value).toBe('cust');
    });

    it('narrows at once on Enter, and shows the whole tree at once when the box is emptied', async () => {
      const el = await mount();
      const input = type(el, 'web');
      input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
      await el.updateComplete;
      expect(el.filterQuery).toBe('web');
      expect(row(el, `${M}/element/c`)).toBeNull();
      type(el, '');
      await el.updateComplete;
      expect(el.filterQuery).toBe('');
      expect(row(el, `${M}/element/c`)).not.toBeNull();
      // Nothing waiting is left to narrow it again.
      await vi.advanceTimersByTimeAsync(FILTER_DELAY_MS * 2);
      expect(el.filterQuery).toBe('');
    });

    it('takes words set from outside at once, over those waiting, and waits no more once gone', async () => {
      const el = await mount();
      type(el, 'api');
      await el.focusFilter('cust');
      await vi.advanceTimersByTimeAsync(FILTER_DELAY_MS * 2);
      expect(el.filterQuery).toBe('cust');
      expect(el.shadowRoot!.querySelector<HTMLInputElement>('.filter-input')!.value).toBe('cust');
      // Removed with words waiting: nothing is filtered after.
      type(el, 'web');
      el.remove();
      await vi.advanceTimersByTimeAsync(FILTER_DELAY_MS * 2);
      expect(el.filterQuery).toBe('cust');
    });
  });

  it('renders the tree and selects on click', async () => {
    const el = await mount();
    const seen: ExplorerSelectDetail[] = [];
    el.addEventListener('explorer-select', (e) => seen.push((e as CustomEvent<ExplorerSelectDetail>).detail));
    row(el, `${M}/element/a`).click();
    expect(seen).toEqual([{ iri: `${M}/element/a`, kind: 'element' }]);
  });

  it('opens a context menu and reports the picked action', async () => {
    const el = await mount();
    const actions: ExplorerActionDetail[] = [];
    el.addEventListener('explorer-action', (e) => actions.push((e as CustomEvent<ExplorerActionDetail>).detail));
    row(el, `${M}/view/2`).dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, clientX: 5, clientY: 5 }));
    await el.updateComplete;
    el.shadowRoot!.querySelector<HTMLButtonElement>('.menu [data-action="delete-view"]')!.click();
    expect(actions).toEqual([{ action: 'delete-view', iri: `${M}/view/2`, kind: 'view' }]);
    await el.updateComplete;
    expect(el.shadowRoot!.querySelector('.menu')).toBeNull();
  });

  it('opens a view’s row middle-clicked in a new tab behind, its press starting no autoscroll; other rows take no middle-click (Req 24.15)', async () => {
    const el = await mount();
    const actions: ExplorerActionDetail[] = [];
    el.addEventListener('explorer-action', (e) => actions.push((e as CustomEvent<ExplorerActionDetail>).detail));
    const drags: ExplorerDragDetail[] = [];
    el.addEventListener('explorer-drag-start', (e) => drags.push((e as CustomEvent<ExplorerDragDetail>).detail));
    const middle = (target: Element, type: 'mousedown' | 'auxclick', button = 1) => {
      const e = new MouseEvent(type, { bubbles: true, composed: true, cancelable: true, button });
      target.dispatchEvent(e);
      return e;
    };
    expect(middle(row(el, `${M}/view/2`), 'mousedown').defaultPrevented).toBe(true);
    expect(middle(row(el, `${M}/view/2`), 'auxclick').defaultPrevented).toBe(true);
    expect(actions).toEqual([{ action: 'open-view-behind', iri: `${M}/view/2`, kind: 'view' }]);
    // An element's row, and another button than the middle one: nothing.
    expect(middle(row(el, `${M}/element/a`), 'mousedown').defaultPrevented).toBe(false);
    expect(middle(row(el, `${M}/element/a`), 'auxclick').defaultPrevented).toBe(false);
    expect(middle(row(el, `${M}/view/2`), 'auxclick', 2).defaultPrevented).toBe(false);
    expect(actions).toHaveLength(1);
    // Nor does the middle button's press begin a drag of the row.
    document.dispatchEvent(new MouseEvent('mousemove', { clientX: 300, clientY: 10 }));
    expect(drags).toEqual([]);
  });

  it('turns a press on an element into a drag only past the threshold', async () => {
    const el = await mount();
    const drags: ExplorerDragDetail[] = [];
    el.addEventListener('explorer-drag-start', (e) => drags.push((e as CustomEvent<ExplorerDragDetail>).detail));
    row(el, `${M}/element/c`).dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0, clientX: 10, clientY: 10 }));
    document.dispatchEvent(new MouseEvent('mousemove', { clientX: 12, clientY: 11 }));
    expect(drags).toHaveLength(0);
    document.dispatchEvent(new MouseEvent('mousemove', { clientX: 30, clientY: 10 }));
    expect(drags.map((d) => d.iri)).toEqual([`${M}/element/c`]);
  });

  it('drags a view’s row onto the canvas too, saying it is a view’s: a reference to it is made there (VR-1)', async () => {
    const el = await mount();
    const drags: ExplorerDragDetail[] = [];
    el.addEventListener('explorer-drag-start', (e) => drags.push((e as CustomEvent<ExplorerDragDetail>).detail));
    row(el, `${M}/view/2`).dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0, clientX: 10, clientY: 10 }));
    document.dispatchEvent(new MouseEvent('mousemove', { clientX: 30, clientY: 10 }));
    document.dispatchEvent(new MouseEvent('mouseup', { clientX: 30, clientY: 10 }));
    row(el, `${M}/element/c`).dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0, clientX: 10, clientY: 10 }));
    document.dispatchEvent(new MouseEvent('mousemove', { clientX: 30, clientY: 10 }));
    expect(drags.map((d) => [d.iri, d.kind])).toEqual([
      [`${M}/view/2`, 'view'],
      [`${M}/element/c`, 'element'],
    ]);
  });

  it('offers Reference in the open view on another view’s row while a diagram is open, and reports it', async () => {
    const el = await mount();
    const actions: ExplorerActionDetail[] = [];
    el.addEventListener('explorer-action', (e) => actions.push((e as CustomEvent<ExplorerActionDetail>).detail));
    const menuOf = async (iri: string) => {
      row(el, iri).dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, clientX: 5, clientY: 5 }));
      await el.updateComplete;
      return el.shadowRoot!.querySelector<HTMLButtonElement>('.menu [data-action="reference-in-view"]');
    };
    // The open view, Main, is a diagram: its own row has no such entry; the catalog's has.
    expect(await menuOf(`${M}/view/1`)).toBeNull();
    (await menuOf(`${M}/view/2`))!.click();
    expect(actions).toEqual([{ action: 'reference-in-view', iri: `${M}/view/2`, kind: 'view' }]);
    // With the catalog open, nothing is referenced in it.
    el.activeViewIri = `${M}/view/2`;
    await el.updateComplete;
    expect(await menuOf(`${M}/view/1`)).toBeNull();
  });

  it('refreshes when the model changes — once for the events of one task', async () => {
    const el = await mount();
    const provider = vi.fn(contents);
    el.contentsProvider = provider;
    await el.updateComplete;
    provider.mockClear();
    el.eventBus!.emit('model-changed', {});
    el.eventBus!.emit('views-changed', {});
    el.eventBus!.emit('element-created', {});
    expect(provider).not.toHaveBeenCalled();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(provider).toHaveBeenCalledTimes(1);
  });

  describe('a model with folders', () => {
    const switchOf = (el: ModelExplorer) => el.shadowRoot!.querySelector('.grouping');
    const pressed = (el: ModelExplorer) => el.shadowRoot!.querySelector('.grouping [aria-pressed="true"]')?.getAttribute('data-grouping');
    const pick = async (el: ModelExplorer, grouping: 'folders' | 'types') => {
      el.shadowRoot!.querySelector<HTMLButtonElement>(`.grouping [data-grouping="${grouping}"]`)!.click();
      await el.updateComplete;
    };
    const folderRow = (el: ModelExplorer, label: string) =>
      [...el.shadowRoot!.querySelectorAll<HTMLElement>('.row.folder')].find((r) => r.querySelector('.label')?.textContent === label)!;

    it('offers Folders | Types — Folders greyed out, the tree by type, when the model has none', async () => {
      const plain = await mount();
      expect(switchOf(plain)).not.toBeNull();
      expect(pressed(plain)).toBe('types');
      const greyed = plain.shadowRoot!.querySelector<HTMLButtonElement>('.grouping [data-grouping="folders"]')!;
      expect(greyed.disabled).toBe(true);
      expect(greyed.title).toBe('This model has no folders');
      // Greyed out, not forgotten: a model with folders still opens in them.
      expect(remembered.get('la-gram:explorer-grouping')).toBeUndefined();
      document.body.innerHTML = '';
      const el = await mount(withFolders);
      expect(pressed(el)).toBe('folders');
      expect(el.shadowRoot!.querySelector<HTMLButtonElement>('.grouping [data-grouping="folders"]')!.disabled).toBe(false);
    });

    it('starts with the folders folded, and unfolds one on a click', async () => {
      const el = await mount(withFolders);
      expect(el.shadowRoot!.querySelector(`.row[data-iri="${M}/element/a"]`)).toBeNull();
      folderRow(el, 'Applications').click();
      await el.updateComplete;
      expect(row(el, `${M}/element/a`)).not.toBeNull();
      folderRow(el, 'Applications').click();
      await el.updateComplete;
      expect(el.shadowRoot!.querySelector(`.row[data-iri="${M}/element/a"]`)).toBeNull();
    });

    it('switches to by type and back, and remembers the pick', async () => {
      const el = await mount(withFolders);
      await pick(el, 'types');
      expect(pressed(el)).toBe('types');
      // By type: Elements open, its concepts shown.
      expect(row(el, `${M}/element/a`)).not.toBeNull();
      expect(folderRow(el, 'Applications')).toBeUndefined();
      document.body.innerHTML = '';
      const again = await mount(withFolders);
      expect(pressed(again)).toBe('types');
      await pick(again, 'folders');
      expect(folderRow(again, 'Applications')).toBeDefined();
      expect(remembered.get('la-gram:explorer-grouping')).toBe('folders');
    });

    it('shows what folded folders hold while filtering', async () => {
      const el = await mount(withFolders);
      const input = el.shadowRoot!.querySelector<HTMLInputElement>('.filter-input')!;
      input.value = 'cust';
      input.dispatchEvent(new Event('input'));
      input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
      await el.updateComplete;
      expect(row(el, `${M}/element/c`)).not.toBeNull();
    });

    it("reports a folder's menu picks with the folder it shows", async () => {
      const el = await mount(withFolders);
      const actions: ExplorerActionDetail[] = [];
      el.addEventListener('explorer-action', (e) => actions.push((e as CustomEvent<ExplorerActionDetail>).detail));
      folderRow(el, 'Business').dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, clientX: 5, clientY: 5 }));
      await el.updateComplete;
      el.shadowRoot!.querySelector<HTMLButtonElement>('.menu [data-action="new-folder"]')!.click();
      expect(actions).toEqual([{ action: 'new-folder', iri: `${M}/folder/business`, kind: 'folder', folderKind: 'element' }]);
      // And a new element in it.
      folderRow(el, 'Business').dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, clientX: 5, clientY: 5 }));
      await el.updateComplete;
      el.shadowRoot!.querySelector<HTMLButtonElement>('.menu [data-action="new-element"]')!.click();
      expect(actions.at(-1)).toEqual({ action: 'new-element', iri: `${M}/folder/business`, kind: 'folder', folderKind: 'element' });
      // A concept's menu offers to move it, now that there are folders.
      folderRow(el, 'Applications').click();
      await el.updateComplete;
      row(el, `${M}/element/a`).dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, clientX: 5, clientY: 5 }));
      await el.updateComplete;
      expect(el.shadowRoot!.querySelector('.menu [data-action="move-to-folder"]')).not.toBeNull();
    });

    it('selects several with Ctrl/Cmd and Shift, and moves them together from the menu', async () => {
      const el = await mount(withFolders);
      const actions: ExplorerActionDetail[] = [];
      el.addEventListener('explorer-action', (e) => actions.push((e as CustomEvent<ExplorerActionDetail>).detail));
      folderRow(el, 'Applications').click();
      await el.updateComplete;
      const click = async (iri: string, init: MouseEventInit = {}) => {
        row(el, iri).dispatchEvent(new MouseEvent('click', { bubbles: true, ...init }));
        await el.updateComplete;
      };
      const selected = () => [...el.shadowRoot!.querySelectorAll<HTMLElement>('.row.selected')].map((r) => r.dataset.iri);
      await click(`${M}/element/b`);
      await click(`${M}/element/a`, { metaKey: true });
      expect(selected()).toEqual([`${M}/element/b`, `${M}/element/a`]);
      await click(`${M}/element/a`, { ctrlKey: true });
      expect(selected()).toEqual([`${M}/element/b`]);
      // Shift: the rows shown from the last one clicked — the views among them too.
      await click(`${M}/view/1`);
      await click(`${M}/element/a`, { shiftKey: true });
      expect(selected()).toEqual([`${M}/view/1`, `${M}/view/2`, `${M}/element/b`, `${M}/element/a`]);

      // Right-clicked among them: the menu copies and moves those of its group, and they stay selected.
      row(el, `${M}/element/a`).dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, clientX: 5, clientY: 5 }));
      await el.updateComplete;
      const entries = [...el.shadowRoot!.querySelectorAll<HTMLButtonElement>('.menu button')].map((b) => b.textContent?.trim());
      expect(entries).toEqual(['Copy 2 elements', 'Move 2 elements to folder…']);
      expect(selected()).toHaveLength(4);
      el.shadowRoot!.querySelector<HTMLButtonElement>('.menu [data-action="move-to-folder"]')!.click();
      expect(actions).toEqual([
        { action: 'move-to-folder', iri: `${M}/element/a`, kind: 'element', folderKind: 'element', iris: [`${M}/element/a`, `${M}/element/b`] },
      ]);
    });

    it('drops rows on a folder of their group, or on the group, out of their folders — unfolding a folder rested on', async () => {
      const el = await mount(withFolders);
      const moves: ExplorerMoveDetail[] = [];
      const drags: ExplorerDragDetail[] = [];
      el.addEventListener('explorer-move', (e) => moves.push((e as CustomEvent<ExplorerMoveDetail>).detail));
      el.addEventListener('explorer-drag-start', (e) => drags.push((e as CustomEvent<ExplorerDragDetail>).detail));
      folderRow(el, 'Applications').click();
      await el.updateComplete;
      const groupRow = (label: string) =>
        [...el.shadowRoot!.querySelectorAll<HTMLElement>('.row.folder')].find((r) => r.querySelector('.label')?.textContent === label && !r.dataset.iri)!;
      const drag = async (from: HTMLElement, over: HTMLElement[]) => {
        from.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0, clientX: 10, clientY: 10 }));
        document.dispatchEvent(new MouseEvent('mousemove', { clientX: 40, clientY: 10 }));
        for (const target of over) {
          target.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, composed: true, clientX: 40, clientY: 30 }));
          await el.updateComplete;
        }
      };
      const drop = async () => {
        document.dispatchEvent(new MouseEvent('mouseup', {}));
        await el.updateComplete;
      };

      // An element onto another folder of its group: still a drag to the canvas too.
      await drag(row(el, `${M}/element/a`), [folderRow(el, 'Business')]);
      expect(folderRow(el, 'Business').classList.contains('drop-target')).toBe(true);
      await drop();
      expect(drags.map((d) => d.iri)).toEqual([`${M}/element/a`]);
      expect(moves).toEqual([{ iris: [`${M}/element/a`], kind: 'element', folderIri: `${M}/folder/business` }]);

      // Not on another group: Relationships takes no element.
      await drag(row(el, `${M}/element/a`), [groupRow('Relationships')]);
      expect(el.shadowRoot!.querySelector('.drop-target')).toBeNull();
      await drop();
      expect(moves).toHaveLength(1);

      // On its group: out of its folders.
      await drag(row(el, `${M}/element/a`), [groupRow('Elements')]);
      await drop();
      expect(moves[1]).toEqual({ iris: [`${M}/element/a`], kind: 'element' });

      // A folder into another — resting on a folded one unfolds it — never into itself.
      await drag(folderRow(el, 'Applications'), [folderRow(el, 'Business')]);
      expect(row(el, `${M}/element/c`)).toBeNull();
      await new Promise((resolve) => setTimeout(resolve, 700));
      await el.updateComplete;
      expect(folderRow(el, 'Actors')).toBeDefined();
      await drop();
      expect(moves[2]).toEqual({ iris: [`${M}/folder/apps`], kind: 'element', folderIri: `${M}/folder/business` });
      // The drag over, the folder rested on is folded again, and flashes (Req 10.23).
      expect(folderRow(el, 'Actors')).toBeUndefined();
      expect(folderRow(el, 'Business').classList.contains('flash')).toBe(true);
      folderRow(el, 'Business').click();
      await el.updateComplete;
      await drag(folderRow(el, 'Business'), [folderRow(el, 'Actors')]);
      expect(el.shadowRoot!.querySelector('.drop-target')).toBeNull();
      await drop();
      expect(moves).toHaveLength(3);
    });

    it('shows where a drag can go: the grab cursor, a ghost saying where letting go puts it, the folders that take it (Req 10.23)', async () => {
      const el = await mount(withFolders);
      folderRow(el, 'Applications').click();
      await el.updateComplete;
      const groupRow = (id: string) => el.shadowRoot!.querySelector<HTMLElement>(`.row[data-id="${id}"]`)!;
      const ghost = () => el.shadowRoot!.querySelector<HTMLElement>('.drag-ghost');
      const hint = () => ghost()?.querySelector('.ghost-hint')?.textContent?.trim();
      const over = async (target: HTMLElement) => {
        target.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, composed: true, clientX: 40, clientY: 30 }));
        await el.updateComplete;
      };
      // What can go somewhere shows the grab cursor: a concept, a folder of the model's — not a group.
      expect(row(el, `${M}/element/a`).classList.contains('can-drag')).toBe(true);
      expect(folderRow(el, 'Business').classList.contains('can-drag')).toBe(true);
      expect(groupRow('folder:elements').classList.contains('can-drag')).toBe(false);

      // Two selected, one dragged: both go, and the ghost says so.
      row(el, `${M}/element/a`).dispatchEvent(new MouseEvent('click', { bubbles: true }));
      row(el, `${M}/element/b`).dispatchEvent(new MouseEvent('click', { bubbles: true, metaKey: true }));
      await el.updateComplete;
      row(el, `${M}/element/a`).dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0, clientX: 10, clientY: 10 }));
      expect(ghost()).toBeNull();
      await over(row(el, `${M}/element/a`));
      expect(el.hasAttribute('dragging')).toBe(true);
      expect(ghost()!.querySelector('.ghost-label')!.textContent).toBe('Web');
      expect(ghost()!.querySelector('.ghost-more')!.textContent).toBe('+1');
      expect(hint()).toBe('Drop on a folder of Elements, or on the diagram');
      expect(ghost()!.style.visibility).toBe('visible');
      // The rows dragged fade; the folders of their group are outlined, and the group — not another group.
      expect(row(el, `${M}/element/b`).classList.contains('dragged')).toBe(true);
      expect(folderRow(el, 'Business').classList.contains('can-drop')).toBe(true);
      expect(groupRow('folder:elements').classList.contains('can-drop')).toBe(true);
      expect(groupRow('folder:relationships').classList.contains('can-drop')).toBe(false);

      // Over a folder, over the group: where they go.
      await over(folderRow(el, 'Business'));
      expect(folderRow(el, 'Business').classList.contains('drop-target')).toBe(true);
      expect(hint()).toBe('Move into Business');
      await over(groupRow('folder:elements'));
      expect(hint()).toBe('Move out of their folders');

      // Off the tree the ghost is hidden — the canvas shows its own; Escape ends it all.
      document.body.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, clientX: 600, clientY: 30 }));
      expect(ghost()!.style.visibility).toBe('hidden');
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
      await el.updateComplete;
      expect(ghost()).toBeNull();
      expect(el.hasAttribute('dragging')).toBe(false);
      expect(el.shadowRoot!.querySelector('.can-drop, .dragged, .drop-target')).toBeNull();
    });

    it('takes a drop that the canvas’s own drag stops from going further, as diagram-js ends its drag (Req 10.23)', async () => {
      const el = await mount(withFolders);
      const moves: ExplorerMoveDetail[] = [];
      el.addEventListener('explorer-move', (e) => moves.push((e as CustomEvent<ExplorerMoveDetail>).detail));
      folderRow(el, 'Applications').click();
      await el.updateComplete;
      // diagram-js's `Dragging` ends on the document's capture phase, and stops the release there.
      const swallow = (e: Event) => e.stopPropagation();
      document.addEventListener('mouseup', swallow, true);
      try {
        row(el, `${M}/element/a`).dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0, clientX: 10, clientY: 10 }));
        row(el, `${M}/element/a`).dispatchEvent(new MouseEvent('mousemove', { bubbles: true, composed: true, clientX: 40, clientY: 10 }));
        folderRow(el, 'Business').dispatchEvent(new MouseEvent('mousemove', { bubbles: true, composed: true, clientX: 40, clientY: 30 }));
        await el.updateComplete;
        folderRow(el, 'Business').dispatchEvent(new MouseEvent('mouseup', { bubbles: true, composed: true }));
        await el.updateComplete;
        expect(moves).toEqual([{ iris: [`${M}/element/a`], kind: 'element', folderIri: `${M}/folder/business` }]);
        expect(el.shadowRoot!.querySelector('.drag-ghost')).toBeNull();
      } finally {
        document.removeEventListener('mouseup', swallow, true);
      }
    });

    it('flashes the folder a move went into, or the row shown around it, unfolding nothing (Req 10.23)', async () => {
      const el = await mount(withFolders);
      // Actors is inside Business, folded: Business flashes.
      el.showMoved('element', `${M}/folder/actors`);
      await el.updateComplete;
      expect(folderRow(el, 'Business').classList.contains('flash')).toBe(true);
      expect(folderRow(el, 'Actors')).toBeUndefined();
      // To the top of the group: the group.
      el.showMoved('element');
      await el.updateComplete;
      expect(el.shadowRoot!.querySelector('.row[data-id="folder:elements"]')!.classList.contains('flash')).toBe(true);
      expect(el.shadowRoot!.querySelectorAll('.row.flash')).toHaveLength(1);
    });

    it('reveals a folder — in the folders, switching to them', async () => {
      const el = await mount(withFolders);
      await pick(el, 'types');
      // jsdom does not scroll.
      Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', { configurable: true, value() {} });
      try {
        el.revealIri(`${M}/folder/actors`);
        await el.updateComplete;
        expect(pressed(el)).toBe('folders');
        expect(row(el, `${M}/folder/actors`).classList.contains('selected')).toBe(true);
        await new Promise((resolve) => setTimeout(resolve, 0));
      } finally {
        delete (HTMLElement.prototype as { scrollIntoView?: unknown }).scrollIntoView;
      }
    });

    it('unfolds the folders around a concept it reveals', async () => {
      const el = await mount(withFolders);
      // jsdom does not scroll.
      const scrolled: Element[] = [];
      Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', {
        configurable: true,
        value(this: HTMLElement) {
          scrolled.push(this);
        },
      });
      try {
        el.revealIri(`${M}/element/c`);
        await el.updateComplete;
        expect(row(el, `${M}/element/c`)).not.toBeNull();
        expect(el.selectedIri).toBe(`${M}/element/c`);
        await new Promise((resolve) => setTimeout(resolve, 0));
        expect(scrolled).toEqual([row(el, `${M}/element/c`)]);
      } finally {
        delete (HTMLElement.prototype as { scrollIntoView?: unknown }).scrollIntoView;
      }
    });
  });

  it('drags onto the diagram alone where the tree shows no folders — and nothing where no diagram is open (Req 10.23)', async () => {
    const el = await mount();
    const drags: ExplorerDragDetail[] = [];
    el.addEventListener('explorer-drag-start', (e) => drags.push((e as CustomEvent<ExplorerDragDetail>).detail));
    const hint = () => el.shadowRoot!.querySelector('.drag-ghost .ghost-hint')?.textContent?.trim();
    const drag = async (iri: string) => {
      row(el, iri).dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0, clientX: 10, clientY: 10 }));
      row(el, iri).dispatchEvent(new MouseEvent('mousemove', { bubbles: true, composed: true, clientX: 40, clientY: 10 }));
      await el.updateComplete;
    };
    const drop = async () => {
      document.dispatchEvent(new MouseEvent('mouseup', {}));
      await el.updateComplete;
    };
    await drag(`${M}/element/c`);
    expect(hint()).toBe('Drop on the diagram to place it');
    expect(el.shadowRoot!.querySelector('.can-drop')).toBeNull();
    await drop();
    await drag(`${M}/view/2`);
    expect(hint()).toBe('Drop on the diagram to reference it');
    await drop();
    expect(drags.map((d) => d.iri)).toEqual([`${M}/element/c`, `${M}/view/2`]);

    // A catalog open: nothing takes a row — no grab cursor, no drag.
    el.activeViewIri = `${M}/view/2`;
    await el.updateComplete;
    expect(el.shadowRoot!.querySelector('.can-drag')).toBeNull();
    await drag(`${M}/element/c`);
    expect(el.shadowRoot!.querySelector('.drag-ghost')).toBeNull();
    expect(drags).toHaveLength(2);
  });

  describe('Follow the selection (Req 10.22)', () => {
    beforeEach(() => {
      // jsdom does not scroll.
      Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', { configurable: true, value() {} });
    });
    afterEach(() => {
      delete (HTMLElement.prototype as { scrollIntoView?: unknown }).scrollIntoView;
    });
    const folderRow = (el: ModelExplorer, label: string) =>
      [...el.shadowRoot!.querySelectorAll<HTMLElement>('.row.folder')].find((r) => r.querySelector('.label')?.textContent === label);

    it('reveals what is selected elsewhere while on; off, keeps the tree as it is and marks the row where it shows', async () => {
      const el = await mount(withFolders);
      const follow = el.shadowRoot!.querySelector<HTMLButtonElement>('.follow')!;
      expect(follow.getAttribute('aria-pressed')).toBe('true');
      expect(follow.getAttribute('aria-label')).toBe('Follow the selection');
      el.showSelected(`${M}/element/c`);
      await el.updateComplete;
      expect(row(el, `${M}/element/c`).classList.contains('selected')).toBe(true);

      // Off: nothing unfolds, and it is remembered.
      folderRow(el, 'Business')!.click();
      follow.click();
      await el.updateComplete;
      expect(follow.getAttribute('aria-pressed')).toBe('false');
      expect(el.followsSelection).toBe(false);
      expect(remembered.get('la-gram:explorer-follow-selection')).toBe('off');
      el.showSelected(`${M}/element/a`);
      await el.updateComplete;
      expect(row(el, `${M}/element/a`)).toBeNull();
      expect(el.selectedIri).toBe(`${M}/element/a`);
      expect(folderRow(el, 'Actors')).toBeUndefined();
      // A row in sight is marked.
      el.showSelected(`${M}/view/2`);
      await el.updateComplete;
      expect(row(el, `${M}/view/2`).classList.contains('selected')).toBe(true);

      // On again: what is selected is revealed at once.
      el.showSelected(`${M}/element/a`);
      follow.click();
      await el.updateComplete;
      expect(row(el, `${M}/element/a`).classList.contains('selected')).toBe(true);
      expect(remembered.get('la-gram:explorer-follow-selection')).toBe('on');
    });

    it('marks every concept selected together, unfolding around each while it follows the selection; off, where in sight (Req 10.6)', async () => {
      const el = await mount(withFolders);
      const [a, b, c, view] = [`${M}/element/a`, `${M}/element/b`, `${M}/element/c`, `${M}/view/2`];
      const selected = () => [...el.shadowRoot!.querySelectorAll<HTMLElement>('.row.selected')].map((r) => r.dataset.iri).sort();
      // a in Applications, c in Business ▸ Actors, both folded; the view at the top of Views.
      el.showSelected(a, [a, c, view]);
      await el.updateComplete;
      expect(selected()).toEqual([a, c, view].sort());
      expect(el.selectedIri).toBe(a);
      // As several selected in the tree: right-clicked among them, the menu is for those of its group.
      row(el, c).dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, clientX: 5, clientY: 5 }));
      await el.updateComplete;
      expect([...el.shadowRoot!.querySelectorAll('.menu button')].map((button) => button.textContent?.trim())).toEqual([
        'Copy 2 elements',
        'Move 2 elements to folder…',
      ]);
      expect(el.selectedConcepts().sort()).toEqual([a, c].sort());

      // Off: folded, they stay folded; a row in sight is marked when unfolded by hand.
      const follow = el.shadowRoot!.querySelector<HTMLButtonElement>('.follow')!;
      folderRow(el, 'Applications')!.click();
      folderRow(el, 'Business')!.click();
      follow.click();
      await el.updateComplete;
      el.showSelected(b, [b, c]);
      await el.updateComplete;
      expect(selected()).toEqual([]);
      folderRow(el, 'Applications')!.click();
      await el.updateComplete;
      expect(selected()).toEqual([b]);
      // On again: every one of them in sight.
      follow.click();
      await el.updateComplete;
      expect(selected()).toEqual([b, c].sort());
    });

    it('starts as last switched in this browser', async () => {
      remembered.set('la-gram:explorer-follow-selection', 'off');
      const el = await mount();
      expect(el.followsSelection).toBe(false);
      expect(el.shadowRoot!.querySelector('.follow')!.getAttribute('aria-pressed')).toBe('false');
    });
  });

  it('marks each row by its type as the notation draws it; the model’s folders and the views by marks of their own (Req 10.24)', async () => {
    const el = await mount();
    el.typeIconProvider = (typeIri) =>
      typeIri === 'urn:t#AppComponent'
        ? { color: '#b5ffff', glyph: 'icons/glyphs/application-component.svg' }
        : typeIri === 'urn:t#Serving'
          ? { picture: 'data:image/svg+xml,serving' }
          : undefined;
    el.shadowRoot!.querySelector<HTMLElement>('.row[data-id="folder:relationships"]')!.click();
    await el.updateComplete;
    const icon = (selector: string) => el.shadowRoot!.querySelector<HTMLElement>(`${selector} > .icon`)!;
    // An element: its type's colour, its glyph on it; its type's row the same.
    const tile = icon(`.row[data-iri="${M}/element/a"]`).querySelector<HTMLElement>('.type-tile')!;
    expect(tile.style.backgroundColor).toBe('rgb(181, 255, 255)');
    expect(tile.querySelector('img')!.getAttribute('src')).toBe('icons/glyphs/application-component.svg');
    expect(icon('.row[data-id="elements:urn:t#AppComponent"]').querySelector('.type-tile')).not.toBeNull();
    // A relationship: its type's picture. A type the notation does not draw: its kind's mark.
    expect(icon(`.row[data-iri="${M}/rel/1"]`).querySelector('img')!.getAttribute('src')).toBe('data:image/svg+xml,serving');
    expect(icon(`.row[data-iri="${M}/element/c"]`).textContent!.trim()).toBe('■');
    // A view, its kind; a group, nothing.
    expect(icon(`.row[data-iri="${M}/view/1"]`).querySelector('svg.mark')).not.toBeNull();
    expect(icon('.row[data-id="folder:elements"]').children).toHaveLength(0);

    document.body.innerHTML = '';
    const filed = await mount(withFolders);
    const business = [...filed.shadowRoot!.querySelectorAll<HTMLElement>('.row.folder')].find((r) => r.querySelector('.label')?.textContent === 'Business')!;
    const paths = () => business.querySelectorAll('.icon svg.mark path').length;
    // Folded, a closed folder; unfolded, an open one.
    expect(paths()).toBe(1);
    business.click();
    await filed.updateComplete;
    expect(paths()).toBe(2);
  });

  it('marks another active view without reading the model again', async () => {
    const el = await mount();
    const provider = vi.fn(contents);
    el.contentsProvider = provider;
    await el.updateComplete;
    provider.mockClear();
    el.activeViewIri = 'urn:another-view';
    await el.updateComplete;
    expect(provider).not.toHaveBeenCalled();
  });

  describe('Filter options (Req 10.18–10.21)', () => {
    const OWNER = customPropertyKey('Owner');
    const $ = <T extends Element = HTMLElement>(el: ModelExplorer, selector: string) => el.shadowRoot!.querySelector<T>(selector);
    const options = async (el: ModelExplorer) => {
      $<HTMLButtonElement>(el, '.filter-options-btn')!.click();
      await el.updateComplete;
      return $(el, '.filter-options')!;
    };
    const tick = async (el: ModelExplorer, selector: string) => {
      $<HTMLInputElement>(el, `.filter-options ${selector} input`)!.click();
      await el.updateComplete;
    };
    const chips = (el: ModelExplorer) => [...el.shadowRoot!.querySelectorAll('.chip .chip-text')].map((c) => c.textContent!.trim());
    const choose = async (el: ModelExplorer, select: HTMLSelectElement, value: string) => {
      select.value = value;
      select.dispatchEvent(new Event('change'));
      await el.updateComplete;
    };

    it('opens under the funnel as a dialog; Done, Esc and a press outside close it, the first two focusing the funnel', async () => {
      const el = await mount();
      const funnel = $<HTMLButtonElement>(el, '.filter-options-btn')!;
      expect(funnel.getAttribute('aria-expanded')).toBe('false');
      const panel = await options(el);
      expect(panel.getAttribute('role')).toBe('dialog');
      expect(funnel.getAttribute('aria-expanded')).toBe('true');
      // The first choice has the focus.
      expect(el.shadowRoot!.activeElement).toBe(panel.querySelector('input'));
      $<HTMLButtonElement>(el, '.filter-options .done')!.click();
      await el.updateComplete;
      await el.updateComplete;
      expect($(el, '.filter-options')).toBeNull();
      expect(el.shadowRoot!.activeElement).toBe(funnel);

      (await options(el)).dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, composed: true }));
      await el.updateComplete;
      expect($(el, '.filter-options')).toBeNull();

      // It stays open while the tree is used — a row pressed, a chip taken away — and closes on a press elsewhere.
      await options(el);
      row(el, `${M}/element/a`).dispatchEvent(new MouseEvent('mousedown', { bubbles: true, composed: true }));
      await el.updateComplete;
      expect($(el, '.filter-options')).not.toBeNull();
      document.body.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
      await el.updateComplete;
      expect($(el, '.filter-options')).toBeNull();
    });

    it('looks for the words where ticked, says so in the placeholder, remembers it, and never nowhere (Req 10.18)', async () => {
      const el = await mount();
      const input = $<HTMLInputElement>(el, '.filter-input')!;
      expect(input.placeholder).toBe('Filter by name, type or IRI…');
      await options(el);
      await tick(el, '[data-look-in="types"]');
      expect(input.placeholder).toBe('Filter by name or IRI…');
      expect(remembered.get('la-gram:explorer-filter-in')).toBe('names,iris');
      // "component" is only in a type's name.
      input.value = 'component';
      input.dispatchEvent(new Event('input'));
      input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
      await el.updateComplete;
      expect(row(el, `${M}/element/a`)).toBeNull();
      await tick(el, '[data-look-in="names"]');
      expect($<HTMLInputElement>(el, '[data-look-in="iris"] input')!.disabled).toBe(true);
      // Reset: where they are looked for by default.
      $<HTMLButtonElement>(el, '.filter-options .reset')!.click();
      await el.updateComplete;
      expect(input.placeholder).toBe('Filter by name, type or IRI…');
      expect(row(el, `${M}/element/a`)).not.toBeNull();
      // Opened again, as last chosen.
      remembered.set('la-gram:explorer-filter-in', 'names,definitions');
      const again = await mount();
      expect($<HTMLInputElement>(again, '.filter-input')!.placeholder).toBe('Filter by name or definition…');
    });

    it('shows only the types ticked, says so with a chip and a count, and takes one away with × or all with Clear (Req 10.19, 10.21)', async () => {
      const el = await mount();
      el.filterFacts = { typeGroups: () => [{ category: 'Business', elements: [{ iri: 'urn:t#Actor' }] }] };
      await options(el);
      // The model's types, under the palette's groups, each with its count.
      expect($(el, '[data-type="urn:t#Actor"]')!.textContent).toContain('Business Actor');
      expect($(el, '[data-type="urn:t#Actor"] .count')!.textContent).toBe('1');
      expect($(el, '[data-type="urn:t#AppComponent"] .count')!.textContent).toBe('2');
      await tick(el, '[data-type="urn:t#Actor"]');
      expect(row(el, `${M}/element/c`)).not.toBeNull();
      expect(row(el, `${M}/element/a`)).toBeNull();
      expect(row(el, `${M}/view/1`)).toBeNull();
      await tick(el, '[data-type="view:catalog"]');
      expect(row(el, `${M}/view/2`)).not.toBeNull();
      expect(chips(el)).toEqual(['Business Actor', 'Catalog views']);
      expect($(el, '.filter-options-btn .badge')!.textContent).toBe('2');
      expect($(el, '.filter-options-btn')!.getAttribute('aria-label')).toBe('Filter options: 2 in force');
      // Elements, ticked: all its types; half ticked while some are.
      const elements = $<HTMLInputElement>(el, '[data-group="elements"] input')!;
      expect(elements.indeterminate).toBe(true);
      await tick(el, '[data-group="elements"]');
      expect(row(el, `${M}/element/a`)).not.toBeNull();
      expect(elements.checked).toBe(true);
      $<HTMLButtonElement>(el, '[data-chip="type:view:catalog"] .chip-remove')!.click();
      await el.updateComplete;
      expect(row(el, `${M}/view/2`)).toBeNull();
      $<HTMLButtonElement>(el, '.chips-clear')!.click();
      await el.updateComplete;
      expect(chips(el)).toEqual([]);
      expect(row(el, `${M}/view/2`)).not.toBeNull();
    });

    it('unfolds the Relationships group, folded at first, while the filter keeps any', async () => {
      const el = await mount();
      expect(row(el, `${M}/rel/1`)).toBeNull();
      el.filterConditions = { types: ['urn:t#Serving'] };
      await el.updateComplete;
      expect(row(el, `${M}/rel/1`)).not.toBeNull();
      el.filterConditions = {};
      await el.updateComplete;
      expect(row(el, `${M}/rel/1`)).toBeNull();
    });

    it('In no view and With findings, as the host reads them (Req 10.19)', async () => {
      const el = await mount();
      const inViews = vi.fn(() => new Set([`${M}/element/a`, `${M}/rel/1`]));
      el.filterFacts = { inViews };
      el.findings = new Set([`${M}/element/b`, `${M}/view/2`]);
      await options(el);
      expect(inViews).not.toHaveBeenCalled();
      await tick(el, '[data-condition="in-no-view"]');
      expect(row(el, `${M}/element/b`)).not.toBeNull();
      expect(row(el, `${M}/element/c`)).not.toBeNull();
      expect(row(el, `${M}/element/a`)).toBeNull();
      // Views are not what it is about.
      expect(row(el, `${M}/view/1`)).toBeNull();
      await tick(el, '[data-condition="with-findings"]');
      expect(row(el, `${M}/element/b`)).not.toBeNull();
      expect(row(el, `${M}/element/c`)).toBeNull();
      // Read once for each time the model is.
      expect(inViews).toHaveBeenCalledTimes(1);
      // New findings show at once.
      el.findings = new Set([`${M}/element/c`]);
      await el.updateComplete;
      expect(row(el, `${M}/element/b`)).toBeNull();
      expect(row(el, `${M}/element/c`)).not.toBeNull();
      expect(chips(el)).toEqual(['In no view', 'With findings']);
    });

    it('a property condition: its property, its test, its value, said in a chip (Req 10.20)', async () => {
      const el = await mount();
      const values = new Map([
        [`${M}/element/a`, new Map([[OWNER, [{ value: 'Shop team', label: 'Shop team' }]]])],
        [`${M}/element/b`, new Map([[OWNER, [{ value: 'Platform team', label: 'Platform team' }]]])],
      ]);
      const read = vi.fn(() => ({
        properties: [
          {
            key: OWNER,
            label: 'Owner',
            iri: 'https://schema.org/additionalProperty',
            customName: 'Owner',
            count: 2,
            values: [
              { value: 'Platform team', label: 'Platform team', count: 1 },
              { value: 'Shop team', label: 'Shop team', count: 1 },
            ],
          },
        ],
        valuesOf: (iri: string) => values.get(iri),
      }));
      el.filterFacts = { properties: read };
      await options(el);
      $<HTMLButtonElement>(el, '.filter-options .add-condition')!.click();
      await el.updateComplete;
      // Said in part, it narrows nothing.
      expect(chips(el)).toEqual([]);
      const property = $<HTMLSelectElement>(el, '.condition-property')!;
      expect([...property.options].map((o) => o.textContent!.trim())).toEqual(['Choose a property…', 'Owner (2)']);
      await choose(el, property, OWNER);
      expect(chips(el)).toEqual(['Owner has a value']);
      expect(row(el, `${M}/element/c`)).toBeNull();
      await choose(el, $<HTMLSelectElement>(el, '.condition-test')!, 'none');
      expect(chips(el)).toEqual(['Owner has no value']);
      expect(row(el, `${M}/element/c`)).not.toBeNull();
      expect(row(el, `${M}/element/a`)).toBeNull();
      await choose(el, $<HTMLSelectElement>(el, '.condition-test')!, 'is');
      const value = $<HTMLSelectElement>(el, '.condition-value')!;
      expect([...value.options].map((o) => o.textContent!.trim())).toEqual(['Choose a value…', 'Platform team (1)', 'Shop team (1)']);
      await choose(el, value, 'Shop team');
      expect(chips(el)).toEqual(['Owner is Shop team']);
      expect(row(el, `${M}/element/a`)).not.toBeNull();
      expect(row(el, `${M}/element/b`)).toBeNull();
      await choose(el, $<HTMLSelectElement>(el, '.condition-test')!, 'contains');
      const text = $<HTMLInputElement>(el, '.condition-text')!;
      text.value = 'team';
      text.dispatchEvent(new Event('input'));
      await el.updateComplete;
      expect(chips(el)).toEqual(['Owner contains “team”']);
      expect(row(el, `${M}/element/b`)).not.toBeNull();
      // The properties are read once for each time the model is.
      expect(read).toHaveBeenCalledTimes(1);
      $<HTMLButtonElement>(el, '.condition-remove')!.click();
      await el.updateComplete;
      expect(chips(el)).toEqual([]);
      expect($(el, '.condition')).toBeNull();
    });

    it("keeps the conditions until another model is opened — or the diagram's search hands over its words (Req 10.21)", async () => {
      let model = contents();
      const el = await mount(() => model);
      el.filterConditions = { types: ['urn:t#Actor'] };
      el.refresh();
      await el.updateComplete;
      expect(chips(el)).toEqual(['Business Actor']);
      model = { ...contents(), model: { iri: 'urn:another', label: 'Another' } };
      el.refresh();
      await el.updateComplete;
      expect(chips(el)).toEqual([]);
      el.filterConditions = { types: ['urn:t#Actor'] };
      await el.focusFilter();
      expect(el.filterConditions.types).toEqual(['urn:t#Actor']);
      await el.focusFilter('web');
      expect(el.filterConditions).toEqual({});
      expect(el.filterQuery).toBe('web');
    });
  });
});
