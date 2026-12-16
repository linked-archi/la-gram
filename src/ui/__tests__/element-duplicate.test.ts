import { describe, expect, it } from 'vitest';
import { Parser } from 'n3';
import type { Quad } from '@rdfjs/types';
import { OxigraphRdfStore } from '@linked.archi/kernel/rdf-engine/rdf-store.js';
import { IRI, nn, triple, tripleTerm } from '@linked.archi/kernel/model-manager/vocabulary.js';
import {
  addCustomProperty,
  addCustomPropertyValues,
  customPropertiesOf,
  customPropertyIri,
  customPropertyValueIri,
} from '@linked.archi/kernel/model-manager/custom-properties.js';
import { COPY_SUFFIX, elementCopyQuads } from '../element-duplicate.js';

const M = 'https://example.org/m/';
const WEB = `${M}web`;
const COPY = `${M}element/copy`;
const TTL = `
  @prefix arch: <https://meta.linked.archi/core#> .
  @prefix arch-vis: <https://meta.linked.archi/core-vis#> .
  @prefix skos: <http://www.w3.org/2004/02/skos/core#> .
  @prefix skosxl: <http://www.w3.org/2008/05/skos-xl#> .
  @prefix schema: <https://schema.org/> .
  @prefix dcterms: <http://purl.org/dc/terms/> .
  @prefix owl: <http://www.w3.org/2002/07/owl#> .
  @prefix prov: <http://www.w3.org/ns/prov#> .
  @prefix xsd: <http://www.w3.org/2001/XMLSchema#> .
  @prefix t: <urn:t#> .
  @prefix m: <${M}> .

  t:Serving arch:unqualifiedForm t:serves .
  t:qualifiedServing arch:unqualifiedForm t:serves .
  t:servedBy owl:inverseOf t:serves .

  m:model a arch:Model ; skos:prefLabel "Shop"@en .
  m:web a t:AppComponent, arch:Element ; arch:inModel m:model ;
    skos:prefLabel "Web shop"@en, "Webshop"@de ;
    skos:definition "Where customers place their orders."@en ;
    t:lifecycle <urn:ref#active> ;
    t:cost "12"^^xsd:integer ;
    t:steward m:customer ;
    t:twin m:web-2 ;
    dcterms:identifier "APP-1" ;
    owl:sameAs <urn:cmdb:1> ;
    dcterms:created "2026-11-20T09:12:04Z"^^xsd:dateTime ;
    dcterms:modified "2026-11-21T09:12:04Z"^^xsd:dateTime ;
    prov:wasGeneratedBy m:edit ;
    arch:inView m:view ;
    dcterms:isPartOf m:folder ;
    schema:additionalProperty <${WEB}/property/abc> ;
    arch:prefVisNotation <${WEB}/picture> ;
    arch:altVisNotation <https://icons.example.org/web.svg> ;
    skosxl:altLabel <${WEB}/name/0a1b2c3d> ;
    t:qualifiedServing m:serving ;
    t:serves m:customer ;
    t:servedBy m:backend ;
    t:flowsTo m:customer .
  <${WEB}/property/abc> a schema:PropertyValue ; schema:name "Owner" ; schema:value "Shop team" .
  <${WEB}/picture> a schema:ImageObject ; schema:contentUrl "https://example.org/web.png"^^xsd:anyURI .
  <${WEB}/name/0a1b2c3d> a skosxl:Label ; skosxl:literalForm "Storefront"@en ; arch:inPresentationContext <urn:ctx#exec> .
  m:web-2 a t:AppComponent ; arch:inModel m:model ; skos:prefLabel "Web shop 2"@en .
  m:customer a t:Actor ; arch:inModel m:model ; skos:prefLabel "Customer"@en .
  m:backend a t:AppComponent ; arch:inModel m:model .
  m:serving a t:Serving ; arch:source m:web ; arch:target m:customer .
  m:flow a t:Flow ; arch:source m:web ; arch:target m:customer .
  m:folder a arch:Folder ; schema:name "Apps"@en .
`;

