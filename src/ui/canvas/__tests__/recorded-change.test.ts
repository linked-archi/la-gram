/** Undo and redo of a model change, also when another tab or another person has changed the same things since. */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { DataFactory, Store } from 'n3';
import type { NamedNode, Quad } from '@rdfjs/types';
import { OxigraphRdfStore } from '@linked.archi/kernel/rdf-engine/rdf-store.js';
import { ObservableRdfStore, quadKey } from '@linked.archi/kernel/rdf-engine/observable-store.js';
import { SingleValued } from '@linked.archi/kernel/rdf-engine/single-valued.js';
import { NAMESPACES } from '@linked.archi/kernel/rdf-engine/namespaces.js';
import { modelQuads } from '@linked.archi/kernel/model-manager/model-queries.js';
import { EditProvenance, PROVENANCE_TERMS } from '@linked.archi/kernel/model-manager/provenance.js';
import { OxigraphRelationshipManager } from '@linked.archi/kernel/model-manager/relationship-manager.js';
import { OxigraphViewManager } from '@linked.archi/kernel/model-manager/view-manager.js';
import { IRI, T, doubleLiteral, langLiteral, nn, triple, tripleTerm } from '@linked.archi/kernel/model-manager/vocabulary.js';
import { RdfChangeHandler, type RdfChangeContext } from '../rdf-modeling.js';
import { setValueLimits } from '../recorded-change.js';

const SUBJECT = nn('http://purl.org/dc/terms/subject');
const inner = new OxigraphRdfStore();
const store = new ObservableRdfStore(inner);
const views = new OxigraphViewManager(store);
const relationships = new OxigraphRelationshipManager(store);
const named = (name: string) => nn(`https://example.org/m/${name}`);
const [box, shop] = ['node-shop', 'shop'].map(named) as [NamedNode, NamedNode];
const text = (value: string) => DataFactory.literal(value) as unknown as Quad['object'];

afterAll(() => inner.dispose());
beforeEach(() => {
  store.removeQuads(modelQuads(store));
  store.addQuads([
    triple(box, T.rdfType, named('Box')),
    triple(box, T.boundsX, doubleLiteral(10)),
    triple(shop, T.rdfType, named('Shop')),
    triple(shop, T.prefLabel, langLiteral('Shop', 'en')),
    triple(shop, T.prefLabel, langLiteral('Winkel', 'nl')),
    triple(shop, SUBJECT, text('sales')),
  ]);
});

/** Replaces one value of a property by another. */
const replace = (subject: NamedNode, property: NamedNode, old: Quad['object'], value: Quad['object']) => () => {
  store.removeQuads([triple(subject, property, old)]);
  store.addQuads([triple(subject, property, value)]);
};
const moveTo = (from: number, to: number) => replace(box, T.boundsX, doubleLiteral(from), doubleLiteral(to));
const valuesOf = (subject: NamedNode, property: NamedNode) => store.getQuads(subject, property).map((q) => q.object.value).sort();
const statements = () => modelQuads(store).map(quadKey).sort();

/** Makes a change as one undo step of a tab. */
const step = (apply: () => void) => {
  const handler = new RdfChangeHandler(store);
  const context: RdfChangeContext = { apply };
  handler.execute(context);
  return { undo: () => handler.revert(context), redo: () => handler.execute(context) };
};

/** Makes a change as one undo step, and checks that undo gives the model from before it and redo the one from after it. */
const expectExact = (apply: () => void) => {
  const before = statements();
  const change = step(apply);
  const after = statements();
  for (let time = 0; time < 2; time++) {
    change.undo();
    expect(statements()).toEqual(before);
    change.redo();
    expect(statements()).toEqual(after);
  }
  change.undo();
};

