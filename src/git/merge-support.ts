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
 *
 * Undo, Redo and every other edit change the model without the tab. After each
 * of them the tab reads again which lines of its conflicts the model has, so
 * that Undo of a choice opens its row again (Req 18.19).
 */
import { DataFactory } from 'n3';
import type { NamedNode, Quad } from '@rdfjs/types';
import type { App } from '../app.js';
import type { BottomTabHandle, MountedUi } from '../ui/mount-ui.js';
import type { ModelEventHandler } from '../ui/event-bus.js';
import { RdfShaclValidator } from '@linked.archi/kernel/rdf-engine/shacl-validator.js';
import { NAMESPACES } from '@linked.archi/kernel/rdf-engine/namespaces.js';
import { languageOf } from '@linked.archi/kernel/rdf-engine/single-valued.js';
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
  /**
   * The sides chosen for it since it was shown. Undo and Redo bring back only a choice that was made, so the row of
   * the conflict shows a side again only if the side is in this set.
   */
  everPicked: Set<MergeSide>;
  /** The lines that tell which version of it the model has ({@link ownLines}). */
  own: Set<string>;
}

/**
 * Returns, for each conflict, the lines that only this conflict has. The lines of a conflict are those that the merge
 * left for it (`held`) and those of each side's version.
 *
 * Two conflicts can have lines in common. For example, Ana deleted Billing and Ben deleted Portal: the flows between
 * the two elements are lines of both conflicts, and a choice for either conflict changes them. So only the lines that
 * a conflict has alone tell which version of that conflict the model has.
 *
 * A plain triple that a conflict shares with another one (`shared`) is left out as well. The model has that triple
 * while a relationship of either conflict reifies it, so the triple does not tell which version of this conflict the
 * model has. The other conflict does not always have the triple among its lines, so counting the lines would miss it.
 */
function ownLines(conflicts: readonly MergeConflict[]): Array<Set<string>> {
  const linesOf = ({ held, options }: MergeConflict) => new Set([...held, ...options.ours, ...options.theirs]);
  const conflictsWith = new Map<string, number>();
  for (const conflict of conflicts) {
    for (const line of linesOf(conflict)) conflictsWith.set(line, (conflictsWith.get(line) ?? 0) + 1);
  }
  return conflicts.map(
    (conflict) => new Set([...linesOf(conflict)].filter((line) => conflictsWith.get(line) === 1 && !conflict.shared?.includes(line))),
  );
}

