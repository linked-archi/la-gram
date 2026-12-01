/**
 * A metamodel uploaded as several files or a folder whose IRIs resolve nowhere (Req 1.15–1.18,
 * `.agents/tasks/local-asset-upload/`): loaded from the files alone, kept for the next session, replaced by an upload
 * again, forgotten; its icons drawn from the upload.
 */
import { afterEach, describe, it, expect } from 'vitest';
import { DataFactory } from 'n3';
import { createApp, type App } from '../../app.js';
import { describeUpload } from '../describe-upload.js';
import { readUploadFiles, walkEntries, type UploadFile } from '../upload-files.js';
import { MemoryUploadStore } from '../upload-store.js';
import { iconHref, setUploadedIcons } from '../../ui/canvas/notation-shapes.js';

const { namedNode } = DataFactory;

const ACME = 'https://acme.example/ea/metamodel#Acme';
const AM4 = 'https://meta.linked.archi/archimate4/metamodel#ArchiMate4';
const PREFIXES = `
  @prefix arch: <https://meta.linked.archi/core#> .
  @prefix arch-vis: <https://meta.linked.archi/core-vis#> .
  @prefix owl: <http://www.w3.org/2002/07/owl#> .
  @prefix rdfs: <http://www.w3.org/2000/01/rdf-schema#> .
  @prefix skos: <http://www.w3.org/2004/02/skos/core#> .
  @prefix xsd: <http://www.w3.org/2001/XMLSchema#> .
`;
const ICON = 'data:image/svg+xml;base64,PHN2Zy8+';

/** Acme's metamodel as a folder, the files out of order; the ontology's one class is named `typeName`. */
function acmeFolder(typeName = 'Actor'): UploadFile[] {
  return [
    {
      path: 'acme/onto.ttl',
      text: `${PREFIXES}
        <https://acme.example/ea/onto> a owl:Ontology .
        <https://acme.example/ea/onto#${typeName}> a owl:Class ; rdfs:subClassOf arch:Element ; rdfs:label "${typeName}"@en .`,
    },
    {
      path: 'acme/metamodel.ttl',
      text: `${PREFIXES}
        <https://acme.example/ea/metamodel#> a owl:Ontology .
        <${ACME}> a arch:Metamodel ; skos:prefLabel "Acme Metamodel"@en ;
          arch:modelConcepts <https://acme.example/ea/onto#> ;
          arch:notationSet <https://acme.example/ea/notation/Standard> .`,
    },
    {
      path: 'acme/notation/standard.ttl',
      text: `${PREFIXES}
        <https://acme.example/ea/notation/Standard> a arch-vis:NotationSet .
        <https://acme.example/ea/notation/ActorLook> a arch-vis:VisualNotation ;
          arch-vis:iconSymbol "https://acme.example/ea/icons/actor.svg"^^xsd:anyURI .`,
    },
    { path: 'acme/icons/actor.svg', dataUrl: ICON },
    { path: 'acme/README.md' },
  ];
}

const graphHas = (app: App, graph: string, subject: string) =>
  app.components.store.getQuads(namedNode(subject), null, null, namedNode(graph)).length > 0;

afterEach(() => setUploadedIcons(null));

