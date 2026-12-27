// @vitest-environment jsdom

/**
 * Answers in the Conflicts tab when two conflicts share a relationship's plain triple (key design decision 161).
 *
 * Two flows from Billing to Portal, Invoices and Payments, both reify one plain triple, `billing flowsTo portal`. The
 * model has that triple exactly while one of its relationships reifies it. When a merge leaves a conflict on each
 * flow, whether the triple stays depends on both answers, so neither answer's own lines decide it.
 *
 * Each test merges two versions of one model in a mounted app, as *Pull* does, and answers the rows of the Conflicts
 * tab by their buttons. After every answer the model has to be the one that the kernel's `applyChoice` gives, the
 * rule has to hold, and Undo and Redo have to take back and repeat exactly what the answer changed. The rows have to
 * show the answers that the model has after each of these steps (Req 18.19).
 */

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Quad } from '@rdfjs/types';
import { ObservableRdfStore } from '@linked.archi/kernel/rdf-engine/observable-store.js';
import { OxigraphRdfStore } from '@linked.archi/kernel/rdf-engine/rdf-store.js';
import { OxigraphElementManager } from '@linked.archi/kernel/model-manager/element-manager.js';
import { OxigraphRelationshipManager } from '@linked.archi/kernel/model-manager/relationship-manager.js';
import { modelQuads } from '@linked.archi/kernel/model-manager/model-queries.js';
import { applyChoice, quadsOfSnapshot, type MergeConflict, type MergeResult, type MergeSide } from '@linked.archi/kernel/model-manager/model-merge.js';
import { parseLine } from '@linked.archi/kernel/model-manager/snapshot-lines.js';
import { snapshotOf } from '@linked.archi/kernel/model-manager/version-history.js';
import { IRI, langLiteral, nn, triple } from '@linked.archi/kernel/model-manager/vocabulary.js';
import type { App } from '../../app.js';
import type { MountedUi } from '../../ui/mount-ui.js';
import { installJsdomSvgSupport } from '../../ui/__tests__/jsdom-svg-support.js';
import { AM4, mountedApp, settled } from '../../__tests__/split-view-support.js';
import type { ConflictsPanel } from '../conflicts-panel.js';
import { reconcile, type MergeSupport } from '../git-merge.js';
import { startMerging } from '../merge-support.js';

installJsdomSvgSupport();

const EX = 'https://example.org/shop/';
const BILLING = `${EX}billing`;
const PORTAL = `${EX}portal`;
const CRM = `${EX}crm`;
const FLOW = `${AM4}Flow`;
const SERVING = `${AM4}Serving`;
/** The plain predicate of each relationship class of the tests. */
const PLAIN: Readonly<Record<string, string>> = { [FLOW]: `${AM4}flowsTo`, [SERVING]: `${AM4}serves` };

/**
 * The two orders in which the IRIs of the two flows can sort. A merge lists its conflicts in the order of their
 * subjects, so the rows of the tab swap places with the IRIs.
 */
const ORDERS = [
  { said: 'the IRI of Invoices sorts first', INVOICES: `${EX}relationship-1`, PAYMENTS: `${EX}relationship-2` },
  { said: 'the IRI of Invoices sorts last', INVOICES: `${EX}relationship-2`, PAYMENTS: `${EX}relationship-1` },
] as const;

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
/** The lines of the model that the app starts with: its model statement and its first diagram. */
let own: string[];

