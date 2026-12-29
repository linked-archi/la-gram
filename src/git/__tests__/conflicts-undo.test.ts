// @vitest-environment jsdom

/**
 * The Conflicts tab after Undo and Redo (Req 18.19).
 *
 * A choice in the tab is one step to undo. Undo and Redo change the model without the tab, so the tab reads again
 * which lines of each conflict the model has. Undo of a choice opens its row again, Redo shows the choice again, and
 * the next choice starts from the lines that the model has then. *Keep it* is the exception. It gives the model that
 * the merge left, so a row asks again when Undo or Redo brings that model back.
 *
 * Each test merges two versions of one model in a mounted app, as *Pull from Git* does, and chooses in the rows of
 * the tab by their buttons. The model has the application components Billing and Portal, the flow Invoices from
 * Billing to Portal, and the flow Payments from Portal to Billing. One test also puts Billing on the diagram.
 */

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Quad } from '@rdfjs/types';
import { OxigraphRdfStore } from '@linked.archi/kernel/rdf-engine/rdf-store.js';
import { languageOf } from '@linked.archi/kernel/rdf-engine/single-valued.js';
import { OxigraphElementManager } from '@linked.archi/kernel/model-manager/element-manager.js';
import { OxigraphRelationshipManager } from '@linked.archi/kernel/model-manager/relationship-manager.js';
import { OxigraphViewManager } from '@linked.archi/kernel/model-manager/view-manager.js';
import { modelQuads } from '@linked.archi/kernel/model-manager/model-queries.js';
import { deleteOverlayChange, newOverlayChange, overlaysOf } from '@linked.archi/kernel/model-manager/overlays.js';
import { quadsOfSnapshot, type MergeResult } from '@linked.archi/kernel/model-manager/model-merge.js';
import { snapshotOf } from '@linked.archi/kernel/model-manager/version-history.js';
import { IRI, langLiteral, nn, triple } from '@linked.archi/kernel/model-manager/vocabulary.js';
import type { App } from '../../app.js';
import type { MountedUi } from '../../ui/mount-ui.js';
import { installJsdomSvgSupport } from '../../ui/__tests__/jsdom-svg-support.js';
import { AM4, mountedApp, settled } from '../../__tests__/split-view-support.js';
import type { ConflictsPanel } from '../conflicts-panel.js';
import { reconcile, type MergeSupport } from '../git-merge.js';
import { CONFLICTS_TAB, startMerging } from '../merge-support.js';

installJsdomSvgSupport();

const EX = 'https://example.org/shop/';
const BILLING = `${EX}billing`;
const PORTAL = `${EX}portal`;
const INVOICES = `${EX}invoices`;
const PAYMENTS = `${EX}payments`;
const COMPONENT = `${AM4}ApplicationComponent`;
const FLOW = `${AM4}Flow`;

let app: App;
let ui: MountedUi;
let dispose: () => void;
let support: MergeSupport;
let panel: ConflictsPanel;
let stop: () => void;
/** A second store with the app's metamodel, in which the versions to merge are made. */
let drafts: OxigraphRdfStore;
let elements: OxigraphElementManager;
let relationships: OxigraphRelationshipManager;
/** The model that both people start from. */
let base: string[];

beforeAll(async () => {
  ({ app, ui, dispose } = await mountedApp());
  ({ support, panel, stop } = startMerging(app, ui));
  const store = app.components.store;
  drafts = new OxigraphRdfStore();
  drafts.addQuads(store.getQuads(null, null, null).filter((q: Quad) => q.graph.termType !== 'DefaultGraph'));
  elements = new OxigraphElementManager(drafts);
  relationships = new OxigraphRelationshipManager(drafts);
  const model = app.session.modelIri!;
  // The app starts with a model and its first diagram. A choice is recorded as a step of the diagram in use.
  base = version(snapshotOf(modelQuads(store)), () => {
    elements.createElement(COMPONENT, model, { iri: BILLING, label: 'Billing' });
    elements.createElement(COMPONENT, model, { iri: PORTAL, label: 'Portal' });
    const flow = { typeIri: FLOW, modelIri: model };
    relationships.createQualifiedRelationship({ ...flow, iri: INVOICES, sourceIri: BILLING, targetIri: PORTAL, label: 'Invoices' });
    relationships.createQualifiedRelationship({ ...flow, iri: PAYMENTS, sourceIri: PORTAL, targetIri: BILLING, label: 'Payments' });
  });
  // Mounting the app loads whole metamodels. The hook has the 60 seconds that it has on CI, so that it also passes
  // on a developer's machine that is busy with something else.
}, 60_000);

