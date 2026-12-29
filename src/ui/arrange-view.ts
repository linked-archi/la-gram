/**
 * Lay out a diagram view (Req 21.1–21.12): its placements, or those selected and what is nested in them,
 * by ELK — bands from the loaded metamodels, an element of no band taking its neighbours' — kept where the
 * drawing's top-left was. The caller writes the result (`applyViewLayout`): as one recorded change for
 * *Arrange view…*, as part of the load for diagrams that a model gives no positions for.
 */

import type { RdfStore } from '@linked.archi/kernel/rdf-engine/interfaces.js';
import type { NodeInfo, ViewManager } from '@linked.archi/kernel/model-manager/interfaces.js';
import { localName } from '@linked.archi/kernel/model-manager/vocabulary.js';
import { bandsOf, withNeighbourBands } from '../layout/bands.js';
import { layout } from '../layout/layout-service.js';
import type { LayoutEngine } from '../layout/elk-engine.js';
import { DEFAULT_LAYOUT_OPTIONS, type GridReason, type LayoutResult } from '../layout/layout-types.js';
import { viewLayoutInput } from '../layout/view-layout.js';
import { containerNameBand } from './canvas/notation-shapes.js';
import type { ArrangeSettings } from './arrange-settings.js';

export interface ArrangeDeps {
  store: RdfStore;
  views: ViewManager;
  /** An element's type. */
  typeOf(iri: string): string | undefined;
  labelOf(iri: string): string;
  /** A relationship's class. */
  relationshipTypeOf(iri: string): string | undefined;
  /** A type and its supertypes, nearest first — a subtype is in its supertype's band. */
  closure(typeIri: string): readonly string[];
  engine: () => Promise<LayoutEngine>;
}

/** The element types the loaded metamodels give bands, and their bands; empty when none publishes an order. */
export function loadedBands(store: RdfStore): Map<string, number> {
  return bandsOf(store);
}

/** Options for {@link layoutView}. */
export interface LayoutViewOptions {
  /** IRIs of the placements to lay out, with what is nested in them. If left out, the whole view is laid out. */
  only?: ReadonlySet<string>;
  /** Returns the size of a shape, for a view whose shapes have no position. Otherwise each shape keeps its size. */
  sizeOf?: (node: NodeInfo) => { width: number; height: number };
  /** Time that ELK may take, in milliseconds. After it, the view is placed in the grid. The default is 10 seconds. */
  timeoutMs?: number;
}

/**
 * Lay out the view — or the placements `only` names — as the settings say. The result's bounds and routes
 * are by node and link IRI; nothing is written here.
 */
export async function layoutView(
  deps: ArrangeDeps,
  viewIri: string,
  settings: ArrangeSettings,
  { only, sizeOf, timeoutMs = DEFAULT_LAYOUT_OPTIONS.timeoutMs }: LayoutViewOptions = {},
): Promise<LayoutResult> {
  const bands = settings.bands ? loadedBands(deps.store) : new Map<string, number>();
  const bandOf = (type: string): number | undefined => {
    for (const t of [type, ...deps.closure(type)]) {
      const band = bands.get(t);
      if (band !== undefined) return band;
    }
    return undefined;
  };
  const { input, origin } = viewLayoutInput(
    {
      views: deps.views,
      typeOf: deps.typeOf,
      labelOf: deps.labelOf,
      // Association is undirected in ArchiMate: it does not decide which end comes first.
      isAssociation: (iri) => localName(deps.relationshipTypeOf(iri) ?? '') === 'Association',
      nameBand: containerNameBand(),
      ...(bands.size > 0 ? { bandOf } : {}),
      ...(sizeOf ? { sizeOf } : {}),
    },
    viewIri,
    only,
  );
  const banded = bands.size > 0 ? withNeighbourBands(input) : input;
  return layout(
    banded,
    { ...DEFAULT_LAYOUT_OPTIONS, direction: settings.direction, spacing: settings.spacing, bands: bands.size > 0, origin, timeoutMs },
    deps.engine,
  );
}

/**
 * Returns what la-gram says about a use of the grid, such as "too many elements for the layered layout: placed in a
 * grid". Returns an empty string when there is no reason, because the grid was not used.
 *
 * @param count Number of diagrams placed in the grid, to be named in the text.
 */
export function gridNote(reason: GridReason | undefined, count?: number): string {
  if (!reason) return '';
  const why = {
    'too-many': 'too many elements for the layered layout',
    'timed-out': 'the layered layout took too long',
    failed: 'the layered layout failed',
  }[reason];
  return `${why}: ${count === undefined ? '' : `${count} `}placed in a grid`;
}

/** Time that all diagrams laid out on opening a model may take together, in milliseconds (Req 21.9). */
export const OPENING_LAYOUT_MS = 10_000;

/**
 * Lays out several diagrams, one after the other, in {@link OPENING_LAYOUT_MS} together. The diagrams that have had no
 * turn by then are given no time, so they are placed in the grid.
 *
 * @param layOut Lays out one diagram in the time given, in milliseconds, and writes the result. Returns `undefined` if
 *   there was nothing to lay out any more.
 * @param progress Called before each diagram, with the number of its turn, starting at 1.
 * @returns What to say afterwards, such as "11 diagrams laid out", with the reason if some are in the grid. Returns an
 *   empty string if no diagram was laid out.
 */
export async function layOutInTurn(
  viewIris: readonly string[],
  layOut: (viewIri: string, timeoutMs: number) => Promise<LayoutResult | undefined>,
  progress: (turn: number) => Promise<void> | void,
  now: () => number = () => performance.now(),
): Promise<string> {
  const end = now() + OPENING_LAYOUT_MS;
  let count = 0;
  const inGrid = new Map<GridReason, number>();
  for (const [i, viewIri] of viewIris.entries()) {
    await progress(i + 1);
    const result = await layOut(viewIri, Math.max(0, end - now()));
    if (!result) continue;
    count++;
    if (result.reason) inGrid.set(result.reason, (inGrid.get(result.reason) ?? 0) + 1);
  }
  if (count === 0) return '';
  const notes = [...inGrid].map(([reason, n]) => gridNote(reason, n)).join('; ');
  return `${count} diagram${count === 1 ? '' : 's'} laid out${notes ? ` (${notes})` : ''}`;
}
