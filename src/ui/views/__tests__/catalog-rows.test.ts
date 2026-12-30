/** The headings of a catalog's columns, and the names of the values that a property lists (Req 12.5). */

import { describe, expect, it } from 'vitest';
import { DataFactory, Parser } from 'n3';
import type { Quad, Term } from '@rdfjs/types';
import { NAMESPACES } from '@linked.archi/kernel/rdf-engine/namespaces.js';
import { OxigraphRdfStore } from '@linked.archi/kernel/rdf-engine/rdf-store.js';
import { hasLabel, labelOf, modelQuads } from '@linked.archi/kernel/model-manager/model-queries.js';
import { addCustomProperty, type CustomProperty } from '@linked.archi/kernel/model-manager/custom-properties.js';
import { curieOf } from '@linked.archi/kernel/model-manager/property-catalog.js';
import { propertyShapes } from '../../property-shapes.js';
import { columnNames, listedName, readCatalog, readTypeTable, type CatalogColumn, type CatalogContents } from '../catalog-rows.js';

const M = 'https://example.org/m/';
const X = 'https://example.org/ns#';
const PREFIXES = `
  @prefix arch: <${NAMESPACES.arch}> .
  @prefix dcterms: <${NAMESPACES.dcterms}> .
  @prefix rdfs: <${NAMESPACES.rdfs}> .
  @prefix schema: <${NAMESPACES.schema}> .
  @prefix sh: <${NAMESPACES.sh}> .
  @prefix skos: <${NAMESPACES.skos}> .
  @prefix x: <${X}> .
  @prefix m: <${M}> .
`;
const parse = (turtle: string) => new Parser().parse(PREFIXES + turtle) as unknown as Quad[];

/** Reads the catalog of a model with these statements, beside a metamodel with this vocabulary and these shapes. */
async function catalogOf(
  model: string,
  { vocabulary = '', shapes = '', custom = {} }: { vocabulary?: string; shapes?: string; custom?: Record<string, string[]> } = {},
): Promise<CatalogContents> {
  const store = await OxigraphRdfStore.create();
  store.addQuads(parse(`m:catalog a arch:Catalog, arch:View ; arch:inModel m:model . ${model}`));
  const metamodel = DataFactory.namedNode(X);
  store.addQuads(parse(vocabulary).map((q) => DataFactory.quad(q.subject as never, q.predicate as never, q.object as never, metamodel)) as unknown as Quad[]);
  for (const [element, names] of Object.entries(custom)) for (const name of names) addCustomProperty(store, M + element, name, 'value');
  const nameOf = (iri: string) => (hasLabel(store, iri) ? labelOf(store, iri) : undefined);
  return readCatalog(store, modelQuads(store), `${M}catalog`, {
    typeLabelOf: (iri) => iri,
    naming: {
      nameOf,
      shapesOf: propertyShapes(store, parse(shapes), nameOf),
      curieOf: (iri) => curieOf(iri, { dcterms: NAMESPACES.dcterms, schema: NAMESPACES.schema, x: X }),
    },
  });
}
const headingsOf = ({ groups }: CatalogContents): string[][] => groups.map(({ columns }) => columns.map(({ label }) => label));
const component = (name: string, more = '') => `m:${name} a x:Component ; arch:inModel m:model ; arch:inView m:catalog ; skos:prefLabel "${name}"@en ${more} .`;

