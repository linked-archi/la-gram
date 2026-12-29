/** A catalog as one table, as *Export CSV…* writes it (Req 12.8). The test runs without a page, as the module does. */

import { describe, expect, it } from 'vitest';
import { DataFactory, Parser } from 'n3';
import type { Quad } from '@rdfjs/types';
import { NAMESPACES } from '@linked.archi/kernel/rdf-engine/namespaces.js';
import { OxigraphRdfStore } from '@linked.archi/kernel/rdf-engine/rdf-store.js';
import { hasLabel, labelOf, modelQuads } from '@linked.archi/kernel/model-manager/model-queries.js';
import { addCustomProperty, addCustomPropertyValues } from '@linked.archi/kernel/model-manager/custom-properties.js';
import { propertyShapes } from '../../ui/property-shapes.js';
import { readCatalog } from '../../ui/views/catalog-rows.js';
import { catalogTable, type CatalogTable } from '../catalog-table.js';

const M = 'https://example.org/m/';
const X = 'https://example.org/ns#';
const PREFIXES = `
  @prefix arch: <${NAMESPACES.arch}> .
  @prefix sh: <${NAMESPACES.sh}> .
  @prefix skos: <${NAMESPACES.skos}> .
  @prefix x: <${X}> .
  @prefix m: <${M}> .
`;
const parse = (turtle: string) => new Parser().parse(PREFIXES + turtle) as unknown as Quad[];

const VOCABULARY = `
  arch:Proposed a arch:ApprovalState ; skos:prefLabel "Proposed"@en .
  arch:Approved a arch:ApprovalState ; skos:prefLabel "Approved"@en .`;
const SHAPES = `
  x:StateShape a sh:NodeShape ; sh:targetSubjectsOf arch:approvalState ; sh:property x:StateShape-p .
  x:StateShape-p sh:path arch:approvalState ; sh:class arch:ApprovalState .`;

/** Returns the table of the catalog that lists every element of a model with these statements. */
async function tableOf(model: string, change: (store: OxigraphRdfStore) => void = () => undefined): Promise<CatalogTable> {
  const store = await OxigraphRdfStore.create();
  store.addQuads(parse(`m:catalog a arch:Catalog, arch:View ; arch:inModel m:model . ${model}`));
  store.addQuads(
    parse(VOCABULARY).map((q) => DataFactory.quad(q.subject as never, q.predicate as never, q.object as never, DataFactory.namedNode(NAMESPACES.arch))) as unknown as Quad[],
  );
  change(store);
  const nameOf = (iri: string) => (hasLabel(store, iri) ? labelOf(store, iri) : undefined);
  const typeLabelOf = (iri: string) => ({ [`${X}Component`]: 'Application Component', [`${X}Actor`]: 'Business Actor' })[iri] ?? iri;
  const naming = { nameOf, shapesOf: propertyShapes(store, parse(SHAPES), nameOf) };
  return catalogTable(readCatalog(store, modelQuads(store), `${M}catalog`, { typeLabelOf, naming }), typeLabelOf);
}
const component = (name: string, more: string) => `m:${name} a x:Component ; arch:inModel m:model ; arch:inView m:catalog ; ${more} .`;

