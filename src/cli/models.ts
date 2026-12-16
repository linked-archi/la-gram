/**
 * A model file read as la-gram reads it, for la-gram-git: opened in an App of
 * its own — its declared metamodels loaded from the copies bundled with the
 * tool, or from the documents given with `--metamodels`, which are asked first
 * (Req 20.11; key design decision 108), retired vocabulary migrated, as File ›
 * Open does — so that what the tool says of a file is what the editor would. A
 * fresh App for each file: what one file loads cannot change what another is
 * checked against.
 *
 * "As la-gram writes it" is the file's triples written as Save writes them —
 * order, prefixes, layout of the text — and nothing more: what opening a file
 * adds (a default view, a layout for elements no view shows, retired
 * vocabulary migrated) is not a matter of how it is written, so `check` does
 * not ask for it and `fix` does not add it.
 */
import { basename } from 'node:path';
import { DataFactory } from 'n3';
import type { NamedNode } from '@rdfjs/types';
import { createApp, type App } from '../app.js';
import type { UploadFile } from '../upload/upload-files.js';
import { MemoryUploadStore, newStoredUpload, type UploadStore } from '../upload/upload-store.js';
import { IRI } from '@linked.archi/kernel/model-manager/vocabulary.js';
import type { ValidationResult } from '@linked.archi/kernel/rdf-engine/interfaces.js';
import { shapeIriOf } from '@linked.archi/kernel/rdf-engine/finding-shape.js';
import { NAMESPACES } from '@linked.archi/kernel/rdf-engine/namespaces.js';
import { MODEL_FORMATS, formatOfPath, parseModelText } from '@linked.archi/kernel/import-export/model-io.js';
import { detectFormat } from '@linked.archi/kernel/metamodel-manager/asset-sources.js';
import { hasLabel, labelOf, superClassesIn, typeClosure, type TypeClosure } from '@linked.archi/kernel/model-manager/model-queries.js';
import { conceptTypeAmong } from '@linked.archi/kernel/model-manager/vocabulary.js';
import { fieldName } from '@linked.archi/kernel/model-manager/field-names.js';
import type { DiffWords } from '@linked.archi/kernel/model-manager/model-diff-text.js';

/** A shapes file given with `--shapes`. */
export interface ShapesFile {
  name: string;
  text: string;
}

/**
 * The documents of metamodels the tool does not bundle — an organisation's own, a set a workspace published — given
 * with `--metamodels <folder>` (Req 20.11): read as la-gram's folder upload reads a folder, and indexed in each App
 * before anything loads, so that a model loads from them the metamodels it declares and no other, and a document the
 * bundle has too is taken from them.
 */
export interface MetamodelDocuments {
  /** The folder as it was given, for what is said. */
  folder: string;
  /** Its RDF documents, each by its path in the upload: the folder's name first, as a folder upload has it. */
  files: readonly UploadFile[];
}

/** What a model file is read with besides the bundled metamodels. */
export interface ReadOptions {
  /** Shapes added to the metamodels' (`--shapes`). */
  shapes?: readonly ShapesFile[];
  /** Documents asked before the bundled ones (`--metamodels`). */
  metamodels?: MetamodelDocuments;
}

/** A model file, opened. */
export interface OpenModel {
  app: App;
  modelIri: string;
  /** Declared metamodels the tool does not have: validated without them. */
  missingMetamodels: string[];
  /** Declared metamodels read, whole or in part, from the `--metamodels` documents. */
  fromFolder: string[];
}

/** A model file as la-gram writes it. */
export interface Written {
  text: string;
  /** Declared metamodels the tool does not have: names in their namespaces are written in full, their prefixes unknown. */
  missingMetamodels: string[];
}

/** The extensions la-gram saves models with. */
export const MODEL_EXTENSIONS: readonly string[] = MODEL_FORMATS.map((f) => `.${f.extension}`);

/** Whether a path has a model file's extension. */
export function hasModelExtension(path: string): boolean {
  return formatOfPath(path) !== undefined;
}

/** Whether the text is a la-gram model: RDF with an `arch:Model` in it. Throws when it does not parse. */
export function isModel(text: string, path: string): boolean {
  const model = NAMESPACES.arch + 'Model';
  return parseModelText(text, detectFormat(null, path)).some(
    (q) => q.predicate.value === NAMESPACES.rdf + 'type' && q.object.value === model,
  );
}

/**
 * An App to read a file in: offline — no network, so that a file is checked the same in CI and on a laptop — and
 * validated on this thread, never on its own. The `--metamodels` documents are the uploads it keeps, which `createApp`
 * indexes before it loads the core or any metamodel (Req 1.18), and which the offline source asks before the bundle
 * (`createAssetSource('offline', uploaded)`). Without them, no upload: the tool keeps none between runs.
 */
async function appFor(metamodels?: MetamodelDocuments): Promise<App> {
  const uploadStore: UploadStore = new MemoryUploadStore();
  if (metamodels && metamodels.files.length > 0) await uploadStore.put(newStoredUpload([...metamodels.files]));
  return createApp({ assetMode: 'offline', validationDelayMs: 1e9, validation: 'inline', uploadStore });
}

/** The metamodels a model declares, in the order of their IRIs. */
function declaredMetamodels(app: App, modelIri: string): string[] {
  const store = app.components.store;
  return store
    .getQuads(DataFactory.namedNode(modelIri) as never, DataFactory.namedNode(IRI.modelConformsToMetamodel) as never, null, DataFactory.defaultGraph() as never)
    .map((q) => q.object.value)
    .sort();
}

