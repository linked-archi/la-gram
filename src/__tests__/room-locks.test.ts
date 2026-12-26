// @vitest-environment jsdom
/**
 * The lock in the window (Req 7.9): each action that moves, resizes, deletes, re-routes or retypes something asks
 * one check first, and is refused whole, with the reason, when somebody else in the room has part of what it would
 * change selected. The locks are given to the window as the rooms module gives them, from what the others publish.
 * `tests/browser/rooms.spec.ts` has the same with two windows in a room and a real pointer.
 */
import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from 'vitest';
import { DataFactory } from 'n3';
import { IRI } from '@linked.archi/kernel/model-manager/vocabulary.js';
import type { App } from '../app.js';
import type { MountedUi } from '../ui/mount-ui.js';
import { installJsdomSvgSupport } from '../ui/__tests__/jsdom-svg-support.js';
import { NO_LOCKS, locksOf } from '../ui/locks.js';
import { AM4, dialogs, mountedApp, settled } from './split-view-support.js';

installJsdomSvgSupport();

interface Drawn {
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
  waypoints?: Array<{ x: number; y: number }>;
  parent?: Drawn;
  businessObject?: { iri?: string; typeIri?: string };
}

let app: App;
let ui: MountedUi;
let dispose: () => void;
/** The view in use, and a second view that nobody of this window has open. */
let main: string;
let other: string;
/** A group with one element drawn inside it. */
let group: string;
let inside: string;
/** Two elements and the relationship between them, which has no name. */
let orders: string;
let billing: string;
let serves: string;
/** An element with no relationship, away from the others. */
let stock: string;

const service = <T>(name: string): T => (ui.diagramCanvas.getDiagram() as unknown as { get(name: string): T }).get(name);
const drawn = (iri: string): Drawn => {
  const found = service<{ getAll(): Drawn[] }>('elementRegistry')
    .getAll()
    .find((element) => element.businessObject?.iri === iri);
  if (!found) throw new Error(`nothing drawn for ${iri}`);
  return found;
};
const said = (): string[] => vi.mocked(dialogs.toast).mock.calls.map(([message]) => String(message));
/** The others in the room: Ana, with these selected and this view open. */
const anaHas = (selection: string[], viewIri: string = main): void => ui.setLocks(locksOf([{ user: { name: 'Ana' }, viewIri, selection }]));
const hasElement = (iri: string): boolean =>
  app.components.store.getQuads(DataFactory.namedNode(iri), DataFactory.namedNode(IRI.rdfType), null).length > 0;
const hasRelationship = (iri: string): boolean => app.components.relationshipManager.getRelationship?.(iri) !== undefined;
const placedIn = (view: string, iri: string): boolean => app.components.viewManager.getNodes(view).some((node) => node.elementIri === iri);
const boundsOf = (iri: string) => app.components.viewManager.getNode(main, iri)?.bounds;
const treeAction = (action: string, iri: string, kind: string) =>
  ui.modelExplorer.dispatchEvent(new CustomEvent('explorer-action', { detail: { action, iri, kind } }));

beforeAll(async () => {
  ({ app, ui, dispose } = await mountedApp());
  const { elementManager, relationshipManager, viewManager, eventBus } = app.components;
  const model = app.session.modelIri!;
  main = app.session.activeViewIri!;
  const element = (label: string, bounds: { x: number; y: number; width: number; height: number }): string => {
    const iri = elementManager.createElement(`${AM4}ApplicationComponent`, model, { label }).value;
    viewManager.addElementToView(main, iri, bounds);
    return iri;
  };
  group = element('Back office', { x: 43, y: 47, width: 300, height: 200 });
  inside = element('Ledger', { x: 83, y: 107, width: 120, height: 55 });
  viewManager.setNodeParent!(main, inside, group);
  orders = element('Orders', { x: 403, y: 47, width: 120, height: 55 });
  billing = element('Billing', { x: 643, y: 187, width: 120, height: 55 });
  serves = relationshipManager.createQualifiedRelationship!({ typeIri: `${AM4}Serving`, sourceIri: orders, targetIri: billing }).iri;
  viewManager.addRelationshipToView(main, serves);
  stock = element('Stock', { x: 403, y: 307, width: 120, height: 55 });
  other = viewManager.createView('Diagram', undefined, { label: 'Deployment', modelIri: model }).value;
  eventBus.emit('model-changed', { origin: 'test' });
  await settled();
}, 60_000);

afterAll(() => dispose());

