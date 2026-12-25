import { describe, it, expect, vi, beforeEach } from 'vitest';
import EventBus from 'diagram-js/lib/core/EventBus.js';
import { RdfRuleProvider, RdfRules } from '../rdf-rule-provider.js';
import type { RelationshipManager } from '@linked.archi/kernel/model-manager/interfaces.js';
import type { RelationshipTypeInfo } from '@linked.archi/kernel/metamodel-manager/interfaces.js';

function createMockRelationshipManager(): RelationshipManager {
  return {
    getValidRelationships: vi.fn(),
    createRelationship: vi.fn(),
    deleteRelationship: vi.fn(),
  };
}

describe('RdfRuleProvider', () => {
  let ruleProvider: RdfRuleProvider;
  let relationshipManager: RelationshipManager;

  beforeEach(() => {
    relationshipManager = createMockRelationshipManager();
    ruleProvider = new RdfRuleProvider(relationshipManager);
  });

  it('returns the connection attributes, type included, for a valid pair', () => {
    const validRels: RelationshipTypeInfo[] = [
      {
        iri: 'arch:Serving',
        label: 'Serves',
        domainTypes: ['arch:AppComponent'],
        rangeTypes: ['arch:AppService'],
        unqualifiedPredicateIri: 'arch:serves',
      },
    ];
    vi.mocked(relationshipManager.getValidRelationships).mockReturnValue(validRels);

    const result = ruleProvider.canConnect('arch:AppComponent', 'arch:AppService');

    expect(result).toMatchObject({
      typeIri: 'arch:Serving',
      unqualifiedPredicateIri: 'arch:serves',
      typeLabel: 'Serves',
    });
    // `label` on a diagram-js element is a reference into its `labels`
    // collection, and `connection-preview` hands a rule result straight to
    // `elementFactory.createConnection` — so the key must not be `label`.
    expect(result).not.toHaveProperty('label');
  });

  it('returns false when no valid relationships exist', () => {
    vi.mocked(relationshipManager.getValidRelationships).mockReturnValue([]);

    expect(ruleProvider.canConnect('arch:AppComponent', 'arch:BusinessProcess')).toBe(false);
  });

  it('picks the ranked winner and carries the rest as candidates', () => {
    const validRels: RelationshipTypeInfo[] = [
      { iri: 'arch:Serving', label: 'Serves', domainTypes: ['arch:A'], rangeTypes: ['arch:B'] },
      { iri: 'arch:Access', label: 'Accesses', domainTypes: ['arch:A'], rangeTypes: ['arch:B'] },
    ];
    vi.mocked(relationshipManager.getValidRelationships).mockReturnValue(validRels);

    const result = ruleProvider.canConnect('arch:A', 'arch:B');

    // The manager ranks; the rule provider does not reorder.
    expect(result).not.toBe(false);
    expect((result as Exclude<typeof result, false>).typeIri).toBe('arch:Serving');
    expect((result as Exclude<typeof result, false>).candidates).toEqual(validRels);
  });

  it('passes correct type IRIs to relationship manager', () => {
    vi.mocked(relationshipManager.getValidRelationships).mockReturnValue([]);

    ruleProvider.canConnect('arch:Source', 'arch:Target');

    expect(relationshipManager.getValidRelationships).toHaveBeenCalledWith(
      'arch:Source',
      'arch:Target',
    );
  });

  it('canCreate returns true for non-empty type IRI', () => {
    expect(ruleProvider.canCreate('arch:BusinessProcess')).toBe(true);
  });

  it('canCreate returns false for empty type IRI', () => {
    expect(ruleProvider.canCreate('')).toBe(false);
  });

  it('canDelete always returns true', () => {
    expect(ruleProvider.canDelete('https://example.org/elem-1')).toBe(true);
    expect(ruleProvider.canDelete('any-iri')).toBe(true);
  });
});