describe('undo and redo of a model change', () => {
  it('are exact when nothing else has changed', () => expectExact(moveTo(10, 20)));

  it('are exact for a step that writes the same statements several times', () => {
    const [orders, sales] = ['orders', 'sales'].map((value) => [triple(shop, SUBJECT, text(value))]) as [Quad[], Quad[]];
    expectExact(() => {
      store.addQuads(orders);
      store.removeQuads(orders);
      store.addQuads(orders);
      store.removeQuads(sales);
      store.addQuads(sales);
    });
  });

  it.each([
    ['replaces', replace(shop, T.prefLabel, langLiteral('Shop', 'en'), langLiteral('Market', 'en'))],
    ['removes', () => store.removeQuads([triple(shop, T.prefLabel, langLiteral('Shop', 'en'))])],
    ['adds', () => store.addQuads([triple(shop, T.prefLabel, langLiteral('Market', 'en'))])],
  ])('are exact for a step that %s one of two names in the same language, which another program can write', (_, apply) => {
    store.addQuads([triple(shop, T.prefLabel, langLiteral('Store', 'en'))]);
    expectExact(apply);
  });

  it('keep a position that another tab has set since, because a box has only one', () => {
    const move = step(moveTo(10, 20));
    moveTo(20, 30)();
    const found = statements();
    move.undo();
    expect(valuesOf(box, T.boundsX)).toEqual(['30']);
    move.redo();
    expect(statements()).toEqual(found);
  });

  it('keep a position that another tab has set between the undo and the redo', () => {
    const move = step(moveTo(10, 20));
    move.undo();
    moveTo(10, 15)();
    move.redo();
    expect(valuesOf(box, T.boundsX)).toEqual(['15']);
    move.undo();
    expect(valuesOf(box, T.boundsX)).toEqual(['15']);
  });

  it('keep a position that another tab has set after the step removed the old one', () => {
    const removal = step(() => store.removeQuads(store.getQuads(box, T.boundsX)));
    store.addQuads([triple(box, T.boundsX, doubleLiteral(30))]);
    removal.undo();
    expect(valuesOf(box, T.boundsX)).toEqual(['30']);
  });

  it.each<[string, () => void]>([
    ['replaced', replace(shop, T.prefLabel, langLiteral('Winkel', 'nl'), langLiteral('Zaak', 'nl'))],
    ['removed', () => store.removeQuads([triple(shop, T.prefLabel, langLiteral('Winkel', 'nl'))])],
  ])('keep a newer name, and bring back the name in another language that the step %s', (_, changeOther) => {
    const rename = step(() => {
      replace(shop, T.prefLabel, langLiteral('Shop', 'en'), langLiteral('Store', 'en'))();
      changeOther();
    });
    replace(shop, T.prefLabel, langLiteral('Store', 'en'), langLiteral('Market', 'en'))();
    rename.undo();
    expect(valuesOf(shop, T.prefLabel)).toEqual(['Market', 'Winkel']);
  });

  it.each([
    ['a subject', SUBJECT, text('sales'), text('orders'), text('returns')],
    ['the type', T.rdfType, named('Shop'), named('Store'), named('Market')],
  ])('do not bring back %s that the step replaced when another tab has replaced the new one', (_, property, old, mine, theirs) => {
    const change = step(replace(shop, property, old, mine));
    replace(shop, property, mine, theirs)();
    const found = statements();
    change.undo();
    expect(statements()).toEqual(found);
    change.redo();
    expect(statements()).toEqual(found);
  });

  it('bring back a subject that the step removed, beside one that another tab has added since', () => {
    const removal = step(() => store.removeQuads(store.getQuads(shop, SUBJECT)));
    store.addQuads([triple(shop, SUBJECT, text('returns'))]);
    removal.undo();
    expect(valuesOf(shop, SUBJECT)).toEqual(['returns', 'sales']);
  });

  it('remove what the step created with everything said about it since, and give all of it back', () => {
    const before = statements();
    const point = named('link-1-point-2');
    const drawn = step(() => store.addQuads([triple(point, T.rdfType, T.Point), triple(point, T.pointX, doubleLiteral(300))]));
    store.removeQuads(store.getQuads(point, T.pointX));
    store.addQuads([triple(point, T.pointX, doubleLiteral(82)), triple(point, T.pointY, doubleLiteral(300))]);
    const found = statements();
    drawn.undo();
    expect(statements()).toEqual(before);
    drawn.redo();
    expect(statements()).toEqual(found);
  });

  it.each<[string, () => void]>([
    ['replaced', replace(shop, SUBJECT, text('sales'), text('orders'))],
    ['removed', () => store.removeQuads(store.getQuads(shop, SUBJECT))],
  ])('do not bring back a value that the step %s when another tab has removed the whole thing since', (_, apply) => {
    const change = step(apply);
    store.removeQuads(store.getQuads(shop));
    const found = statements();
    change.undo();
    expect(statements()).toEqual(found);
    change.redo();
    expect(statements()).toEqual(found);
  });

  it('bring back what the step removed', () => expectExact(() => store.removeQuads(store.getQuads(box))));

  it('leave what was there before the step, although the step only added to it', () =>
    expectExact(() => store.addQuads([triple(shop, T.rdfType, named('Building')), triple(shop, SUBJECT, text('orders'))])));

  it('do not take a thing for a new one when the step has replaced all that was said about it', () => {
    const order = named('order');
    store.addQuads([triple(order, T.rdfType, named('Order'))]);
    const change = step(replace(order, T.rdfType, named('Order'), named('Purchase')));
    change.undo();
    expect(valuesOf(order, T.rdfType)).toEqual([named('Order').value]);
    change.redo();
    store.addQuads([triple(order, T.prefLabel, langLiteral('Order', 'en'))]);
    change.undo();
    expect(valuesOf(order, T.rdfType)).toEqual([named('Order').value]);
    expect(valuesOf(order, T.prefLabel)).toEqual(['Order']);
  });

  /** Returns a statement of a metamodel. Each metamodel is in a graph of its own. */
  const ofMetamodel = (subject: NamedNode, property: NamedNode, value: Quad['object']) =>
    DataFactory.quad(subject as never, property as never, value as never, DataFactory.namedNode('https://example.org/metamodel')) as unknown as Quad;

  it('keep a newer value also when a loaded metamodel has the value that the step gave', () => {
    const inMetamodel = ofMetamodel(shop, SUBJECT, text('orders'));
    store.addQuads([inMetamodel]);
    const change = step(replace(shop, SUBJECT, text('sales'), text('orders')));
    replace(shop, SUBJECT, text('orders'), text('returns'))();
    const found = statements();
    change.undo();
    expect(statements()).toEqual(found);
    store.removeQuads([inMetamodel]);
  });

  describe('with a metamodel that gives a box one subject at most', () => {
    const shape = named('BoxShape');
    const metamodel = new Store([
      triple(shape, nn(`${NAMESPACES.sh}targetClass`), named('Box')),
      triple(shape, nn(`${NAMESPACES.sh}path`), SUBJECT),
      triple(shape, nn(`${NAMESPACES.sh}maxCount`), DataFactory.literal(1) as unknown as Quad['object']),
    ] as never[]);
    const limits = SingleValued.from({ getQuads: (s, p, o) => metamodel.getQuads(s as never, p as never, o as never, null) as unknown as Quad[] });
    beforeAll(() => setValueLimits(store, () => limits));
    afterAll(() => setValueLimits(store, () => SingleValued.builtIn()));
    const add = (subject: NamedNode, value: string) => () => store.addQuads([triple(subject, SUBJECT, text(value))]);

    it.each([
      ['a box keeps the newer one', box, ['returns']],
      ['a shop gets both', shop, ['orders', 'returns']],
    ])('and a step that removes one, %s when another tab has added one since', (_, subject, expected) => {
      store.removeQuads(store.getQuads(subject, SUBJECT));
      add(subject, 'orders')();
      const removal = step(() => store.removeQuads(store.getQuads(subject, SUBJECT)));
      add(subject, 'returns')();
      removal.undo();
      expect(valuesOf(subject, SUBJECT)).toEqual(expected);
    });

    it('a box keeps the one that another tab has added between the undo and the redo', () => {
      const addition = step(add(box, 'orders'));
      addition.undo();
      add(box, 'returns')();
      addition.redo();
      expect(valuesOf(box, SUBJECT)).toEqual(['returns']);
      addition.undo();
      expect(valuesOf(box, SUBJECT)).toEqual(['returns']);
    });
  });

  it('look at the model only, not at what a loaded metamodel says about the same thing', () => {
    const before = statements();
    const status = named('status');
    const inMetamodel = ofMetamodel(status, T.prefLabel, langLiteral('Status', 'en'));
    store.addQuads([inMetamodel]);
    const added = step(() => store.addQuads([triple(status, T.rdfType, named('Status'))]));
    store.addQuads([triple(status, SUBJECT, text('orders'))]);
    added.undo();
    expect(statements()).toEqual(before);
    expect(store.getQuads(status)).toHaveLength(1);
    store.removeQuads([inMetamodel]);
  });

  it('are one change each for whoever follows the model, and are not stamped', () => {
    const move = step(moveTo(10, 20));
    const changes: number[] = [];
    const stamper = vi.fn();
    const unsubscribe = store.subscribe(({ added, removed }) => changes.push(added.length + removed.length));
    store.setStamper(stamper);
    move.undo();
    move.redo();
    store.setStamper(null);
    unsubscribe();
    expect(changes).toEqual([2, 2]);
    expect(stamper).not.toHaveBeenCalled();
  });

  it('go back to the start when the older step is undone again after the newer one', () => {
    const before = statements();
    const one = step(moveTo(10, 20));
    const two = step(moveTo(20, 30));
    one.undo();
    one.redo();
    two.undo();
    one.undo();
    expect(statements()).toEqual(before);
  });

  it('take back the rest of a step after the newer change of a part of it is undone', () => {
    const before = statements();
    const both = step(() => {
      moveTo(10, 20)();
      replace(shop, SUBJECT, text('sales'), text('orders'))();
    });
    const theirs = step(moveTo(20, 30));
    both.undo();
    both.redo();
    theirs.undo();
    both.undo();
    expect(statements()).toEqual(before);
  });

  it('take back a new name beside a second name after the newer change of it is undone', () => {
    store.addQuads([triple(shop, T.prefLabel, langLiteral('Store', 'en'))]);
    const before = statements();
    const rename = step(replace(shop, T.prefLabel, langLiteral('Shop', 'en'), langLiteral('Market', 'en')));
    const theirs = step(replace(shop, T.prefLabel, langLiteral('Market', 'en'), langLiteral('Bazaar', 'en')));
    rename.undo();
    rename.redo();
    theirs.undo();
    rename.undo();
    expect(statements()).toEqual(before);
  });

  it.each<[string, () => void, () => void]>([
    ['has added the same itself', () => store.addQuads([triple(shop, SUBJECT, text('orders'))]), () => store.addQuads([triple(shop, SUBJECT, text('orders'))])],
    ['has removed the same itself', () => store.removeQuads(store.getQuads(shop, SUBJECT)), () => store.removeQuads(store.getQuads(shop, SUBJECT))],
    ['has made the same thing', () => store.addQuads([triple(named('order'), T.rdfType, named('Order')), triple(named('order'), SUBJECT, text('orders'))]), () => store.addQuads([triple(named('order'), T.rdfType, named('Order'))])],
    ['has added a second name', replace(shop, T.prefLabel, langLiteral('Shop', 'en'), langLiteral('Market', 'en')), () => store.addQuads([triple(shop, T.prefLabel, langLiteral('Store', 'en'))])],
  ])('go back to what was there before the redo when another tab %s between the undo and the redo', (_, apply, meanwhile) => {
    const change = step(apply);
    change.undo();
    meanwhile();
    const found = statements();
    change.redo();
    change.undo();
    expect(statements()).toEqual(found);
  });
});

