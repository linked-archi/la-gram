/**
 * The lock on the canvas (Req 7.9): what stops an action of the canvas on something that somebody else in the room
 * has selected, and tells the person why. The check itself, and what it holds, is `../locks.ts`.
 *
 * diagram-js asks a rule only for what its own tools do: a drag of placements, a resize, a drag of a bend or of a
 * line's end, the Delete key. It asks the rule many times in one drag, so the rule answers without a word, and
 * {@link CanvasLocks.install} adds a listener to the start and to the end of each drag that tells the reason once.
 * What the canvas does by itself (its pad, its menus, the arrange options, a deletion from the model) is not asked
 * of any rule: each of those asks {@link CanvasLocks.refuses} or one of its two siblings before it starts.
 */

import type { Quad } from '@rdfjs/types';
import { heldAmong, heldAmongDeleted, withContents, withContentsAndLines, type Drawn, type Held, type Locks } from '../locks.js';

/** What {@link CanvasLocks} needs of the canvas. */
export interface CanvasLocksHost {
  /** What the other people in the room hold now. */
  locks(): Locks;
  /** Tells the person that the action changes nothing, because somebody else has these selected. */
  refuse(held: readonly Held[]): void;
}

/** A placement or a line as diagram-js hands it to a rule or to a drag. */
interface DrawnThing extends Drawn {
  /** What a placement is drawn inside. */
  parent?: Drawn;
  /** The two ends of a line. */
  source?: Drawn;
  target?: Drawn;
  incoming?: readonly DrawnThing[];
  outgoing?: readonly DrawnThing[];
}

/** The context of a rule, and the event of a drag: each names what it changes in one of these. */
interface Changing {
  shapes?: DrawnThing[];
  elements?: DrawnThing[];
  shape?: DrawnThing;
  connection?: DrawnThing;
  /** What dragged placements are over, or dropped into. */
  target?: DrawnThing | null;
  context?: Changing;
}

interface EventBusLike {
  on(event: string | string[], priority: number, callback: (event: any) => unknown): void;
}

interface DraggingLike {
  init(event: unknown, prefix: string, options?: Record<string, unknown>): void;
}

const own = (one: Drawn | undefined): string[] => (one?.businessObject?.iri ? [one.businessObject.iri] : []);

/**
 * What a drag of placements would change: the placements with their contents, and the lines between a placement and
 * the container that it is dropped into. Such a line leaves the view, because the nesting shows its relationship in
 * its place (`DiagramCanvas.showByNesting`). A line that only follows its placements is not counted.
 */
function changedByMove(shapes: readonly DrawnThing[], into: DrawnThing | null | undefined): string[] {
  const givingWay = into
    ? shapes
        .filter((shape) => shape.parent !== into)
        .flatMap((shape) => [
          ...(shape.incoming ?? []).filter((line) => line.source === into),
          ...(shape.outgoing ?? []).filter((line) => line.target === into),
        ])
    : [];
  return [...withContents(shapes), ...givingWay.flatMap(own)];
}

/**
 * What each of diagram-js's rules that the lock answers would change, read from the rule's context. A drag of
 * placements takes their contents along. The Delete key takes along the contents and the lines that end on what is
 * deleted.
 */
const CHANGED_BY_RULE: Record<string, (context: Changing) => string[]> = {
  'elements.move': (context) => changedByMove(context.shapes ?? [], context.target),
  'shape.resize': (context) => own(context.shape),
  'elements.delete': (context) => withContentsAndLines(context.elements ?? []),
  'connection.updateWaypoints': (context) => own(context.connection),
  'connection.reconnect': (context) => own(context.connection),
};

/** What each of diagram-js's drags would change, read from the drag's event. */
const CHANGED_BY_DRAG: Record<string, (event: Changing) => string[]> = {
  'shape.move': (event) => changedByMove(event.context?.shapes ?? [], event.context?.target),
  resize: (event) => own(event.shape ?? event.context?.shape),
  'bendpoint.move': (event) => own(event.connection ?? event.context?.connection),
  // diagram-js asks no rule for a drag of a line's segment, so this listener is all that stops it.
  'connectionSegment.move': (event) => own(event.connection ?? event.context?.connection),
};

/** Above the metamodel's rules (`rdf-rule-provider.ts`, at diagram-js's default priority), so that a lock always wins. */
const RULE_PRIORITY = 3000;

/**
 * Where the reason is told in a drag: after diagram-js has put the dragged placements into the drag's context
 * (1500), and before it asks the rule (1250 at the start, 1000 at the end) and ends the drag without a word.
 */
const DRAG_PRIORITY = 1400;

