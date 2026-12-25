/**
 * Two executions as one undo step (Req 4.2: a line drawn with no type chosen, and the type then picked from
 * the menu the drawing opened). diagram-js's command stack groups its actions by an id — undo takes back every
 * action of the last id, redo redoes every action of the next — and gives each `execute` an id of its own.
 * diagram-js 14 has no public way to make a later execution part of an earlier one, so this sets the later
 * one's ids on the stack; where the stack is not as expected, it changes nothing. It reads the stack too: the
 * last step, and whether undo brings back a statement a step took away (VT-DD-8).
 *
 * It also stops diagram-js from drawing on undo and redo while the canvas draws from the store
 * ({@link leftToStore}).
 */

/** A statement, as far as {@link undoBringsBack} reads it. */
export interface StatementLike {
  subject: { value: string };
  predicate: { value: string };
  object: { value: string };
  graph: { termType: string };
}

interface StackAction {
  id?: number;
  /** A recorded change's context (`RdfChangeContext` in `rdf-modeling.ts`): what the step changed in the store. */
  context?: { diff?: { added?: unknown; removed?: unknown } };
}

interface StackInternals {
  _stack: StackAction[];
  _stackIdx: number;
}

function internals(commandStack: unknown): StackInternals | undefined {
  const stack = commandStack as Partial<StackInternals> | undefined;
  return stack && Array.isArray(stack._stack) && typeof stack._stackIdx === 'number' ? (stack as StackInternals) : undefined;
}

/** The id of the step an undo would take back, if any. */
export function lastStepId(commandStack: unknown): number | undefined {
  const stack = internals(commandStack);
  return stack ? stack._stack[stack._stackIdx]?.id : undefined;
}

/**
 * Whether undo, step after step, brings back a statement now gone: of the steps undo takes back, the last whose
 * recorded change touches what `matches` took it away. Read newest first from what each step recorded it changed; a
 * step that added it ends the search, as does the stack's bottom — a view opened clears the stack
 * (`DiagramCanvas.showView`), and a step done after an undo drops those redo had.
 */
export function undoBringsBack(commandStack: unknown, matches: (statement: StatementLike) => boolean): boolean {
  const stack = internals(commandStack);
  if (!stack) return false;
  for (let i = stack._stackIdx; i >= 0; i--) {
    const diff = stack._stack[i]?.context?.diff;
    if (!diff || !Array.isArray(diff.added) || !Array.isArray(diff.removed)) continue;
    // Added last, by a change that removed and added it again too: it is there after the step.
    if ((diff.added as StatementLike[]).some(matches)) return false;
    if ((diff.removed as StatementLike[]).some(matches)) return true;
  }
  return false;
}

/**
 * Make the last step part of step `id` when that is the step right before it, so that one undo takes both
 * back and one redo redoes both. False, changing nothing, when something else was done in between, when the
 * last step is `id` itself, or when the stack is not diagram-js's.
 */
export function joinLastStep(commandStack: unknown, id: number): boolean {
  const stack = internals(commandStack);
  if (!stack) return false;
  const last = stack._stack[stack._stackIdx];
  if (last?.id === undefined || last.id === id) return false;
  let first = stack._stackIdx;
  while (first > 0 && stack._stack[first - 1]?.id === last.id) first--;
  if (stack._stack[first - 1]?.id !== id) return false;
  for (let i = first; i <= stack._stackIdx; i++) stack._stack[i].id = id;
  return true;
}

/**
 * A command whose `run` executes others nested in it, so that they are one step on the stack, and one step to
 * join to an earlier one with {@link joinLastStep} — the lines of an element placed from the model tree, drawn
 * once the modeller says so (Req 10.28). It changes nothing itself; undo and redo replay what it nested.
 */
export const IN_ONE_STEP_COMMAND = 'la.in-one-step';

/** {@link IN_ONE_STEP_COMMAND}'s handler. */
export class InOneStepHandler {
  preExecute(context: { run: () => void }): void {
    context.run();
  }

  execute(): unknown[] {
    return [];
  }

  revert(): unknown[] {
    return [];
  }
}

/** A handler of one of diagram-js's commands. These commands change the drawing only, never the model. */
interface DrawingHandler {
  execute?(context: object): unknown;
  revert?(context: object): unknown;
}

/** The class of a {@link DrawingHandler}. `$inject` names the services that its constructor takes. */
export type DrawingHandlerClass = { $inject?: string[]; new (...services: any[]): DrawingHandler };

/**
 * Returns a handler for one of diagram-js's commands that does nothing on undo and redo while `drawnFromStore` returns
 * true. The canvas then draws what the store holds after the step, so the old drawing is not needed. Bringing it back
 * could also fail: diagram-js cannot move a shape that another tab or another person has removed since. Its error would
 * leave the command stack inside that step, and the app would not hear of any later edit on the canvas.
 */
export function leftToStore(command: string, Handler: DrawingHandlerClass, drawnFromStore: () => boolean): DrawingHandlerClass {
  return class extends Handler {
    // The injector reads this from the class itself, not from the class that it extends.
    static override $inject = Handler.$inject ?? [];

    /** The contexts of the steps done so far. A step that is redone has the same context again. */
    private readonly done = new WeakSet<object>();

    override execute(context: object): unknown {
      if (this.done.has(context) && drawnFromStore()) return [];
      this.done.add(context);
      return super.execute?.(context);
    }

    override revert(context: object): unknown {
      // Undoing the creation of a shape still takes the shape off the canvas. The next command of the same step gives it
      // another id, so the canvas could not find it afterwards. This cannot fail: what is not on the canvas is skipped.
      // A line is left to the canvas like everything else. After a redo that was drawn from the store, another line can
      // have its id. diagram-js would take that one off the canvas, and leave it attached to the shapes at its ends.
      if (command !== 'shape.create' && drawnFromStore()) return [];
      return super.revert?.(context);
    }
  };
}
