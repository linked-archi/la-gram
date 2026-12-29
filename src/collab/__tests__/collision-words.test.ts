/**
 * The sentences that la-gram's window shows its person when somebody else in the room changed the same thing at the
 * same moment, or deleted what the person was dragging (key design decision 159).
 */
import { describe, expect, it } from 'vitest';
import type { Collision, CollisionAct, CollisionSubject } from '../../rooms/client/index.js';
import { collisionWords, dragWords } from '../collision-words.js';

const concept = (label: string): CollisionSubject => ({ iri: `urn:test/${label}`, is: 'concept', label });
const relationship = (label: string, ends: [string, string] = ['Billing', 'Portal']): CollisionSubject => ({
  iri: `urn:test/relationship/${label}`,
  is: 'relationship',
  label,
  ends,
});
const view = (label: string, viewKind: CollisionSubject['viewKind'] = 'Diagram'): CollisionSubject => ({
  iri: `urn:test/view/${label}`,
  is: 'view',
  label,
  viewKind,
});
const box = (label: string, on = 'Overview'): CollisionSubject => ({ iri: `urn:test/box/${label}`, is: 'box', label, view: on });
const line = (label: string, ends: [string, string], on = 'Overview'): CollisionSubject => ({
  iri: `urn:test/line/${label}`,
  is: 'line',
  label,
  ends,
  view: on,
});

const overlay = (label: string): CollisionSubject => ({ iri: 'urn:test:overlay', is: 'overlay', label });
/** A change of the person that was lost because somebody deleted the thing. */
const deleted = (what: CollisionSubject, did: CollisionAct): Collision => ({ lost: 'own', kind: 'deleted', what, did });
/** A change of the person that was lost because somebody else's value was kept. */
const overwritten = (what: CollisionSubject, did: CollisionAct, kept: CollisionAct): Collision => ({
  lost: 'own',
  kind: 'overwritten',
  what,
  did,
  kept,
});

