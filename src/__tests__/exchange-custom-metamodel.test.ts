// @vitest-environment jsdom
/**
 * A model of a custom metamodel built on ArchiMate — one that imports ArchiMate's ontology or metamodel (meta's
 * AM-DD-2) — has *File › Export ArchiMate exchange…*, and its concepts are written as their ArchiMate types, each
 * class of the metamodel's a specialization they are assigned (Req 13.12, AX-12, AX-24, key design decision 97); one
 * built on ArchiMate 4 with the draft's module off says how to switch it on, and one built on neither is greyed out
 * as any other model is.
 */

import { describe, it, expect } from 'vitest';
import { ARCHIMATE4_EXCHANGE_OFF, ARCHIMATE_EXPORT_ONLY, createApp } from '../app.js';
import { EXCHANGE3_XMLNS } from '../import-export/exchange-versions.js';
import { MemoryUploadStore } from '../upload/upload-store.js';
import { schemaErrors } from '../import-export/__tests__/exchange-schema.js';
import type { UploadFile } from '../upload/upload-files.js';

const ACME = 'https://acme.example/ea/metamodel#Acme';
const PREFIXES = `
  @prefix arch: <https://meta.linked.archi/core#> .
  @prefix owl:  <http://www.w3.org/2002/07/owl#> .
  @prefix rdfs: <http://www.w3.org/2000/01/rdf-schema#> .
  @prefix skos: <http://www.w3.org/2004/02/skos/core#> .
`;

/**
 * Acme's metamodel, as a folder: a microservice, a kind of an application component of `ontology`; its ontology
 * imports `imports`, if any.
 */
function acmeFolder(ontology: string, imports?: string): UploadFile[] {
  return [
    {
      path: 'acme/metamodel.ttl',
      text: `${PREFIXES}
        <https://acme.example/ea/metamodel#> a owl:Ontology .
        <${ACME}> a arch:Metamodel ; skos:prefLabel "Acme Metamodel"@en ; arch:modelConcepts <https://acme.example/ea/onto#> .`,
    },
    {
      path: 'acme/onto.ttl',
      text: `${PREFIXES}
        <https://acme.example/ea/onto> a owl:Ontology ${imports ? `; owl:imports <${imports}>` : ''} .
        <https://acme.example/ea/onto#Microservice> a owl:Class ;
          rdfs:subClassOf <${ontology}ApplicationComponent> ; rdfs:label "Microservice"@en .`,
    },
  ];
}

/** A model of Acme's metamodel alone, with one microservice. */
const ACME_MODEL = `${PREFIXES}
  <https://example.org/m/> a arch:Model ; rdfs:label "Acme services"@en ; arch:modelConformsToMetamodel <${ACME}> .
  <https://example.org/m/element/billing> a <https://acme.example/ea/onto#Microservice> ;
    skos:prefLabel "Billing"@en ; arch:inModel <https://example.org/m/> .`;

/** An app with Acme's metamodel uploaded and its model open. */
async function acmeApp(files: UploadFile[]) {
  const app = await createApp({ assetMode: 'offline', uploadStore: new MemoryUploadStore() });
  const uploaded = await app.loadAssetFiles(files);
  expect(uploaded.failed).toEqual([]);
  const opened = await app.openModel(ACME_MODEL, 'acme-services.ttl');
  expect(opened.missingMetamodels).toEqual([]);
  expect(app.session.metamodelIris()).toEqual([ACME]);
  return app;
}

describe('a model of a custom metamodel built on ArchiMate, exported in the exchange format', () => {
  it('built on ArchiMate 3.2 through its ontology: offered, its microservice an application component of that specialization', async () => {
    const am3 = 'https://meta.linked.archi/archimate3/onto#';
    const app = await acmeApp(acmeFolder(am3, am3));
    expect(app.archimateExportProblem()).toBeUndefined();

    const exported = app.exportArchiMate();
    expect(exported.fileName).toBe('Acme-services.xml');
    const doc = new DOMParser().parseFromString(exported.text, 'application/xml');
    expect(doc.documentElement.namespaceURI).toBe(EXCHANGE3_XMLNS);
    const elements = [...doc.getElementsByTagNameNS(EXCHANGE3_XMLNS, 'element')];
    expect(elements.map((e) => [e.getAttribute('identifier'), e.getAttributeNS('http://www.w3.org/2001/XMLSchema-instance', 'type')])).toEqual([
      ['billing', 'ApplicationComponent'],
    ]);
    // Its class, the metamodel's, a specialization of application components that it is assigned (AX-24).
    const profiles = [...doc.getElementsByTagNameNS(EXCHANGE3_XMLNS, 'profileDefinition')];
    expect(profiles.map((p) => [p.getAttribute('identifier'), p.getAttribute('specialization'), p.textContent?.replace(/\s+/g, ' ').trim()])).toEqual([
      ['Microservice', 'true', 'Microservice ApplicationComponent'],
    ]);
    expect([...elements[0]!.getElementsByTagNameNS(EXCHANGE3_XMLNS, 'profile')].map((p) => p.getAttribute('profileDefinitionRef'))).toEqual(['Microservice']);
    expect(exported.report).toMatchObject({ elementCount: 1, leftOut: { elements: 0 } });
    // The published schemas declare no profiles: a file that has them names no schema (AX-26).
    expect(await schemaErrors(exported.text)).toEqual([
      "Element 'profileDefinitions': This element is not expected.",
      "Element 'profiles': This element is not expected.",
    ]);
    expect(exported.text).not.toContain('schemaLocation');
  });

  it('built on ArchiMate 3.2 through its metamodel: offered', async () => {
    const app = await acmeApp(acmeFolder('https://meta.linked.archi/archimate3/onto#', 'https://meta.linked.archi/archimate3/metamodel#'));
    expect(app.archimateExportProblem()).toBeUndefined();
    expect(app.exportArchiMate().report).toMatchObject({ elementCount: 1 });
  });

  it('built on ArchiMate 4 with the draft’s module off: says how to switch it on', async () => {
    const am4 = 'https://meta.linked.archi/archimate4/onto#';
    const app = await acmeApp(acmeFolder(am4, am4));
    expect(app.archimateExportProblem()).toBe(ARCHIMATE4_EXCHANGE_OFF);
    app.setArchimate4Exchange(true);
    expect(app.archimateExportProblem()).toBeUndefined();
  });

  it('built on neither: greyed out, as any other model is', async () => {
    const app = await acmeApp(acmeFolder('https://acme.example/ea/onto#'));
    expect(app.archimateExportProblem()).toBe(ARCHIMATE_EXPORT_ONLY);
  });
});