describe('undo and redo of a change to a diagram', () => {
  const view = named('view');
  const line = `${view.value}#link-1`;
  let start: string[];

  /** Gives the line a route through points at these x. With none, no route is stored. */
  const bend =
    (...xs: number[]) =>
    () =>
      views.updateLinkWaypoints(view.value, line, xs.map((x) => ({ x, y: 40 })));
  const takeOff = () => views.removeRelationshipFromView(view.value, line);
  /** Returns the x of each point of the stored route. Fails if anything is left in the model of another route. */
  const route = () => {
    const xs = views.getLinks(view.value).flatMap(({ waypoints }) => waypoints.map(({ x }) => x));
    // Two statements for the step of the list, and three for the point itself.
    expect(modelQuads(store).filter(({ subject }) => subject.value.startsWith(`${line}-point`))).toHaveLength(5 * xs.length);
    return xs;
  };

  beforeEach(() => {
    store.addQuads([triple(view, T.rdfType, T.View)]);
    const [from, to] = [0, 400].map((x) => views.addFigure(view.value, { kind: 'note', text: 'Note', bounds: { x, y: 0, width: 80, height: 80 } }));
    views.addConnector(view.value, { sourceNodeIri: from!, targetNodeIri: to! }, [], line);
    bend(40, 200, 440)();
    views.addElementToView(view.value, shop.value);
    start = statements();
  });

  it('are exact for a line that gets another route, and for one that is taken off', () => {
    for (const change of [bend(), bend(40, 440), bend(40, 120, 200, 440), takeOff]) expectExact(change);
  });

  it.each<[string, () => void]>([
    ['gives it fewer bends', bend(40, 440)],
    ['takes its route away', bend()],
    ['moves its name', () => views.setLinkLabel(view.value, line, { x: 300, y: 0, width: 80, height: 20 })],
    ['puts its name back at its place', () => views.setLinkLabel(view.value, line, undefined)],
  ])('leave nothing behind of a line that another tab has taken off since a step that %s', (_, apply) => {
    views.setLinkLabel(view.value, line, { x: 200, y: 0, width: 80, height: 20 });
    const change = step(apply);
    takeOff();
    const found = statements();
    change.undo();
    expect(statements()).toEqual(found);
    change.redo();
    expect(statements()).toEqual(found);
  });

  it('keep a newer route whole, although it has every bend of the route of the step', () => {
    const detour = step(bend(40, 200, 300, 440));
    bend(40, 200, 300, 360, 440)();
    const found = statements();
    detour.undo();
    // A line is taken back whole or not at all (key design decision 160). The route of the other tab is the newer
    // one, so it stays, with its bend at 360.
    expect(statements()).toEqual(found);
    detour.redo();
    expect(statements()).toEqual(found);
  });

  it('take a route back when the step is undone again after the newer route has been taken back', () => {
    const detour = step(bend(40, 200, 300, 440));
    const theirs = step(bend(40, 200, 300, 360, 440));
    detour.undo();
    theirs.undo();
    detour.redo();
    detour.undo();
    expect(statements()).toEqual(start);
  });

  it('keep a newer route that has fewer bends than the old one', () => {
    const straighten = step(bend());
    bend(40, 440)();
    straighten.undo();
    expect(route()).toEqual([40, 440]);
  });

  it('bring a line back with a bend that another tab has moved between the undo and the redo', () => {
    const removal = step(takeOff);
    removal.undo();
    bend(40, 300, 440)();
    removal.redo();
    expect(route()).toEqual([]);
    removal.undo();
    expect(route()).toEqual([40, 300, 440]);
  });

  it('give a line its old route back when the line is there again', () => {
    const straighten = step(bend(40, 440));
    const removal = step(takeOff);
    straighten.undo();
    straighten.redo();
    removal.undo();
    expect(route()).toEqual([40, 440]);
    straighten.undo();
    expect(statements()).toEqual(start);
  });

  it('keep a newer route whole when the step gave the line its first route', () => {
    bend()();
    const detour = step(bend(40, 120, 440));
    bend(40, 200, 440)();
    detour.undo();
    // The points of a route are named by their place in it, so the newer route is made of the points that the step
    // created. They stay with the route (key design decision 160).
    expect(route()).toEqual([40, 200, 440]);
    bend(40, 120, 300, 440)();
    detour.redo();
    detour.undo();
    expect(route()).toEqual([40, 120, 300, 440]);
  });

  it('remove a list that the step created with the steps added to it since, but not the items', () => {
    const [first, second] = ['choice-1', 'choice-2'].map(named) as [NamedNode, NamedNode];
    const change = step(() => store.addQuads([triple(first, T.rdfFirst, box), triple(first, T.rdfRest, T.rdfNil)]));
    replace(first, T.rdfRest, T.rdfNil, second)();
    store.addQuads([triple(second, T.rdfFirst, shop), triple(second, T.rdfRest, T.rdfNil)]);
    change.undo();
    expect(statements()).toEqual(start);
  });

  it('leave the rest of a list when the step has put a new item in front of it', () => {
    const [first, second] = ['choice-1', 'choice-2'].map(named) as [NamedNode, NamedNode];
    store.addQuads([triple(second, T.rdfFirst, shop), triple(second, T.rdfRest, T.rdfNil)]);
    expectExact(() => store.addQuads([triple(first, T.rdfFirst, box), triple(first, T.rdfRest, second)]));
  });

  it('leave out a box whose element another tab has deleted since, and bring it back once the element is there again', () => {
    const removal = step(() => views.removeElementFromView(view.value, shop.value));
    const without = statements();
    const deletion = step(() => store.removeQuads(store.getQuads(shop)));
    const found = statements();
    removal.undo();
    // A box cannot show an element that is gone (key design decision 160).
    expect(statements()).toEqual(found);
    deletion.undo();
    expect(statements()).toEqual(without);
    removal.redo();
    removal.undo();
    expect(statements()).toEqual(start);
  });
});