beforeEach(() => {
  ui.setLocks(NO_LOCKS);
  ui.diagramCanvas.selectIris([]);
  vi.mocked(dialogs.toast).mockClear();
  vi.mocked(dialogs.confirm).mockClear();
  vi.mocked(dialogs.confirm).mockImplementation(async () => true);
  vi.mocked(dialogs.form).mockClear();
});

describe('the lock that a selection puts on something in a room (Req 7.9)', () => {
  it('starts from a diagram that draws the group with its element inside, and the relationship as a line', () => {
    expect(drawn(inside).parent).toBe(drawn(group));
    expect(drawn(serves).waypoints).toBeDefined();
  });

  describe('a deletion from the model', () => {
    it('is refused before it asks, with who has the element selected', async () => {
      anaHas([billing]);
      expect(await ui.diagramCanvas.deleteFromModel(billing)).toBe(false);
      expect(dialogs.confirm).not.toHaveBeenCalled();
      expect(said()).toEqual(['Ana has "Billing" selected.']);
      expect(hasElement(billing)).toBe(true);
    });

    it('is refused after it has asked, when somebody selects the element while it asks', async () => {
      vi.mocked(dialogs.confirm).mockImplementation(async () => {
        anaHas([billing]);
        return true;
      });
      expect(await ui.diagramCanvas.deleteFromModel(billing)).toBe(false);
      expect(dialogs.confirm).toHaveBeenCalledTimes(1);
      expect(said()).toEqual(['Ana has "Billing" selected.']);
      expect(hasElement(billing)).toBe(true);
    });

    it('is refused from the model tree as well', async () => {
      anaHas([billing]);
      treeAction('delete-from-model', billing, 'element');
      await settled();
      expect(said()).toEqual(['Ana has "Billing" selected.']);
      expect(hasElement(billing)).toBe(true);
    });

    it('is refused for an element whose relationship somebody has selected, which is named by its ends', async () => {
      anaHas([serves]);
      expect(await ui.diagramCanvas.deleteFromModel(orders)).toBe(false);
      expect(said()).toEqual(['Ana has "Orders → Billing" selected.']);
      expect([hasElement(orders), hasRelationship(serves)]).toEqual([true, true]);
    });

    it('is refused for a group that holds a selected element on this diagram', async () => {
      anaHas([inside]);
      expect(await ui.diagramCanvas.deleteFromModel(group)).toBe(false);
      expect(said()).toEqual(['Ana has "Ledger" selected.']);
      expect(hasElement(group)).toBe(true);
    });

    it('is refused for a relationship that somebody has selected', async () => {
      anaHas([serves]);
      expect(await ui.diagramCanvas.deleteFromModel(serves)).toBe(false);
      expect(hasRelationship(serves)).toBe(true);
    });
  });

  describe('a deletion from the view', () => {
    const removeSelection = () => service<{ trigger(action: string): unknown }>('editorActions').trigger('removeSelection');
    const pressDelete = () => {
      const bound = service<{ getBinding(): EventTarget }>('keyboard').getBinding();
      bound.dispatchEvent(new KeyboardEvent('keydown', { key: 'Delete', bubbles: true, cancelable: true }));
    };

    it('is refused for the selected element, from the canvas', () => {
      anaHas([stock]);
      ui.diagramCanvas.deleteFromCanvas(stock);
      expect(said()).toEqual(['Ana has "Stock" selected.']);
      expect(placedIn(main, stock)).toBe(true);
    });

    it('is refused for the group that the selected element is in', () => {
      anaHas([inside]);
      ui.diagramCanvas.deleteFromCanvas(group);
      expect(said()).toEqual(['Ana has "Ledger" selected.']);
      expect([placedIn(main, group), placedIn(main, inside)]).toEqual([true, true]);
    });

    it('is refused for an element whose line somebody has selected', () => {
      anaHas([serves]);
      ui.diagramCanvas.deleteFromCanvas(billing);
      expect(said()).toEqual(['Ana has "Orders → Billing" selected.']);
      expect(placedIn(main, billing)).toBe(true);
      expect(app.components.viewManager.getLinks(main).some((link) => link.relationshipIri === serves)).toBe(true);
    });

    it('is refused for the Delete key, which says why once', () => {
      anaHas([inside]);
      ui.diagramCanvas.selectIris([group]);
      vi.mocked(dialogs.toast).mockClear();
      pressDelete();
      expect(said()).toEqual(['Ana has "Ledger" selected.']);
      expect([placedIn(main, group), placedIn(main, inside)]).toEqual([true, true]);
    });

    it('is refused by the rule that the Delete key asks', () => {
      anaHas([inside]);
      ui.diagramCanvas.selectIris([group]);
      removeSelection();
      expect(placedIn(main, group)).toBe(true);
    });

    it('goes ahead for what nobody else has selected', () => {
      anaHas([billing]);
      const view = app.session.activeViewIri!;
      const spare = app.components.elementManager.createElement(`${AM4}ApplicationComponent`, app.session.modelIri!, { label: 'Spare' }).value;
      ui.diagramCanvas.recordChange(() => app.components.viewManager.addElementToView(view, spare, { x: 643, y: 307, width: 120, height: 55 }));
      ui.diagramCanvas.selectIris([spare]);
      vi.mocked(dialogs.toast).mockClear();
      pressDelete();
      expect(said()).toEqual([]);
      expect(placedIn(main, spare)).toBe(false);
    });
  });

  describe('a drag', () => {
    const rules = () => service<{ allowed(action: string, context: unknown): unknown }>('rules');
    const fire = (event: string, payload: unknown) => service<{ fire(event: string, payload: unknown): unknown }>('eventBus').fire(event, payload);

    it('of the group that the selected element is in is refused by the rule, and says why once at its start', () => {
      anaHas([inside]);
      expect(rules().allowed('elements.move', { shapes: [drawn(group)] })).toBe(false);
      expect(said()).toEqual([]);
      expect(fire('shape.move.start', { shape: drawn(group), context: {} })).toBe(false);
      expect(said()).toEqual(['Ana has "Ledger" selected.']);
    });

    it('says why at its end, when somebody selected the element after it started', () => {
      anaHas([stock]);
      expect(fire('shape.move.end', { shape: drawn(stock), context: { shapes: [drawn(stock)], delta: { x: 40, y: 0 }, canExecute: true } })).toBe(false);
      expect(said()).toEqual(['Ana has "Stock" selected.']);
      expect(boundsOf(stock)).toMatchObject({ x: 403, y: 307 });
    });

    it('of a resize handle, a bend and a segment of a line is refused with the reason', () => {
      anaHas([stock, serves]);
      expect(rules().allowed('shape.resize', { shape: drawn(stock) })).toBe(false);
      expect(fire('resize.start', { shape: drawn(stock), context: { shape: drawn(stock) } })).toBe(false);
      expect(rules().allowed('connection.updateWaypoints', { connection: drawn(serves) })).toBe(false);
      expect(rules().allowed('connection.reconnect', { connection: drawn(serves) })).toBe(false);
      expect(fire('bendpoint.move.end', { connection: drawn(serves), context: { connection: drawn(serves), allowed: true } })).toBe(false);
      expect(fire('connectionSegment.move.start', { connection: drawn(serves), context: { connection: drawn(serves) } })).toBe(false);
      expect(said()).toEqual(['Ana has "Stock" selected.', 'Ana has "Orders → Billing" selected.', 'Ana has "Orders → Billing" selected.']);
    });

    it('of an element is allowed while somebody has only its line selected: the line follows', () => {
      anaHas([serves]);
      expect(rules().allowed('elements.move', { shapes: [drawn(billing)] })).not.toBe(false);
    });

    it('into a group is refused when the line between the two, which the nesting would replace, is selected', () => {
      anaHas([serves]);
      expect(rules().allowed('elements.move', { shapes: [drawn(billing)], target: drawn(orders) })).toBe(false);
      expect(rules().allowed('elements.move', { shapes: [drawn(billing)], target: drawn(group) })).not.toBe(false);
    });
  });

  describe('an arrange option', () => {
    it('is refused whole, where one of the elements that it would move is selected', () => {
      anaHas([stock]);
      const before = [boundsOf(stock), boundsOf(orders)];
      expect(ui.diagramCanvas.alignToGrid('both', 20, true)).toBeUndefined();
      expect(said()).toEqual(['Ana has "Stock" selected.']);
      expect([boundsOf(stock), boundsOf(orders)]).toEqual(before);
    });

    it('is refused for the group that the selected element is in', () => {
      anaHas([inside]);
      ui.diagramCanvas.selectIris([group]);
      vi.mocked(dialogs.toast).mockClear();
      expect(ui.diagramCanvas.alignToGrid('both', 20)).toBeUndefined();
      expect(said()).toEqual(['Ana has "Ledger" selected.']);
    });

    it('says nothing more through the toolbar than the reason', () => {
      anaHas([stock]);
      ui.canvasToolbar.dispatchEvent(new CustomEvent('arrange-quick', { detail: { action: 'align-to-grid' } }));
      expect(said()).toEqual(['Ana has "Stock" selected.']);
    });

    it('is refused for a selected line that it would route again', () => {
      anaHas([serves]);
      ui.diagramCanvas.selectIris([serves]);
      vi.mocked(dialogs.toast).mockClear();
      // Billing is lower than Orders, so this shape gives the straight line a bend.
      expect(ui.diagramCanvas.shapeLines('horizontal-first')).toBeUndefined();
      expect(said()).toEqual(['Ana has "Orders → Billing" selected.']);
    });

    it('is refused for the drawing order of a selected element', () => {
      anaHas([stock]);
      ui.diagramCanvas.selectIris([stock]);
      vi.mocked(dialogs.toast).mockClear();
      expect(ui.diagramCanvas.reorderSelection('front')).toBeUndefined();
      expect(said()).toEqual(['Ana has "Stock" selected.']);
    });

    it('goes ahead where nobody has anything selected that it would change', () => {
      anaHas([billing]);
      ui.diagramCanvas.selectIris([stock]);
      vi.mocked(dialogs.toast).mockClear();
      expect(ui.diagramCanvas.alignToGrid('both', 20)).toBe(1);
      expect(boundsOf(stock)).toMatchObject({ x: 400, y: 300 });
      expect(said()).toEqual([]);
    });
  });

  describe('Arrange view…', () => {
    const arrangeView = async () => {
      ui.canvasToolbar.dispatchEvent(new CustomEvent('arrange-view'));
      // The dialog, then the layout, each a task or more.
      for (let i = 0; i < 20; i++) await settled();
    };

    it('is refused before it asks, where the view has a selected element', async () => {
      anaHas([stock]);
      await arrangeView();
      expect(dialogs.form).not.toHaveBeenCalled();
      expect(said()).toEqual(['Ana has "Stock" selected.']);
    });

    it('is refused after it has asked, when somebody selects an element while it asks', async () => {
      const before = boundsOf(orders);
      vi.mocked(dialogs.form).mockImplementationOnce(async () => {
        anaHas([orders]);
        return { direction: 'DOWN', spacing: 'normal' };
      });
      await arrangeView();
      expect(dialogs.form).toHaveBeenCalledTimes(1);
      expect(said()).toEqual(['Ana has "Orders" selected.']);
      expect(boundsOf(orders)).toEqual(before);
    });
  });

  describe('a change of type', () => {
    it('is refused for an element that somebody has selected', async () => {
      anaHas([stock]);
      expect(await ui.diagramCanvas.retypeElement(stock, `${AM4}ApplicationInterface`)).toBe(false);
      expect(said()).toEqual(['Ana has "Stock" selected.']);
      expect(drawn(stock).businessObject?.typeIri).toBe(`${AM4}ApplicationComponent`);
      // The same change goes ahead once Ana has selected something else.
      anaHas([billing]);
      expect(await ui.diagramCanvas.retypeElement(stock, `${AM4}ApplicationInterface`)).toBe(true);
      expect(drawn(stock).businessObject?.typeIri).toBe(`${AM4}ApplicationInterface`);
      await ui.runCommand({ command: 'undo' });
    });

    it('is refused for a relationship that somebody has selected', () => {
      const choice = ui.diagramCanvas.relationshipTypeChoices(serves).find((candidate) => candidate.iri !== `${AM4}Serving`);
      expect(choice).toBeDefined();
      anaHas([serves]);
      expect(ui.diagramCanvas.retypeRelationship(serves, choice!.iri)).toBe(false);
      expect(said()).toEqual(['Ana has "Orders → Billing" selected.']);
      expect(app.components.relationshipManager.getRelationship?.(serves)?.classIri).toBe(`${AM4}Serving`);
    });
  });

  describe('Delete view', () => {
    it('asks with the names of the people who have the view open, and deletes it when that is confirmed', async () => {
      const view = app.components.viewManager.createView('Diagram', undefined, { label: 'Scratch', modelIri: app.session.modelIri! }).value;
      anaHas([], view);
      treeAction('delete-view', view, 'view');
      await settled();
      expect(vi.mocked(dialogs.confirm).mock.calls.map(([title, message]) => [title, message])).toEqual([
        ['Delete view', 'Delete the view "Scratch"? Ana has it open. The elements and relationships it shows stay in the model.'],
      ]);
      expect(app.components.viewManager.getView(view)).toBeUndefined();
    });

    it('asks once more when somebody opens the view while it asks', async () => {
      const view = app.components.viewManager.createView('Diagram', undefined, { label: 'Scratch', modelIri: app.session.modelIri! }).value;
      vi.mocked(dialogs.confirm).mockImplementationOnce(async () => {
        anaHas([], view);
        return true;
      });
      treeAction('delete-view', view, 'view');
      await settled();
      await settled();
      expect(vi.mocked(dialogs.confirm).mock.calls.map(([, message]) => message)).toEqual([
        'Delete the view "Scratch"? The elements and relationships it shows stay in the model.',
        'Delete the view "Scratch"? Ana has it open. The elements and relationships it shows stay in the model.',
      ]);
      expect(app.components.viewManager.getView(view)).toBeUndefined();
    });

    it('is refused for a view that somebody has selected', async () => {
      anaHas([other]);
      treeAction('delete-view', other, 'view');
      await settled();
      expect(dialogs.confirm).not.toHaveBeenCalled();
      expect(said()).toEqual(['Ana has "Deployment" selected.']);
      expect(app.components.viewManager.getView(other)).toBeDefined();
    });

    it('does not count what is drawn in the view: whoever has it selected has the view open', async () => {
      const view = app.components.viewManager.createView('Diagram', undefined, { label: 'Scratch', modelIri: app.session.modelIri! }).value;
      app.components.viewManager.addElementToView(view, stock, { x: 40, y: 40, width: 120, height: 55 });
      anaHas([stock], view);
      treeAction('delete-view', view, 'view');
      await settled();
      expect(said()).toEqual([]);
      expect(app.components.viewManager.getView(view)).toBeUndefined();
      expect(hasElement(stock)).toBe(true);
    });
  });

  describe('what the lock does not hold', () => {
    it('lets the neighbour of a selected element be deleted from the model', async () => {
      const model = app.session.modelIri!;
      const neighbour = app.components.elementManager.createElement(`${AM4}ApplicationComponent`, model, { label: 'Neighbour' }).value;
      app.components.relationshipManager.createQualifiedRelationship!({ typeIri: `${AM4}Serving`, sourceIri: neighbour, targetIri: stock });
      anaHas([stock]);
      expect(await ui.diagramCanvas.deleteFromModel(neighbour)).toBe(true);
      expect([hasElement(neighbour), hasElement(stock)]).toEqual([false, true]);
      expect(said()).toEqual([]);
    });

    it('lets Undo take back an earlier move of an element that somebody has selected since', async () => {
      const before = boundsOf(orders);
      ui.diagramCanvas.selectIris([orders]);
      expect(ui.diagramCanvas.alignToGrid('both', 20)).toBe(1);
      expect(boundsOf(orders)).not.toEqual(before);
      anaHas([orders]);
      await ui.runCommand({ command: 'undo' });
      expect(boundsOf(orders)).toEqual(before);
    });
  });

  it('takes an element out of a catalog only when nobody else has it selected', () => {
    const catalog = ui.panes()[0]!.element.querySelector('catalog-view') as unknown as { mayRemove(iri: string): boolean };
    anaHas([stock]);
    expect(catalog.mayRemove(stock)).toBe(false);
    expect(said()).toEqual(['Ana has "Stock" selected.']);
    expect(catalog.mayRemove(billing)).toBe(true);
  });

  it('marks what the others have selected in every pane, and refuses in a pane opened later too', async () => {
    anaHas([stock]);
    await ui.split('side-by-side');
    const marker = (canvas: { getDiagram(): unknown }) => {
      const diagram = canvas.getDiagram() as { get(name: string): unknown };
      const registry = diagram.get('elementRegistry') as { getAll(): Drawn[] };
      const djs = diagram.get('canvas') as { hasMarker(element: unknown, marker: string): boolean };
      return registry.getAll().filter((element) => element.businessObject?.iri === stock).map((shape) => djs.hasMarker(shape, 'la-locked'));
    };
    expect(ui.panes().map((pane) => marker(pane.canvas))).toEqual([[true], [true]]);
    for (const pane of ui.panes()) {
      vi.mocked(dialogs.toast).mockClear();
      pane.canvas.deleteFromCanvas(stock);
      expect(said()).toEqual(['Ana has "Stock" selected.']);
    }
    expect(placedIn(main, stock)).toBe(true);
    ui.setLocks(NO_LOCKS);
    expect(ui.panes().map((pane) => marker(pane.canvas))).toEqual([[false], [false]]);
    ui.closeOtherPanes();
  });
});