describe('App.loadAssetFiles', () => {
  it('loads a metamodel uploaded as a folder, in any order, from the uploaded files alone', async () => {
    const app = await createApp({ assetMode: 'offline', uploadStore: new MemoryUploadStore() });

    const outcome = await app.loadAssetFiles(acmeFolder());

    expect(outcome.loaded.map((m) => m.metamodelIri)).toEqual([ACME]);
    expect(app.loadedMetamodels().map((m) => m.metamodelIri)).toEqual([AM4, ACME]);
    expect(outcome.loaded[0].assets.map((a) => [a.outcome, a.origin, a.location])).toEqual([
      ['loaded', 'uploaded', 'acme/metamodel.ttl'],
      ['loaded', 'uploaded', 'acme/onto.ttl'],
      ['loaded', 'uploaded', 'acme/notation/standard.ttl'],
    ]);
    expect(graphHas(app, 'https://acme.example/ea/onto', 'https://acme.example/ea/onto#Actor')).toBe(true);
    expect(describeUpload(outcome)).toEqual({
      message: 'Loaded Acme Metamodel from 3 files; 1 other file left out.',
      level: 'info',
    });
  });

  it('keeps the upload: the next session loads its metamodel for a model that conforms to it', async () => {
    const kept = new MemoryUploadStore();
    const first = await createApp({ assetMode: 'offline', uploadStore: kept });
    await first.loadAssetFiles(acmeFolder());
    // Only what the upload used is kept: not the README.
    expect((await kept.list()).map((u) => u.files.map((f) => f.path))).toEqual([
      ['acme/onto.ttl', 'acme/metamodel.ttl', 'acme/notation/standard.ttl', 'acme/icons/actor.svg'],
    ]);

    const next = await createApp({ assetMode: 'offline', uploadStore: kept });
    expect(next.uploads.metamodels().map((m) => [m.iri, m.label])).toEqual([[ACME, 'Acme Metamodel']]);
    const opened = await next.openModel(
      `${PREFIXES}
        <https://example.org/m/> a arch:Model ; rdfs:label "Acme model"@en ; arch:modelConformsToMetamodel <${ACME}> .`,
      'acme-model.ttl',
    );
    expect(opened.missingMetamodels).toEqual([]);
    expect(next.loadedMetamodels().map((m) => m.metamodelIri)).toEqual([ACME]);
  });

  it('an upload again replaces the metamodel\'s documents where it stands, and the kept copy', async () => {
    const kept = new MemoryUploadStore();
    const app = await createApp({ assetMode: 'offline', uploadStore: kept });
    await app.loadAssetFiles(acmeFolder('Actor'));
    await app.loadMetamodel('https://meta.linked.archi/basic/metamodel#Basic');

    const outcome = await app.loadAssetFiles(acmeFolder('Person'));

    expect(outcome.loaded.map((m) => m.metamodelIri)).toEqual([ACME]);
    expect(app.loadedMetamodels().map((m) => m.metamodelIri)).toEqual([
      AM4,
      ACME,
      'https://meta.linked.archi/basic/metamodel#Basic',
    ]);
    expect(graphHas(app, 'https://acme.example/ea/onto', 'https://acme.example/ea/onto#Person')).toBe(true);
    expect(graphHas(app, 'https://acme.example/ea/onto', 'https://acme.example/ea/onto#Actor')).toBe(false);
    expect(await kept.list()).toHaveLength(1);
  });

  it('with no manifest, adds each document to the first loaded metamodel, and leaves a model file to File › Open', async () => {
    const app = await createApp({ assetMode: 'offline', uploadStore: new MemoryUploadStore() });

    const outcome = await app.loadAssetFiles([
      {
        path: 'acme-shapes.ttl',
        text: `${PREFIXES} @prefix sh: <http://www.w3.org/ns/shacl#> .
          <https://acme.example/shapes#> a owl:Ontology .
          <https://acme.example/shapes#NameShape> a sh:NodeShape ;
            sh:targetClass <https://meta.linked.archi/archimate4/onto#BusinessActor> .`,
      },
      { path: 'model.ttl', text: `${PREFIXES} <https://example.org/m/> a arch:Model .` },
    ]);

    expect(outcome.added).toEqual(['https://acme.example/shapes#']);
    expect(app.loadedMetamodels()[0].graphsByRole.shapes).toContain('https://acme.example/shapes#');
    expect(describeUpload(outcome)).toEqual({
      message: 'Added 1 document; model.ttl is a model: open it with File › Open….',
      level: 'warning',
    });
  });

  it('draws an uploaded notation\'s icon from the uploaded image', async () => {
    const app = await createApp({ assetMode: 'offline', uploadStore: new MemoryUploadStore() });
    await app.loadAssetFiles(acmeFolder());
    setUploadedIcons((iri) => app.uploads.iconFor(iri));

    expect(iconHref('https://acme.example/ea/icons/actor.svg', (p) => p)).toBe(ICON);
    // Anything else is drawn as before.
    expect(iconHref('https://meta.linked.archi/archimate4/icons/business-actor.svg', (p) => p)).toBe(
      'https://meta.linked.archi/archimate4/icons/business-actor.svg',
    );
  });

  it('forgets every upload, kept ones too; what is loaded stays loaded', async () => {
    const kept = new MemoryUploadStore();
    const app = await createApp({ assetMode: 'offline', uploadStore: kept });
    await app.loadAssetFiles(acmeFolder());

    await app.forgetUploads();

    expect(await kept.list()).toEqual([]);
    expect(app.uploads.isEmpty).toBe(true);
    expect(app.uploads.iconFor('https://acme.example/ea/icons/actor.svg')).toBeNull();
    expect(app.loadedMetamodels().map((m) => m.metamodelIri)).toContain(ACME);
  });
});