describe('collisionWords', () => {
  it('says nothing when the person lost nothing', () => {
    expect(collisionWords([], ['Ana'], false)).toBeUndefined();
    // The other person's change was lost. That person sees an ordinary change, and this one has nothing to learn.
    const others: Collision = { lost: 'other', kind: 'deleted', what: concept('Billing'), did: 'changed' };
    expect(collisionWords([others], ['Ana'], false)).toBeUndefined();
    expect(collisionWords([others], ['Ana'], true)).toBeUndefined();
  });

  it.each([
    [deleted(concept('Billing'), 'renamed'), 'Ana deleted "Billing" while you renamed it.'],
    [deleted(concept('Billing'), 'moved'), 'Ana deleted "Billing" while you moved it.'],
    [deleted(concept('Billing'), 'resized'), 'Ana deleted "Billing" while you resized it.'],
    [deleted(concept('Billing'), 'placed'), 'Ana deleted "Billing" while you added it to a diagram.'],
    [deleted(concept('Billing'), 'connected'), 'Ana deleted "Billing" while you connected a relationship to it.'],
    [deleted(concept('Billing'), 'changed'), 'Ana deleted "Billing" while you changed it.'],
    [deleted(concept(''), 'changed'), 'Ana deleted something without a name while you changed it.'],
    [deleted(relationship('pays'), 'renamed'), 'Ana deleted the relationship "pays" while you renamed it.'],
    [deleted(relationship(''), 'changed'), 'Ana deleted the relationship from "Billing" to "Portal" while you changed it.'],
    [deleted(relationship('', ['', 'Portal']), 'changed'), 'Ana deleted a relationship while you changed it.'],
    [deleted(relationship('pays'), 'connected'), 'Ana deleted the relationship "pays" while you added it to a diagram.'],
    [deleted(view('Overview'), 'changed'), 'Ana deleted the diagram "Overview" while you changed it.'],
    [deleted(view('Applications', 'Catalog'), 'changed'), 'Ana deleted the catalog "Applications" while you changed it.'],
    [deleted(view('Who serves whom', 'Matrix'), 'changed'), 'Ana deleted the matrix "Who serves whom" while you changed it.'],
    [deleted(view(''), 'changed'), 'Ana deleted a diagram without a name while you changed it.'],
    [deleted(overlay('Workshop'), 'changed'), 'Ana deleted the annotations "Workshop" while you changed them.'],
    [deleted(overlay('Workshop'), 'renamed'), 'Ana deleted the annotations "Workshop" while you renamed them.'],
    [deleted(overlay(''), 'changed'), 'Ana deleted annotations without a name while you changed them.'],
    [
      { ...deleted(overlay('Workshop'), 'changed'), movedBack: true },
      'Ana deleted the annotations "Workshop" while you changed them. What you moved there is back where it was.',
    ],
    [deleted(box('Billing'), 'moved'), 'Ana removed "Billing" from "Overview" while you moved it.'],
    [deleted(box('Billing', ''), 'connected'), 'Ana removed "Billing" from its diagram while you connected a relationship to it.'],
    [
      deleted(line('', ['Billing', 'CRM']), 'changed'),
      'Ana removed the relationship from "Billing" to "CRM" from "Overview" while you changed it.',
    ],
  ])('tells of a deletion in one sentence, with what the person had done: %#', (collision, words) => {
    expect(collisionWords([collision], ['Ana'], false)).toBe(words);
  });

  it.each([
    [overwritten(box('Billing'), 'moved', 'moved'), 'Ana moved "Billing" at the same moment. It is where Ana put it.'],
    [overwritten(box('Billing'), 'moved', 'resized'), 'Ana resized "Billing" at the same moment. It has the size that Ana gave it.'],
    [overwritten(concept('Invoicing'), 'renamed', 'renamed'), 'Ana renamed "Invoicing" at the same moment. It has the name that Ana gave it.'],
    [
      overwritten(overlay('Workshop'), 'renamed', 'renamed'),
      'Ana renamed the annotations "Workshop" at the same moment. They have the name that Ana gave them.',
    ],
    [overwritten(relationship('pays'), 'changed', 'changed'), 'Ana changed the relationship "pays" at the same moment. It is as Ana left it.'],
    [
      overwritten(relationship('pays'), 'connected', 'changed'),
      'Ana changed the relationship "pays" at the same moment. Your line for it was removed, because its diagram does not show what it connects now.',
    ],
  ])('tells in one sentence whose value was kept: %#', (collision, words) => {
    expect(collisionWords([collision], ['Ana'], false)).toBe(words);
  });

  it('names the people who made the other change, or says "somebody" for a person whom the window never saw', () => {
    const gone = deleted(concept('Billing'), 'renamed');
    const moved = overwritten(box('Billing'), 'moved', 'moved');
    expect(collisionWords([gone], [], false)).toBe('Somebody deleted "Billing" while you renamed it.');
    expect(collisionWords([gone], ['Ana', 'Ben'], false)).toBe('Ana and Ben deleted "Billing" while you renamed it.');
    expect(collisionWords([gone], ['Ana', 'Ben', 'Cy'], false)).toBe('Ana, Ben, and Cy deleted "Billing" while you renamed it.');
    // A second sentence repeats one person's name, and calls several people, or nobody known, "they".
    expect(collisionWords([moved], [], false)).toBe('Somebody moved "Billing" at the same moment. It is where they put it.');
    expect(collisionWords([moved], ['Ana', 'Ben'], false)).toBe('Ana and Ben moved "Billing" at the same moment. It is where they put it.');
  });

  it('lists several lost changes in one message, by the names of their things', () => {
    const lost = [
      deleted(relationship('pays'), 'renamed'),
      overwritten(box('Portal'), 'moved', 'moved'),
      deleted(concept(''), 'changed'),
      deleted(box('CRM'), 'moved'),
      deleted(concept('Billing'), 'renamed'),
      overwritten(relationship('', ['Billing', 'CRM']), 'connected', 'changed'),
    ];

    expect(collisionWords(lost, ['Ana'], false)).toBe(
      'Ana changed 6 things at the same moment as you, and your changes to them were lost: "Billing" (deleted), ' +
        '"CRM" (removed from "Overview"), the relationship "pays" (deleted), "Portal" (moved), ' +
        'something without a name (deleted), and the relationship from "Billing" to "CRM" (changed).',
    );
  });

  it('says in the list as well that what was moved into deleted annotations is back', () => {
    const gone = { ...deleted(overlay('Workshop'), 'changed'), movedBack: true };
    expect(collisionWords([gone, deleted(overlay('Board'), 'renamed')], ['Ana'], false)).toBe(
      'Ana changed 2 things at the same moment as you, and your changes to them were lost: the annotations "Board" (deleted) and ' +
        'the annotations "Workshop" (deleted; what you moved there is back where it was).',
    );
    expect(collisionWords([gone], ['Ana'], true)).toBe(
      'While you were offline, Ana changed something that you changed too, and your change to it was lost: ' +
        'the annotations "Workshop" (deleted; what you moved there is back where it was).',
    );
  });

  it('counts and lists only what the person lost', () => {
    const lost = [
      deleted(concept('Billing'), 'renamed'),
      { lost: 'other', kind: 'deleted', what: concept('Ledger'), did: 'changed' } satisfies Collision,
      overwritten(concept('Portal'), 'renamed', 'renamed'),
    ];

    expect(collisionWords(lost, ['Ana'], false)).toBe(
      'Ana changed 2 things at the same moment as you, and your changes to them were lost: "Billing" (deleted) and "Portal" (renamed).',
    );
  });

  it('names eight things at most, and says how many more there are', () => {
    const lost = Array.from({ length: 11 }, (_, i) => deleted(concept(`Service ${String(i + 1).padStart(2, '0')}`), 'changed'));

    const words = collisionWords(lost, ['Ana'], false)!;

    expect(words).toContain('Ana changed 11 things at the same moment as you');
    expect(words).toContain('"Service 08" (deleted), and 3 more.');
    expect(words).not.toContain('Service 09');
  });

  it('lists what was lost while the window had no connection, also when it is one thing', () => {
    const gone = deleted(concept('Billing'), 'renamed');
    const moved = overwritten(box('Portal'), 'moved', 'resized');

    expect(collisionWords([gone], ['Ana'], true)).toBe(
      'While you were offline, Ana changed something that you changed too, and your change to it was lost: "Billing" (deleted).',
    );
    expect(collisionWords([gone, moved], ['Ana', 'Ben'], true)).toBe(
      'While you were offline, Ana and Ben changed 2 things that you changed too, and your changes to them were lost: ' +
        '"Billing" (deleted) and "Portal" (resized).',
    );
    expect(collisionWords([gone], [], true)).toBe(
      'While you were offline, somebody changed something that you changed too, and your change to it was lost: "Billing" (deleted).',
    );
  });
});

