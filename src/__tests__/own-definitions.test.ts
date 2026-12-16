// @vitest-environment jsdom
/**
 * What a model defines for itself, listed in Model settings (Req 2.29): its profiles, its property definitions and its
 * lists of values, read from the model's graph — as a model file declares them, and as the import of an ArchiMate
 * exchange file keeps a file's — and shown to read, after the dialog's other parts.
 */

import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createApp, type App } from '../app.js';
import { mountUi, type MountedUi } from '../ui/mount-ui.js';
import type { Dialogs, FormField } from '../ui/dialogs.js';
import { isOwnClass, ownDefinitions, typesAbove } from '../ui/own-definitions.js';
import { definitionsCount, definitionsText, type OwnDefinitionsList } from '../ui/panels/own-definitions-list.js';
import { DataFactory } from 'n3';
import { installJsdomSvgSupport } from '../ui/__tests__/jsdom-svg-support.js';

installJsdomSvgSupport();

const M = 'https://example.org/la/model/shop/';
const X = 'https://example.org/shop/kinds#';
const AM4 = 'https://meta.linked.archi/archimate4/onto#';
const nn = (iri: string) => DataFactory.namedNode(iri) as never;

/**
 * A shop's model with definitions of its own. Microservice is a kind of Application Component, and Sidecar a kind of
 * Microservice; Roadmap is for any concept and Costed for an Application Component, each beside a concept's type.
 * Of its properties, three are a profile's, one is for a type of the language's, and two are of no profile: Owner,
 * which a custom property of an element names as a file's property does — and another does not, under a name that is
 * none of its names, as an export reads them: its `rdfs:label`, beside a `skos:prefLabel` — and Review date, which
 * nothing has. Phases lists three values, of which the shape of Phase lists two, in its own order.
 */
const SHOP = `@prefix arch: <https://meta.linked.archi/core#> .
@prefix am4: <${AM4}> .
@prefix skos: <http://www.w3.org/2004/02/skos/core#> .
@prefix owl: <http://www.w3.org/2002/07/owl#> .
@prefix rdfs: <http://www.w3.org/2000/01/rdf-schema#> .
@prefix rdf: <http://www.w3.org/1999/02/22-rdf-syntax-ns#> .
@prefix sh: <http://www.w3.org/ns/shacl#> .
@prefix xsd: <http://www.w3.org/2001/XMLSchema#> .
@prefix dcterms: <http://purl.org/dc/terms/> .
@prefix schema: <https://schema.org/> .
@prefix x: <${X}> .
<${M}model> a arch:Model ; skos:prefLabel "Shop"@en ; arch:modelConformsToMetamodel <https://meta.linked.archi/archimate4/metamodel#ArchiMate4> .
x:Microservice a owl:Class ; rdfs:subClassOf am4:ApplicationComponent ; skos:prefLabel "Microservice"@en .
x:Sidecar a owl:Class ; rdfs:subClassOf x:Microservice ; skos:prefLabel "Sidecar"@en .
x:Roadmap a owl:Class ; skos:prefLabel "Roadmap"@en .
x:Costed a owl:Class ; skos:prefLabel "Costed"@en .
x:CostedShape a sh:NodeShape ; sh:targetClass x:Costed ; sh:class am4:ApplicationComponent .
x:replicas a owl:DatatypeProperty ; skos:prefLabel "Replicas"@en ; arch:domainIncludes x:Microservice ; rdfs:range xsd:integer .
x:phase a owl:ObjectProperty ; skos:prefLabel "Phase"@en ; arch:domainIncludes x:Roadmap .
x:budget a owl:DatatypeProperty ; skos:prefLabel "Budget"@en ; arch:domainIncludes x:Costed ; rdfs:range xsd:decimal ; schema:rangeIncludes schema:MonetaryAmount .
x:tier a owl:DatatypeProperty ; skos:prefLabel "Tier"@en ; arch:domainIncludes am4:Node ; rdfs:range xsd:string .
x:owner a rdf:Property ; skos:prefLabel "Owner"@en ; rdfs:label "Keeper" ; dcterms:identifier "pd-owner" ; rdfs:range xsd:string .
x:review a rdf:Property ; skos:prefLabel "Review date"@en ; dcterms:identifier "pd-review" ; rdfs:range xsd:date .
x:Phases a skos:ConceptScheme ; skos:prefLabel "Phases"@en .
x:Now a skos:Concept ; skos:inScheme x:Phases ; skos:prefLabel "Now"@en .
x:Later a skos:Concept ; skos:inScheme x:Phases ; skos:prefLabel "Later"@en .
x:Abandoned a skos:Concept ; skos:inScheme x:Phases ; skos:prefLabel "Abandoned"@en .
x:RoadmapShape a sh:NodeShape ; sh:targetClass x:Roadmap ; sh:property x:RoadmapShape-phase .
x:RoadmapShape-phase sh:path x:phase ; sh:in x:RoadmapShape-phase-1 .
x:RoadmapShape-phase-1 rdf:first x:Now ; rdf:rest x:RoadmapShape-phase-2 .
x:RoadmapShape-phase-2 rdf:first x:Later ; rdf:rest rdf:nil .
<${M}element/tracking> a x:Microservice, x:Roadmap ; skos:prefLabel "Tracking"@en ; arch:inModel <${M}model> ; x:replicas 3 ; x:phase x:Now ;
  schema:additionalProperty <${M}element/tracking/property/owner> .
<${M}element/tracking/property/owner> a schema:PropertyValue ; schema:name "Owner" ; schema:propertyID "pd-owner" ; schema:value "Logistics" .
<${M}element/proxy> a x:Sidecar ; skos:prefLabel "Proxy"@en ; arch:inModel <${M}model> ;
  schema:additionalProperty <${M}element/proxy/property/keeper> .
<${M}element/proxy/property/keeper> a schema:PropertyValue ; schema:name "Keeper" ; schema:propertyID "pd-owner" ; schema:value "Platform" .
<${M}element/web> a am4:ApplicationComponent, x:Costed ; skos:prefLabel "Web shop"@en ; arch:inModel <${M}model> ; x:budget 1200.50 .
`;

