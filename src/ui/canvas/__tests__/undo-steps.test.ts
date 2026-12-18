/**
 * Reading diagram-js's command stack by step (`undo-steps.ts`): the last step undo takes back, and whether undo brings
 * back a statement a step took away.
 */
import { describe, expect, it } from 'vitest';
import { lastStepId, undoBringsBack, type StatementLike } from '../undo-steps.js';

/** A stack as diagram-js keeps it: its actions, each with its step's id, and the index of the last one done. */
const stack = (ids: number[], done: number) => ({ _stack: ids.map((id) => ({ id })), _stackIdx: done });

/** A statement in the default graph. */
const statement = (subject: string): StatementLike => ({
  subject: { value: subject },
  predicate: { value: 'type' },
  object: { value: 'View' },
  graph: { termType: 'DefaultGraph' },
});
/** A recorded change's action, as `RdfChangeHandler` leaves its context. */
const changed = (id: number, diff: { added?: string[]; removed?: string[] }) => ({
  id,
  context: { diff: { added: (diff.added ?? []).map(statement), removed: (diff.removed ?? []).map(statement) } },
});
const isView = (statement: StatementLike) => statement.subject.value === 'view';

describe('undo steps', () => {
  it('reads the step undo takes back, and none from an empty stack or one not diagram-js’s', () => {
    expect(lastStepId(stack([1, 2, 2], 2))).toBe(2);
    expect(lastStepId(stack([1, 2, 2], 0))).toBe(1);
    expect(lastStepId(stack([], -1))).toBeUndefined();
    expect(lastStepId({})).toBeUndefined();
  });

  it('says whether undo brings a statement back: the last step undo takes back that touches it took it away (VT-DD-8)', () => {
    const made = changed(1, { added: ['view'] });
    const taken = changed(2, { removed: ['view', 'other'] });
    const drawn = { id: 3, context: {} };
    const unrelated = changed(4, { added: ['other'] });
    // Taken away, then steps that do not touch it: undo, step after step, brings it back.
    expect(undoBringsBack({ _stack: [made, taken, drawn, unrelated], _stackIdx: 3 }, isView)).toBe(true);
    // The step that took it away undone: what is left of the undo steps made it, so it is there, or gone by no step.
    expect(undoBringsBack({ _stack: [made, taken, drawn], _stackIdx: 0 }, isView)).toBe(false);
    // Brought back by a later step: gone again, it is by no step undo takes back.
    expect(undoBringsBack({ _stack: [taken, changed(5, { added: ['view'] })], _stackIdx: 1 }, isView)).toBe(false);
    // Removed and added again in one step: there after it.
    expect(undoBringsBack({ _stack: [changed(6, { removed: ['view'], added: ['view'] })], _stackIdx: 0 }, isView)).toBe(false);
    // No step touches it, the stack cleared, or a stack not diagram-js's.
    expect(undoBringsBack({ _stack: [unrelated], _stackIdx: 0 }, isView)).toBe(false);
    expect(undoBringsBack(stack([], -1), isView)).toBe(false);
    expect(undoBringsBack(undefined, isView)).toBe(false);
  });
});