beforeAll(async () => {
  ({ app, ui, dispose } = await mountedApp());
  ({ support, panel, stop } = startMerging(app, ui));
  const store = app.components.store;
  // `answer` listens to each write of the store.
  expect(store).toBeInstanceOf(ObservableRdfStore);
  own = snapshotOf(modelQuads(store));
  drafts = new OxigraphRdfStore();
  drafts.addQuads(store.getQuads(null, null, null).filter((q: Quad) => q.graph.termType !== 'DefaultGraph'));
  elements = new OxigraphElementManager(drafts);
  relationships = new OxigraphRelationshipManager(drafts);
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
  if (from.length > 0) drafts.addQuads(quadsOfSnapshot([...from]));
  for (const edit of edits) edit();
  return snapshotOf(modelQuads(drafts));
}
const draw =
  (iri: string, name: string): Edit =>
  () =>
    void relationships.createQualifiedRelationship({ iri, typeIri: FLOW, sourceIri: BILLING, targetIri: PORTAL, modelIri: app.session.modelIri!, label: name });
const remove = (iri: string): Edit => () => relationships.deleteRelationship(iri);
const retype = (iri: string, typeIri: string): Edit => () => void relationships.retypeRelationship(iri, typeIri);
const reconnect = (iri: string, targetIri: string): Edit => () => void relationships.reconnectRelationship(iri, BILLING, targetIri);
const rename =
  (iri: string, name: string): Edit =>
  () => {
    drafts.removeQuads(drafts.getQuads(nn(iri), nn(IRI.prefLabel)));
    drafts.addQuads([triple(nn(iri), nn(IRI.prefLabel), langLiteral(name))]);
  };

/**
 * Returns the app's model with the application components Billing, Portal and CRM, and the flows Invoices and
 * Payments from Billing to Portal.
 */
function twoFlows(invoices: string, payments: string): string[] {
  return version(
    own,
    () => {
      for (const [iri, name] of [
        [BILLING, 'Billing'],
        [PORTAL, 'Portal'],
        [CRM, 'CRM'],
      ] as const) {
        elements.createElement(`${AM4}ApplicationComponent`, app.session.modelIri!, { iri, label: name });
      }
    },
    draw(invoices, 'Invoices'),
    draw(payments, 'Payments'),
  );
}

/** Returns the model that the app holds, as sorted lines. */
const modelLines = () => snapshotOf(modelQuads(app.components.store));

/** Returns a term or a line with each IRI shortened to its last part: `billing flowsTo portal`. */
const brief = (text: string) => text.replace(/<[^<>\s]*[/#]([^<>\s/#]+)>/g, '$1').replace(/ \.$/, '');

/**
 * Returns what a model has between its elements: each relationship by its name, its class and its target, such as
 * `Invoices: Flow to portal`, and the plain triples, such as `billing flowsTo portal`.
 */
function stateOf(lines: readonly string[]): { relationships: string[]; plain: string[] } {
  const parsed = lines.map(parseLine);
  const values = (subject: string, predicate: string) => parsed.filter((l) => l.s === subject && l.p === predicate).map((l) => brief(l.o));
  const found = [...new Set(parsed.filter((l) => l.p === IRI.source).map((l) => l.s))].map((subject) => {
    const names = values(subject, IRI.prefLabel).map((name) => name.replace(/^"(.*)"@en$/, '$1'));
    return `${names.join('+')}: ${values(subject, IRI.rdfType).join('+')} to ${values(subject, IRI.target).join('+')}`;
  });
  const plain = lines.filter((line) => Object.values(PLAIN).includes(parseLine(line).p)).map(brief);
  return { relationships: found.sort(), plain: plain.sort() };
}

/**
 * Returns what breaks the rule in a model, one sentence for each fault: a relationship that does not reify exactly
 * the triple of its class and its ends, a relationship whose triple the model does not have, and a plain triple that
 * no relationship reifies. Returns an empty list for a model that keeps the rule.
 */
function faultsOf(lines: readonly string[]): string[] {
  const parsed = lines.map(parseLine);
  const values = (subject: string, predicate: string) => parsed.filter((l) => l.s === subject && l.p === predicate).map((l) => l.o);
  const subjects = new Set(parsed.filter((l) => l.p === IRI.source || l.p === IRI.target || l.p === IRI.reifies).map((l) => l.s));
  const faults: string[] = [];
  const reified = new Set<string>();
  for (const subject of [...subjects].sort()) {
    const [types, sources, targets, terms] = [IRI.rdfType, IRI.source, IRI.target, IRI.reifies].map((p) => values(subject, p));
    const counts = `${types!.length} class, ${sources!.length} source, ${targets!.length} target, ${terms!.length} reified triple`;
    if (counts !== '1 class, 1 source, 1 target, 1 reified triple') {
      faults.push(`${brief(subject)} has ${counts}`);
      continue;
    }
    const wanted = `${sources![0]} <${PLAIN[types![0]!.slice(1, -1)]}> ${targets![0]}`;
    if (terms![0] !== `<<( ${wanted} )>>`) faults.push(`${brief(subject)} does not reify the triple of its class and its ends`);
    reified.add(`${wanted} .`);
    if (!lines.includes(`${wanted} .`)) faults.push(`${brief(subject)} has no plain triple`);
  }
  for (const line of lines) {
    if (Object.values(PLAIN).includes(parseLine(line).p) && !reified.has(line)) faults.push(`no relationship reifies ${brief(line)}`);
  }
  return faults;
}

const text = (element: Element | null | undefined) => (element?.textContent ?? '').replace(/\s+/g, ' ').trim();
/** Returns the rows of the Conflicts tab, in the order of the merge's conflicts. */
async function rows(): Promise<Element[]> {
  await panel.updateComplete;
  return [...panel.shadowRoot!.querySelectorAll('.conflict')];
}

/** A merge whose conflicts the Conflicts tab shows, with the answers given so far. */
interface Merged {
  result: MergeResult;
  /** The answer of each conflict, in the order of the conflicts. A conflict without an answer has none. */
  answers: Array<MergeSide | undefined>;
  /** Returns the place of the conflict about a relationship among the conflicts, which is the place of its row. */
  rowOf(relationship: string): number;
}

/**
 * Merges Ben's version into Ana's, as *Pull* does it: the app holds Ana's version, the merged model takes its place,
 * and the Conflicts tab shows what is left to choose.
 */
async function merge(base: string[], ana: string[], ben: string[]): Promise<Merged> {
  for (const lines of [base, ana, ben]) expect(faultsOf(lines)).toEqual([]);
  support.replace(ana);
  await settled();
  expect(modelLines()).toEqual(ana);
  const result = reconcile(support, base, ana, ben, 'main');
  expect(modelLines()).toEqual([...result.merged].sort());
  expect(faultsOf(result.merged)).toEqual([]);
  support.conflicts(result.conflicts, { branch: 'main', commit: 'abcdef1234567' });
  return {
    result,
    answers: result.conflicts.map(() => undefined),
    rowOf: (relationship) => result.conflicts.findIndex((conflict) => conflict.subjects.includes(relationship)),
  };
}

/** Puts the merged model back and shows its conflicts again, with no answer given. */
async function again(merged: Merged): Promise<void> {
  support.replace(merged.result.merged);
  await settled();
  expect(modelLines()).toEqual([...merged.result.merged].sort());
  support.conflicts(merged.result.conflicts, { branch: 'main', commit: 'abcdef1234567' });
  merged.answers = merged.result.conflicts.map(() => undefined);
}

/** Returns the model that the kernel gives for a merge and its answers. */
function expectedOf({ result, answers }: Merged): string[] {
  return result.conflicts.reduce((lines, conflict, index) => (answers[index] ? applyChoice(lines, conflict, answers[index]!) : lines), [...result.merged]).sort();
}

/** Returns what each row of the Conflicts tab shows: the side whose button is pressed, or `open` while none is. */
async function pressed(): Promise<Array<MergeSide | 'open'>> {
  return (await rows()).map((row) => (row.querySelector('button[aria-pressed="true"]')?.getAttribute('data-side') as MergeSide | undefined) ?? 'open');
}

/**
 * Returns what a row shows once Undo or Redo has brought the model back to an answer. That is the answer, except for
 * *Keep it*: it gives the lines that the merge left, so the model cannot tell it from a row without an answer, and
 * the row asks again.
 */
function shownAgain(conflict: MergeConflict, side: MergeSide | 'open'): MergeSide | 'open' {
  if (side === 'open') return 'open';
  return [...conflict.options[side]].sort().join('\n') === [...conflict.held].sort().join('\n') ? 'open' : side;
}

/**
 * Presses a button of a row of the Conflicts tab, and checks the model and the rows after it:
 *
 * - it is the model that the kernel gives for the answers so far;
 * - the rule holds in it, although another row can still be open;
 * - the answer wrote no statement twice. Undo and Redo replay a step as everything that it removed and everything
 *   that it added, so a statement that one step adds and then removes would be left in the model by both;
 * - Undo gives the model as it was before the answer, and Redo gives the model as the answer left it;
 * - the row shows the answer, Undo brings back what it showed before, and Redo shows the answer again, except as
 *   {@link shownAgain} says. No other row changes.
 *
 * Returns whether the answer changed the model. *Keep it* for a flow that the model still has changes nothing, so it
 * is no step to undo, and Undo is not pressed after it.
 *
 * @param by The side whose button is pressed, or the button's label, such as *Delete it*.
 */
async function answer(merged: Merged, row: number, by: MergeSide | string): Promise<boolean> {
  const before = modelLines();
  const shownBefore = await pressed();
  const buttons = [...(await rows())[row]!.querySelectorAll('button')];
  const button = buttons.find((b) => b.getAttribute('data-side') === by || text(b) === by);
  expect(button, `row ${row} has the buttons ${buttons.map(text).join(' and ')}, not ${by}`).toBeDefined();
  const written: string[] = [];
  const store = app.components.store as ObservableRdfStore;
  const unsubscribe = store.onEveryWrite((diff) => written.push(...snapshotOf(diff.removed), ...snapshotOf(diff.added)));
  try {
    button!.click();
  } finally {
    unsubscribe();
  }
  const side = button!.getAttribute('data-side') as MergeSide;
  merged.answers[row] = side;
  expect(written.filter((line, index) => written.indexOf(line) !== index).map(brief)).toEqual([]);

  const after = modelLines();
  expect(after).toEqual(expectedOf(merged));
  expect(faultsOf(after)).toEqual([]);
  /** Returns what the rows showed before the answer, with the answered row changed. */
  const withRow = (shows: MergeSide | 'open') => shownBefore.map((other, index) => (index === row ? shows : other));
  expect(await pressed()).toEqual(withRow(side));
  if (after.join('\n') === before.join('\n')) return false;
  const conflict = merged.result.conflicts[row]!;
  await ui.runCommand({ command: 'undo' });
  expect(modelLines()).toEqual(before);
  expect(await pressed()).toEqual(withRow(shownAgain(conflict, shownBefore[row]!)));
  await ui.runCommand({ command: 'redo' });
  expect(modelLines()).toEqual(after);
  expect(await pressed()).toEqual(withRow(shownAgain(conflict, side)));
  return true;
}

/** Returns each row as a person reads it: the name, what conflicts, and the labels of its two buttons. */
async function shown(): Promise<string[]> {
  return (await rows()).map((row) => `${text(row.querySelector('.name'))}, ${text(row.querySelector('.aspect'))}: ${[...row.querySelectorAll('button')].map(text).join(' or ')}`);
}

/** Returns each conflict's kind, its subjects, and the plain triples that it shares with another conflict. */
const conflictsOf = (result: MergeResult) =>
  result.conflicts.map((c: MergeConflict) => `${c.kind} ${c.subjects.map((s) => brief(`<${s}>`)).join(' and ')}, shares ${(c.shared ?? []).map(brief).sort().join(' and ')}`);

const SIDES: readonly MergeSide[] = ['ours', 'theirs'];
const otherSide = (side: MergeSide): MergeSide => (side === 'ours' ? 'theirs' : 'ours');

/**
 * Gives the two rows every pair of answers, in both orders, and then changes each answer to the other side and back.
 * {@link answer} checks the model after each press of a button. Returns how many of the 48 presses changed the model,
 * which is how many times Undo and Redo were checked.
 */
async function answeredEveryWay(merged: Merged): Promise<number> {
  expect(merged.result.conflicts).toHaveLength(2);
  let changes = 0;
  const press = async (row: number, side: MergeSide) => {
    if (await answer(merged, row, side)) changes += 1;
  };
  for (const first of SIDES) {
    for (const second of SIDES) {
      for (const order of [
        [0, 1],
        [1, 0],
      ] as const) {
        await again(merged);
        const sides = [first, second];
        for (const row of order) await press(row, sides[row]!);
        for (const row of order) {
          await press(row, otherSide(sides[row]!));
          await press(row, sides[row]!);
        }
      }
    }
  }
  return changes;
}

describe.each(ORDERS)('answers in the Conflicts tab for two flows that share a plain triple, when $said', ({ INVOICES, PAYMENTS }) => {
  describe('Ana deletes Invoices and renames Payments, and Ben deletes Payments and renames Invoices', () => {
    const merged = async () => {
      const base = twoFlows(INVOICES, PAYMENTS);
      return merge(
        base,
        version(base, remove(INVOICES), rename(PAYMENTS, 'Payments and refunds')),
        version(base, remove(PAYMENTS), rename(INVOICES, 'Invoices and reminders')),
      );
    };

    it('takes the plain triple out with the second flow when Ana chooses Delete it for both', async () => {
      const m = await merged();
      const [invoices, payments] = [m.rowOf(INVOICES), m.rowOf(PAYMENTS)];
      expect(conflictsOf(m.result).sort()).toEqual(
        [`deleted ${brief(`<${INVOICES}>`)}, shares billing flowsTo portal`, `deleted ${brief(`<${PAYMENTS}>`)}, shares billing flowsTo portal`].sort(),
      );
      const said = await shown();
      expect(said[invoices]).toBe('Invoices and reminders, deleted on one side, changed on the other: Keep it or Delete it');
      expect(said[payments]).toBe('Payments and refunds, deleted on one side, changed on the other: Keep it or Delete it');
      // Until Ana chooses, the model keeps both flows, each with the name that the other person gave it.
      expect(stateOf(modelLines())).toEqual({
        relationships: ['Invoices and reminders: Flow to portal', 'Payments and refunds: Flow to portal'],
        plain: ['billing flowsTo portal'],
      });

      await answer(m, invoices, 'Delete it');
      // Payments still reifies the triple.
      expect(stateOf(modelLines())).toEqual({ relationships: ['Payments and refunds: Flow to portal'], plain: ['billing flowsTo portal'] });
      await answer(m, payments, 'Delete it');
      expect(stateOf(modelLines())).toEqual({ relationships: [], plain: [] });
      expect(support.unresolved()).toBe(0);

      // Keep it for Payments after all: the flow comes back with its plain triple.
      await answer(m, payments, 'Keep it');
      expect(stateOf(modelLines())).toEqual({ relationships: ['Payments and refunds: Flow to portal'], plain: ['billing flowsTo portal'] });
    }, 60_000);

    it('keeps the rule after every pair of answers, in both orders, and after an answer is changed', async () => {
      // Eight of the 48 presses are Keep it for a flow that the model still has.
      expect(await answeredEveryWay(await merged())).toBe(40);
    }, 120_000);
  });

  describe('Ana makes both flows servings, and Ben reconnects both to CRM', () => {
    const merged = async () => {
      const base = twoFlows(INVOICES, PAYMENTS);
      return merge(
        base,
        version(base, retype(INVOICES, SERVING), retype(PAYMENTS, SERVING)),
        version(base, reconnect(INVOICES, CRM), reconnect(PAYMENTS, CRM)),
      );
    };

    it('leaves the flows’ plain triple for the flow that has no answer yet when Ana chooses Keep mine for the other', async () => {
      const m = await merged();
      const [invoices, payments] = [m.rowOf(INVOICES), m.rowOf(PAYMENTS)];
      const shared = 'shares billing flowsTo crm and billing flowsTo portal and billing serves portal';
      expect(conflictsOf(m.result).sort()).toEqual([`value ${brief(`<${INVOICES}>`)}, ${shared}`, `value ${brief(`<${PAYMENTS}>`)}, ${shared}`].sort());
      const said = await shown();
      expect(said[invoices]).toMatch(/^Invoices, .*: Keep mine or Take theirs$/);
      expect(said[payments]).toMatch(/^Payments, .*: Keep mine or Take theirs$/);
      // Until Ana chooses, both are flows to Portal, as before either change. Each row holds `billing flowsTo portal`.
      for (const conflict of m.result.conflicts) expect(conflict.held.map(brief)).toContain('billing flowsTo portal');

      await answer(m, invoices, 'Keep mine');
      // The lines of the answer take `billing flowsTo portal` out, and Payments still reifies it.
      expect(stateOf(modelLines())).toEqual({
        relationships: ['Invoices: Serving to portal', 'Payments: Flow to portal'],
        plain: ['billing flowsTo portal', 'billing serves portal'],
      });
      await answer(m, payments, 'Take theirs');
      expect(stateOf(modelLines())).toEqual({
        relationships: ['Invoices: Serving to portal', 'Payments: Flow to crm'],
        plain: ['billing flowsTo crm', 'billing serves portal'],
      });
    }, 60_000);

    it('keeps the rule after every pair of answers, in both orders, and after an answer is changed', async () => {
      // Every press changes the model, because each side gives each flow another class or another end.
      expect(await answeredEveryWay(await merged())).toBe(48);
    }, 120_000);
  });

  describe('Ana deletes Invoices and reconnects Payments to CRM, and Ben makes both flows servings', () => {
    const merged = async () => {
      const base = twoFlows(INVOICES, PAYMENTS);
      return merge(
        base,
        version(base, remove(INVOICES), reconnect(PAYMENTS, CRM)),
        version(base, retype(INVOICES, SERVING), retype(PAYMENTS, SERVING)),
      );
    };

    it('takes the servings’ plain triple out when Ana chooses Delete it for Invoices and Keep mine for Payments', async () => {
      const m = await merged();
      const [invoices, payments] = [m.rowOf(INVOICES), m.rowOf(PAYMENTS)];
      expect(conflictsOf(m.result).sort()).toEqual(
        [`deleted ${brief(`<${INVOICES}>`)}, shares billing serves portal`, `value ${brief(`<${PAYMENTS}>`)}, shares billing serves portal`].sort(),
      );
      const said = await shown();
      expect(said[invoices]).toBe('Invoices, deleted on one side, changed on the other: Keep it or Delete it');
      expect(said[payments]).toMatch(/^Payments, .*: Keep mine or Take theirs$/);
      // Until Ana chooses, the model has Ben's serving Invoices, and Payments as it was before either change.
      expect(stateOf(modelLines())).toEqual({
        relationships: ['Invoices: Serving to portal', 'Payments: Flow to portal'],
        plain: ['billing flowsTo portal', 'billing serves portal'],
      });

      await answer(m, invoices, 'Delete it');
      await answer(m, payments, 'Keep mine');
      // No serving is left, so `billing serves portal` has gone with the last of them.
      expect(stateOf(modelLines())).toEqual({ relationships: ['Payments: Flow to crm'], plain: ['billing flowsTo crm'] });
      // Payments is written with seven lines, and the eighth is its plain triple.
      expect(modelLines().filter((line) => line.includes(`<${PAYMENTS}>`) || Object.values(PLAIN).includes(parseLine(line).p))).toHaveLength(8);

      // Take theirs for Payments after all: Ben's serving to Portal comes with its plain triple.
      await answer(m, payments, 'Take theirs');
      expect(stateOf(modelLines())).toEqual({ relationships: ['Payments: Serving to portal'], plain: ['billing serves portal'] });
    }, 60_000);

    it('keeps the rule after every pair of answers, in both orders, and after an answer is changed', async () => {
      // Four of the 48 presses are Keep it for Invoices while the model still has it.
      expect(await answeredEveryWay(await merged())).toBe(44);
    }, 120_000);
  });

  describe('Ana deletes Payments and makes Invoices a serving, and Ben renames Payments and reconnects Invoices to CRM', () => {
    it('keeps the rule after every pair of answers, in both orders, and after an answer is changed', async () => {
      const base = twoFlows(INVOICES, PAYMENTS);
      const m = await merge(
        base,
        version(base, remove(PAYMENTS), retype(INVOICES, SERVING)),
        version(base, rename(PAYMENTS, 'Payments and refunds'), reconnect(INVOICES, CRM)),
      );
      // The row of Payments holds the flows' plain triple itself, and shares it with the row of Invoices as well:
      // while Invoices has no answer it is still a flow to Portal.
      const payments = m.result.conflicts[m.rowOf(PAYMENTS)]!;
      expect(payments.held.map(brief)).toContain('billing flowsTo portal');
      expect((payments.shared ?? []).map(brief)).toEqual(['billing flowsTo portal']);
      // Four of the 48 presses are Keep it for Payments while the model still has it.
      expect(await answeredEveryWay(m)).toBe(44);
    }, 120_000);
  });
});