describe('what a model defines for itself (Req 2.29)', () => {
  let app: App;
  let ui: MountedUi;
  /** The forms asked, each with its fields: Model settings is one, never answered. */
  const asked: Array<{ title: string; fields: FormField[] }> = [];

  beforeAll(async () => {
    app = await createApp({ assetMode: 'offline', validationDelayMs: 0 });
    app.setArchimate4Exchange(true);
    const dialogs: Dialogs = {
      prompt: vi.fn(async () => null),
      form: vi.fn(async (title: string, fields: FormField[]) => {
        asked.push({ title, fields });
        return null;
      }),
      confirm: vi.fn(async () => true),
      choose: vi.fn(async () => null),
      info: vi.fn(async () => undefined),
      toast: vi.fn(),
    };
    const root = document.createElement('div');
    document.body.append(root);
    ui = mountUi(app, root, { dialogs });
    app.announceLoadedMetamodel();
  }, 60_000);

  afterAll(() => ui.dispose());

  it('is nothing for a new model, whatever its metamodel declares: Model settings has no such part', async () => {
    expect(ownDefinitions(app.components.store)).toEqual({ profiles: [], properties: [], lists: [] });
    expect(definitionsCount(ownDefinitions(app.components.store))).toBe('');
    await ui.runCommand({ command: 'model-settings' });
    expect(asked.at(-1)!.title).toBe('Model settings');
    expect(asked.at(-1)!.fields.map((field) => field.name)).toEqual(['label', 'namespace', 'prefix', 'rename']);
  });

  it('is what a model file declares: a kind of a type, a profile beside one and what it is for, each property with what it takes and whose it is, a list in its shape’s order', async () => {
    await app.openModel(SHOP, 'shop.ttl');
    const store = app.components.store;
    // A class of the model's own, and what it is a kind of: the nearest type above it, through the model's own classes.
    expect([`${X}Microservice`, `${X}Roadmap`, `${AM4}ApplicationComponent`, `${X}Undeclared`].map((cls) => isOwnClass(store, cls))).toEqual([true, true, false, false]);
    expect([`${X}Microservice`, `${X}Sidecar`, `${X}Roadmap`].map((cls) => typesAbove(store, cls))).toEqual([[`${AM4}ApplicationComponent`], [`${AM4}ApplicationComponent`], []]);

    const definitions = ownDefinitions(store);
    expect(definitions.profiles).toEqual([
      { classes: [`${X}Costed`], name: 'Costed', kindOf: [], for: ['Application Component'], concepts: 1 },
      // A sidecar is a microservice: counted with them.
      { classes: [`${X}Microservice`], name: 'Microservice', kindOf: ['Application Component'], for: [], concepts: 2 },
      { classes: [`${X}Roadmap`], name: 'Roadmap', kindOf: [], for: [], concepts: 1 },
      { classes: [`${X}Sidecar`], name: 'Sidecar', kindOf: ['Application Component'], for: [], concepts: 1 },
    ]);
    expect(definitions.properties).toEqual([
      { iri: `${X}budget`, name: 'Budget', takes: 'amount of money', of: ['Costed'], concepts: 1 },
      // Had by the custom property that names it by its identifier and its name; one of another name is another's.
      { iri: `${X}owner`, name: 'Owner', takes: 'text', of: [], concepts: 1 },
      { iri: `${X}phase`, name: 'Phase', takes: 'one of Phases', of: ['Roadmap'], concepts: 1 },
      { iri: `${X}replicas`, name: 'Replicas', takes: 'whole number', of: ['Microservice'], concepts: 1 },
      { iri: `${X}review`, name: 'Review date', takes: 'date', of: [], concepts: 0 },
      { iri: `${X}tier`, name: 'Tier', takes: 'text', of: ['Node'], concepts: 0 },
    ]);
    // The values its shape lists, in the shape's order, then its others.
    expect(definitions.lists).toEqual([{ iri: `${X}Phases`, name: 'Phases', values: ['Now', 'Later', 'Abandoned'] }]);
    expect(definitionsCount(definitions)).toBe('4 profiles, 6 property definitions and 1 list of values');
  });

  it('is listed in Model settings after its other parts, to read: a table a kind, and nothing to apply', async () => {
    await ui.runCommand({ command: 'model-settings' });
    const fields = asked.at(-1)!.fields;
    expect(fields.map((field) => [field.name, field.type ?? 'text'])).toEqual([
      ['label', 'text'],
      ['namespace', 'text'],
      ['prefix', 'text'],
      ['rename', 'checkbox'],
      ['definitions', 'section'],
      ['definitions.list', 'custom'],
    ]);
    const [section, list] = fields.slice(-2) as [FormField, FormField];
    expect([section.label, section.hint]).toEqual([
      'Definitions',
      'What this model defines for itself and keeps in its file: 4 profiles, 6 property definitions and 1 list of values. Listed to read: nothing here changes them.',
    ]);
    // As text, where a dialog shows no control of its own.
    expect(list.value).toBe(
      [
        'Profiles: Costed (for Application Component, 1 concept); Microservice (a kind of Application Component, 2 concepts); Roadmap (for any concept, 1 concept); Sidecar (a kind of Application Component, 1 concept)',
        'Property definitions: Budget (amount of money, of Costed, 1 concept); Owner (text, of no profile, 1 concept); Phase (one of Phases, of Roadmap, 1 concept); Replicas (whole number, of Microservice, 1 concept); Review date (date, of no profile, 0 concepts); Tier (text, of Node, 0 concepts)',
        'Lists of values: Phases (Now, Later, Abandoned)',
      ].join('\n'),
    );
    expect(list.value).toBe(definitionsText(ownDefinitions(app.components.store)));

    // The control the dialog shows.
    const control = list.element!() as OwnDefinitionsList;
    document.body.append(control);
    await control.updateComplete;
    const shown = control.shadowRoot!;
    const text = (node: Element) => node.textContent!.replace(/\s+/g, ' ').trim();
    expect([...shown.querySelectorAll('h3')].map(text)).toEqual(['Profiles (4)', 'Property definitions (6)', 'Lists of values (1)']);
    const table = (kind: string) => [...shown.querySelectorAll(`table[data-kind="${kind}"] tr`)].map((row) => [...row.children].map(text));
    expect(table('profiles')).toEqual([
      ['Name', 'What it is', 'Concepts'],
      ['Costed', 'for Application Component', '1'],
      ['Microservice', 'a kind of Application Component', '2'],
      ['Roadmap', 'for any concept', '1'],
      ['Sidecar', 'a kind of Application Component', '1'],
    ]);
    expect(table('properties')).toEqual([
      ['Name', 'Takes', 'Of', 'Concepts'],
      ['Budget', 'amount of money', 'Costed', '1'],
      ['Owner', 'text', 'no profile', '1'],
      ['Phase', 'one of Phases', 'Roadmap', '1'],
      ['Replicas', 'whole number', 'Microservice', '1'],
      ['Review date', 'date', 'no profile', '0'],
      ['Tier', 'text', 'Node', '0'],
    ]);
    expect(table('lists')).toEqual([
      ['Name', 'Values'],
      ['Phases', 'Now, Later, Abandoned'],
    ]);
    // Nothing of it is the dialog's to apply.
    expect(control.value).toBe('');
    control.remove();
  });

  it('offers a property of no profile by name for every concept, and a custom property added by its name is a value of it, exported under it (Req 3.44)', async () => {
    const store = app.components.store;
    const web = `${M}element/web`;
    // Offered for Web shop, which has none: Review date, which nothing has, and Owner, which Tracking has. Keeper, Proxy's,
    // is a custom property of a name that is none of the definition's: offered, not as the model's definition.
    const defined = ui.propertyPanel
      .catalog!.suggest(web)
      .filter((s) => s.defined)
      .map((s) => s.customName)
      .sort();
    expect(defined).toEqual(['Owner', 'Review date']);
    expect(ui.propertyPanel.catalog!.suggest(web).some((s) => s.customName === 'Keeper' && !s.defined)).toBe(true);

    ui.propertyPanel.dispatchEvent(new CustomEvent('property-add', { detail: { elementIri: web, customName: 'Review date', value: '2027-03-01' } }));
    const pairs = store.getQuads(nn(web), nn('https://schema.org/additionalProperty'), null, null).map((q) => q.object);
    expect(pairs).toHaveLength(1);
    expect(store.getQuads(pairs[0] as never, nn('https://schema.org/propertyID'), null, null).map((q) => q.object.value)).toEqual(['pd-review']);
    expect(ownDefinitions(store).properties.find((p) => p.name === 'Review date')!.concepts).toBe(1);

    // Exported under the model's definition, and no second one of the name.
    const exported = app.exportArchiMate().text;
    const reviewDefinitions = [...exported.matchAll(/<propertyDefinition\b[^>]*identifier="([^"]+)"[^>]*>(?:(?!<\/propertyDefinition>)[\s\S])*?>Review date</g)].map(
      (m) => m[1],
    );
    expect(reviewDefinitions).toEqual(['pd-review']);
    expect(exported).toMatch(/<property propertyDefinitionRef="pd-review">\s*<value[^>]*>2027-03-01<\/value>/);
  });

  it('is a file’s definitions once imported: a profile for two types once, as the import counts it, and a kind the model has none of left out', async () => {
    const report = await app.importArchiMate(readFileSync(join(__dirname, 'fixtures', 'archimate4-roundtrip.xml'), 'utf8'), 'parcels.xml');
    expect(report.profiles.profiles).toBe(4);
    const definitions = ownDefinitions(app.components.store);
    expect(definitionsText(definitions)).toBe(
      [
        // Online order is a specialization of a process and of serving, Logged of an access — and of a read access, one
        // of its relationships being one —: a class each, one profile.
        'Profiles: Audited (for Access or Flow, 3 concepts); Leased (for Equipment or Facility, 2 concepts); Logged (a kind of Access or Read Access, 2 concepts); Online order (a kind of Process or Serving, 2 concepts)',
        // Owner is the model's own property's: the model is counted where it has one.
        'Property definitions: Audited on (date, of Audited, 1 concept); Cost (whole number, of no profile, 1 concept); Lease end (date, of Leased, 1 concept); Monthly rent (number, of Leased, 1 concept); Owner (text, of no profile, 1 concept); Priority (one of Priority, of Online order, 1 concept)',
        'Lists of values: Priority (High, Low)',
      ].join('\n'),
    );
    expect(definitions.profiles.map((profile) => profile.classes.length)).toEqual([1, 1, 2, 2]);
    expect(definitionsCount(definitions)).toBe('4 profiles, 6 property definitions and 1 list of values');

    // A model with property definitions alone: its one table.
    const control = document.createElement('own-definitions-list');
    control.definitions = { profiles: [], properties: definitions.properties.slice(0, 1), lists: [] };
    document.body.append(control);
    await control.updateComplete;
    expect([...control.shadowRoot!.querySelectorAll('h3')].map((heading) => heading.textContent!.trim())).toEqual(['Property definitions (1)']);
    expect(definitionsCount(control.definitions)).toBe('1 property definition');
    control.remove();
  }, 60_000);
});