/** Above diagram-js's own press on a line (1000), which starts the drag of a bend or of a segment. */
const PRESS_PRIORITY = 1200;

/** The drag that a press on a held line starts. It moves nothing, and tells the reason once the pointer moves. */
const HELD_LINE_DRAG = 'la.heldLine';

export class CanvasLocks {
  constructor(private readonly host: CanvasLocksHost) {}

  /** Which of these somebody else has selected, without a word to the person. */
  private heldAmong(iris: Iterable<string | undefined>): Held[] {
    return heldAmong(this.host.locks(), iris);
  }

  /**
   * Whether nobody else has anything selected, which is always so outside a room. The questions below then answer
   * before they collect what an action would change, so that the lock costs a diagram outside a room nothing.
   */
  private nothingHeld(): boolean {
    return this.host.locks().selected.size === 0;
  }

  /**
   * Asks the lock about what an action would change, by IRI.
   *
   * @returns Whether somebody else has one of them selected. The person has then been told, and the action must
   *   change nothing.
   */
  refuses(iris: Iterable<string | undefined>): boolean {
    const held = this.heldAmong(iris);
    if (held.length > 0) this.host.refuse(held);
    return held.length > 0;
  }

  /** {@link refuses} for an action that moves these placements, with everything that is drawn inside them. */
  refusesMoving(placements: Iterable<Drawn>): boolean {
    return !this.nothingHeld() && this.refuses(withContents(placements));
  }

  /**
   * {@link refuses} for an action that deletes these from the view, with everything that is drawn inside them and
   * every line that ends on one of them.
   */
  refusesDeleting(drawn: Iterable<Drawn>): boolean {
    return !this.nothingHeld() && this.refuses(withContentsAndLines(drawn));
  }

  /**
   * {@link refuses} for a deletion from the model. It asks about the concept, about what is drawn of it on this
   * canvas as {@link refusesDeleting} does, and about what the kernel's deletion removes in the model and in every
   * view (`heldAmongDeleted`).
   *
   * @param drawn The concept's placements or lines on this canvas.
   * @param quads Returns the quads that the kernel's deletion of the concept removes. It is called only while
   *   somebody else has something selected, because collecting them walks the model.
   */
  refusesDeletingFromModel(iri: string, drawn: Iterable<Drawn>, quads: () => Iterable<Quad>): boolean {
    if (this.nothingHeld()) return false;
    const all = [...this.heldAmong([iri, ...withContentsAndLines(drawn)]), ...heldAmongDeleted(this.host.locks(), quads())];
    // Something drawn here is found both ways, and is named once.
    const held = all.filter((one, at) => all.findIndex((other) => other.iri === one.iri) === at);
    if (held.length > 0) this.host.refuse(held);
    return held.length > 0;
  }

  /**
   * Adds the rule and the listeners to a diagram. Without `dragging`, which a diagram with no pointer tools does not
   * have, a press on a held line starts nothing, as before.
   */
  install(eventBus: EventBusLike, dragging: DraggingLike | undefined): void {
    for (const [action, changed] of Object.entries(CHANGED_BY_RULE)) {
      eventBus.on(`commandStack.${action}.canExecute`, RULE_PRIORITY, (event: { context?: Changing }) =>
        !this.nothingHeld() && this.heldAmong(changed(event.context ?? {})).length > 0 ? false : undefined,
      );
    }

    // The reason, once for each drag: at its start, or at its end when somebody selected the thing in between.
    // `false` ends the drag as Esc does.
    for (const [drag, changed] of Object.entries(CHANGED_BY_DRAG)) {
      eventBus.on([`${drag}.start`, `${drag}.end`], DRAG_PRIORITY, (event: Changing) =>
        !this.nothingHeld() && this.refuses(changed(event)) ? false : undefined,
      );
    }

    // A press on a held line. diagram-js would ask the rule and start no drag of a bend or of an end, without a
    // word, and would start the drag of a segment. This drag takes their place, so that a click still selects the
    // line and a drag tells the reason.
    if (!dragging) return;
    eventBus.on('element.mousedown', PRESS_PRIORITY, (event: { element?: Drawn; originalEvent?: MouseEvent }) => {
      const press = event.originalEvent;
      if (!event.element?.waypoints || !press || press.button !== 0) return undefined;
      const held = this.heldAmong(own(event.element));
      if (held.length === 0) return undefined;
      dragging.init(press, HELD_LINE_DRAG, { data: { context: { held } } });
      return true;
    });
    eventBus.on(`${HELD_LINE_DRAG}.start`, DRAG_PRIORITY, (event: { context?: { held?: Held[] } }) => {
      if (event.context?.held) this.host.refuse(event.context.held);
      return false;
    });
  }
}
