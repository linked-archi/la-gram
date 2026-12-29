// @vitest-environment jsdom

/**
 * A merge of a version that deletes an overlay with a version that uses it (Req 3.52). It is a conflict, and the
 * Conflicts tab asks *Keep it* or *Delete it*. Each answer has to do all that it says: *Delete it* takes what was made
 * in the overlay and gives back what was moved into it, and *Keep it* brings the overlay back with what was in it.
 *
 * Each test merges two versions of one model in a mounted app, as *Pull* does, with the deletion on either side, and
 * answers by the tab's buttons.
 */

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Quad } from '@rdfjs/types';
import { OxigraphRdfStore } from '@linked.archi/kernel/rdf-engine/rdf-store.js';
import { OxigraphElementManager } from '@linked.archi/kernel/model-manager/element-manager.js';
import { OxigraphViewManager } from '@linked.archi/kernel/model-manager/view-manager.js';
import { modelQuads } from '@linked.archi/kernel/model-manager/model-queries.js';
import { quadsOfSnapshot } from '@linked.archi/kernel/model-manager/model-merge.js';
import { deleteOverlayChange, newOverlayChange, overlaysOf, renameOverlayChange } from '@linked.archi/kernel/model-manager/overlays.js';
import { snapshotOf } from '@linked.archi/kernel/model-manager/version-history.js';
import type { App } from '../../app.js';
import type { MountedUi } from '../../ui/mount-ui.js';
import { hasLooseAnnotations } from '../../ui/canvas/annotating.js';
import { installJsdomSvgSupport } from '../../ui/__tests__/jsdom-svg-support.js';
import { AM4, mountedApp, settled } from '../../__tests__/split-view-support.js';
import type { ConflictsPanel } from '../conflicts-panel.js';
import { reconcile, type MergeSupport } from '../git-merge.js';
import { startMerging } from '../merge-support.js';

installJsdomSvgSupport();

let app: App;
let ui: MountedUi;
let dispose: () => void;
let support: MergeSupport;
let panel: ConflictsPanel;
let stop: () => void;
/** A second store with the app's metamodel, in which the versions to merge are made. */
let drafts: OxigraphRdfStore;
let views: OxigraphViewManager;
/** The version that both start from, and what is in it. */
let base: string[];
let view: string;
let box: string;
let board: string;
let workshop: string;
let boardNote: string;
let teamNote: string;
let plainNote: string;

const SIZE = { width: 140, height: 40 };
const write = ({ remove, add }: { remove: Quad[]; add: Quad[] }) => {
  drafts.removeQuads(remove);
  drafts.addQuads(add);
};
const note = (text: string, y: number, overlay?: string) =>
  views.addFigure(view, { kind: 'note', text, bounds: { x: 300, y, ...SIZE }, ...(overlay ? { overlay } : {}) });

beforeAll(async () => {
  ({ app, ui, dispose } = await mountedApp());
  ({ support, panel, stop } = startMerging(app, ui));
  const { store } = app.components;
  drafts = new OxigraphRdfStore();
  drafts.addQuads(store.getQuads(null, null, null));
  views = new OxigraphViewManager(drafts);
  view = app.session.activeViewIri!;
  const modelIri = app.session.modelIri!;
  const payments = new OxigraphElementManager(drafts).createElement(`${AM4}ApplicationComponent`, modelIri, { label: 'Payments' }).value;
  box = views.addElementToView(view, payments, { x: 0, y: 0, width: 120, height: 55 });
  const overlay = (name: string) => {
    const made = newOverlayChange(drafts, modelIri, name);
    write(made);
    return made.iri;
  };
  [board, workshop] = [overlay('Board'), overlay('Workshop')];
  boardNote = note('For the board', 0, board);
  teamNote = note('For the team', 100, workshop);
  plainNote = note('Of the diagram', 200);
  base = snapshotOf(modelQuads(drafts));
}, 60_000);

afterAll(() => {
  stop();
  dispose();
  drafts.dispose();
});

/** Returns the version that `edit` makes of the version that both start from. */
function version(edit: () => void): string[] {
  drafts.removeQuads(modelQuads(drafts));
  drafts.addQuads(quadsOfSnapshot([...base]));
  edit();
  return snapshotOf(modelQuads(drafts));
}

/** Returns the overlays of the app's model, and each note, line and highlight that the diagram draws with its overlay. */
function drawn(): string[] {
  const { store, viewManager } = app.components;
  const overlays = new Map(overlaysOf(store).map(({ iri, name }) => [iri, name]));
  const place = (overlay: string | undefined) => (overlay ? (overlays.get(overlay) ?? 'an overlay that is gone') : 'the diagram');
  const nodes = viewManager.getNodes(view);
  return [
    ...[...overlays.values()].sort(),
    ...nodes.filter((n) => n.figure).map((n) => `${n.figure!.text} in ${place(n.overlay)}`).sort(),
    ...viewManager.getLinks(view).map((l) => `line in ${place(l.overlay)}`),
    ...nodes.flatMap((n) => Object.keys(n.overlayAppearances ?? {}).map((o) => `highlight in ${place(o)}`)),
  ];
}