describe('undo and redo of a change that records its date and its editor', () => {
  const model = named('model');
  let minute = 0;

  /** Makes a change at a new time, stamped with this person's name. */
  const as = <R>(name: string, change: () => R): R => {
    const provenance = editors.get(name) ?? new EditProvenance(store, {
      software: { iri: 'https://example.org/program', name: 'Program' },
      modelIri: () => model.value,
      namespace: () => 'https://example.org/m/',
      editor: () => ({ name }),
      now: () => new Date(Date.UTC(2026, 0, 1, 12, minute)),
    });
    editors.set(name, provenance);
    minute += 1;
    store.setStamper((diff) => provenance.stamp(diff));
    try {
      return change();
    } finally {
      store.setStamper(null);
    }
  };
  const editors = new Map<string, EditProvenance>();
  /** Returns the dates of the last edit of something, and the names of those who made it. */
  const lastEditOf = (subject: NamedNode) => {
    const values = (from: string[], property: string) => from.flatMap((iri) => valuesOf(nn(iri), nn(property)));
    const editedBy = values(values([subject.value], PROVENANCE_TERMS.wasGeneratedBy), PROVENANCE_TERMS.wasAssociatedWith);
    return { dates: values([subject.value], PROVENANCE_TERMS.generatedAtTime), by: values(editedBy, PROVENANCE_TERMS.name).filter((name) => name !== 'Program') };
  };
  const rename = replace(shop, T.prefLabel, langLiteral('Shop', 'en'), langLiteral('Store', 'en'));

  beforeEach(() => {
    editors.clear();
    minute = 0;
    store.addQuads([triple(model, T.rdfType, T.Model), triple(shop, T.inModel, model), triple(box, T.inModel, model)]);
  });

  it('are exact, also for the first change that a person makes', () => as('Ada', () => expectExact(rename)));

  it.each(['Ben', 'Ada'])('keep the date and the name of a newer edit, for Ada by %s', (name) => {
    as('Cy', replace(shop, SUBJECT, text('sales'), text('orders')));
    const change = as('Ada', () => step(rename));
    as(name, replace(shop, SUBJECT, text('orders'), text('returns')));
    const newer = lastEditOf(shop);
    expect(newer).toMatchObject({ dates: [expect.stringContaining('12:03')], by: [name] });
    change.undo();
    expect(valuesOf(shop, T.prefLabel)).toEqual(['Shop', 'Winkel']);
    expect(lastEditOf(shop)).toEqual(newer);
    change.redo();
    expect(lastEditOf(shop)).toEqual(newer);
  });

  it('keep the name of the person who has edited something else since, until nothing else has that edit any more', () => {
    const change = as('Ada', () => step(rename));
    as('Ada', moveTo(10, 20));
    change.undo();
    expect(lastEditOf(shop)).toEqual({ dates: [], by: [] });
    expect(lastEditOf(box)).toMatchObject({ by: ['Ada'] });
    change.redo();
    as('Ben', moveTo(20, 30));
    change.undo();
    const editors = store.getQuads(null, T.rdfType, nn(PROVENANCE_TERMS.person)).map(({ subject }) => valuesOf(subject as NamedNode, nn(PROVENANCE_TERMS.name)));
    expect(editors).toEqual([['Ben']]);
    expect(store.getQuads(null, nn(PROVENANCE_TERMS.endedAtTime))).toHaveLength(1);
  });
});

