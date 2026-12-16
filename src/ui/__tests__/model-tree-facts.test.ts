// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { Parser } from 'n3';
import type { Quad } from '@rdfjs/types';
import { OxigraphRdfStore } from '@linked.archi/kernel/rdf-engine/rdf-store.js';
import { hasLabel, labelOf } from '@linked.archi/kernel/model-manager/model-queries.js';
import { IRI } from '@linked.archi/kernel/model-manager/vocabulary.js';
import { conceptsInViews, readConceptProperties } from '../model-tree-facts.js';
import { customPropertyKey } from '../panels/tree-filter.js';

const M = 'https://example.org/m/';
const TTL = `
  @prefix arch: <https://meta.linked.archi/core#> .
  @prefix skos: <http://www.w3.org/2004/02/skos/core#> .
  @prefix schema: <https://schema.org/> .
  @prefix dcterms: <http://purl.org/dc/terms/> .
  @prefix prov: <http://www.w3.org/ns/prov#> .
  @prefix xsd: <http://www.w3.org/2001/XMLSchema#> .
  @prefix t: <urn:t#> .
  @prefix m: <${M}> .

  t:qualifiedServing arch:unqualifiedForm t:serves .
  t:Serving arch:unqualifiedForm t:serves .
  <urn:ref#active> skos:prefLabel "Active"@en .

  m:model a arch:Model ; skos:prefLabel "Shop"@en .
  m:web a t:AppComponent ; arch:inModel m:model ; skos:prefLabel "Web shop"@en ;
    skos:definition "Where customers place their orders."@en ;
    t:lifecycle <urn:ref#active> ;
    dcterms:created "2026-11-20T09:12:04Z"^^xsd:dateTime ;
    prov:wasGeneratedBy m:edit ;
    arch:inView m:view ;
    schema:additionalProperty m:web-owner ;
    t:qualifiedServing m:serving ;
    t:serves m:customer .
  m:web-owner a schema:PropertyValue ; schema:name "Owner" ; schema:value "Shop team" .
  m:payments a t:AppComponent ; skos:prefLabel "Payments"@en ; schema:additionalProperty m:payments-owner .
  m:payments-owner a schema:PropertyValue ; schema:name "Owner" ; schema:value "Platform team" .
  m:customer a t:Actor ; skos:prefLabel "Customer"@en .
  m:serving a t:Serving ; arch:source m:web ; arch:target m:customer .
  m:view a arch:View ; skos:prefLabel "Main"@en .
  <${M}view#node-1> <${IRI.visView}> m:view ; <${IRI.archElement}> m:payments .
  <${M}elsewhere#node-1> <${IRI.archElement}> m:customer .
`;

async function loaded() {
  const store = await OxigraphRdfStore.create();
  store.addQuads(new Parser().parse(TTL) as unknown as Quad[]);
  return store;
}

describe('what the model tree filter reads of the store (Req 10.19–10.20)', () => {
  it('the elements and relationships some view holds: a member of it, or drawn in it', async () => {
    const store = await loaded();
    // Customer's node is in no view: it draws nothing.
    expect([...conceptsInViews(store)].sort()).toEqual([`${M}payments`, `${M}web`]);
  });

  it("each concept's properties as the Properties tab lists them, named as it names them", async () => {
    const store = await loaded();
    const nameOf = (iri: string) => (hasLabel(store, iri) ? labelOf(store, iri) : undefined);
    const concepts = new Set(['model', 'web', 'payments', 'customer', 'serving', 'view'].map((name) => `${M}${name}`));
    const index = readConceptProperties(store, concepts, nameOf);
    const OWNER = customPropertyKey('Owner');
    // Not the type, the model, the views, the provenance, nor the way to a relationship or the relationship stated.
    expect(index.properties.map((p) => p.label)).toEqual(['Created', 'Definition', 'Lifecycle', 'Name', 'Owner', 'Source', 'Target']);
    expect(index.properties.find((p) => p.key === OWNER)).toEqual({
      key: OWNER,
      label: 'Owner',
      iri: 'https://schema.org/additionalProperty',
      customName: 'Owner',
      count: 2,
      values: [
        { value: 'Platform team', label: 'Platform team', count: 1 },
        { value: 'Shop team', label: 'Shop team', count: 1 },
      ],
    });
    expect(index.properties.find((p) => p.label === 'Name')!.count).toBe(5);
    // A link, by the name of what it links to.
    expect(index.valuesOf(`${M}web`)!.get('urn:t#lifecycle')).toEqual([{ value: 'urn:ref#active', label: 'Active' }]);
    expect(index.valuesOf(`${M}serving`)!.get(IRI.source)).toEqual([{ value: `${M}web`, label: 'Web shop' }]);
    expect([...index.valuesOf(`${M}customer`)!.keys()]).toEqual(['http://www.w3.org/2004/02/skos/core#prefLabel']);
    // Name and Definition are offered with no concept having them: what a filter for those without finds.
    const bare = readConceptProperties(store, new Set([`${M}serving`]), nameOf);
    expect(bare.properties.map((p) => [p.label, p.count])).toEqual([
      ['Definition', 0],
      ['Name', 0],
      ['Source', 1],
      ['Target', 1],
    ]);
  });

  it('each value of a custom property that has several, an amount by its amount (the kernel’s KD-42, KD-43)', async () => {
    const store = await OxigraphRdfStore.create();
    store.addQuads(
      new Parser().parse(`
        @prefix schema: <https://schema.org/> .
        <${M}bike> a <urn:t#Equipment> ; schema:additionalProperty <${M}bike/property/t>, <${M}bike/property/p> .
        <${M}bike/property/t> a schema:PropertyValue ; schema:name "Tags" ; schema:value "city", "cargo", "electric" .
        <${M}bike/property/p> a schema:PropertyValue ; schema:name "Price" ; schema:value <${M}bike/property/p/value/0123456789abcdef0123> .
        <${M}bike/property/p/value/0123456789abcdef0123> a schema:MonetaryAmount ; schema:value "450.50" ; schema:currency "EUR" .`) as unknown as Quad[],
    );
    const index = readConceptProperties(store, new Set([`${M}bike`]), () => undefined);
    const values = (name: string) => index.valuesOf(`${M}bike`)!.get(customPropertyKey(name))!.map((v) => v.value);
    expect(values('Tags')).toEqual(['cargo', 'city', 'electric']);
    expect(values('Price')).toEqual(['450.50']);
    // One concept has the property, whatever it says of it.
    expect(index.properties.find((p) => p.customName === 'Tags')!.count).toBe(1);
  });
});
