/**
 * What merging needs of the running la-gram (`git-merge.ts`'s `MergeSupport`):
 * the single-value rules and the count check, the model replaced as one
 * undoable step, and the Conflicts tab (`conflicts-panel.ts`) — added to the
 * bottom panel when a merge leaves conflicts, taken away once the model is
 * committed or another model is opened.
 *
 * A choice in the tab swaps the lines the conflict holds for the chosen side's,
 * in the store, as one undoable step; choosing the other side later swaps them
 * back.
 *
 * Two conflicts can share a relationship's plain triple. Ana deleted the flow
 * Invoices and reconnected the flow Payments to CRM, and Ben made both flows
 * servings from Billing to Portal. The merge reports a conflict on each flow,
 * and whether the model keeps `billing serves portal` depends on both answers:
 * it stays while one of the two is a serving. The kernel names such a triple
 * in the conflict's `shared` list, and after each answer the tab keeps it
 * exactly while a relationship reifies it, in the same undoable step (key
 * design decision 161).
 */
import { DataFactory } from 'n3';
import type { NamedNode, Quad } from '@rdfjs/types';
import type { App } from '../app.js';
import type { BottomTabHandle, MountedUi } from '../ui/mount-ui.js';
import type { ModelEventHandler } from '../ui/event-bus.js';
import { RdfShaclValidator } from '@linked.archi/kernel/rdf-engine/shacl-validator.js';
import { NAMESPACES } from '@linked.archi/kernel/rdf-engine/namespaces.js';
import { modelQuads } from '@linked.archi/kernel/model-manager/model-queries.js';
import { diffSnapshots, snapshotOf } from '@linked.archi/kernel/model-manager/version-history.js';
import {
  quadsOfSnapshot,
  settleSharedTriples,
  shaclCountCheck,
  type MergeConflict,
  type MergeSide,
} from '@linked.archi/kernel/model-manager/model-merge.js';
import { parseLine } from '@linked.archi/kernel/model-manager/snapshot-lines.js';
import { IRI } from '@linked.archi/kernel/model-manager/vocabulary.js';
import type { ModelLines } from '@linked.archi/kernel/rdf-engine/model-units.js';
import type { MergeSupport } from './git-merge.js';
import './conflicts-panel.js';
import type { ConflictPickDetail, ConflictsPanel } from './conflicts-panel.js';

/** The bottom panel tab's id. */
export const CONFLICTS_TAB = 'conflicts';

const REIFIES = DataFactory.namedNode(IRI.reifies) as unknown as NamedNode;
/** The graph that holds the model. */
const DEFAULT_GRAPH = DataFactory.defaultGraph() as unknown as NamedNode;

/** A conflict shown, with the lines it holds in the model now. */
interface Shown {
  conflict: MergeConflict;
  picked?: MergeSide;
  /** What stands for it in the model: `held` until a side is chosen, then that side's. */
  current: string[];
}