describe('undo and redo of a change to a relationship', () => {
  const LANGUAGE = 'https://example.org/language#';
  const metamodel = [
    ['Serving', 'serves'],
    ['Flow', 'flowsTo'],
  ].flatMap(([type, direct]) =>
    (
      [
        [type, T.subClassOf, T.QualifiedRelationship],
        [type, T.unqualifiedForm, nn(LANGUAGE + direct)],
        [`qualified${type}`, nn(`${NAMESPACES.rdfs}range`), nn(LANGUAGE + type)],
        [`qualified${type}`, T.unqualifiedForm, nn(LANGUAGE + direct)],
        // A type without a direct triple, as a language of one's own can have.
        ['Relation', T.subClassOf, T.QualifiedRelationship],
      ] as [string, NamedNode, NamedNode][]
    ).map(([subject, property, value]) => DataFactory.quad(nn(LANGUAGE + subject) as never, property as never, value as never, DataFactory.namedNode(LANGUAGE)) as unknown as Quad),
  );
  const elements = ['web', 'app', 'bank'].map((name) => triple(named(name), T.rdfType, named('Shop')));
  beforeAll(() => store.addQuads(metamodel));
  beforeEach(() => store.addQuads(elements));
  afterAll(() => store.removeQuads(metamodel));

  const nameOf = (iri: string) => iri.split(/[#/]/).pop()!;
  const draw = (name: string, source: string, target: string) => () =>
    relationships.createQualifiedRelationship({ iri: named(name).value, typeIri: `${LANGUAGE}Serving`, sourceIri: named(source).value, targetIri: named(target).value });
  const reconnect = (name: string, source: string, target: string) => () => relationships.reconnectRelationship(named(name).value, named(source).value, named(target).value);
  const retype = (name: string, type: string) => () => relationships.retypeRelationship(named(name).value, LANGUAGE + type);
  const remove = (name: string) => () => relationships.deleteRelationship(named(name).value);

  /**
   * Returns the relationships of the model, such as `one: web serves shop`. Fails if the other statements about their
   * types and ends do not fit: the triple that a relationship stands for, the same triple as a statement of its own, and
   * the statement that leads to the relationship from its source.
   */
  const stated = () => {
    const found = store.getQuads(null, T.source).map(({ subject }) => {
      const { iri, classIri, sourceIri, targetIri } = relationships.getRelationship(subject.value)!;
      const type = nameOf(classIri);
      return { iri, type, sourceIri, targetIri, direct: { Serving: 'serves', Flow: 'flowsTo' }[type] };
    });
    for (const { iri, sourceIri, targetIri, direct } of found) {
      const triples = direct ? [tripleTerm(nn(sourceIri), nn(LANGUAGE + direct), nn(targetIri))] : [];
      expect(store.getQuads(nn(iri), T.reifies).map(({ object }) => object)).toEqual(triples);
    }
    const triples = found.filter(({ direct }) => direct).map(({ sourceIri, direct, targetIri }) => `${nameOf(sourceIri)} ${direct} ${nameOf(targetIri)}`);
    const leading = found.map(({ iri, type, sourceIri, direct }) => `${nameOf(sourceIri)} ${direct ? `qualified${type}` : 'hasQualifiedRelationship'} ${nameOf(iri)}`);
    const others = modelQuads(store).filter(({ predicate }) => predicate.value.startsWith(LANGUAGE) || predicate.value === IRI.hasQualifiedRelationship);
    expect(others.map(({ subject, predicate, object }) => [subject, predicate, object].map(({ value }) => nameOf(value)).join(' ')).sort()).toEqual([...new Set([...triples, ...leading])].sort());
    return found.map(({ iri, type, sourceIri, targetIri, direct }) => `${nameOf(iri)}: ${nameOf(sourceIri)} ${direct ?? type} ${nameOf(targetIri)}`).sort();
  };

  it.each([
    {
      here: 'draws one',
      elsewhere: 'the same has been drawn',
      given: [],
      change: draw('one', 'web', 'shop'),
      newer: draw('two', 'web', 'shop'),
      undone: ['two: web serves shop'],
      redone: ['one: web serves shop', 'two: web serves shop'],
    },
    {
      here: 'moves its end',
      elsewhere: 'the same has been drawn between the elements that it has then',
      given: [draw('one', 'web', 'shop')],
      change: reconnect('one', 'web', 'bank'),
      newer: draw('two', 'web', 'bank'),
      undone: ['one: web serves shop', 'two: web serves bank'],
      redone: ['one: web serves bank', 'two: web serves bank'],
    },
    {
      here: 'moves its start',
      elsewhere: 'its start has been moved on',
      given: [draw('one', 'web', 'shop')],
      change: reconnect('one', 'app', 'shop'),
      newer: reconnect('one', 'bank', 'shop'),
      undone: ['one: bank serves shop'],
      redone: ['one: bank serves shop'],
    },
    // The type and the ends of a relationship are taken back together or not at all (key design decision 160). In the
    // next three rows the other tab has changed another part of them, so the relationship stays as that tab left it.
    // Taken back part by part, it would connect elements, or have a type, that nobody chose for it.
    {
      here: 'moves its start',
      elsewhere: 'its end has been moved',
      given: [draw('one', 'web', 'shop')],
      change: reconnect('one', 'app', 'shop'),
      newer: reconnect('one', 'app', 'bank'),
      undone: ['one: app serves bank'],
      redone: ['one: app serves bank'],
    },
    {
      here: 'moves its start',
      elsewhere: 'its type has been changed',
      given: [draw('one', 'web', 'shop')],
      change: reconnect('one', 'app', 'shop'),
      newer: retype('one', 'Flow'),
      undone: ['one: app flowsTo shop'],
      redone: ['one: app flowsTo shop'],
    },
    {
      here: 'changes its type',
      elsewhere: 'its end has been moved',
      given: [draw('one', 'web', 'shop')],
      change: retype('one', 'Flow'),
      newer: reconnect('one', 'web', 'bank'),
      undone: ['one: web flowsTo bank'],
      redone: ['one: web flowsTo bank'],
    },
    {
      here: 'changes its type',
      elsewhere: 'the old type has been chosen again',
      given: [draw('one', 'web', 'shop')],
      change: retype('one', 'Flow'),
      newer: retype('one', 'Serving'),
      undone: ['one: web serves shop'],
      redone: ['one: web serves shop'],
    },
    {
      here: 'moves its start',
      elsewhere: 'it has been deleted',
      given: [draw('one', 'web', 'shop')],
      change: reconnect('one', 'app', 'shop'),
      newer: remove('one'),
      undone: [],
      redone: [],
    },
    {
      here: 'deletes one of two that are alike',
      elsewhere: 'the other has been deleted',
      given: [draw('one', 'web', 'shop'), draw('two', 'web', 'shop')],
      change: remove('one'),
      newer: remove('two'),
      undone: ['one: web serves shop'],
      redone: [],
    },
    {
      here: 'moves the end of one of two that are alike',
      elsewhere: 'the other has been deleted',
      given: [draw('one', 'web', 'shop'), draw('two', 'web', 'shop')],
      change: reconnect('one', 'web', 'bank'),
      newer: remove('two'),
      undone: ['one: web serves shop'],
      redone: ['one: web serves bank'],
    },
    {
      here: 'moves its end to where another one ends',
      elsewhere: 'the other has been deleted',
      given: [draw('one', 'web', 'shop'), draw('two', 'web', 'bank')],
      change: reconnect('one', 'web', 'bank'),
      newer: remove('two'),
      undone: ['one: web serves shop'],
      redone: ['one: web serves bank'],
    },
    {
      // The relationship stays as the other tab left it, as in the three rows above.
      here: 'changes its type to one without a direct triple',
      elsewhere: 'its start has been moved',
      given: [draw('one', 'web', 'shop')],
      change: retype('one', 'Relation'),
      newer: reconnect('one', 'app', 'shop'),
      undone: ['one: app Relation shop'],
      redone: ['one: app Relation shop'],
    },
    {
      here: 'changes its type to one without a direct triple',
      elsewhere: 'it has got a third type',
      given: [draw('one', 'web', 'shop')],
      change: retype('one', 'Relation'),
      newer: retype('one', 'Flow'),
      undone: ['one: web flowsTo shop'],
      redone: ['one: web flowsTo shop'],
    },
  ].map((row) => [row.here, row.elsewhere, row] as const))('keep the type, the ends and the triple of each relationship in agreement after a step that %s, when %s since', (_, __, { given, change, newer, undone, redone }) => {
    given.forEach((make) => make());
    expectExact(change);
    const { undo, redo } = step(change);
    newer();
    undo();
    expect(stated()).toEqual(undone);
    redo();
    expect(stated()).toEqual(redone);
    undo();
    expect(stated()).toEqual(undone);
  });

  it('take a relationship away again, and bring it back, with the start that it got between the undo and the redo', () => {
    draw('one', 'web', 'shop')();
    const removal = step(remove('one'));
    removal.undo();
    reconnect('one', 'app', 'shop')();
    removal.redo();
    expect(stated()).toEqual([]);
    removal.undo();
    expect(stated()).toEqual(['one: app serves shop']);
  });

  it('are exact for a relationship from another program that has neither its triple nor the statement that leads to it', () => {
    const [one, web] = ['one', 'web'].map(named) as [NamedNode, NamedNode];
    store.addQuads([triple(one, T.rdfType, nn(`${LANGUAGE}Serving`)), triple(one, T.source, web), triple(one, T.target, shop)]);
    for (const change of [reconnect('one', 'app', 'shop'), retype('one', 'Flow'), remove('one')]) expectExact(change);
  });

  it('leave out a relationship whose source another tab has deleted since, and bring it back once the source is there again', () => {
    draw('one', 'web', 'shop')();
    const before = statements();
    const removal = step(remove('one'));
    const without = statements();
    const deletion = step(() => store.removeQuads(store.getQuads(named('web'))));
    const found = statements();
    removal.undo();
    // A relationship cannot start at an element that is gone (key design decision 160).
    expect(statements()).toEqual(found);
    deletion.undo();
    expect(statements()).toEqual(without);
    removal.redo();
    removal.undo();
    expect(statements()).toEqual(before);
  });

  it('leave another relationship with the same source, also when the model says nothing else about that source', () => {
    const drawn = step(draw('one', 'partner', 'shop'));
    draw('two', 'partner', 'shop')();
    drawn.undo();
    expect(stated()).toEqual(['two: partner serves shop']);
  });

  const [web, serves] = [named('web'), nn(`${LANGUAGE}serves`)];
  // A relationship that a rule derives names its triple, but the model does not state the triple until someone confirms it.
  const proposedFor = (target: NamedNode) => [
    triple(named('proposed'), T.rdfType, nn(`${LANGUAGE}Serving`)),
    triple(named('proposed'), T.source, web),
    triple(named('proposed'), T.target, target),
    triple(named('proposed'), T.reifies, tripleTerm(web, serves, target)),
  ];
  const proposed = proposedFor(shop);

  it.each<[string, () => void]>([
    ['beside', () => undefined],
    ['in the place of', () => store.removeQuads(proposed)],
  ])('are exact for a step that draws a relationship %s one that a rule proposes for the same triple', (_, make) => {
    store.addQuads(proposed);
    expectExact(() => {
      make();
      draw('one', 'web', 'shop')();
    });
  });

  it.each([
    ['moves', reconnect('one', 'app', 'shop')],
    ['changes the type of', retype('one', 'Flow')],
    ['deletes', remove('one')],
  ])('are exact for a step that %s a relationship beside one that a rule proposes for the same triple', (_, change) => {
    draw('one', 'web', 'shop')();
    store.addQuads(proposed);
    expectExact(change);
  });

  describe('leave a triple that the model has without any relationship, for a step that moves a relationship there', () => {
    const webServesBank = [triple(web, serves, named('bank'))];
    const move = reconnect('one', 'web', 'bank');
    const expectLeft = () => expect(webServesBank.map((quad) => store.getQuads(quad.subject as NamedNode, serves, quad.object as NamedNode).length)).toEqual([1]);
    beforeEach(() => draw('one', 'web', 'shop')());

    it('also when nothing else has changed', () => {
      store.addQuads(webServesBank);
      expectExact(move);
    });

    it('also when another tab has added it between the undo and the redo', () => {
      const change = step(move);
      change.undo();
      store.addQuads(webServesBank);
      change.redo();
      change.undo();
      expectLeft();
    });

    it('also when another tab has moved the start of the relationship away for the time of the undo and the redo', () => {
      // Without a proposed relationship for the same triple, the kernel takes the triple away with the relationship.
      store.addQuads([...webServesBank, ...proposedFor(named('bank'))]);
      const change = step(move);
      reconnect('one', 'app', 'bank')();
      change.undo();
      change.redo();
      reconnect('one', 'web', 'bank')();
      change.undo();
      expectLeft();
    });
  });
});
