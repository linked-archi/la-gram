/**
 * Two executions as one undo step (Req 4.2: a line drawn with no type chosen, and the type then picked from
 * the menu the drawing opened). diagram-js's command stack groups its actions by an id — undo takes back every
 * action of the last id, redo redoes every action of the next — and gives each `execute` an id of its own.
 * diagram-js 14 has no public way to make a later execution part of an earlier one, so this sets the later
 * one's ids on the stack; where the stack is not as expected, it changes nothing. It reads the stack too: the
 * last step, and whether undo brings back a statement a step took away (VT-DD-8).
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