describe('the headings of a catalog (Req 12.5)', () => {
  it('are the names that the Properties tab gives the properties: the shape’s, the vocabulary’s, or words from the IRI', async () => {
    const contents = await catalogOf(component('shop', '; skos:definition "Sells."@en ; dcterms:created "2026-12-01" ; x:rto 4 ; x:tier "gold" ; x:costCenter "4711"'), {
      vocabulary: 'x:tier rdfs:label "service tier"@en . x:rto rdfs:label "recovery time"@en .',
      shapes: 'x:ComponentShape a sh:NodeShape ; sh:targetClass x:Component ; sh:property [ sh:path x:rto ; sh:name "Recovery time objective" ] .',
    });
    expect(headingsOf(contents)).toEqual([['Name', 'Definition', 'Cost center', 'Created', 'Recovery time objective', 'Service tier']]);
  });

  it('give a property one name in all tables: the vocabulary’s, where the shapes of two types name it differently', async () => {
    const contents = await catalogOf(`${component('shop', '; x:owner "Finance"')} m:clerk a x:Actor ; arch:inModel m:model ; arch:inView m:catalog ; x:owner "Sales" .`, {
      vocabulary: 'x:owner rdfs:label "Owner"@en .',
      shapes: `
        x:ComponentShape a sh:NodeShape ; sh:targetClass x:Component ; sh:property [ sh:path x:owner ; sh:name "Product owner" ] .
        x:ActorShape a sh:NodeShape ; sh:targetClass x:Actor ; sh:property [ sh:path x:owner ; sh:name "Line manager" ] .`,
    });
    expect(headingsOf(contents)).toEqual([['Owner'], ['Name', 'Owner']]);
  });

  it('are prefixed names for two properties of vocabularies that have one name, also in different tables', async () => {
    const contents = await catalogOf(
      `${component('shop', '; x:status "live"')} m:clerk a x:Actor ; arch:inModel m:model ; arch:inView m:catalog ; schema:status "active" ; x:tier "gold" .`,
    );
    expect(headingsOf(contents)).toEqual([['schema:status', 'Tier'], ['Name', 'x:status']]);
  });

  it('keep a custom property’s name, and give a vocabulary’s property of that name its prefixed name', async () => {
    const contents = await catalogOf(component('shop', '; x:costCenter "4711"'), { custom: { shop: ['Cost Center'] } });
    expect(headingsOf(contents)).toEqual([['Name', 'Cost Center', 'x:costCenter']]);
  });

  it('use *Name*, *Definition*, *Identifier*, *IRI* and *Type* for nothing else', async () => {
    const contents = await catalogOf(component('shop', '; schema:name "Shop!" ; dcterms:type "app" ; dcterms:identifier "APP-17" ; schema:identifier "17"'), {
      custom: { shop: ['name', 'IRI', 'Definition'] },
    });
    expect(headingsOf(contents)).toEqual([
      ['Name', 'dcterms:type', 'Definition (custom property)', 'Identifier', 'IRI (custom property)', 'name (custom property)', 'schema:identifier', 'schema:name'],
    ]);
  });

  it('tell a custom property from the values of another column in one language or currency', async () => {
    const contents = await catalogOf(component('shop'), { custom: { shop: ['Name [nl]', 'Cost', 'Cost [EUR]', 'Size [GB]'] } });
    expect(headingsOf(contents)).toEqual([['Name', 'Cost', 'Cost [EUR] (custom property)', 'Name [nl] (custom property)', 'Size [GB]']]);
  });

  it('tell a custom property from a property of a vocabulary that has the same name as its prefixed name', async () => {
    const contents = await catalogOf(component('shop', '; dcterms:type "app"'), { custom: { shop: ['dcterms:type', 'dcterms:creator'] } });
    expect(headingsOf(contents)).toEqual([['Name', 'dcterms:creator', 'dcterms:type', 'dcterms:type (custom property)']]);
  });

  it('each stand for one column, whatever the properties are called', () => {
    // Names that look like the headings of other columns.
    const NAMES = [
      ...['Cost', 'cost', 'Cost [EUR]', 'Cost [nl] [EUR]', 'Cost (custom property)'],
      ...['Name', 'name [NL]', 'Name (custom property)', 'Name (custom property) [nl]'],
      ...['x:one', 'X:Two', 'x:one [nl]', 'x:one (custom property)'],
      ...['', 'Unnamed property', 'Unnamed property [EUR]'],
    ];
    const quads = parse('m:shop a x:Component ; skos:prefLabel "Shop"@en ; x:one 1 ; x:two 2 .');
    // An exported file writes a language or a currency after a heading.
    const MARKS = ['', ' [nl]', ' [EUR]'];

    const clashes: string[] = [];
    /** Names the columns of an element that has x:one and x:two, under these names, and these custom properties. */
    const check = (one: string, two: string, ...custom: string[]): void => {
      const pairs = custom.map((name) => ({ name }) as CustomProperty);
      const names = columnNames(quads, new Set([`${M}shop`]), undefined, () => pairs, {
        nameOf: (iri) => ({ [`${X}one`]: one, [`${X}two`]: two })[iri] || undefined,
        curieOf: (iri) => curieOf(iri, { x: X }),
      });
      const properties = [`${NAMESPACES.skos}prefLabel`, `${X}one`, `${X}two`];
      const headings = [...properties.map(names.headingOf), ...custom.map(names.customHeadingOf)];
      const written = headings.flatMap((heading) => MARKS.map((mark) => heading + mark));
      if (new Set(written).size < written.length) clashes.push(`${[one, two, ...custom].join(' | ')}: ${headings.join(', ')}`);
    };
    for (const a of NAMES) {
      for (const b of NAMES) {
        for (const c of NAMES) {
          check(a, b, c);
          if (b !== c) check(a, a, b, c);
        }
      }
    }
    expect(clashes).toEqual([]);
  });

  it('name a property by its IRI where it has no prefix', async () => {
    const contents = await catalogOf(component('shop', '; <https://example.net/v/name> "Shop!"'));
    expect(headingsOf(contents)).toEqual([['Name', 'https://example.net/v/name']]);
  });

  it('are made from the IRIs alone where the catalog is given no names', async () => {
    const store = await OxigraphRdfStore.create();
    store.addQuads(parse(component('shop', '; x:costCenter "4711"')));
    expect(readTypeTable(store, modelQuads(store), `${X}Component`).columns.map(({ label }) => label)).toEqual(['Name', 'Cost center']);
  });
});