afterAll(() => {
  stop();
  dispose();
  drafts.dispose();
});

type Edit = () => void;
/** Returns `from` with the edits made to it, as lines. */
function version(from: readonly string[], ...edits: Edit[]): string[] {
  const before = modelQuads(drafts);
  if (before.length > 0) drafts.removeQuads(before);
  drafts.addQuads(quadsOfSnapshot([...from]));
  for (const edit of edits) edit();
  return snapshotOf(modelQuads(drafts));
}
const remove = (iri: string): Edit => () => relationships.deleteRelationship(iri);
/** Gives a flow a German name beside its English one. */
const nameInGerman =
  (iri: string, name: string): Edit =>
  () =>
    drafts.addQuads([triple(nn(iri), nn(IRI.prefLabel), langLiteral(name, 'de'))]);
/** Deletes an element, and with it the flows that start or end at it. */
const removeElement = (iri: string): Edit => () => elements.deleteElement(iri);
const rename =
  (iri: string, name: string): Edit =>
  () => {
    drafts.removeQuads(drafts.getQuads(nn(iri), nn(IRI.prefLabel)));
    drafts.addQuads([triple(nn(iri), nn(IRI.prefLabel), langLiteral(name))]);
  };

/**
 * Merges Ben's version into Ana's, as *Pull from Git* does it: the app holds Ana's version, the merged model takes
 * its place as one step to undo, and the Conflicts tab shows what is left to choose. `from` is the version that
 * both started from.
 */
async function merge(ana: string[], ben: string[], from: string[] = base): Promise<MergeResult> {
  support.replace(ana);
  await settled();
  const result = reconcile(support, from, ana, ben, 'main');
  support.conflicts(result.conflicts, { branch: 'main', commit: 'abcdef1234567' });
  return result;
}

/** Returns the names of what the app's model has of one type. One with two names shows as `Card payments+Payments`. */
function named(type: string): string[] {
  const model = modelQuads(app.components.store);
  const subjects = model.filter((q) => q.predicate.value === IRI.rdfType && q.object.value === type).map((q) => q.subject.value);
  const namesOf = (subject: string) =>
    model.filter((q) => q.subject.value === subject && q.predicate.value === IRI.prefLabel).map((q) => q.object.value);
  return subjects.map((subject) => namesOf(subject).sort().join('+')).sort();
}
const flows = () => named(FLOW);
const components = () => named(COMPONENT);

const text = (element: Element) => (element.textContent ?? '').replace(/\s+/g, ' ').trim();

/** Returns the row of the Conflicts tab about a flow, an element or a node, by the place of its conflict in the merge. */
async function rowOf(result: MergeResult, concept: string): Promise<Element> {
  await panel.updateComplete;
  const index = result.conflicts.findIndex((conflict) => conflict.subjects.includes(concept));
  return panel.shadowRoot!.querySelectorAll('.conflict')[index]!;
}

/** Presses a button of the row about a flow, an element or a node, by the button's label, such as *Take theirs*. */
async function press(result: MergeResult, concept: string, label: string): Promise<void> {
  const button = [...(await rowOf(result, concept)).querySelectorAll('button')].find((b) => text(b) === label);
  expect(button, `the row has no button ${label}`).toBeDefined();
  button!.click();
}

/**
 * Returns what the row about a flow, an element or a node shows: the label of its pressed button, or `open` while
 * none is pressed. Checks as well that the tab counts the open rows: in what it tells Save to Git, and in the number
 * beside its name.
 */
async function choiceOf(result: MergeResult, concept: string): Promise<string> {
  const row = await rowOf(result, concept);
  const pressed = [...row.querySelectorAll('button')].filter((b) => b.getAttribute('aria-pressed') === 'true').map(text);
  expect(row.classList.contains('chosen')).toBe(pressed.length === 1);
  const open = panel.shadowRoot!.querySelectorAll('.conflict:not(.chosen)').length;
  expect(support.unresolved()).toBe(open);
  expect(ui.workbench.badge(CONFLICTS_TAB)).toBe(open > 0 ? String(open) : undefined);
  return pressed[0] ?? 'open';
}

const undo = () => ui.runCommand({ command: 'undo' });
const redo = () => ui.runCommand({ command: 'redo' });