/** Checks whether a set holds the lines of a list, and no other line. */
function hasExactly(found: ReadonlySet<string>, lines: readonly string[]): boolean {
  const wanted = new Set(lines);
  return found.size === wanted.size && [...wanted].every((line) => found.has(line));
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

  /**
   * True while the tab changes the model by itself. The tab notes what it wrote, so it does not read its conflicts
   * again for that change ({@link followModel}).
   */
  let changing = false;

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
    changing = true;
    try {
      // Recorded where it can be undone: on a diagram or a catalog the change leaves in the model (VT-DD-8, Req 12.6).
      if (!ui.recordWholeChange({ removed, added }, apply)) eventBus.emit('model-changed', { origin: 'git' });
      eventBus.emit('views-changed', {});
    } finally {
      changing = false;
    }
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
   * Checks whether the model says something about a conflict's subjects that is no line of the conflict. It looks at
   * each property that one of the conflict's own lines gives one of those subjects. A name typed in by hand since the
   * merge, for example, is another value of the name. For a property that has one value in each language, only the
   * values in the conflict's language count, so a German name is nothing else for a conflict about the English name.
   */
  const saysSomethingElse = ({ conflict, own }: Shown): boolean => {
    const lines = new Set([...conflict.held, ...conflict.options.ours, ...conflict.options.theirs]);
    const named = new Set(conflict.subjects);
    const asked = new Set<string>();
    return quadsOfSnapshot([...own]).some(({ subject, predicate }) => {
      const property = `${subject.value} ${predicate.value}`;
      if (!named.has(subject.value) || asked.has(property)) return false;
      asked.add(property);
      const said = store
        .getQuads(subject as NamedNode, predicate as NamedNode, null, DEFAULT_GRAPH)
        .filter((q) => conflict.language === undefined || languageOf(q.object) === conflict.language);
      return snapshotOf(said).some((line) => !lines.has(line));
    });
  };

  /**
   * Brings a conflict up to date with the model, after something other than the tab changed the model: Undo, Redo or
   * another edit. Returns whether the row of the conflict has to be drawn again.
   *
   * Only the conflict's own lines are read ({@link ownLines}). While the model has the same own lines as when the tab
   * last wrote or read them, the conflict stays as it is. Otherwise the conflict follows the model, if the model has
   * the own lines of exactly one of the conflict's three versions:
   *
   * - What the merge left, `held`: the conflict is open again. That is Undo of a choice. For a deleted concept, `held`
   *   is also what *Keep it* gives, and Undo or Redo can bring the model back to it. The model cannot tell *Keep it*
   *   from an open conflict, so the row asks again.
   * - A side that was chosen before: the row shows that side. That is Redo of a choice, or Undo of the choice made
   *   after it.
   * - A side that was never chosen: the conflict is open. Undo of the merge itself, for example, gives the model the
   *   version that it had before the merge. That is the side *mine* of every conflict, and nobody chose it in the tab.
   *
   * So following the model opens a row, or shows a choice that was made, but never makes a choice. That matters
   * because Save to Git asks before it commits only while a row is open.
   *
   * If the model has another mix of the conflict's lines, or says something else about the conflict
   * ({@link saysSomethingElse}), the conflict stays as it is. It also stays if both sides have the same own lines,
   * because the model cannot tell the two sides apart then.
   *
   * The version in which a concept is deleted does not need the exact lines, because somebody else can delete more
   * between a choice and its Undo:
   *
   * - A row that shows *Delete it* opens as soon as the model has a part of what was deleted. Undo of *Delete it*
   *   brings back Billing without its flow to Portal, for example, if Portal is gone by then. The row must not say that
   *   Billing is deleted.
   * - The model has that version when it has nothing of what was deleted.
   */
  const followModel = (entry: Shown): boolean => {
    const { held, options, deletedBy } = entry.conflict;
    const own = (lines: readonly string[]) => lines.filter((line) => entry.own.has(line));
    const now = new Set([...entry.own].filter(inModel));
    if (hasExactly(now, own(entry.current))) return false;
    const deleted = deletedBy !== undefined && [...now].every((line) => options[deletedBy].includes(line));
    const partBack = deletedBy !== undefined && entry.picked === deletedBy && !deleted;
    const asMerged = hasExactly(now, own(held));
    const sides = (['ours', 'theirs'] as const).filter((s) => hasExactly(now, own(options[s])) || (deleted && s === deletedBy));
    const side = asMerged || sides.length !== 1 ? undefined : sides[0];
    if (!partBack && ((!asMerged && !side) || saysSomethingElse(entry))) return false;
    const picked = side && entry.everPicked.has(side) ? side : undefined;
    const redraw = picked !== entry.picked;
    entry.current = side ? options[side] : held;
    entry.picked = picked;
    return redraw;
  };

  /**
   * Checks whether the answer to another conflict took a line out of the model. Such a line is in that conflict's
   * `held` and not in the version that stands for the conflict now.
   *
   * For example, Ana deleted Billing and Ben deleted Portal, and *Delete it* is chosen for both. The flow between the
   * two is a line of both conflicts. *Keep it* for Billing must not bring the flow back while Portal is deleted.
   */
  const takenByAnother = (line: string, entry: Shown): boolean =>
    (shown?.entries ?? []).some((other) => other !== entry && other.conflict.held.includes(line) && !other.current.includes(line));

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
      const own = ownLines(conflicts);
      shown = {
        modelIri: app.session.modelIri,
        entries: conflicts.map((conflict, index) => ({
          conflict,
          current: conflict.held,
          everPicked: new Set<MergeSide>(),
          own: own[index]!,
        })),
        against,
      };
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
    let added = chosen.filter((line) => !before.has(line) && !takenByAnother(line, entry));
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
    entry.everPicked.add(side);
    render();
  };
  // `model-changed` follows every step that a diagram or a catalog does, undoes or redoes, and every edit that is no
  // step.
  const onChanged: ModelEventHandler = () => {
    if (changing || !shown) return;
    // Every conflict is read, and not only up to the first that changed.
    if (shown.entries.map(followModel).some(Boolean)) render();
  };
  const onSelect = (event: Event): void => ui.selectConcept((event as CustomEvent<{ iri: string }>).detail.iri);
  // Another model opened: its conflicts are not this one's.
  const onLoaded: ModelEventHandler = () => support.clear();
  panel.addEventListener('conflict-pick', onPick);
  panel.addEventListener('conflict-select', onSelect);
  eventBus.on('model-loaded', onLoaded);
  eventBus.on('model-changed', onChanged);

  return {
    support,
    panel,
    stop() {
      eventBus.off('model-loaded', onLoaded);
      eventBus.off('model-changed', onChanged);
      panel.removeEventListener('conflict-pick', onPick);
      panel.removeEventListener('conflict-select', onSelect);
      support.clear();
    },
  };
}