describe('dragWords', () => {
  it('says who deleted what the person was dragging', () => {
    expect(dragWords({ held: ['Billing'], over: [], inModel: false }, ['Ana'])).toBe('Ana deleted "Billing" while you were dragging it.');
    expect(dragWords({ held: ['Billing', 'Portal'], over: [], inModel: false }, ['Ana'])).toBe(
      'Ana deleted "Billing" and "Portal" while you were dragging them.',
    );
    expect(dragWords({ held: ['Billing'], over: [], inModel: false }, [])).toBe('Somebody deleted "Billing" while you were dragging it.');
  });

  it('says "something" for a thing without a name', () => {
    expect(dragWords({ held: [''], over: [], inModel: false }, ['Ana'])).toBe('Ana deleted something while you were dragging it.');
    expect(dragWords({ held: ['', 'Billing'], over: [], inModel: false }, ['Ana'])).toBe('Ana deleted "Billing" while you were dragging it.');
  });

  it('says that a thing was removed from the diagram when the model still has it', () => {
    expect(dragWords({ held: ['Billing'], over: [], inModel: true }, ['Ana'])).toBe(
      'Ana removed "Billing" from the diagram while you were dragging it.',
    );
  });

  it('says what the person was dragging onto, when only that is gone', () => {
    expect(dragWords({ held: [], over: ['Portal'], inModel: false }, ['Ana'])).toBe(
      'Ana deleted "Portal" while you were dragging something onto it.',
    );
    // What the drag was changing says more than what it was over.
    expect(dragWords({ held: ['Billing'], over: ['Portal'], inModel: false }, ['Ana'])).toBe('Ana deleted "Billing" while you were dragging it.');
  });

  it('says that the diagram was deleted, whatever the drag held', () => {
    expect(dragWords({ view: 'Overview', held: ['Billing'], over: [], inModel: false }, ['Ana'])).toBe(
      'Ana deleted the diagram "Overview" while you were dragging on it.',
    );
    expect(dragWords({ view: '', held: [], over: [], inModel: false }, ['Ana'])).toBe('Ana deleted the diagram while you were dragging on it.');
  });
});