describe('a reference to another view: its view’s placement, holding nothing (VR-5, VC-3, VC-DD-2)', () => {
  const DIAGRAM = 'https://meta.linked.archi/core#Diagram';
  const root = {};
  const shape = (businessObject: Record<string, unknown>, size = { width: 120, height: 55 }) => ({ ...size, parent: root, businessObject });
  // A reference carries its view's class as its type, as the canvas draws it.
  const figure = (iri: string, kind: string, size?: { width: number; height: number }, view = 'https://example.org/view/2') =>
    shape(
      { iri, typeIri: kind === 'reference' ? DIAGRAM : '', kind: 'figure', figure: { kind, ...(kind === 'reference' ? { view } : {}) } },
      size,
    );
  const reference = figure('https://example.org/view/1#node-r', 'reference');
  // To another view.
  const another = figure('https://example.org/view/1#node-s', 'reference', undefined, 'https://example.org/view/3');
  // To the same view as `reference`: the same concept.
  const again = figure('https://example.org/view/1#node-t', 'reference');
  const group = figure('https://example.org/view/1#node-g', 'group', { width: 400, height: 260 });
  const note = figure('https://example.org/view/1#node-n', 'note');
  const rectangle = figure('https://example.org/view/1#node-h', 'shape', { width: 200, height: 120 });
  const element = shape({ iri: 'https://example.org/element/a', typeIri: 'urn:t#App', kind: 'element' }, { width: 300, height: 200 });
  const line = { waypoints: [], parent: root, businessObject: { iri: 'https://example.org/relationship/r', typeIri: 'urn:t#Serving', kind: 'relationship' } };

  /** The rules as diagram-js asks them: through the command stack's `canExecute` events. */
  const rules = () => {
    const eventBus = new EventBus();
    const permitted = vi.fn(() => [{ iri: 'urn:t#Serving', label: 'Serving', domainTypes: [], rangeTypes: [] }]);
    const provider = new RdfRuleProvider({
      getValidRelationships: permitted,
      createRelationship: vi.fn(),
      deleteRelationship: vi.fn(),
    });
    new RdfRules(eventBus, provider);
    const allowed = (action: string, context: unknown) => eventBus.fire(`commandStack.${action}.canExecute`, { command: action, context });
    return { allowed, provider, permitted };
  };

  it('goes inside an element’s box, a group or a shape, and holds nothing — dropped, moved or made', () => {
    const { allowed } = rules();
    for (const container of [element, group, rectangle]) expect(allowed('elements.move', { target: container, shapes: [reference] })).toBe(true);
    expect(allowed('shape.create', { target: element, shape: reference })).toBe(true);
    expect(allowed('elements.move', { target: reference, shapes: [element] })).toBe(false);
    expect(allowed('elements.move', { target: reference, shapes: [another] })).toBe(false);
    expect(allowed('shape.create', { target: reference, shape: another })).toBe(false);
  });

  it('has relationships to and from it, of a type the metamodels permit for its view’s class (VC-3)', () => {
    const { allowed, provider, permitted } = rules();
    expect(allowed('connection.start', { source: reference })).toBe(true);
    for (const [source, target] of [
      [element, reference],
      [reference, element],
      [reference, another],
    ]) {
      expect(allowed('connection.create', { source, target })).toMatchObject({ typeIri: 'urn:t#Serving' });
    }
    expect(permitted).toHaveBeenCalledWith('urn:t#App', DIAGRAM);
    expect(permitted).toHaveBeenCalledWith(DIAGRAM, 'urn:t#App');
    // Not from a view to itself: two references to one view are its placements, as an element's are (Req 4.25).
    expect(allowed('connection.create', { source: reference, target: again })).toBe(false);
    expect(allowed('connection.create', { source: reference, target: reference })).toBe(false);
    const elsewhere = shape({ iri: 'https://example.org/element/a', typeIri: 'urn:t#App', kind: 'element', nodeIri: 'https://example.org/view/1#node-a2' });
    expect(allowed('connection.create', { source: element, target: element })).toBe(false);
    expect(allowed('connection.create', { source: element, target: elsewhere })).toBe(false);
    expect(allowed('connection.reconnect', { connection: line, source: elsewhere, target: element })).toBe(false);
    // A relationship's line moves its end onto a reference, as onto an element's box.
    expect(allowed('connection.reconnect', { connection: line, source: element, target: reference })).toMatchObject({ typeIri: 'urn:t#Serving' });
    // A type picked in the palette is drawn when the pair permits it, and not otherwise.
    provider.setPreferredType('urn:t#Serving');
    expect(allowed('connection.create', { source: element, target: reference })).toMatchObject({ typeIri: 'urn:t#Serving' });
    provider.setPreferredType('urn:t#Other');
    expect(allowed('connection.create', { source: reference, target: element })).toBe(false);
  });

  it('has a line from a note, a group or a shape that stands for no relationship, as before (Req 3.13)', () => {
    const { allowed, provider } = rules();
    for (const [source, target] of [
      [note, reference],
      [group, reference],
      [reference, rectangle],
    ]) {
      expect(allowed('connection.create', { source, target })).toEqual({ typeIri: '', connector: true, candidates: [] });
    }
    // A relationship's line keeps drawing off its ends; a line from a note keeps it at one.
    expect(allowed('connection.reconnect', { connection: line, source: note, target: reference })).toBe(false);
    const connector = { waypoints: [], parent: root, businessObject: { iri: 'https://example.org/view/1#link-c', typeIri: '', kind: 'connector' } };
    expect(allowed('connection.reconnect', { connection: connector, source: note, target: element })).toEqual({ typeIri: '', connector: true, candidates: [] });
    expect(allowed('connection.reconnect', { connection: connector, source: element, target: reference })).toBe(false);
    provider.setPreferredType('urn:t#Serving');
    expect(allowed('connection.create', { source: note, target: reference })).toBe(false);
  });

  it('ends a line from a note on a relationship’s line, drawn or re-pointed — not on a line from a note (AL-14)', () => {
    const { allowed, provider } = rules();
    const connectorLine = { waypoints: [], parent: root, businessObject: { iri: 'https://example.org/view/1#link-n', typeIri: '', kind: 'connector' } };
    expect(allowed('connection.create', { source: note, target: line })).toEqual({ typeIri: '', connector: true, candidates: [] });
    expect(allowed('connection.create', { source: group, target: line })).toEqual({ typeIri: '', connector: true, candidates: [] });
    expect(allowed('connection.create', { source: note, target: connectorLine })).toBe(false);
    // Either end moved onto it.
    const connector = { waypoints: [], parent: root, businessObject: { iri: 'https://example.org/view/1#link-c', typeIri: '', kind: 'connector' } };
    expect(allowed('connection.reconnect', { connection: connector, source: note, target: line })).toEqual({ typeIri: '', connector: true, candidates: [] });
    expect(allowed('connection.reconnect', { connection: connector, source: line, target: note })).toEqual({ typeIri: '', connector: true, candidates: [] });
    // Not with a relationship type picked to draw.
    provider.setPreferredType('urn:t#Serving');
    expect(allowed('connection.create', { source: note, target: line })).toBe(false);
  });

  it('ends a relationship on the line of another relationship, but not on one of its own lines, nor on a line that ends on one of them', () => {
    const { allowed } = rules();
    const lineOf = (iri: string, source: unknown, target: unknown) => ({
      waypoints: [],
      parent: root,
      source,
      target,
      businessObject: { iri: `https://example.org/relationship/${iri}`, typeIri: 'urn:t#Serving', kind: 'relationship' },
    });
    const own = lineOf('r', element, another);
    const onOwn = lineOf('s', element, own);
    const onThat = lineOf('t', onOwn, element);
    for (const end of [own, onOwn, onThat]) {
      expect(allowed('connection.reconnect', { connection: line, source: element, target: end })).toBe(false);
      expect(allowed('connection.reconnect', { connection: line, source: end, target: element })).toBe(false);
    }
    // The line of another relationship, also one of two that end on each other, as another program can store them.
    const [one, two] = [lineOf('v', element, another), lineOf('w', element, another)];
    [one.target, two.target] = [two, one];
    for (const target of [lineOf('u', element, another), one]) {
      expect(allowed('connection.reconnect', { connection: line, source: element, target })).toMatchObject({ typeIri: 'urn:t#Serving' });
    }
  });
});