async function loaded() {
  const store = await OxigraphRdfStore.create();
  store.addQuads(new Parser().parse(TTL) as unknown as Quad[]);
  // A triple a relationship reifies — its predicate no type's form — is the relationship's, not a property.
  store.addQuads([triple(nn(`${M}flow`), nn(IRI.reifies), tripleTerm(nn(WEB), nn('urn:t#flowsTo'), nn(`${M}customer`)))]);
  return store;
}

/** Each quad as `predicate object`, its subject named as the copy's part, sorted. */
const said = (quads: Quad[], subject: string) =>
  quads
    .filter((q) => q.subject.value === subject)
    .map((q) => {
      const o = q.object as { termType: string; value: string; language?: string };
      return `${q.predicate.value} ${o.termType === 'Literal' ? `"${o.value}"${o.language ? `@${o.language}` : ''}` : `<${o.value}>`}`;
    })
    .sort();

describe('a duplicate of an element (Req 10.27)', () => {
  it('says of itself what the original says, its names with (copy) after them, and nothing that places, files, relates or identifies it', async () => {
    const store = await loaded();
    const quads = elementCopyQuads(store, WEB, COPY);
    const pair = customPropertyIri(COPY, 'Owner', 'Shop team');
    expect(said(quads, COPY)).toEqual(
      [
        `${IRI.rdfType} <urn:t#AppComponent>`,
        `${IRI.rdfType} <${IRI.Element}>`,
        `${IRI.prefLabel} "Web shop${COPY_SUFFIX}"@en`,
        `${IRI.prefLabel} "Webshop${COPY_SUFFIX}"@de`,
        `${IRI.definition} "Where customers place their orders."@en`,
        'urn:t#lifecycle <urn:ref#active>',
        'urn:t#cost "12"',
        // A link to another concept, and to one named as if a part of it.
        `urn:t#steward <${M}customer>`,
        `urn:t#twin <${M}web-2>`,
        `https://schema.org/additionalProperty <${pair}>`,
        `${IRI.prefVisNotation} <${COPY}/picture>`,
        // A published picture: the same.
        `${IRI.altVisNotation} <https://icons.example.org/web.svg>`,
        `${IRI.skosxlAltLabel} <${COPY}/name/0a1b2c3d>`,
      ].sort(),
    );
    // Its parts, its own: the pair named as the converters name one on the copy, the others under the copy.
    expect(said(quads, pair)).toEqual(
      [`${IRI.rdfType} <https://schema.org/PropertyValue>`, 'https://schema.org/name "Owner"', 'https://schema.org/value "Shop team"'].sort(),
    );
    expect(said(quads, `${COPY}/picture`)).toEqual(
      [`${IRI.rdfType} <https://schema.org/ImageObject>`, 'https://schema.org/contentUrl "https://example.org/web.png"'].sort(),
    );
    // A name for a presentation says (copy) as well.
    expect(said(quads, `${COPY}/name/0a1b2c3d`)).toEqual(
      [`${IRI.rdfType} <${IRI.skosxlLabel}>`, `${IRI.skosxlLiteralForm} "Storefront${COPY_SUFFIX}"@en`, `${IRI.inPresentationContext} <urn:ctx#exec>`].sort(),
    );
    // Nothing else: no statement about the original, its relationships' or anyone else's.
    expect(new Set(quads.map((q) => q.subject.value))).toEqual(new Set([COPY, pair, `${COPY}/picture`, `${COPY}/name/0a1b2c3d`]));
    expect(quads.some((q) => q.object.value === WEB)).toBe(false);
  });

  it('leaves the original as it was, and names a second pair saying the same by a UUID', async () => {
    const store = await loaded();
    store.addQuads(
      new Parser().parse(`
        <${WEB}> <https://schema.org/additionalProperty> <${WEB}/property/def> .
        <${WEB}/property/def> a <https://schema.org/PropertyValue> ; <https://schema.org/name> "Owner" ; <https://schema.org/value> "Shop team" .
      `) as unknown as Quad[],
    );
    const before = store.getQuads(nn(WEB), null, null).length;
    const quads = elementCopyQuads(store, WEB, COPY);
    store.addQuads(quads);
    expect(store.getQuads(nn(WEB), null, null)).toHaveLength(before);
    const pairs = quads.filter((q) => q.subject.value === COPY && q.predicate.value === 'https://schema.org/additionalProperty').map((q) => q.object.value);
    expect(pairs).toHaveLength(2);
    expect(pairs).toContain(customPropertyIri(COPY, 'Owner', 'Shop team'));
    expect(pairs.find((p) => p !== customPropertyIri(COPY, 'Owner', 'Shop team'))).toMatch(new RegExp(`^${COPY}/property/[0-9a-f-]{36}$`));
  });

  it('names a copy’s pair by the value the original’s is named by, in its language, and an amount’s part under the copy’s pair', async () => {
    const store = await OxigraphRdfStore.create();
    store.addQuads(new Parser().parse(`<${WEB}> a <urn:t#AppComponent> ; <${IRI.prefLabel}> "Web shop"@en .`) as unknown as Quad[]);
    // As an import writes them (the kernel's KD-39, KD-42, KD-43): a text in two languages, named by the file's last;
    // three texts; an amount in a currency.
    const segment = addCustomProperty(store, WEB, 'Segment', 'Toerist', 'pd-segment', 'nl');
    addCustomPropertyValues(store, segment, [{ value: 'Tourist', language: 'en' }]);
    const tags = addCustomProperty(store, WEB, 'Tags', 'electric', 'pd-tags');
    addCustomPropertyValues(store, tags, [{ value: 'city' }, { value: 'cargo' }]);
    addCustomProperty(store, WEB, 'Price', '450.50', 'pd-price', undefined, 'EUR');

    const quads = elementCopyQuads(store, WEB, COPY);
    const copied = {
      segment: customPropertyIri(COPY, 'Segment', 'Toerist', 'pd-segment', undefined, 'nl'),
      tags: customPropertyIri(COPY, 'Tags', 'electric', 'pd-tags'),
      price: customPropertyIri(COPY, 'Price', '450.50', 'pd-price'),
    };
    const pairs = quads.filter((q) => q.subject.value === COPY && q.predicate.value === 'https://schema.org/additionalProperty').map((q) => q.object.value);
    expect(pairs.sort()).toEqual(Object.values(copied).sort());
    expect(said(quads, copied.segment)).toEqual(
      [
        `${IRI.rdfType} <https://schema.org/PropertyValue>`,
        'https://schema.org/name "Segment"',
        'https://schema.org/propertyID "pd-segment"',
        'https://schema.org/value "Toerist"@nl',
        'https://schema.org/value "Tourist"@en',
      ].sort(),
    );
    // The amount's part is the copy's pair's own, named by what it says.
    const amount = customPropertyValueIri(copied.price, '450.50', 'EUR');
    expect(said(quads, copied.price)).toContain(`https://schema.org/value <${amount}>`);
    expect(said(quads, amount)).toEqual(
      [`${IRI.rdfType} <https://schema.org/MonetaryAmount>`, 'https://schema.org/currency "EUR"', 'https://schema.org/value "450.50"'].sort(),
    );
    // Nothing of the copy is the original's or under it, and the copy reads as the original does.
    expect(quads.some((q) => q.subject.value.startsWith(WEB) || q.object.value.startsWith(`${WEB}/`))).toBe(false);
    store.addQuads(quads);
    const read = (owner: string) => customPropertiesOf(store, owner).map((p) => [p.name, p.propertyId, p.values]);
    expect(read(COPY)).toEqual(read(WEB));
    expect(read(COPY)).toEqual([
      ['Price', 'pd-price', [{ value: '450.50', currency: 'EUR' }]],
      ['Segment', 'pd-segment', [{ value: 'Tourist', language: 'en' }, { value: 'Toerist', language: 'nl' }]],
      ['Tags', 'pd-tags', [{ value: 'cargo' }, { value: 'city' }, { value: 'electric' }]],
    ]);
  });

  it('names a copy by its rdfs:label when it has no skos:prefLabel', async () => {
    const store = await OxigraphRdfStore.create();
    store.addQuads(
      new Parser().parse(`<${WEB}> a <urn:t#AppComponent> ; <${IRI.rdfsLabel}> "Web shop"@en .`) as unknown as Quad[],
    );
    expect(said(elementCopyQuads(store, WEB, COPY), COPY)).toEqual([`${IRI.rdfType} <urn:t#AppComponent>`, `${IRI.rdfsLabel} "Web shop (copy)"@en`].sort());
  });
});