/** Types in another German name for a flow, as one step of the diagram in use, as an edit in the Properties tab is. */
function typeGermanName(iri: string, name: string): void {
  const store = app.components.store;
  ui.diagramCanvas.recordChange(() => {
    const german = (q: Quad) => q.subject.value === iri && q.predicate.value === IRI.prefLabel && languageOf(q.object) === 'de';
    store.removeQuads(modelQuads(store).filter(german));
    store.addQuads([triple(nn(iri), nn(IRI.prefLabel), langLiteral(name, 'de'))]);
  });
}

describe('the Conflicts tab after Undo and Redo (Req 18.19)', () => {
  describe('Ana names the flow Payments "Card payments", and Ben names it "Online payments"', () => {
    const merged = () => merge(version(base, rename(PAYMENTS, 'Card payments')), version(base, rename(PAYMENTS, 'Online payments')));

    it('opens the row again when the choice is undone, and shows the choice again when it is redone', async () => {
      const m = await merged();
      // Until a side is chosen, the model has the name from before both changes.
      expect([flows(), await choiceOf(m, PAYMENTS)]).toEqual([['Invoices', 'Payments'], 'open']);

      await press(m, PAYMENTS, 'Take theirs');
      expect([flows(), await choiceOf(m, PAYMENTS)]).toEqual([['Invoices', 'Online payments'], 'Take theirs']);

      await undo();
      expect([flows(), await choiceOf(m, PAYMENTS)]).toEqual([['Invoices', 'Payments'], 'open']);
      expect(support.unresolved()).toBe(1);

      await redo();
      expect([flows(), await choiceOf(m, PAYMENTS)]).toEqual([['Invoices', 'Online payments'], 'Take theirs']);
      expect(support.unresolved()).toBe(0);
    });

    it('gives the flow one name when the other side is chosen after Undo', async () => {
      const m = await merged();
      await press(m, PAYMENTS, 'Take theirs');
      await undo();

      await press(m, PAYMENTS, 'Keep mine');
      expect([flows(), await choiceOf(m, PAYMENTS)]).toEqual([['Card payments', 'Invoices'], 'Keep mine']);
    });

    it('takes the same side again after Undo', async () => {
      const m = await merged();
      await press(m, PAYMENTS, 'Take theirs');
      await undo();

      await press(m, PAYMENTS, 'Take theirs');
      expect([flows(), await choiceOf(m, PAYMENTS)]).toEqual([['Invoices', 'Online payments'], 'Take theirs']);
    });

    it('follows Undo and Redo through two choices', async () => {
      const m = await merged();
      await press(m, PAYMENTS, 'Take theirs');
      await press(m, PAYMENTS, 'Keep mine');
      expect([flows(), await choiceOf(m, PAYMENTS)]).toEqual([['Card payments', 'Invoices'], 'Keep mine']);

      await undo();
      expect([flows(), await choiceOf(m, PAYMENTS)]).toEqual([['Invoices', 'Online payments'], 'Take theirs']);
      await undo();
      expect([flows(), await choiceOf(m, PAYMENTS)]).toEqual([['Invoices', 'Payments'], 'open']);
      await redo();
      expect([flows(), await choiceOf(m, PAYMENTS)]).toEqual([['Invoices', 'Online payments'], 'Take theirs']);
      await redo();
      expect([flows(), await choiceOf(m, PAYMENTS)]).toEqual([['Card payments', 'Invoices'], 'Keep mine']);
    });

    it('leaves the row open when the merge itself is undone', async () => {
      const m = await merged();
      // Undo of the merge gives Ana's version, which has her name for the flow. She never chose it in the tab, so
      // the row must not count as chosen: Save to Git would commit her version over Ben's without asking.
      await undo();
      expect([flows(), await choiceOf(m, PAYMENTS)]).toEqual([['Card payments', 'Invoices'], 'open']);
      await redo();
      expect([flows(), await choiceOf(m, PAYMENTS)]).toEqual([['Invoices', 'Payments'], 'open']);

      await press(m, PAYMENTS, 'Take theirs');
      await undo();
      await undo();
      expect([flows(), await choiceOf(m, PAYMENTS)]).toEqual([['Card payments', 'Invoices'], 'open']);
      await redo();
      await redo();
      expect([flows(), await choiceOf(m, PAYMENTS)]).toEqual([['Invoices', 'Online payments'], 'Take theirs']);
    });
  });

  describe('Ana gives the flow Payments the German name "Zahlungen", and Ben gives it "Bezahlung"', () => {
    const merged = () => merge(version(base, nameInGerman(PAYMENTS, 'Zahlungen')), version(base, nameInGerman(PAYMENTS, 'Bezahlung')));

    it('opens the row again when the choice is undone, although the flow has its English name all along', async () => {
      const m = await merged();
      // The flow had no German name before, so the model has none until a side is chosen. The English name is no
      // part of the conflict.
      expect([flows(), await choiceOf(m, PAYMENTS)]).toEqual([['Invoices', 'Payments'], 'open']);

      await press(m, PAYMENTS, 'Take theirs');
      expect([flows(), await choiceOf(m, PAYMENTS)]).toEqual([['Bezahlung+Payments', 'Invoices'], 'Take theirs']);
      await undo();
      expect([flows(), await choiceOf(m, PAYMENTS)]).toEqual([['Invoices', 'Payments'], 'open']);
      await redo();
      expect([flows(), await choiceOf(m, PAYMENTS)]).toEqual([['Bezahlung+Payments', 'Invoices'], 'Take theirs']);
    });

    it('keeps the choice when another German name is typed in by hand afterwards', async () => {
      const m = await merged();
      await press(m, PAYMENTS, 'Take theirs');

      // The model has neither side's German name now, as before the choice. But it has another one, so this is
      // not the choice undone, and the row does not ask again.
      typeGermanName(PAYMENTS, 'Zahlungseingang');
      expect([flows(), await choiceOf(m, PAYMENTS)]).toEqual([['Invoices', 'Payments+Zahlungseingang'], 'Take theirs']);
    });
  });

  describe('Ana deletes the flow Invoices, which Ben names "Invoices and reminders", and each gives Payments another name', () => {
    const merged = () =>
      merge(
        version(base, remove(INVOICES), rename(PAYMENTS, 'Card payments')),
        version(base, rename(INVOICES, 'Invoices and reminders'), rename(PAYMENTS, 'Online payments')),
      );

    it('opens the row again when Delete it is undone, and deletes the flow when Delete it is pressed again', async () => {
      const m = await merged();
      // Until a side is chosen, the model keeps the deleted flow, with Ben's name for it.
      expect([flows(), await choiceOf(m, INVOICES)]).toEqual([['Invoices and reminders', 'Payments'], 'open']);

      await press(m, INVOICES, 'Delete it');
      expect([flows(), await choiceOf(m, INVOICES)]).toEqual([['Payments'], 'Delete it']);

      await undo();
      expect([flows(), await choiceOf(m, INVOICES)]).toEqual([['Invoices and reminders', 'Payments'], 'open']);

      await press(m, INVOICES, 'Delete it');
      expect([flows(), await choiceOf(m, INVOICES)]).toEqual([['Payments'], 'Delete it']);
    });

    it('keeps the choice Keep it while the choice of another row is undone', async () => {
      const m = await merged();
      const state = async () => [flows(), await choiceOf(m, INVOICES), await choiceOf(m, PAYMENTS)];
      // Keep it changes nothing in the model, which keeps the flow until a side is chosen. So it is no step to undo.
      await press(m, INVOICES, 'Keep it');
      await press(m, PAYMENTS, 'Take theirs');
      expect(await state()).toEqual([['Invoices and reminders', 'Online payments'], 'Keep it', 'Take theirs']);

      await undo();
      expect(await state()).toEqual([['Invoices and reminders', 'Payments'], 'Keep it', 'open']);
    });

    it('opens the row again when Delete it is undone after Keep it', async () => {
      const m = await merged();
      await press(m, INVOICES, 'Keep it');
      await press(m, INVOICES, 'Delete it');
      expect([flows(), await choiceOf(m, INVOICES)]).toEqual([['Payments'], 'Delete it']);

      // The model has again what the merge left, which is also what Keep it gives. The model cannot tell the two
      // apart, so the row asks again.
      await undo();
      expect([flows(), await choiceOf(m, INVOICES)]).toEqual([['Invoices and reminders', 'Payments'], 'open']);
    });

    it('opens the row again when Keep it is redone after Delete it', async () => {
      const m = await merged();
      await press(m, INVOICES, 'Delete it');
      await press(m, INVOICES, 'Keep it');
      expect([flows(), await choiceOf(m, INVOICES)]).toEqual([['Invoices and reminders', 'Payments'], 'Keep it']);

      await undo();
      expect([flows(), await choiceOf(m, INVOICES)]).toEqual([['Payments'], 'Delete it']);

      // Redo of Keep it gives the same model as Undo of Delete it, which is the model that the merge left. The row
      // cannot tell which of the two happened, so it asks again after both.
      await redo();
      expect([flows(), await choiceOf(m, INVOICES)]).toEqual([['Invoices and reminders', 'Payments'], 'open']);
    });
  });

  describe('Ana deletes Billing and renames Portal, and Ben deletes Portal and renames Billing', () => {
    // Each deletion takes the two flows with it, so the lines of the flows belong to both conflicts.
    const merged = () =>
      merge(
        version(base, removeElement(BILLING), rename(PORTAL, 'Customer portal')),
        version(base, removeElement(PORTAL), rename(BILLING, 'Billing and dunning')),
      );

    it('opens each row again when its Delete it is undone, although both conflicts have the lines of the flows', async () => {
      const m = await merged();
      const state = async () => [components(), flows(), await choiceOf(m, BILLING), await choiceOf(m, PORTAL)];
      expect(m.conflicts.map((conflict) => conflict.kind)).toEqual(['deleted', 'deleted']);
      expect(await state()).toEqual([['Billing and dunning', 'Customer portal'], ['Invoices', 'Payments'], 'open', 'open']);

      await press(m, BILLING, 'Delete it');
      expect(await state()).toEqual([['Customer portal'], [], 'Delete it', 'open']);
      await press(m, PORTAL, 'Delete it');
      expect(await state()).toEqual([[], [], 'Delete it', 'Delete it']);

      // Undo brings back Portal alone. The flows stay away, because they went with Billing.
      await undo();
      expect(await state()).toEqual([['Customer portal'], [], 'Delete it', 'open']);
      await undo();
      expect(await state()).toEqual([['Billing and dunning', 'Customer portal'], ['Invoices', 'Payments'], 'open', 'open']);

      await redo();
      expect(await state()).toEqual([['Customer portal'], [], 'Delete it', 'open']);
      await redo();
      expect(await state()).toEqual([[], [], 'Delete it', 'Delete it']);
    });

    it.each([
      { changed: BILLING, other: PORTAL, kept: 'Billing and dunning' },
      { changed: PORTAL, other: BILLING, kept: 'Customer portal' },
    ])('leaves the flows out when Delete it is changed to Keep it for one element only: $kept', async ({ changed, other, kept }) => {
      const m = await merged();
      const state = async () => [components(), flows(), await choiceOf(m, changed), await choiceOf(m, other)];
      await press(m, BILLING, 'Delete it');
      await press(m, PORTAL, 'Delete it');

      // The other element is still deleted, so a flow would come back without one of its ends.
      await press(m, changed, 'Keep it');
      expect(await state()).toEqual([[kept], [], 'Keep it', 'Delete it']);
      await undo();
      expect(await state()).toEqual([[], [], 'Delete it', 'Delete it']);
      // Redo of Keep it gives what the merge left of this element, so its row asks again.
      await redo();
      expect(await state()).toEqual([[kept], [], 'open', 'Delete it']);

      // The flows come back with the second end.
      await press(m, changed, 'Keep it');
      await press(m, other, 'Keep it');
      expect(await state()).toEqual([['Billing and dunning', 'Customer portal'], ['Invoices', 'Payments'], 'Keep it', 'Keep it']);
    });
  });

  describe('Ana names Billing "Billing and dunning", and Ben deletes it', () => {
    const merged = () => merge(version(base, rename(BILLING, 'Billing and dunning')), version(base, removeElement(BILLING)));

    it('keeps the choice Keep it when a flow of Billing is deleted afterwards', async () => {
      const m = await merged();
      await press(m, BILLING, 'Delete it');
      await press(m, BILLING, 'Keep it');
      ui.diagramCanvas.recordChange(() => app.components.relationshipManager.deleteRelationship(INVOICES));
      expect([components(), flows(), await choiceOf(m, BILLING)]).toEqual([['Billing and dunning', 'Portal'], ['Payments'], 'Keep it']);
    });

    it('opens the row when Billing is made again under another name after Delete it', async () => {
      const m = await merged();
      await press(m, BILLING, 'Delete it');
      ui.diagramCanvas.recordChange(() => {
        app.components.elementManager.createElement(COMPONENT, app.session.modelIri!, { iri: BILLING, label: 'Dunning' });
      });
      expect([components(), flows(), await choiceOf(m, BILLING)]).toEqual([['Dunning', 'Portal'], [], 'open']);
    });

    it('opens the row when Undo of Delete it brings back Billing without its flows', async () => {
      const m = await merged();
      const state = async () => [components(), flows(), await choiceOf(m, BILLING)];
      expect(await state()).toEqual([['Billing and dunning', 'Portal'], ['Invoices', 'Payments'], 'open']);
      await press(m, BILLING, 'Delete it');
      expect(await state()).toEqual([['Portal'], [], 'Delete it']);

      // Somebody else in the room deletes Portal. Both flows ended there, so Undo leaves them out.
      app.components.elementManager.deleteElement(PORTAL);
      await undo();
      expect(await state()).toEqual([['Billing and dunning'], [], 'open']);

      await redo();
      expect(await state()).toEqual([[], [], 'Delete it']);
      await undo();
      await press(m, BILLING, 'Delete it');
      expect(await state()).toEqual([[], [], 'Delete it']);
    });
  });

  describe('Ana deletes the overlay Team workshop, and Ben moves two notes of the overlay Board into it', () => {
    it('opens the row when Undo of Delete it brings back the overlay without one of the notes', async () => {
      const views = new OxigraphViewManager(drafts);
      const diagram = app.session.activeViewIri!;
      let workshop = '';
      let board = '';
      let notes: string[] = [];
      const from = version(base, () => {
        const overlays = ['Team workshop', 'Board'].map((name) => {
          const { iri, add } = newOverlayChange(drafts, app.session.modelIri!, name);
          drafts.addQuads(add);
          return iri;
        });
        [workshop, board] = overlays as [string, string];
        const bounds = { x: 100, y: 100, width: 120, height: 60 };
        notes = ['Ask the board', 'Budget'].map((text) => views.addFigure(diagram, { kind: 'note', text, bounds, overlay: board }));
      });
      const deleteWorkshop: Edit = () => {
        const { remove: gone, add } = deleteOverlayChange(drafts, views, workshop);
        drafts.removeQuads(gone);
        drafts.addQuads(add);
      };
      const m = await merge(version(from, deleteWorkshop), version(from, () => views.setOverlay(diagram, notes, workshop)), from);
      const store = app.components.store;
      const state = async () => [
        overlaysOf(store).map(({ name }) => name),
        notes.flatMap((note) => store.getQuads(nn(note), nn(IRI.inOverlay)).map(({ object }) => object.value)),
        await choiceOf(m, workshop),
      ];
      expect(await state()).toEqual([['Board', 'Team workshop'], [workshop, workshop], 'open']);
      // Delete it puts the notes back where Ben took them from.
      await press(m, workshop, 'Delete it');
      expect(await state()).toEqual([['Board'], [board, board], 'Delete it']);

      // Somebody else in the room deletes the first note, so Undo brings back the overlay with the second one alone.
      app.components.viewManager.removeElementFromView(diagram, notes[0]!);
      await undo();
      expect(await state()).toEqual([['Board', 'Team workshop'], [workshop], 'open']);
      // Redo deletes the overlay again. Only the second note is in Board, unlike after the choice.
      await redo();
      expect(await state()).toEqual([['Board'], [board], 'Delete it']);
    });
  });

  describe('Ana moves Billing to the right on the diagram, and Ben moves it down', () => {
    it('puts Billing back where it was when the choice is undone, and opens the row again', async () => {
      const views = new OxigraphViewManager(drafts);
      const diagram = app.session.activeViewIri!;
      const size = { width: 120, height: 55 };
      let node = '';
      const placed = version(base, () => {
        node = views.addElementToView(diagram, BILLING, { x: 100, y: 100, ...size });
      });
      const movedTo = (x: number, y: number): Edit => () => views.updateNodeBounds(diagram, BILLING, { x, y, ...size });
      const m = await merge(version(placed, movedTo(300, 100)), version(placed, movedTo(100, 400)), placed);
      const position = () => {
        const { x, y } = app.components.viewManager.getNode(diagram, BILLING)!.bounds;
        return `${x},${y}`;
      };
      expect(m.conflicts.map((conflict) => conflict.kind)).toEqual(['bounds']);
      expect([position(), await choiceOf(m, node)]).toEqual(['100,100', 'open']);

      await press(m, node, 'Take theirs');
      expect([position(), await choiceOf(m, node)]).toEqual(['100,400', 'Take theirs']);
      await undo();
      expect([position(), await choiceOf(m, node)]).toEqual(['100,100', 'open']);
      await redo();
      expect([position(), await choiceOf(m, node)]).toEqual(['100,400', 'Take theirs']);
    });
  });
});