/** The declared metamodels some document of which came from the uploads — the `--metamodels` folder. */
function readFromFolder(app: App, modelIri: string): string[] {
  return declaredMetamodels(app, modelIri).filter((iri) =>
    app
      .loadedMetamodels()
      .some((m) => (m.metamodelIri === iri || m.manifestGraphIri === iri) && m.assets.some((a) => a.outcome === 'loaded' && a.origin === 'uploaded')),
  );
}

/** Open a model file as la-gram does, with any extra shapes, and the metamodel documents given. */
export async function openModel(text: string, path: string, options: ReadOptions = {}): Promise<OpenModel> {
  const app = await appFor(options.metamodels);
  const opened = await app.openModel(text, basename(path));
  for (const file of options.shapes ?? []) {
    try {
      await app.loadAssetFile(file.text, file.name);
    } catch (err: unknown) {
      throw new Error(`--shapes ${file.name}: ${err instanceof Error ? err.message : String(err)}`);
    }
  }
  const modelIri = app.session.modelIri;
  if (!modelIri) throw new Error('No model in it.');
  return {
    app,
    modelIri,
    missingMetamodels: opened.missingMetamodels,
    fromFolder: options.metamodels ? readFromFolder(app, modelIri) : [],
  };
}

/** The model validated now, as the Validation tab has it. */
export function findingsOf(app: App): ValidationResult[] {
  let results: ValidationResult[] = [];
  const take = (e: { detail?: unknown }) => {
    results = (e.detail as { results: ValidationResult[] }).results;
  };
  app.components.eventBus.on('validation-updated', take);
  try {
    app.runValidation();
  } finally {
    app.components.eventBus.off('validation-updated', take);
  }
  return results;
}

/**
 * A model file's triples as la-gram writes them to `path` (its extension
 * decides the format) — read from `text` as a file named `readAs` is (`path`
 * when absent): the triples only, with the prefixes of the metamodels it
 * declares, from the bundle or the `--metamodels` documents. A declared
 * metamodel neither has is written without: its names in full.
 */
export async function asLaGramWrites(
  text: string,
  path: string,
  options: { readAs?: string; metamodels?: MetamodelDocuments } = {},
): Promise<Written> {
  const format = formatOfPath(path);
  if (!format) throw new Error(`${path} is not a model file la-gram writes.`);
  const app = await appFor(options.metamodels);
  app.modelIO.load(text, basename(options.readAs ?? path));
  const quads = app.components.store.getQuads(null, null, null, DataFactory.defaultGraph() as never);
  const model = quads.find((q) => q.predicate.value === NAMESPACES.rdf + 'type' && q.object.value === NAMESPACES.arch + 'Model');
  if (!model) throw new Error('No model in it.');
  const declared = quads
    .filter((q) => q.subject.equals(model.subject) && q.predicate.value === IRI.modelConformsToMetamodel)
    .map((q) => q.object.value);
  const missingMetamodels: string[] = [];
  for (const iri of declared) {
    if (app.loadedMetamodels().some((m) => m.metamodelIri === iri)) continue;
    try {
      await app.loadMetamodel(iri);
    } catch {
      missingMetamodels.push(iri);
    }
  }
  return { text: app.modelIO.serialize(model.subject.value, { format }), missingMetamodels };
}

/**
 * Types and properties named as the editor names them, with the classes above a type as the file's metamodels and
 * the model itself say: a change names a concept by its type, never by a class it is typed with beside it (Req
 * 2.28; the kernel's KReq 4.20). The classes are read once, when first asked for.
 */
export function wordsOf(app: App): DiffWords {
  const store = app.components.store;
  let closure: TypeClosure | undefined;
  return {
    typeName: (iri) => labelOf(store, iri),
    propertyName: (iri) => fieldName(iri, undefined, (p) => (hasLabel(store, p) ? labelOf(store, p) : undefined)),
    classesAbove: (iri) => (closure ??= typeClosure(store))(iri),
  };
}

/** A concept in words, by the type the editor lists it with (Req 2.28): `Billing (Application Component)`. */
export function describe(app: App, iri: string): string {
  const store = app.components.store;
  const types = store
    .getQuads({ termType: 'NamedNode', value: iri } as NamedNode, { termType: 'NamedNode', value: NAMESPACES.rdf + 'type' } as NamedNode, null)
    .map((q) => q.object.value);
  const type = conceptTypeAmong(types, (t) => superClassesIn(store, t));
  const name = hasLabel(store, iri) ? labelOf(store, iri) : iri;
  return type ? `${name} (${labelOf(store, type)})` : name;
}

/** Whether a finding comes from a shape's SPARQL-based constraint (advisory in CI, for now). */
export function byRules(result: ValidationResult): boolean {
  return result.sourceConstraintComponent?.value === NAMESPACES.sh + 'SPARQLConstraintComponent';
}

/** Whether a finding is a reference to what the model does not have. */
export function isMissingReference(result: ValidationResult): boolean {
  return result.sourceShape.value === '';
}

/**
 * A key for a finding, the same in two versions of a file: its node, path,
 * constraint and message — and its shape by IRI: a shape written inline is a
 * blank node, whose label is new each time the shapes are read, so it is told
 * by the named shape it is written in.
 */
export function findingKey(result: ValidationResult): string {
  const shape = shapeIriOf(result) ?? '';
  return [result.focusNode.value, result.resultPath.value, shape, result.sourceConstraintComponent?.value ?? '', result.message].join('\u0000');
}