describe('annotations: nested only in an annotation of their overlay (AL-2)', () => {
  const OVERLAY = 'https://example.org/model/overlay/board';
  const root = {};
  const figure = (iri: string, kind: string, overlay?: string, size = { width: 400, height: 260 }) => ({
    ...size,
    parent: root,
    businessObject: { iri, typeIri: '', kind: 'figure', figure: { kind }, ...(overlay ? { overlay } : {}) },
  });
  const annotationGroup = figure('https://example.org/view/1#node-ag', 'group', OVERLAY);
  const annotation = figure('https://example.org/view/1#node-an', 'shape', OVERLAY, { width: 100, height: 40 });
  const otherOverlay = figure('https://example.org/view/1#node-ao', 'shape', 'https://example.org/model/overlay/other', { width: 100, height: 40 });
  const group = figure('https://example.org/view/1#node-g', 'group');
  const shape = figure('https://example.org/view/1#node-s', 'shape', undefined, { width: 100, height: 40 });
  const element = { width: 300, height: 200, parent: root, businessObject: { iri: 'https://example.org/element/a', typeIri: 'urn:t#App', kind: 'element' } };

  const allowed = (action: string, context: unknown) => {
    const eventBus = new EventBus();
    new RdfRules(eventBus, new RdfRuleProvider({ getValidRelationships: vi.fn(() => []), createRelationship: vi.fn(), deleteRelationship: vi.fn() }));
    return eventBus.fire(`commandStack.${action}.canExecute`, { command: action, context });
  };

  it('an annotation goes into a group of its overlay, or on the diagram — not into the diagram’s group or element', () => {
    expect(allowed('elements.move', { target: annotationGroup, shapes: [annotation] })).toBe(true);
    expect(allowed('elements.move', { target: root, shapes: [annotation] })).toBe(true);
    expect(allowed('elements.move', { target: group, shapes: [annotation] })).toBe(false);
    expect(allowed('elements.move', { target: element, shapes: [annotation] })).toBe(false);
    expect(allowed('elements.move', { target: annotationGroup, shapes: [otherOverlay] })).toBe(false);
    // One of several moved is enough to refuse the drop.
    expect(allowed('elements.move', { target: annotationGroup, shapes: [annotation, shape] })).toBe(false);
  });

  it('nothing of the diagram goes into an annotation — moved or made', () => {
    expect(allowed('elements.move', { target: annotationGroup, shapes: [element] })).toBe(false);
    expect(allowed('elements.move', { target: annotationGroup, shapes: [shape] })).toBe(false);
    expect(allowed('shape.create', { target: annotationGroup, shape })).toBe(false);
    expect(allowed('shape.create', { target: group, shape })).toBe(true);
    expect(allowed('elements.move', { target: group, shapes: [shape] })).toBe(true);
  });

  it('a line joins annotations of one overlay, or one to the diagram — never two overlays’ (AL-10)', () => {
    const line = { typeIri: '', connector: true, candidates: [] };
    expect(allowed('connection.create', { source: annotation, target: annotationGroup })).toEqual(line);
    expect(allowed('connection.create', { source: annotation, target: element })).toEqual(line);
    expect(allowed('connection.create', { source: shape, target: otherOverlay })).toEqual(line);
    expect(allowed('connection.create', { source: annotation, target: otherOverlay })).toBe(false);
    // Nor re-pointed there.
    const connector = { waypoints: [], parent: root, businessObject: { iri: 'https://example.org/view/1#link-c', typeIri: '', kind: 'connector', overlay: OVERLAY } };
    expect(allowed('connection.reconnect', { connection: connector, source: annotation, target: otherOverlay })).toBe(false);
  });
});