/** Merging, wired into la-gram; `stop` takes the tab away. */
export function startMerging(app: App, ui: MountedUi): { support: MergeSupport; panel: ConflictsPanel; stop(): void } {
  const store = app.components.store;
  const { eventBus } = app.components;
  // The count check's own: it compiles the shapes once, and keeps them while they last.
  const validator = new RdfShaclValidator();
  const panel = document.createElement('git-conflicts');
  panel.describe = (iri) => ui.describeConcept(iri);
  panel.propertyName = (predicate) => ui.propertyName(predicate);
  let tab: BottomTabHandle | undefined;
  let shown: { modelIri: string | undefined; entries: Shown[]; against: { branch: string; commit: string } } | undefined;

  /** Take `removed` out of the model and put `added` in, as one undoable step. */
  const change = (removed: string[], added: string[]): void => {
    if (removed.length + added.length === 0) return;
    const apply = () => {
      const batching = store as { batch?: <R>(fn: () => R) => R };
      const run = () => {
        if (removed.length > 0) store.removeQuads(quadsOfSnapshot(removed));
        if (added.length > 0) store.addQuads(quadsOfSnapshot(added));
      };
      // Another version's statements, its stamps with them: no edit of this person's to record.
      app.withoutStamps(() => (typeof batching.batch === 'function' ? batching.batch(run) : run()));
    };
    // Recorded where it can be undone: on a diagram the change leaves in the model (VT-DD-8).
    if (!ui.recordWholeChange({ removed, added }, apply)) eventBus.emit('model-changed', { origin: 'git' });
    eventBus.emit('views-changed', {});
  };

  /** Checks whether the model has the statement of an N-Triples line. */
  const inModel = (line: string): boolean => {
    const quads = quadsOfSnapshot([line]);
    return (
      quads.length > 0 &&
      quads.every((q) => store.getQuads(q.subject as NamedNode, q.predicate as NamedNode, q.object as NamedNode, DEFAULT_GRAPH).length > 0)
    );
  };

  /**
   * Returns the model as it will be once `removed` is taken out of the store and `added` is put in, as the kernel's
   * `settleSharedTriples` reads a model. The kernel asks whether the model has a line and which lines reify a triple,
   * so only the model's `rdf:reifies` statements are read here.
   */
  const modelAfter = (removed: readonly string[], added: readonly string[]): Pick<ModelLines, 'has' | 'pointingAt'> => {
    const gone = new Set(removed);
    const come = new Set(added);
    const reifying = new Map<string, string[]>();
    const kept = snapshotOf(store.getQuads(null, REIFIES, null, DEFAULT_GRAPH)).filter((line) => !gone.has(line));
    for (const line of new Set([...kept, ...added])) {
      const { p, o } = parseLine(line);
      if (p !== IRI.reifies) continue;
      const lines = reifying.get(o);
      if (lines) lines.push(line);
      else reifying.set(o, [line]);
    }
    return {
      has: (line) => come.has(line) || (!gone.has(line) && inModel(line)),
      pointingAt: (term) => reifying.get(term) ?? [],
    };
  };

  const open = () => shown?.entries.filter((e) => !e.picked).length ?? 0;
  const render = (): void => {
    panel.entries = (shown?.entries ?? []).map(({ conflict, picked }) => ({ conflict, ...(picked ? { picked } : {}) }));
    panel.against = shown?.against;
    const left = open();
    tab?.setBadge(left > 0 ? String(left) : undefined, `${left} to choose`);
  };

  const support: MergeSupport = {
    options: () => ({
      singleValued: app.singleValued(),
      counts: shaclCountCheck(
        validator,
        app.relationshipCheck().split.kept,
        store.getQuads(null, DataFactory.namedNode(NAMESPACES.rdfs + 'subClassOf') as unknown as NamedNode),
      ),
    }),
    replace: (snapshot) => {
      const now = snapshotOf(modelQuads(store));
      // A version with no model statement — the file as it was before la-gram first saved it — keeps the open model's
      // own statements, as opening that file adopts a model: the session's model stays in the store, and with it what
      // follows the model, the tabs among them (Req 24.7).
      const model = app.session.modelIri;
      const typed = ` <${NAMESPACES.rdf}type> <${NAMESPACES.arch}Model> .`;
      const own = model && !snapshot.some((line) => line.endsWith(typed)) ? now.filter((line) => line.startsWith(`<${model}> `)) : [];
      const { added, removed } = diffSnapshots(now, own.length > 0 ? [...new Set([...snapshot, ...own])].sort() : snapshot);
      change(removed, added);
      // The model under another IRI: moved to another namespace on the other side, or replaced
      // there (DD-41). The session follows it, and with it the binding to its file (`model-loaded`'s
      // `previousModelIri`), the History tab and the canvas. The view opened under its new IRI starts
      // a fresh undo history, so undo does not take the move back, as after a move in Model settings;
      // opening the model clears the dirty mark, which the change sets again.
      if (app.session.resync({ moved: true })) eventBus.emit('model-changed', { origin: 'git' });
    },
    conflicts: (conflicts, against, activate = true) => {
      shown = { modelIri: app.session.modelIri, entries: conflicts.map((conflict) => ({ conflict, current: conflict.held })), against };
      tab ??= ui.addBottomTab({ id: CONFLICTS_TAB, label: 'Conflicts', element: panel });
      render();
      if (activate) tab.show();
    },
    unresolved: () => (shown && shown.modelIri === app.session.modelIri ? open() : 0),
    clear: () => {
      shown = undefined;
      render();
      tab?.remove();
      tab = undefined;
    },
    blankNodes: () => modelQuads(store).filter((q: Quad) => q.subject.termType === 'BlankNode' || q.object.termType === 'BlankNode').length,
  };

  const onPick = (event: Event): void => {
    const { index, side } = (event as CustomEvent<ConflictPickDetail>).detail;
    const entry = shown?.entries[index];
    if (!entry || entry.picked === side) return;
    const chosen = entry.conflict.options[side];
    const keep = new Set(chosen);
    const before = new Set(entry.current);
    let removed = entry.current.filter((line) => !keep.has(line));
    let added = chosen.filter((line) => !before.has(line));
    if (entry.conflict.shared?.length) {
      // The kernel answers which shared triples to add and which to remove once this answer is applied. It is asked
      // before the store changes, so that each of those triples is written at most once in the step, and only where
      // the store differs. A triple written twice in one step is what this avoids: a statement that one step adds
      // and then removes is left in the model by undo and by redo.
      const settled = settleSharedTriples(modelAfter(removed, added), entry.conflict);
      const decided = new Set([...settled.add, ...settled.remove]);
      removed = removed.filter((line) => !decided.has(line));
      added = added.filter((line) => !decided.has(line));
      for (const line of settled.add) if (!inModel(line)) added.push(line);
      for (const line of settled.remove) if (inModel(line)) removed.push(line);
    }
    change(removed, added);
    entry.current = chosen;
    entry.picked = side;
    render();
  };
  const onSelect = (event: Event): void => ui.selectConcept((event as CustomEvent<{ iri: string }>).detail.iri);
  // Another model opened: its conflicts are not this one's.
  const onLoaded: ModelEventHandler = () => support.clear();
  panel.addEventListener('conflict-pick', onPick);
  panel.addEventListener('conflict-select', onSelect);
  eventBus.on('model-loaded', onLoaded);

  return {
    support,
    panel,
    stop() {
      eventBus.off('model-loaded', onLoaded);
      panel.removeEventListener('conflict-pick', onPick);
      panel.removeEventListener('conflict-select', onSelect);
      support.clear();
    },
  };
}
