/**
 * Random histories of two tabs over one model (key design decisions 149 and 160).
 *
 * Each tab makes edits, and undoes and redoes its own steps, in any order with the other tab. After every edit, undo
 * and redo the model has to be one that la-gram could have written, and a redo has to give back exactly what its undo
 * took when nothing else has changed in between. `undo-history-harness.ts` lists what is checked.
 *
 * A history that fails is printed in its shortest form, with the numbers that run it again.
 */
import { afterAll, describe, it } from 'vitest';
import fc from 'fast-check';
import { EDITS, HistoryRunner, type Action, type History } from './undo-history-harness.js';

/** How many numbers an action has to choose with. The edit that needs the most, a line with three bends, needs eight. */
const CHOICES = 8;
/** Largest number of actions in a history. */
const LENGTH = 40;

const action: fc.Arbitrary<Action> = fc.record({
  tab: fc.constantFrom(0, 1),
  // About half of the actions are edits. Of the rest, a few more are undos than redos, so that a redo finds a step.
  what: fc.oneof({ weight: 11, arbitrary: fc.constantFrom(...EDITS) }, { weight: 5, arbitrary: fc.constant('undo') }, { weight: 4, arbitrary: fc.constant('redo') }),
  choices: fc.array(fc.nat(9999), { minLength: CHOICES, maxLength: CHOICES }),
  probe: fc.boolean(),
});
const history: fc.Arbitrary<History> = fc.record({ sameDiagram: fc.boolean(), actions: fc.array(action, { maxLength: LENGTH, size: 'max' }) });

/**
 * The histories of a run. They are the same in every run, so that a failure is a failure of the change under test.
 * `UNDO_HISTORIES=5000 UNDO_SEED=7 npx vitest …` searches further, through other histories.
 */
const RUNS = { numRuns: Number(process.env.UNDO_HISTORIES ?? 200), seed: Number(process.env.UNDO_SEED ?? 160) };

describe('random histories of two tabs over one model', () => {
  const runner = new HistoryRunner();
  afterAll(() => runner.dispose());

  it(
    'leave a model that la-gram could have written, after every edit, undo and redo',
    async () => {
      await fc.assert(
        fc.asyncProperty(history, async (made) => {
          // The store frees what a history has read only when the event loop turns.
          await new Promise((resolve) => setTimeout(resolve, 0));
          const wrong = runner.run(made);
          if (wrong) throw new Error(wrong);
        }),
        RUNS,
      );
    },
    Math.max(20_000, RUNS.numRuns * 100),
  );
});
