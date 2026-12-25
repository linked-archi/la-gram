/**
 * Tests which metamodels the open model declares after a person has added, removed, switched or uploaded one. The model
 * goes on declaring a metamodel that la-gram could not load, because it still uses that metamodel (Req 9.17, key design
 * decision 151).
 */
import { describe, expect, it, vi } from 'vitest';
import type { ObservableRdfStore, StoreChange } from '@linked.archi/kernel/rdf-engine/observable-store.js';
import { createApp, declaresMetamodel, type App } from '../app.js';

const AM3 = 'https://meta.linked.archi/archimate3/metamodel#ArchiMate3.2';
const AM4 = 'https://meta.linked.archi/archimate4/metamodel#ArchiMate4';
const BASIC = 'https://meta.linked.archi/basic/metamodel#Basic';
const MISSING = 'https://example.org/metamodel#Shop';

/** Opens a file of a model that declares `metamodels`. */
async function opened(...metamodels: string[]): Promise<App> {
  const app = await createApp({ assetMode: 'offline', validate: false });
  await app.openModel(file(...metamodels), 'shop.ttl');
  return app;
}
const file = (...metamodels: string[]) =>
  `@prefix arch: <https://meta.linked.archi/core#> .
<https://example.org/shop/model> a arch:Model${metamodels.map((iri) => ` ; arch:modelConformsToMetamodel <${iri}>`).join('')} .
`;
const declared = (app: App) => app.session.metamodelIris().sort();
const loaded = (app: App) => app.loadedMetamodels().map((m) => m.metamodelIri).sort();

describe('the metamodels that a model declares', () => {
  it('include one that could not be loaded, also after another is added, removed, and the file saved', async () => {
    const app = await opened(AM4, MISSING);
    expect(loaded(app)).toEqual([AM4]);
    expect(declared(app)).toEqual([MISSING, AM4].sort());
    await app.loadMetamodel(BASIC);
    expect(declared(app)).toEqual([MISSING, AM4, BASIC].sort());
    app.unloadMetamodel(BASIC);
    expect(declared(app)).toEqual([MISSING, AM4].sort());
    expect(app.saveModel('turtle').text).toContain(MISSING.slice(MISSING.indexOf('#') + 1));
    // The file is opened again, while its model is the one that is open.
    await app.openModel(file(AM4, MISSING), 'shop.ttl');
    expect(declared(app)).toEqual([MISSING, AM4].sort());
  });

  it('are the new one alone after a switch, whatever could not be loaded before', async () => {
    const app = await opened(AM4, MISSING);
    await app.loadMetamodel(AM3, { replace: true });
    expect(loaded(app)).toEqual([AM3]);
    expect(declared(app)).toEqual([AM3]);
  });

  it('change by what was added or removed, so that what others in a room declare meanwhile is kept', async () => {
    const app = await opened(AM4);
    const changes: StoreChange[] = [];
    (app.components.store as ObservableRdfStore).subscribe((change) => changes.push(change));
    const declarations = () => {
      const quads = (which: 'added' | 'removed') => changes.flatMap((change) => change[which]).filter(declaresMetamodel);
      const said = { added: quads('added').map((q) => q.object.value), removed: quads('removed').map((q) => q.object.value) };
      changes.length = 0;
      return said;
    };
    await app.loadMetamodel(BASIC);
    expect(declarations()).toEqual({ added: [BASIC], removed: [] });
    // It is loaded and declared already.
    await app.loadMetamodel(BASIC);
    expect(declarations()).toEqual({ added: [], removed: [] });
    app.unloadMetamodel(AM4);
    expect(declarations()).toEqual({ added: [], removed: [AM4] });
  });

  it('are all those that are loaded, once a person adds one to a model that declares none', async () => {
    const app = await opened();
    expect(declared(app)).toEqual([]);
    await app.loadMetamodel(BASIC);
    expect(declared(app)).toEqual([AM4, BASIC].sort());
  });

  it('include an uploaded one whose files can no longer be read when they are uploaded again', async () => {
    const app = await opened(AM4);
    const iri = 'https://acme.example/ea/metamodel#Acme';
    const upload = [
      {
        path: 'acme/metamodel.ttl',
        text: `@prefix arch: <https://meta.linked.archi/core#> .
@prefix owl: <http://www.w3.org/2002/07/owl#> .
@prefix skos: <http://www.w3.org/2004/02/skos/core#> .
<https://acme.example/ea/metamodel#> a owl:Ontology .
<${iri}> a arch:Metamodel ; skos:prefLabel "Acme Metamodel"@en .`,
      },
    ];
    await app.loadAssetFiles(upload);
    expect(declared(app)).toEqual([iri, AM4].sort());
    vi.spyOn(app.components.metamodelLoader, 'loadMetamodelByIri').mockRejectedValueOnce(new Error('The file is not Turtle.'));
    await app.loadAssetFiles(upload).catch(() => undefined);
    expect(loaded(app)).toEqual([AM4]);
    expect(declared(app)).toEqual([iri, AM4].sort());
  });
});