describe('describeUpload', () => {
  it('says what was unavailable, unread, in conflict and not used', async () => {
    const app = await createApp({ assetMode: 'offline', uploadStore: new MemoryUploadStore() });
    const folder = acmeFolder().filter((f) => f.path !== 'acme/notation/standard.ttl');
    const outcome = await app.loadAssetFiles([
      ...folder,
      { path: 'acme/extra.ttl', text: `${PREFIXES} <https://acme.example/ea/extra#> a owl:Ontology .` },
      { path: 'acme/broken.ttl', text: '<a> <b> .' },
    ]);
    expect(describeUpload(outcome)).toEqual({
      message:
        'Loaded Acme Metamodel from 2 files; 1 part unavailable (see Show loaded assets); 1 file not used by the metamodel; ' +
        'could not read acme/broken.ttl; 1 other file left out.',
      level: 'warning',
    });
  });

  it('says when there was nothing to load', async () => {
    const app = await createApp({ assetMode: 'offline', uploadStore: new MemoryUploadStore() });
    const outcome = await app.loadAssetFiles([{ path: 'notes.md' }]);
    expect(describeUpload(outcome)).toEqual({
      message: 'Nothing to load: no RDF file among them; 1 other file left out.',
      level: 'warning',
    });
  });
});

describe('reading an upload', () => {
  it('reads RDF as text, an image as a data: URL, and nothing else', async () => {
    const files = await readUploadFiles([
      { path: 'a/onto.ttl', file: new Blob(['<x> <y> <z> .']) },
      { path: 'a/icon.svg', file: new Blob(['<svg/>']) },
      { path: 'a/notes.md', file: new Blob(['# no']) },
    ]);
    expect(files).toEqual([
      { path: 'a/onto.ttl', text: '<x> <y> <z> .' },
      { path: 'a/icon.svg', dataUrl: 'data:image/svg+xml;base64,PHN2Zy8+' },
      { path: 'a/notes.md' },
    ]);
  });

  it('walks a dropped folder, its subfolders read a part at a time, hidden ones left out', async () => {
    const file = (fullPath: string) => ({
      isFile: true,
      isDirectory: false,
      name: fullPath.slice(fullPath.lastIndexOf('/') + 1),
      fullPath,
      file: (resolve: (f: File) => void) => resolve(new File(['x'], 'x')),
    });
    const folder = (fullPath: string, parts: unknown[][]) => ({
      isFile: false,
      isDirectory: true,
      name: fullPath.slice(fullPath.lastIndexOf('/') + 1),
      fullPath,
      createReader: () => {
        const queue = [...parts, []];
        return { readEntries: (resolve: (e: unknown[]) => void) => resolve(queue.shift() ?? []) };
      },
    });
    const root = folder('/acme', [
      [file('/acme/metamodel.ttl'), folder('/acme/.git', [[file('/acme/.git/HEAD')]])],
      [folder('/acme/icons', [[file('/acme/icons/a.svg')]])],
    ]);

    const entries = await walkEntries([root as unknown as FileSystemEntry]);

    expect(entries.map((e) => e.path)).toEqual(['acme/metamodel.ttl', 'acme/icons/a.svg']);
  });
});