const text = (element: Element | null | undefined) => (element?.textContent ?? '').replace(/\s+/g, ' ').trim();
async function rows(): Promise<Element[]> {
  await panel.updateComplete;
  return [...panel.shadowRoot!.querySelectorAll('.conflict')];
}

/** What is left after *Delete it*: only Workshop and what was in it are gone. */
const DELETED = ['Board', 'For the board in Board', 'Of the diagram in the diagram'];
const KEPT = ['Board', 'Workshop', 'For the board in Board', 'For the team in Workshop', 'Of the diagram in the diagram'];

/** What the other version does, and what *Keep it* gives. */
const CASES: Record<string, { edit: () => void; kept: string[] }> = {
  'draws a note in it': {
    edit: () => void note('Ask Finance', 300, workshop),
    kept: ['Board', 'Workshop', 'Ask Finance in Workshop', ...KEPT.slice(2)],
  },
  'draws a note in it with a line to Payments': {
    edit: () => void views.addConnector(view, { sourceNodeIri: note('Ask Finance', 300, workshop), targetNodeIri: box }),
    kept: ['Board', 'Workshop', 'Ask Finance in Workshop', ...KEPT.slice(2), 'line in Workshop'],
  },
  'highlights Payments in it': {
    edit: () => views.setOverlayAppearance(view, box, workshop, { fillColor: '#e6f4ea' }),
    kept: [...KEPT, 'highlight in Workshop'],
  },
  'moves the note of Board into it': {
    edit: () => views.setOverlay(view, boardNote, workshop),
    kept: ['Board', 'Workshop', 'For the board in Workshop', ...KEPT.slice(3)],
  },
  'makes the note of the diagram an annotation in it': {
    edit: () => views.setOverlay(view, plainNote, workshop),
    kept: [...KEPT.slice(0, 4), 'Of the diagram in Workshop'],
  },
  'moves its note on the diagram': {
    edit: () => views.updateNodeBounds(view, teamNote, { x: 600, y: 100, ...SIZE }),
    kept: KEPT,
  },
  // *Keep it* keeps what the other version made of the note. Nothing of the other version needs the overlay then.
  'moves its note to Board': {
    edit: () => views.setOverlay(view, teamNote, board),
    kept: ['Board', 'For the board in Board', 'For the team in Board', 'Of the diagram in the diagram'],
  },
  'gives it another name': {
    edit: () => write(renameOverlayChange(drafts, workshop, 'Workshop in March')),
    kept: ['Board', 'Workshop in March', 'For the board in Board', 'For the team in Workshop in March', 'Of the diagram in the diagram'],
  },
};

/** Merges `ours` with `theirs`, as *Pull* does it. */
async function merge(ours: string[], theirs: string[]) {
  support.replace(ours);
  await settled();
  const result = reconcile(support, base, ours, theirs, 'main');
  support.conflicts(result.conflicts, { branch: 'main', commit: 'abcdef1234567' });
  return result;
}

describe.each(['here', 'in the other version'] as const)('an overlay that is deleted %s', (deletedWhere) => {
  const versions = (edit: () => void): [string[], string[]] => {
    const deleting = version(() => write(deleteOverlayChange(drafts, views, workshop)));
    const using = version(edit);
    return deletedWhere === 'here' ? [deleting, using] : [using, deleting];
  };

  it.each(Object.entries(CASES))('while the other one %s: each answer does all that it says', async (_, { edit, kept }) => {
    const [ours, theirs] = versions(edit);
    for (const [answer, expected] of [
      ['Delete it', DELETED],
      ['Keep it', kept],
    ] as const) {
      await merge(ours, theirs);
      const asked = await rows();
      expect(asked).toHaveLength(1);
      expect([...asked[0]!.querySelectorAll('button')].map(text)).toEqual(expect.arrayContaining(['Keep it', 'Delete it']));
      [...asked[0]!.querySelectorAll('button')].find((b) => text(b) === answer)!.click();
      expect(drawn(), answer).toEqual(expected);
      expect(hasLooseAnnotations(app.components.store)).toBe(false);
      if (answer === 'Delete it') expect(snapshotOf(modelQuads(app.components.store)).filter((line) => line.includes(workshop))).toEqual([]);
    }
  });

  it('while the other one changes another overlay: asks nothing', async () => {
    const result = await merge(...versions(() => write(renameOverlayChange(drafts, board, 'Board, 14 January'))));
    expect(result.conflicts).toEqual([]);
    expect(drawn()).toEqual(['Board, 14 January', 'For the board in Board, 14 January', 'Of the diagram in the diagram']);
  });
});