describe('catalogTable', () => {
  it('has a row for each element in the catalog’s order, and all types’ columns in one row of headings', async () => {
    const table = await tableOf(`
      ${component('shop', 'skos:prefLabel "Web shop"@en ; skos:definition "Takes orders."@en ; x:tier "gold"')}
      ${component('ledger', 'skos:prefLabel "Ledger"@en ; x:area "Finance"')}
      m:clerk a x:Actor ; arch:inModel m:model ; arch:inView m:catalog ; skos:prefLabel "Clerk"@en ; x:site "Utrecht" .
      m:other a x:Actor ; arch:inModel m:model ; skos:prefLabel "Not in the catalog"@en .`);
    expect(table.headings).toEqual(['IRI', 'Type', 'Name', 'Definition', 'Area', 'Site', 'Tier']);
    expect(table.rows).toEqual([
      [`${M}ledger`, 'Application Component', 'Ledger', '', 'Finance', '', ''],
      [`${M}shop`, 'Application Component', 'Web shop', 'Takes orders.', '', '', 'gold'],
      [`${M}clerk`, 'Business Actor', 'Clerk', '', '', 'Utrecht', ''],
    ]);
  });

  it('writes each value as the model has it', async () => {
    const table = await tableOf(component('shop', 'x:a 450.5 ; x:b true ; x:c "2026-12-29"^^<http://www.w3.org/2001/XMLSchema#date> ; x:d "007" ; x:e "two\\nlines"'));
    expect(table.rows[0]!.slice(2)).toEqual(['450.5', 'true', '2026-12-29', '007', 'two\nlines']);
  });

  it('puts another language in a column beside the property’s own, which has English and text in no language', async () => {
    const table = await tableOf(`
      ${component('shop', 'skos:prefLabel "Shop"@en, "Winkel"@nl, "Laden"@de ; x:note "plain"')}
      ${component('till', 'skos:prefLabel "Kassa"@nl ; x:note "notitie"@nl')}`);
    expect(table.headings).toEqual(['IRI', 'Type', 'Name', 'Name [de]', 'Name [nl]', 'Note', 'Note [nl]']);
    expect(table.rows).toEqual([
      [`${M}till`, 'Application Component', '', '', 'Kassa', '', 'notitie'],
      [`${M}shop`, 'Application Component', 'Shop', 'Laden', 'Winkel', 'plain', ''],
    ]);
  });

  it('has no plain column where every value is in another language', async () => {
    expect((await tableOf(component('till', 'skos:prefLabel "Kassa"@nl'))).headings).toEqual(['IRI', 'Type', 'Name [nl]']);
  });

  it('has a column for each currency of a custom property’s amounts, and one for its other values', async () => {
    const table = await tableOf(`${component('shop', 'skos:prefLabel "Shop"@en')} ${component('till', 'skos:prefLabel "Till"@en')}`, (store) => {
      addCustomProperty(store, `${M}shop`, 'Licence cost', '450.50', undefined, undefined, 'EUR');
      addCustomProperty(store, `${M}till`, 'Licence cost', '99', undefined, undefined, 'CHF');
      addCustomProperty(store, `${M}shop`, 'Licence cost', 'not known yet');
      addCustomProperty(store, `${M}shop`, 'Remark', 'let op', undefined, 'nl');
    });
    expect(table.headings).toEqual(['IRI', 'Type', 'Name', 'Licence cost', 'Licence cost [CHF]', 'Licence cost [EUR]', 'Remark [nl]']);
    expect(table.rows.map((row) => row.slice(3))).toEqual([
      ['not known yet', '', '450.50', 'let op'],
      ['', '99', '', ''],
    ]);
  });

  it('keeps the column of a custom property that nobody has filled in yet', async () => {
    const table = await tableOf(component('shop', 'skos:prefLabel "Shop"@en'), (store) => void addCustomProperty(store, `${M}shop`, 'Cost center', undefined));
    expect(table).toEqual({ headings: ['IRI', 'Type', 'Name', 'Cost center'], rows: [[`${M}shop`, 'Application Component', 'Shop', '']] });
  });

  it('puts several values in one cell, each on a line of its own', async () => {
    const table = await tableOf(component('shop', 'x:tag "beta", "alpha"'), (store) => {
      addCustomPropertyValues(store, addCustomProperty(store, `${M}shop`, 'Owner', 'Finance'), [{ value: 'Treasury' }]);
    });
    expect(table.headings.slice(2)).toEqual(['Owner', 'Tag']);
    expect(table.rows[0]!.slice(2)).toEqual(['Finance\nTreasury', 'alpha\nbeta']);
  });

  it('writes a value from a list by its name, and any other link by its IRI', async () => {
    const table = await tableOf(`
      ${component('shop', 'arch:approvalState arch:Proposed ; x:replaces m:till')}
      ${component('till', 'arch:approvalState m:gone')}`);
    expect(table.headings.slice(2)).toEqual(['Approval state', 'Replaces']);
    expect(table.rows.map((row) => row.slice(2))).toEqual([['Proposed', `${M}till`], [`${M}gone`, '']]);
  });

  it('has one row for an element with two types of the catalog, under the type that the model tree lists it under', async () => {
    const table = await tableOf(`
      m:kiosk a x:Component, x:Actor ; arch:inModel m:model ; arch:inView m:catalog ; skos:prefLabel "Kiosk"@en ; x:tier "gold" .
      ${component('shop', 'skos:prefLabel "Shop"@en')}
      m:clerk a x:Actor ; arch:inModel m:model ; arch:inView m:catalog ; skos:prefLabel "Clerk"@en .`);
    const kiosk = table.rows.filter(([iri]) => iri === `${M}kiosk`);
    expect(kiosk).toHaveLength(1);
    expect(kiosk[0]!.slice(2)).toEqual(['Kiosk', 'gold']);
    expect(table.rows).toHaveLength(3);
  });

  it('is empty for a catalog that lists nothing', async () => {
    expect(await tableOf('')).toEqual({ headings: ['IRI', 'Type'], rows: [] });
  });
});