describe('the names of a property’s listed values (Req 12.5)', () => {
  const STATES = `
    arch:Proposed a arch:ApprovalState ; skos:prefLabel "Proposed"@en .
    arch:Approved a arch:ApprovalState ; skos:prefLabel "Approved"@en .`;
  const SHAPES = `
    x:StateShape a sh:NodeShape ; sh:targetSubjectsOf arch:approvalState ; sh:property x:StateShape-p .
    x:StateShape-p sh:path arch:approvalState ; sh:class arch:ApprovalState .`;
  const iri = (value: string): Term => DataFactory.namedNode(value) as unknown as Term;
  const columnOf = ({ groups }: CatalogContents, heading: string): CatalogColumn => groups[0]!.columns.find(({ label }) => label === heading)!;

  it('are the names of the individuals of the class that the shape says', async () => {
    const column = columnOf(await catalogOf(component('shop', '; arch:approvalState arch:Proposed'), { vocabulary: STATES, shapes: SHAPES }), 'Approval state');
    expect(listedName(column, iri(`${NAMESPACES.arch}Proposed`))).toBe('Proposed');
    expect(listedName(column, iri(`${NAMESPACES.arch}Approved`))).toBe('Approved');
    // A state that nothing declares, and a text that is an IRI.
    expect(listedName(column, iri(`${M}gone`))).toBeUndefined();
    expect(listedName(column, DataFactory.literal(`${NAMESPACES.arch}Proposed`) as unknown as Term)).toBeUndefined();
  });

  it('are the IRIs of two values that share a name, whatever its capital letters', async () => {
    const vocabulary = `${STATES} m:review a arch:ApprovalState ; skos:prefLabel "approved"@en .`;
    const column = columnOf(await catalogOf(component('shop', '; arch:approvalState arch:Proposed'), { vocabulary, shapes: SHAPES }), 'Approval state');
    expect(Object.fromEntries(column.choices!)).toEqual({
      [`${NAMESPACES.arch}Proposed`]: 'Proposed',
      [`${NAMESPACES.arch}Approved`]: `${NAMESPACES.arch}Approved`,
      [`${M}review`]: `${M}review`,
    });
  });

  it('are none for a link to an element of the model', async () => {
    const contents = await catalogOf(component('shop', '; x:replaces m:till'), {
      shapes: 'x:ComponentShape a sh:NodeShape ; sh:targetClass x:Component ; sh:property [ sh:path x:replaces ; sh:class arch:Element ] .',
      vocabulary: 'arch:Element rdfs:subClassOf arch:ModelConcept .',
    });
    expect(columnOf(contents, 'Replaces').choices).toBeUndefined();
  });
});
