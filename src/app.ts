/**
 * Application entry point — wires all architectural layers together.
 *
 * Platform Abstraction → RDF Engine → Metamodel Manager → Model Manager → UI Layer
 *
 * The EventBus is the central communication mechanism: model mutations
 * emit events that UI panels subscribe to for reactive updates.
 *
 * ## What the App owns beyond the wiring
 *
 * - **The loaded metamodels.** Any number, from the bundle, the network or an
 *   upload; the palette, the relationship rules and validation use their union.
 * - **The model** — through {@link ModelSession} (which model, which view is
 *   open) and {@link ModelIO} (files in and out).
 * - **Validation.** Debounced, against the real shapes graphs of the loaded
 *   metamodels plus the core shapes, over the model data and the class
 *   hierarchy the shapes' targets need.
 */

import type { NamedNode, Quad } from '@rdfjs/types';
import { DataFactory } from 'n3';

// RDF Engine
import type { RdfStore, ShaclValidator, TtlParser, TtlSerializer, ValidationReport } from '@linked.archi/kernel/rdf-engine/interfaces.js';
import { OxigraphRdfStore } from '@linked.archi/kernel/rdf-engine/rdf-store.js';
import { ObservableRdfStore } from '@linked.archi/kernel/rdf-engine/observable-store.js';
import { EditProvenance, LA_GRAM_HOME, modellerIri, type Editor, type GitAccount } from '@linked.archi/kernel/model-manager/provenance.js';
import { ASSETS_VERSION } from './bundled-assets.js';
import { N3TtlParser } from '@linked.archi/kernel/rdf-engine/ttl-parser.js';
import { N3TtlSerializer } from '@linked.archi/kernel/rdf-engine/ttl-serializer.js';
import { RdfShaclValidator } from '@linked.archi/kernel/rdf-engine/shacl-validator.js';
import { NAMESPACES } from '@linked.archi/kernel/rdf-engine/namespaces.js';
import { SingleValued } from '@linked.archi/kernel/rdf-engine/single-valued.js';
import { switchableShapes, switchShapesOff, type SwitchableShape } from '@linked.archi/kernel/rdf-engine/shape-switches.js';

// Metamodel Manager
import type {
  LoadedMetamodel,
  MetamodelLoader,
  PaletteGenerator,
  ViewpointManager,
} from '@linked.archi/kernel/metamodel-manager/interfaces.js';
import { N3MetamodelLoader } from '@linked.archi/kernel/metamodel-manager/metamodel-loader.js';
import { SparqlPaletteGenerator } from '@linked.archi/kernel/metamodel-manager/palette-generator.js';
import { SparqlViewpointManager } from '@linked.archi/kernel/metamodel-manager/viewpoint-manager.js';
import { DEFAULT_METAMODEL, type BundledAssetRole } from '@linked.archi/kernel/metamodel-manager/bundled-assets.js';
import {
  BundledAssetSource,
  ChainedAssetSource,
  RemoteAssetSource,
  UploadedAssetSource,
  createAssetSource,
  detectFormat,
  parseRdf,
  type AssetMode,
  type AssetSource,
} from '@linked.archi/kernel/metamodel-manager/asset-sources.js';
import { loadCatalogue, type CatalogueEntry } from '@linked.archi/kernel/metamodel-manager/catalogue.js';
import type { UploadReport } from '@linked.archi/kernel/metamodel-manager/asset-sources.js';
import { Uploads } from './upload/uploads.js';
import type { UploadFile } from './upload/upload-files.js';
import { createUploadStore, MemoryUploadStore, type UploadStore } from './upload/upload-store.js';
import { scopedName } from './storage-scope.js';

// Model Manager
import type { ElementManager, RelationshipManager, ViewManager } from '@linked.archi/kernel/model-manager/interfaces.js';
import { OxigraphElementManager } from '@linked.archi/kernel/model-manager/element-manager.js';
import { OxigraphRelationshipManager } from '@linked.archi/kernel/model-manager/relationship-manager.js';
import { OxigraphViewManager } from '@linked.archi/kernel/model-manager/view-manager.js';
import { ModelOperations } from '@linked.archi/kernel/model-manager/model-operations.js';
import { ModelSession, type AdoptResult } from '@linked.archi/kernel/model-manager/model-session.js';
import { findModelIri, labelOf, modelQuads, typeClosure, type TypeClosure } from '@linked.archi/kernel/model-manager/model-queries.js';
import { readPermittedPermissions, type TablePermissions } from '@linked.archi/kernel/model-manager/direct-permissions.js';
import { splitTableShapes, type TableShapes } from '@linked.archi/kernel/model-manager/relationship-validity.js';
import { createValidationService, type ValidationService } from '@linked.archi/kernel/rdf-engine/validation-service.js';
import type { EngineSetup, PlainReport } from '@linked.archi/kernel/rdf-engine/validation-engine.js';
import { encodeQuads } from '@linked.archi/kernel/rdf-engine/term-codec.js';
import { predicatesNamedBy, sparqlConstraintsOf } from '@linked.archi/kernel/rdf-engine/sparql-constraints.js';
import { isValidPrefix } from '@linked.archi/kernel/model-manager/model-namespace.js';
import { IRI, T, nn, triple } from '@linked.archi/kernel/model-manager/vocabulary.js';
import { DEFAULT_MODEL_BASE, ensureNamespace, mintModelNamespace, namespaceProblem, notationSlug } from '@linked.archi/kernel/rdf-engine/iri.js';

// Platform
import type { PlatformService } from './platform/interfaces.js';
import { createPlatformService } from './platform/platform-factory.js';

// Import/Export
import { TtlFileIO } from './import-export/ttl-file-io.js';
import { ModelIO, formatInfo, type ModelFormat, type SerializationProfile } from '@linked.archi/kernel/import-export/model-io.js';
import { applyExchangeModel, parseArchiMateExchange, type ImportReport } from './import-export/archimate-importer.js';
import { exportArchiMateExchange, type ExportReport } from './import-export/archimate-exporter.js';
import {
  ARCHIMATE3_EXCHANGE,
  ARCHIMATE4_EXCHANGE,
  exchangeVersionOfMetamodels,
  type ExchangeVersion,
} from './import-export/exchange-versions.js';

// UI
import { EventBus } from './ui/event-bus.js';

const { namedNode } = DataFactory;

/** Legacy shapes graph that `MetamodelLoader.loadShapes` writes to. */
const LEGACY_SHAPES_GRAPH = 'urn:la-gram:shapes';

/** The predicates by which a model can declare a metamodel. la-gram writes the first one, and reads both. */
const DECLARES_METAMODEL: readonly string[] = [IRI.modelConformsToMetamodel, IRI.legacyConformsToMetamodel];

/** Returns whether a quad says which metamodel a model uses. */
export function declaresMetamodel(quad: Quad): boolean {
  return DECLARES_METAMODEL.includes(quad.predicate.value);
}

/** Returns the one of `loaded` that `iri` names, by the metamodel's own IRI or by its manifest's. */
function metamodelNamed(loaded: readonly LoadedMetamodel[], iri: string): LoadedMetamodel | undefined {
  return loaded.find((m) => m.metamodelIri === iri || m.manifestGraphIri === iri);
}

/** Predicates whose values are human text and so get a language tag. */
const TEXT_PREDICATES = new Set([
  NAMESPACES.skos + 'prefLabel',
  NAMESPACES.skos + 'altLabel',
  NAMESPACES.skos + 'definition',
  NAMESPACES.skos + 'note',
  NAMESPACES.skos + 'scopeNote',
  NAMESPACES.rdfs + 'label',
  NAMESPACES.rdfs + 'comment',
  NAMESPACES.dcterms + 'title',
  NAMESPACES.dcterms + 'description',
]);

/** All component instances managed by the App. */
export interface AppComponents {
  platform: PlatformService;
  parser: TtlParser;
  serializer: TtlSerializer;
  store: RdfStore;
  validator: ShaclValidator;
  metamodelLoader: MetamodelLoader;
  paletteGenerator: PaletteGenerator;
  viewpointManager: ViewpointManager;
  elementManager: ElementManager;
  relationshipManager: RelationshipManager;
  viewManager: ViewManager;
  modelOperations: ModelOperations;
  ttlFileIO: TtlFileIO;
  eventBus: EventBus;
}

/** Extra state {@link createApp} hands the App. */
export interface AppExtras {
  /** Graphs loaded by `loadCoreAssets` (core ontologies, core shapes). */
  coreGraphs?: Partial<Record<BundledAssetRole, string[]>>;
  /** User-supplied metamodel documents, consulted before any other source. */
  uploaded?: UploadedAssetSource;
  /** The uploads of this session and those kept from earlier ones, over {@link uploaded} (Req 1.15–1.18). */
  uploads?: Uploads;
  /** Validation debounce; 0 runs synchronously (tests). */
  validationDelayMs?: number;
  /**
   * Makes the service the model is validated by: a worker in the browser, this thread elsewhere
   * (`createValidationService`) — again each time validation is switched on.
   */
  createValidation?: () => ValidationService;
  /** Whether the model is validated from the start (default true); `setValidationOn` switches it (Req 6.16). */
  validate?: boolean;
  /** Metamodels loaded at startup after the primary one. */
  additionalMetamodels?: LoadedMetamodel[];
  /** Base new models' namespaces are minted under; `https://example.org/` by default. */
  base?: string;
  /** Record the provenance of edits as they are made (`model-manager/provenance.ts`); the app does, tools and tests ask. */
  recordEdits?: boolean;
  /**
   * Where the published catalogue of metamodels is read from, after the bundled
   * copy (`loadCatalogue`); none offline.
   */
  catalogueSource?: AssetSource;
}

/** What an upload of several files or a folder did (Req 1.16–1.17). */
export interface UploadOutcome {
  /** The kernel's report of the files: read, kept, left out, unreadable, models, conflicts. */
  report: UploadReport;
  /** The metamodels it declared, loaded. */
  loaded: LoadedMetamodel[];
  /** With no manifest, the documents added to the first loaded metamodel. */
  added: string[];
  /** What could not be loaded: a metamodel, or a document added alone. */
  failed: Array<{ path: string; message: string }>;
  /** Its documents no manifest reached, by path. */
  unused: string[];
}

/** A model file ready to hand to the platform's save dialog. */
export interface SavedModel {
  text: string;
  fileName: string;
  mediaType: string;
}

/** Why *File › Export ArchiMate exchange…* is greyed out for a model of another metamodel (AX-12). */
export const ARCHIMATE_EXPORT_ONLY =
  'Only a model of ArchiMate 3.2, or of a metamodel built on it, can be exported in the exchange format.';
/** Why it is greyed out with the ArchiMate 4 exchange (draft) module on (AX4-2). */
export const ARCHIMATE_EXPORT_ONLY_3_OR_4 =
  'Only a model of ArchiMate 3.2 or ArchiMate 4, or of a metamodel built on one, can be exported in the exchange format.';
/** Why an ArchiMate 4 model is not exported, or an ArchiMate 4 file not imported, with the module off (AX4-2). */
export const ARCHIMATE4_EXCHANGE_OFF =
  'The ArchiMate 4 exchange format is a draft, read and written as a test feature: switch on “ArchiMate 4 exchange (draft)” in File › Settings… › Modules.';
/** Why a file in the ArchiMate 4 draft's namespace is not imported where the deployment makes its module unavailable (AX4-2). */
export const EXCHANGE_VERSION_NOT_READ = 'This version of the ArchiMate exchange format cannot be imported.';

/** What opening a model did. */
export interface OpenedModel extends AdoptResult {
  quadCount: number;
  /** Metamodels the model declared that could not be loaded. */
  missingMetamodels: string[];
}

/** What following the metamodels of a room's model did ({@link App.followMetamodels}). */
export interface FollowedMetamodels {
  /** Whether a metamodel was loaded or unloaded. */
  changed: boolean;
  /** IRIs of the metamodels that the model declares and that could not be loaded. */
  missing: string[];
}

/**
 * Central application class that instantiates and wires all layers.
 */
export class App {
  readonly components: AppComponents;
  /** The model being edited and its open view. */
  readonly session: ModelSession;
  /** Model files in and out. */
  readonly modelIO: ModelIO;
  /** User-uploaded metamodel documents. */
  readonly uploaded: UploadedAssetSource;
  /** Uploads of several files or a folder: their index, icons and the browser's copy (Req 1.15–1.18). */
  readonly uploads: Uploads;
  /**
   * The id of the collaboration room the model is shared in, if any. Replacing the model
   * (New, Open, Import) then replaces it for everyone, so the UI asks first.
   */
  collaborationRoom: string | undefined;
  /** The name of that room, which messages show. It is the room's id until the server has given the name. */
  collaborationRoomName: string | undefined;
  /** The name this user goes by in the room — the author of the commits they make. */
  collaborationUser: string | undefined;
  /** Who is editing, as File › Settings… › You says ({@link currentEditor} is who is recorded). */
  get editor(): Editor | undefined {
    return this.you;
  }
  set editor(editor: Editor | undefined) {
    this.you = editor;
    // In a room, the others see the person's name, so the room has to learn of a new one (key design decision 155).
    this.components.eventBus.emit('editor-changed');
  }
  /** The user's account on the Git host the open model is kept on, as the host reports it (`git/git-accounts.ts`). */
  get gitAccount(): GitAccount | undefined {
    return this.account;
  }
  set gitAccount(account: GitAccount | undefined) {
    if (account === this.account) return;
    this.account = account;
    // The account's name stands in for a missing name in *Settings › You*, in a room too.
    this.components.eventBus.emit('editor-changed');
  }
  /** Whether {@link gitAccount} is recorded with the edits (*Settings › You*); its name stands in for a missing one either way. */
  recordGitAccount = true;
  /** The provenance of edits, when the app records it (`recordEdits`). */
  provenance: EditProvenance | undefined;

  private metamodels: LoadedMetamodel[] = [];
  private coreGraphs: Partial<Record<BundledAssetRole, string[]>>;
  private readonly catalogueSource: AssetSource | undefined;
  private shapesCache: Quad[] | null = null;
  /** The loaded documents of advice, read again when the metamodels change. */
  private shapeDocumentsCache: Array<{ iri: string; title: string; shapes: SwitchableShape[] }> | null = null;
  /** The advice switched off (Req 6.13): documents whole, and single shapes. */
  private shapesOff: { documents: ReadonlySet<string>; shapes: ReadonlySet<string> } = { documents: new Set(), shapes: new Set() };
  /** How many shapes the last {@link shapesGraph} switched off. */
  private switchedOff = 0;
  private singleValuedCache: SingleValued | null = null;
  /** The shapes split for validation: what SHACL checks, what the relationship tables check. */
  private relationshipCheckCache: { shapes: Quad[]; split: TableShapes; tables: TablePermissions; closure: TypeClosure } | null = null;
  private validationTimer: ReturnType<typeof setTimeout> | null = null;
  /** Whether a validation of the changes made in this turn is queued (validating at once). */
  private validationQueued = false;
  private readonly validationDelayMs: number;
  private presentationContext: string | undefined;
  /** Whether the model changed since it was last opened or saved. */
  private dirty = false;
  /** The value of {@link editor}. */
  private you: Editor | undefined;
  /** The value of {@link gitAccount}. */
  private account: GitAccount | undefined;
  /** Whether the session's events are held back, because {@link openRoomModel} announces the model itself. */
  private takingRoomModel = false;
  /** The last work on the metamodels of a room's model. The next one starts when it has ended. */
  private roomMetamodels: Promise<unknown> = Promise.resolve();

  /**
   * @param loadedMetamodel The metamodel loaded at startup, or `null` when asset
   *   loading failed — a supported state: the app runs with an empty palette
   *   rather than refusing to start.
   */
  constructor(components: AppComponents, loadedMetamodel: LoadedMetamodel | null = null, extras: AppExtras = {}) {
    this.components = components;
    if (loadedMetamodel) this.metamodels.push(loadedMetamodel);
    this.metamodels.push(...(extras.additionalMetamodels ?? []));
    this.coreGraphs = extras.coreGraphs ?? {};
    this.uploaded = extras.uploaded ?? new UploadedAssetSource();
    this.uploads = extras.uploads ?? new Uploads(this.uploaded);
    this.catalogueSource = extras.catalogueSource;
    this.validationDelayMs = extras.validationDelayMs ?? 0;
    this.session = new ModelSession(
      components.store,
      components.elementManager,
      components.viewManager,
      {
        emit: (type, detail) => {
          if (!this.takingRoomModel) components.eventBus.emit(type as Parameters<EventBus['emit']>[0], detail);
        },
      },
      { relationships: components.relationshipManager, base: extras.base ?? DEFAULT_MODEL_BASE },
    );
    this.modelIO = new ModelIO(components.store);
    const stamping = components.store as Partial<ObservableRdfStore>;
    if (extras.recordEdits && typeof stamping.setStamper === 'function') {
      const version = typeof __LA_GRAM_BUILD__ === 'object' && __LA_GRAM_BUILD__ ? __LA_GRAM_BUILD__.version : '';
      const provenance = new EditProvenance(components.store, {
        software: { iri: modellerIri(version), name: 'la-gram', version },
        softwareIriPrefix: LA_GRAM_HOME,
        modelIri: () => this.session.modelIri,
        namespace: () => this.session.namespace()?.namespace,
        editor: () => this.currentEditor(),
      });
      stamping.setStamper((diff) => provenance.stamp(diff));
      this.provenance = provenance;
    }
    this.createValidation = extras.createValidation ?? (() => createValidationService({ inline: true }));
    this.switchedOn = extras.validate !== false;
    this.service = this.switchedOn ? this.createValidation() : null;
    this.validationSaid = JSON.stringify(this.validationHeld);
    this.followModelForValidation();
    this.wireEvents();
  }

  /** Makes the validation service, each time validation is switched on. */
  private readonly createValidation: () => ValidationService;
  /** The validation service; none while validation is off (Req 6.16). */
  private service: ValidationService | null;
  /** Where the model is validated (Task 22); `null` while validation is off (Req 6.16). */
  get validation(): ValidationService | null {
    return this.service;
  }
  /** The metamodels changed since the validation service was last set up. */
  private validationSetupDirty = true;
  /** Whether the service follows the store's changes (else it is given the model at each validation). */
  private validationFollowsStore = false;

  /** Whether the model is validated: off, or held for its size, nothing of it is copied, kept or checked. */
  get validationOn(): boolean {
    return this.service !== null;
  }

  /** Whether the *Validation* module has validation on (Req 6.16). */
  private switchedOn: boolean;
  /** The largest model validated by itself, in triples; none: any size (Req 6.17). */
  private validationLimit: number | undefined;
  /** The model the user had validated anyway, past the limit, until another opens (Req 6.17). */
  private validatedAnyway: string | null = null;
  /** Model files being opened: read and their metamodels loaded, not yet adopted (`openingModel`). */
  private openingModels = 0;
  /** The ArchiMate 4 draft's exchange format, a test feature (AX4-2): off until its module starts. */
  private archimate4Exchange = false;
  /** Whether its module is offered here (AX4-2): listed in File › Settings…, unless the deployment makes it unavailable. */
  private archimate4ExchangeOffered = true;
  /** The open model's size and the limit it is past, while validation is held for it (Req 6.17). */
  private heldForSize: { triples: number; limit: number } | null = null;
  /** What `validation-switched` last said, so that it says a change once. */
  private validationSaid = '';

  /**
   * Why the model is not validated: switched off (Req 6.16), or held for its size (Req 6.17) — or `null`, while it
   * is.
   */
  get validationHeld(): { why: 'off' } | { why: 'size'; triples: number; limit: number } | null {
    if (!this.switchedOn) return { why: 'off' };
    return this.heldForSize ? { why: 'size', ...this.heldForSize } : null;
  }

  /**
   * Switch the ArchiMate 4 draft's exchange format on or off (AX4-2): a test feature, its module off unless switched on.
   * Off, an ArchiMate 4 model is not exported, and a file in the draft's namespace not imported.
   */
  setArchimate4Exchange(on: boolean): void {
    this.archimate4Exchange = on;
  }

  /**
   * Whether the ArchiMate 4 draft's module is offered — in *File › Settings… › Modules* — here (AX4-2): it is, unless the
   * deployment makes it unavailable; only then do the messages name it.
   */
  setArchimate4ExchangeOffered(offered: boolean): void {
    this.archimate4ExchangeOffered = offered;
  }

  /** Whether the ArchiMate 4 draft's exchange format is on (AX4-2). */
  archimate4ExchangeOn(): boolean {
    return this.archimate4Exchange;
  }

  /**
   * Switch validation on or off (Req 6.16; the *Validation* module, `index.ts`). Off: what is due is dropped, the
   * service — the worker, with its copies of the model — is disposed of, and the findings go (`validation-switched`,
   * then an empty `validation-updated`). On: a new service is given the model as it is, and validates it — unless the
   * model is past the limit (Req 6.17).
   */
  setValidationOn(on: boolean): void {
    this.switchedOn = on;
    if (on) this.heldForSize = this.pastLimit();
    this.settleValidation();
  }

  /**
   * The largest model validated by itself, in triples, or none (Req 6.17): a larger one, when it opens or grows past
   * it, is not validated until the user asks ({@link validateAnyway}). Applies to the open model at once.
   */
  setValidationLimit(limit: number | undefined): void {
    this.validationLimit = limit !== undefined && limit > 0 ? limit : undefined;
    this.heldForSize = this.pastLimit();
    this.settleValidation();
  }

  /** The limit as set: none, any size (Req 6.17). */
  get validationLimitSet(): number | undefined {
    return this.validationLimit;
  }

  /** Validate the open model, past the limit as it is, until another model opens (Req 6.17). */
  validateAnyway(): void {
    this.validatedAnyway = this.session.modelIri ?? null;
    this.heldForSize = null;
    this.settleValidation();
  }

  /** The model's size and the limit, when it is past the limit and not validated anyway (Req 6.17). */
  private pastLimit(): { triples: number; limit: number } | null {
    const limit = this.validationLimit;
    if (limit === undefined) return null;
    const triples = (this.components.store as Partial<ObservableRdfStore>).modelSize?.();
    if (triples === undefined || triples <= limit) return null;
    if (this.validatedAnyway !== null && this.validatedAnyway === this.session.modelIri) return null;
    return { triples, limit };
  }

  /**
   * Validate or not, as the switch and the model's size say: start a service and give it the model, or dispose of
   * it and say why (`validation-switched` with `{ on, why, triples, limit }`, then an empty `validation-updated`).
   */
  private settleValidation(): void {
    const { eventBus } = this.components;
    const held = this.validationHeld;
    const said = JSON.stringify(held);
    if (!held) {
      if (this.service) return;
      this.service = this.createValidation();
      this.validationSetupDirty = true;
      if (this.validationFollowsStore) this.service.load(encodeQuads(modelQuads(this.components.store)));
      this.validationSaid = said;
      eventBus.emit('validation-switched', { on: true });
      this.scheduleValidation();
      return;
    }
    const service = this.service;
    if (!service && said === this.validationSaid) return;
    this.validationSaid = said;
    if (this.validationTimer) clearTimeout(this.validationTimer);
    this.validationTimer = null;
    this.service = null;
    // A validation running in the worker ends here, its callers answered with nothing: nothing is published.
    service?.dispose();
    eventBus.emit('validation-switched', { on: false, ...held });
    if (service) eventBus.emit('validation-updated', { conforms: true, resultCount: 0, results: [] });
  }

  /**
   * Give the validation service the model, then every change to it as it
   * happens — so a validation copies nothing out of the store. While
   * validation is off, the changes are passed over: nothing is encoded.
   */
  private followModelForValidation(): void {
    const store = this.components.store as Partial<ObservableRdfStore>;
    if (typeof store.subscribe !== 'function') return;
    this.service?.load(encodeQuads(modelQuads(this.components.store)));
    store.subscribe((change) => {
      if (this.service && this.validationLimit !== undefined && change.added.length > 0) {
        // A model past the limit, opened or grown past it, is held before any of it is encoded (Req 6.17).
        const past = this.pastLimit();
        if (past) {
          this.heldForSize = past;
          this.settleValidation();
        }
      }
      const service = this.service;
      if (service && change.added.length + change.removed.length > 0) {
        service.apply(encodeQuads(change.added), encodeQuads(change.removed));
        // Whatever changed the model is validated (Req 6.3) — a viewpoint chosen, a view renamed — not only what an
        // event announces: a viewpoint chosen once left its view's warning until the next element edit. Outside the
        // store's telling of the change, even when validating at once — and then once for the changes made together:
        // making 500 elements in one go asked for a thousand validations.
        if (this.validationDelayMs > 0) this.scheduleValidation();
        else if (!this.validationQueued) {
          this.validationQueued = true;
          queueMicrotask(() => {
            this.validationQueued = false;
            this.scheduleValidation();
          });
        }
      }
    });
    this.validationFollowsStore = true;
  }

  /** What validation needs of the loaded metamodels, for the service. */
  private validationSetup(shapes: Quad[]): EngineSetup {
    const store = this.components.store;
    const rdfType = namedNode(NAMESPACES.rdf + 'type') as unknown as NamedNode;
    const unqualifiedForms: Array<[string, string]> = [];
    for (const q of store.getQuads(null, namedNode(NAMESPACES.arch + 'unqualifiedForm') as unknown as NamedNode, null)) {
      if (q.subject.termType === 'NamedNode' && q.object.termType === 'NamedNode') unqualifiedForms.push([q.subject.value, q.object.value]);
    }
    const tables = readPermittedPermissions(store);
    // What the SPARQL-based constraints read of the metamodels, besides types and the hierarchy.
    const read = new Set(sparqlConstraintsOf(shapes).constraints.flatMap(predicatesNamedBy));
    read.delete(NAMESPACES.rdf + 'type');
    read.delete(NAMESPACES.rdfs + 'subClassOf');
    const sparqlContext = [...read].flatMap((p) =>
      store.getQuads(null, namedNode(p) as unknown as NamedNode, null).filter((q) => q.graph.termType !== 'DefaultGraph'),
    );
    return {
      shapes: encodeQuads(shapes),
      hierarchy: encodeQuads(store.getQuads(null, namedNode(NAMESPACES.rdfs + 'subClassOf') as unknown as NamedNode, null)),
      outsideTypes: encodeQuads(store.getQuads(null, rdfType, null).filter((q) => q.graph.termType !== 'DefaultGraph')),
      unqualifiedForms,
      tables: tables.size > 0 ? tables.toPlain() : null,
      sparqlContext: encodeQuads(sparqlContext),
    };
  }

  /** The first loaded metamodel (the "primary" language), or `null`. */
  get loadedMetamodel(): LoadedMetamodel | null {
    return this.metamodels[0] ?? null;
  }

  /**
   * The metamodels to offer (`metamodel-manager/catalogue.ts`), handed to
   * `onEntries` as they arrive: the bundled catalogue first, then the published
   * one — unless offline. A published catalogue that cannot be read leaves the
   * bundled list; one that has no metamodels is not taken.
   */
  async loadCatalogue(onEntries: (entries: CatalogueEntry[]) => void): Promise<void> {
    try {
      onEntries((await loadCatalogue(new BundledAssetSource())) ?? []);
    } catch (err: unknown) {
      console.warn('[app] The bundled catalogue could not be read', err);
      onEntries([]);
    }
    if (!this.catalogueSource) return;
    try {
      const published = await loadCatalogue(this.catalogueSource);
      if (published && published.length > 0) onEntries(published);
    } catch (err: unknown) {
      console.warn('[app] The published catalogue could not be read; the bundled one stays', err);
    }
  }

  /** Every loaded metamodel, primary first. */
  loadedMetamodels(): LoadedMetamodel[] {
    return [...this.metamodels];
  }

  /** Whether the model has unsaved changes. */
  isDirty(): boolean {
    return this.dirty;
  }

  /** The presentation context whose notation set the palette uses. */
  activePresentationContext(): string | undefined {
    return this.presentationContext;
  }

  /**
   * Emit `metamodel-loaded` for each metamodel loaded at startup.
   *
   * Deliberately not done in {@link createApp}: the UI subscribes during
   * `mountUi`, which runs after the app is built, and the EventBus does not
   * replay. The entry point calls this once the UI is mounted.
   *
   * @returns Whether an event was emitted (false when nothing loaded).
   */
  announceLoadedMetamodel(): boolean {
    if (this.metamodels.length === 0) return false;
    for (const loaded of this.metamodels) this.emitMetamodelLoaded(loaded);
    return true;
  }

  // ── Metamodels ─────────────────────────────────────────────────────────

  /**
   * Load a metamodel by IRI — its `arch:Metamodel` subject or manifest — from
   * whichever source can provide it (upload, bundle, network).
   *
   * The open model declares it from then on.
   *
   * @param options.replace Unload every other metamodel first (a language
   *   switch); otherwise the new one is added alongside (an extension).
   */
  async loadMetamodel(iri: string, options: { replace?: boolean } = {}): Promise<LoadedMetamodel> {
    return this.addMetamodel(iri, { ...options, declare: true });
  }

  /** Loads a metamodel as {@link loadMetamodel} does. Only with `declare` does the open model declare it from then on. */
  private async addMetamodel(iri: string, options: { replace?: boolean; declare: boolean }): Promise<LoadedMetamodel> {
    const loader = this.components.metamodelLoader;
    const existing = metamodelNamed(this.metamodels, iri);
    if (existing && !options.replace) return existing;

    const loaded = await loader.loadMetamodelByIri(iri);
    const before = this.metamodels;
    if (options.replace) {
      for (const other of this.metamodels) {
        if (other.metamodelIri !== loaded.metamodelIri) loader.unloadMetamodel(other, [loaded]);
      }
      this.metamodels = [];
    }
    this.metamodels = [...this.metamodels.filter((m) => m.metamodelIri !== loaded.metamodelIri), loaded];
    if (options.declare) this.declareMetamodels(before, options.replace);
    this.afterMetamodelsChanged();
    this.emitMetamodelLoaded(loaded);
    return loaded;
  }

  /**
   * The metamodels a model declares, and no other (Req 9.17): the others unloaded, those not loaded yet loaded — a model
   * of ArchiMate 3.2 opened after one of 4.0 is not shown with 4.0's palette, shapes and rules too. Announced once:
   * by what is loaded, or, nothing being loaded, as {@link unloadMetamodel} announces what remains. The declared ones
   * that could not be loaded.
   *
   * The model is not written. It goes on declaring what it declares, including a metamodel that could not be loaded.
   */
  private async useMetamodels(declared: ReadonlySet<string>): Promise<string[]> {
    const isDeclared = (m: LoadedMetamodel) => declared.has(m.metamodelIri) || declared.has(m.manifestGraphIri);
    const unneeded = this.metamodels.filter((m) => !isDeclared(m));
    if (unneeded.length > 0) {
      const keep = this.metamodels.filter(isDeclared);
      for (const m of unneeded) this.components.metamodelLoader.unloadMetamodel(m, keep);
      this.metamodels = keep;
      this.afterMetamodelsChanged();
    }
    const missing: string[] = [];
    let loadedAny = false;
    for (const iri of declared) {
      if (metamodelNamed(this.metamodels, iri)) continue;
      try {
        await this.addMetamodel(iri, { declare: false });
        loadedAny = true;
      } catch {
        missing.push(iri);
      }
    }
    if (unneeded.length > 0 && !loadedAny) {
      if (this.metamodels.length > 0) this.emitMetamodelLoaded(this.metamodels[0]);
      else this.components.eventBus.emit('metamodel-loaded', { metamodelIri: undefined, empty: true });
    }
    return missing;
  }

  /** Returns the IRIs of the metamodels that the model in the store declares. */
  private declaredMetamodels(): Set<string> {
    const quads = DECLARES_METAMODEL.flatMap((predicate) => this.components.store.getQuads(undefined, nn(predicate)));
    return new Set(quads.filter((q) => q.graph.termType === 'DefaultGraph').map((q) => q.object.value));
  }

  /**
   * Makes the open model declare the metamodels that are loaded now, after a person has added, removed or switched one.
   *
   * A metamodel that the model declared and that was not loaded before stays declared. la-gram could not load it, which
   * says nothing about the model, so the declaration is not lost with the next save. `replace` removes it as well,
   * because the person switched to another metamodel.
   *
   * Writes only what differs, as one change. In a room, the metamodels that two people add at the same moment are then
   * both kept (key design decision 151).
   *
   * @param before The metamodels that were loaded before the change.
   */
  private declareMetamodels(before: readonly LoadedMetamodel[], replace = false): void {
    const { store } = this.components;
    if (!this.session.modelIri) return;
    const model = nn(this.session.modelIri);
    // The session's model is not in the store while a file is being opened that replaces it.
    if (store.getQuads(model, T.rdfType, T.Model).length === 0) return;
    const declared = store.getQuads(model, T.modelConformsToMetamodel);
    const removed = declared.filter(
      ({ object: { value: iri } }) => !metamodelNamed(this.metamodels, iri) && (replace || metamodelNamed(before, iri)),
    );
    const named = new Set(declared.map((q) => q.object.value));
    const added = this.metamodels
      .filter((m) => !named.has(m.metamodelIri) && !named.has(m.manifestGraphIri))
      .map((m) => triple(model, T.modelConformsToMetamodel, nn(m.metamodelIri)));
    if (removed.length === 0 && added.length === 0) return;
    this.batched(() => {
      if (removed.length > 0) store.removeQuads(removed);
      if (added.length > 0) store.addQuads(added);
    });
  }

  /** Drop a metamodel. The model stops declaring it, and is untouched otherwise; its concepts may become unclassified. */
  unloadMetamodel(iri: string): void {
    const target = this.metamodels.find((m) => m.metamodelIri === iri);
    if (!target) return;
    const before = this.metamodels;
    const keep = this.metamodels.filter((m) => m !== target);
    this.components.metamodelLoader.unloadMetamodel(target, keep);
    this.metamodels = keep;
    this.declareMetamodels(before);
    this.afterMetamodelsChanged();
    // Re-announce what remains so the palette regenerates from it.
    if (keep.length > 0) this.emitMetamodelLoaded(keep[0]);
    else this.components.eventBus.emit('metamodel-loaded', { metamodelIri: undefined, empty: true });
  }

  /**
   * Take an uploaded file: a complete metamodel (a manifest, whose other
   * documents are then resolved like any other) or an individual asset (an
   * extension ontology, a shapes file) added to the loaded pool.
   */
  async loadAssetFile(text: string, fileName: string): Promise<{ kind: 'metamodel' | 'asset'; iri: string }> {
    const format = detectFormat(null, fileName);
    const quads = parseRdf(text, format);
    const manifest = quads.find(
      (q) => q.predicate.value === NAMESPACES.rdf + 'type' && q.object.value === NAMESPACES.arch + 'Metamodel',
    );
    const ontology = quads.find(
      (q) => q.predicate.value === NAMESPACES.rdf + 'type' && q.object.value === NAMESPACES.owl + 'Ontology',
    );
    if (manifest) {
      const documentIri = ontology?.subject.value ?? manifest.subject.value.replace(/#.*$/, '#');
      this.uploaded.add(documentIri, text, format, fileName);
      await this.loadMetamodel(manifest.subject.value);
      return { kind: 'metamodel', iri: manifest.subject.value };
    }
    const status = await this.components.metamodelLoader.loadDocument(text, { format });
    this.uploaded.add(status.documentIri, text, format, fileName);
    // Attach the document to the primary metamodel's graphs so validation and
    // unloading see it.
    const primary = this.metamodels[0];
    if (primary && status.role) {
      const list = primary.graphsByRole[status.role] ?? [];
      if (!list.includes(status.documentIri)) primary.graphsByRole[status.role] = [...list, status.documentIri];
    }
    this.declareMetamodels(this.metamodels);
    this.afterMetamodelsChanged();
    if (primary) this.emitMetamodelLoaded(primary);
    return { kind: 'asset', iri: status.documentIri };
  }

  /**
   * Take an upload of several files or a folder (Req 1.15–1.17; LU-DD-6): every
   * file is indexed before anything loads, so the order does not matter. Each `arch:Metamodel` it declares is loaded —
   * again from these files when it is loaded already; with none, each document is added to the first loaded
   * metamodel, as a single file is. The upload is kept for the next session.
   */
  async loadAssetFiles(files: readonly UploadFile[]): Promise<UploadOutcome> {
    const report = await this.uploads.add(files);
    const outcome: UploadOutcome = { report, loaded: [], failed: [], added: [], unused: [] };
    if (report.metamodels.length > 0) {
      for (const { iri } of report.metamodels) {
        try {
          outcome.loaded.push(await this.reloadMetamodel(iri));
        } catch (err: unknown) {
          outcome.failed.push({ path: report.metamodels.find((m) => m.iri === iri)?.path ?? iri, message: err instanceof Error ? err.message : String(err) });
        }
      }
      // A file of the upload that no manifest reached is not loaded: the manifest says what the metamodel is.
      const reached = new Set(
        outcome.loaded.flatMap((m) =>
          m.assets.filter((a) => a.outcome === 'loaded' || a.outcome === 'already-loaded').map((a) => a.location),
        ),
      );
      outcome.unused = report.documents.map((d) => d.path).filter((path) => !reached.has(path));
      return outcome;
    }

    const loader = this.components.metamodelLoader;
    const loadedDocuments = () => (loader instanceof N3MetamodelLoader ? loader.loadedDocuments() : []);
    const before = new Set(loadedDocuments());
    const texts = new Map(files.map((f) => [f.path, f.text]));
    const primary = this.metamodels[0];
    for (const doc of report.documents) {
      const text = texts.get(doc.path) ?? '';
      try {
        // Loaded by now through another file's owl:imports: used, and not loaded twice.
        if (doc.documentIri && !before.has(doc.documentIri) && loadedDocuments().includes(doc.documentIri)) {
          outcome.added.push(doc.documentIri);
          continue;
        }
        // Uploaded before: its graph is replaced, not added to.
        if (doc.documentIri && before.has(doc.documentIri) && /^[^\s<>"{}|^`\\]+$/.test(doc.documentIri)) {
          this.components.store.update(`DROP SILENT GRAPH <${doc.documentIri}>`);
        }
        const status = await loader.loadDocument(text, {
          format: doc.format,
          ...(doc.documentIri ? { documentIri: doc.documentIri } : {}),
          location: doc.path,
        });
        // Attached to the primary metamodel's graphs, so validation and unloading see it.
        if (primary && status.role) {
          const list = primary.graphsByRole[status.role] ?? [];
          if (!list.includes(status.documentIri)) primary.graphsByRole[status.role] = [...list, status.documentIri];
        }
        outcome.added.push(status.documentIri);
      } catch (err: unknown) {
        outcome.failed.push({ path: doc.path, message: err instanceof Error ? err.message : String(err) });
      }
    }
    if (outcome.added.length > 0) {
      this.declareMetamodels(this.metamodels);
      this.afterMetamodelsChanged();
      if (primary) this.emitMetamodelLoaded(primary);
    }
    return outcome;
  }

  /** Load a metamodel, or load it again where it stands among the loaded when it is loaded already. */
  private async reloadMetamodel(iri: string): Promise<LoadedMetamodel> {
    const old = metamodelNamed(this.metamodels, iri);
    if (!old) return this.loadMetamodel(iri);
    const loader = this.components.metamodelLoader;
    loader.unloadMetamodel(old, this.metamodels.filter((m) => m !== old));
    let fresh: LoadedMetamodel;
    try {
      fresh = await loader.loadMetamodelByIri(iri);
    } catch (err: unknown) {
      // The model goes on declaring the metamodel: nobody removed it, the uploaded files could not be read.
      this.metamodels = this.metamodels.filter((m) => m !== old);
      this.afterMetamodelsChanged();
      throw err;
    }
    const before = this.metamodels;
    this.metamodels = this.metamodels.map((m) => (m === old ? fresh : m));
    this.declareMetamodels(before);
    this.afterMetamodelsChanged();
    this.emitMetamodelLoaded(fresh);
    return fresh;
  }

  /** Forget every uploaded file, kept ones too (Req 1.18). What is loaded stays loaded. */
  async forgetUploads(): Promise<void> {
    await this.uploads.forget();
  }

  /** Switch presentation context: the palette and canvas take its notation set. */
  setPresentationContext(contextIri: string | undefined): void {
    this.presentationContext = contextIri;
    this.components.eventBus.emit('presentation-context-changed', { contextIri });
  }

  // ── Model ──────────────────────────────────────────────────────────────

  /**
   * Start a fresh model conforming to the loaded metamodels.
   *
   * @param options.namespace The model's namespace; a fresh one under the
   *   configured base ({@link suggestNamespace}) when omitted.
   */
  newModel(label?: string, options: { namespace?: string; prefix?: string } = {}): { modelIri: string; viewIri: string } {
    // Validating anyway was for the model open until now (Req 6.17).
    this.validatedAnyway = null;
    // A new model is no edit: it says when it was created itself (`dcterms:created`); its first edit is stamped.
    const result = this.withoutStamps(() => this.session.newModel({
      ...(label ? { label } : {}),
      ...(options.namespace ? { namespace: options.namespace } : {}),
      ...(options.prefix ? { prefix: options.prefix } : {}),
      metamodelIris: this.metamodels.map((m) => m.metamodelIri),
    }));
    this.scheduleValidation();
    return result;
  }

  /** A fresh namespace for a new model: `{base}{notation}/{uuid}/`. */
  suggestNamespace(): string {
    return mintModelNamespace(this.session.base, notationSlug(this.metamodels[0]?.metamodelIri));
  }

  /**
   * What is wrong with a namespace and prefix for the model, or `null`.
   * The prefix must be a Turtle prefix name and not already stand for another
   * namespace in the output (`am4:`, `skos:`, …).
   */
  namespaceProblem(namespace: string, prefix: string): string | null {
    const problem = namespaceProblem(namespace);
    if (problem) return problem;
    if (!isValidPrefix(prefix.trim())) return 'The prefix must start with a letter and use only letters, digits, - and _.';
    const ns = ensureNamespace(namespace);
    const bound = this.modelIO.collectPrefixes()[prefix.trim()];
    if (bound && bound !== ns) return `The prefix "${prefix.trim()}" already stands for ${bound}.`;
    return null;
  }

  /**
   * Change the model's namespace (and prefix). With `rename` (the default) the
   * model's IRIs move into the new namespace; see `ModelSession.setNamespace`.
   *
   * @returns How many IRIs changed.
   */
  setModelNamespace(namespace: string, options: { prefix?: string; rename?: boolean } = {}): number {
    const problem = this.namespaceProblem(namespace, options.prefix ?? this.session.namespace()?.prefix ?? 'm');
    if (problem) throw new Error(problem);
    // A move renames the model's IRIs and changes none of its concepts: no edit to stamp.
    const changed = this.withoutStamps(() => this.session.setNamespace(namespace, options));
    this.scheduleValidation();
    return changed.size;
  }

  /**
   * Open a model file (Turtle, TriG, JSON-LD, N-Quads, N-Triples, RDF/XML).
   *
   * The current model is replaced. The metamodels the file declares conformance
   * to are the ones loaded (Req 9.17): those not loaded yet are loaded, so its
   * concepts are classified and drawn with the right notation, and the others
   * are unloaded. A file that declares none keeps the metamodels loaded.
   */
  async openModel(text: string, fileName: string): Promise<OpenedModel> {
    return this.openLoaded(fileName.replace(/\.[^.]+$/, ''), () => this.modelIO.load(text, fileName).quadCount);
  }

  /**
   * Opens the model data that the store holds already, completed as a file's is. The window keeps in this way what a
   * room holds that has no model resource, once it has left the room (key design decision 150).
   *
   * @param label Name for the model if the data names none.
   */
  async openStoredModel(label: string): Promise<OpenedModel> {
    return this.openLoaded(label, () => modelQuads(this.components.store).length);
  }

  /** Opens the model that `load` puts in the store. `load` returns the number of its triples. */
  private async openLoaded(label: string, load: () => number): Promise<OpenedModel> {
    // Validating anyway was for the model open until now (Req 6.17): this one, past the limit, is held as it is read.
    this.validatedAnyway = null;
    let quadCount: number;
    let missingMetamodels: string[];
    // Between the file read and its adoption, the store holds a model the session has not taken yet, even one of the
    // same IRI: what follows the session's model waits (`openingModel`). Over before adopting, which says it is open.
    this.openingModels++;
    try {
      // Opening is no edit: what the file says, and what the repairs on opening add, are not stamped.
      quadCount = this.withoutStamps(load);
      const declared = this.declaredMetamodels();
      missingMetamodels = declared.size > 0 ? await this.useMetamodels(declared) : [];
    } finally {
      this.openingModels--;
    }
    const adopted = this.withoutStamps(() =>
      this.session.adopt({
        fallbackLabel: label,
        metamodelIris: this.metamodels.map((m) => m.metamodelIri),
      }),
    );
    this.scheduleValidation();
    return { ...adopted, quadCount, missingMetamodels };
  }

  /**
   * Whether a model file is being opened: read, and its metamodels loaded, not yet adopted (`openModel`). What follows
   * the session's model — the panes' views (Req 24.7, 24.9) — waits: the store holds the file's model, not the session's.
   * The same holds while the model of a room is taken ({@link openRoomModel}).
   */
  get openingModel(): boolean {
    return this.openingModels > 0;
  }

  /**
   * Opens the model of a collaboration room, which the room has put in the store, as it is (key design decision 150).
   *
   * Opening a file completes the model where it lacks something. In a room, that would change the model for everybody
   * each time somebody joins, so this writes nothing. It loads the metamodels that the model declares and unloads the
   * others, and opens a view that is there: the one the window had open, else the first diagram by name, else the first
   * view. If the model has no view, none is open afterwards.
   *
   * @returns The IRIs of the declared metamodels that could not be loaded. Returns `undefined`, and leaves the window's
   *   session as it was, if the room has no model resource (`arch:Model`), because la-gram cannot edit such a room.
   */
  async openRoomModel(): Promise<{ missingMetamodels: string[] } | undefined> {
    const { store, viewManager, eventBus } = this.components;
    this.validatedAnyway = null;
    let missingMetamodels: string[];
    // Until the session has the model, the panes must not look for its views (see `openLoaded`).
    this.openingModels++;
    try {
      if (!findModelIri(store)) return undefined;
      missingMetamodels = (await this.followMetamodels()).missing;
      // Somebody in the room can have removed the model meanwhile.
      if (!findModelIri(store)) return undefined;
    } finally {
      this.openingModels--;
    }
    // `resync` takes a model whose view has the same local name as the open one for the same model under a new IRI, and
    // says so in its event. The binding to a file in Git would then move to the room's model. The model of a room that
    // the window joins is another model, so it is announced here instead, as a model that is opened is.
    let viewIri: string | undefined;
    this.takingRoomModel = true;
    try {
      this.session.resync();
      const views = viewManager.getViews();
      const open = views.find((v) => v.iri === this.session.activeViewIri) ?? views.find((v) => v.type === 'Diagram') ?? views[0];
      viewIri = open?.iri;
      if (viewIri) this.session.openView(viewIri);
    } finally {
      this.takingRoomModel = false;
    }
    eventBus.emit('model-loaded', { modelIri: this.session.modelIri, viewIri, remote: true });
    if (viewIri) eventBus.emit('view-opened', { viewIri });
    this.scheduleValidation();
    return { missingMetamodels };
  }

  /**
   * Loads the metamodels that the open model declares and unloads the others, without writing to the model. In a room,
   * somebody else can add, remove or switch a metamodel, and every window then follows (key design decision 151).
   *
   * A model that declares no metamodel keeps those that are loaded, as a file does (Req 9.17).
   *
   * Calls do not overlap: each one starts when the one before it has ended, and reads the declaration again.
   */
  followMetamodels(): Promise<FollowedMetamodels> {
    const work = this.roomMetamodels.then(async (): Promise<FollowedMetamodels> => {
      const before = this.metamodels;
      let missing: string[] = [];
      let declared = this.declaredMetamodels();
      while (declared.size > 0) {
        missing = await this.useMetamodels(declared);
        // Loading takes a moment, in which the declaration can change once more.
        const now = this.declaredMetamodels();
        if (now.size === declared.size && [...now].every((iri) => declared.has(iri))) break;
        declared = now;
      }
      return { changed: this.metamodels !== before, missing };
    });
    this.roomMetamodels = work.catch(() => undefined);
    return work;
  }

  /** Open an already adopted host draft in a fresh editing session. */
  openEditingSnapshot(quads: readonly Quad[], modelIri: string, viewIri: string): void {
    const store = this.components.store;
    if (!(store instanceof ObservableRdfStore) || this.session.modelIri || modelQuads(store).length) {
      throw new Error('An editing snapshot needs a fresh session.');
    }
    this.withoutStamps(() => store.batch(() => {
      store.addQuads([...quads]);
      // Adoption initializes the session. The host already owns the normalized
      // RDF, including any intentionally empty diagrams and deleted placements.
      const adoption = store.record(() => this.session.adopt({ emit: false }));
      store.applyDiff(adoption, true);
      if (adoption.result.modelIri !== modelIri || !this.components.viewManager.getView(viewIri)) {
        throw new Error('The requested model or view is unavailable in the editing snapshot.');
      }
      this.session.openView(viewIri);
    }));
    this.scheduleValidation();
  }

  /**
   * Run `fn` without recording its changes as edits (`ObservableRdfStore.withoutStamps`): opening, importing,
   * merging, restoring a version — changes that are not the user's edits.
   */
  withoutStamps<T>(fn: () => T): T {
    const store = this.components.store as Partial<ObservableRdfStore>;
    return typeof store.withoutStamps === 'function' ? store.withoutStamps(fn) : fn();
  }

  /** Run `fn` as one change for the store's subscribers (`ObservableRdfStore.batch`). */
  private batched<T>(fn: () => T): T {
    const store = this.components.store as Partial<ObservableRdfStore>;
    return typeof store.batch === 'function' ? store.batch(fn) : fn();
  }

  /** Run `fn`, writing the model in many small steps, to the store's copy alone (`ObservableRdfStore.inBulk`, KD-28). */
  private inBulk<T>(fn: () => T): T {
    const store = this.components.store as Partial<ObservableRdfStore>;
    return typeof store.inBulk === 'function' ? store.inBulk(fn) : fn();
  }

  /**
   * Who is editing, as recorded with the edits and as the author of commits and checkpoints (Req 9.16, 18.29):
   * the name from *Settings › You*, else the Git account's, else the collaboration name; the address from
   * *You*; the Git account. `undefined` when nothing is known.
   */
  currentEditor(): Editor | undefined {
    const you = this.editor;
    const account = this.gitAccount;
    const name = this.editorName() || this.collaborationUser?.trim();
    const email = you?.email?.trim();
    const recorded = this.recordGitAccount ? account : undefined;
    const editor: Editor = {
      ...(name ? { name } : {}),
      ...(email ? { email } : {}),
      ...(recorded ? { account: { url: recorded.url, ...(recorded.username ? { username: recorded.username } : {}) } } : {}),
    };
    return Object.keys(editor).length > 0 ? editor : undefined;
  }

  /**
   * Returns the name that the person has given la-gram: the one in *Settings › You*, else the Git account's. Returns
   * `undefined` if neither is known. Edits are recorded under this name, and the others in a room see it (key design
   * decision 155).
   */
  editorName(): string | undefined {
    return this.editor?.name?.trim() || this.gitAccount?.name?.trim() || undefined;
  }

  /** Serialize the model for saving. */
  saveModel(format: ModelFormat = 'trig', profile: SerializationProfile = 'full', options: { provenance?: boolean } = {}): SavedModel {
    const info = formatInfo(format);
    const text = this.modelIO.serialize(this.session.modelIri, {
      format,
      profile,
      ...(options.provenance === false ? { provenance: false } : {}),
    });
    return {
      text,
      fileName: `${this.fileBase()}${profile === 'no-geometry' ? '.no-geometry' : ''}.${info.extension}`,
      mediaType: info.mediaType,
    };
  }

  /** The model's name as a file's: each run of what a file name should not hold a `-`. */
  private fileBase(): string {
    return (this.session.modelLabel() || 'model').replace(/[^\w.-]+/g, '-').replace(/^-+|-+$/g, '') || 'model';
  }

  /**
   * The version of the exchange format the open model is exported as (`exchange-versions.ts`), or none: by the
   * metamodels it conforms to, or by the documents they loaded — a custom metamodel built on ArchiMate imports its
   * ontology or its metamodel (meta's AM-DD-2), and its concepts are written as their ArchiMate types (key design
   * decision 97).
   */
  private exchangeVersion(): ExchangeVersion | undefined {
    if (!this.session.modelIri) return undefined;
    const declared = this.session.metamodelIris();
    const documents = this.metamodels
      .filter((m) => declared.includes(m.metamodelIri) || declared.includes(m.manifestGraphIri))
      .flatMap((m) => m.assets)
      .filter((a) => a.outcome === 'loaded' || a.outcome === 'already-loaded')
      .map((a) => a.documentIri);
    return exchangeVersionOfMetamodels(declared, documents);
  }

  /**
   * Why the model cannot be exported as an ArchiMate exchange file — it conforms to neither ArchiMate 3.2 nor, with its
   * module on, ArchiMate 4, nor to a metamodel built on one — or none (AX-12, AX4-2).
   */
  archimateExportProblem(): string | undefined {
    const version = this.exchangeVersion();
    if (version && (!version.experimental || this.archimate4Exchange)) return undefined;
    // The module unavailable, an ArchiMate 4 model is a model of another metamodel, as it was before the draft.
    if (version && this.archimate4ExchangeOffered) return ARCHIMATE4_EXCHANGE_OFF;
    return this.archimate4Exchange ? ARCHIMATE_EXPORT_ONLY_3_OR_4 : ARCHIMATE_EXPORT_ONLY;
  }

  /**
   * The model as an ArchiMate Model Exchange File (AX-12–AX-16), named after it (`{model}.xml`), with what was written
   * and what was left out: an ArchiMate 4 model in the ArchiMate 4 draft's format (AX4-13).
   *
   * @throws when it conforms to neither ({@link archimateExportProblem})
   */
  exportArchiMate(): SavedModel & { report: ExportReport } {
    const problem = this.archimateExportProblem();
    if (problem) throw new Error(problem);
    const { xml, report } = exportArchiMateExchange(this.components.store, this.session.modelIri!, {
      views: this.components.viewManager,
      version: this.exchangeVersion() ?? ARCHIMATE3_EXCHANGE,
    });
    return { text: xml, fileName: `${this.fileBase()}.xml`, mediaType: 'application/xml', report };
  }

  /**
   * Import an ArchiMate exchange file as a new model. Loads the metamodel of its version (bundled) first: ArchiMate 3.2
   * for a 3.x file, ArchiMate 4 for one in the ArchiMate 4 draft's namespace, with its module on (AX4-2, AX4-4).
   *
   * @throws when the file is the ArchiMate 4 draft's and its module is off
   */
  async importArchiMate(xml: string, fileName = 'model.xml'): Promise<ImportReport & { modelIri: string; viewIri: string; autoPlaced: number }> {
    const parsed = parseArchiMateExchange(xml);
    const version = parsed.version === ARCHIMATE4_EXCHANGE.id ? ARCHIMATE4_EXCHANGE : ARCHIMATE3_EXCHANGE;
    if (version.experimental && !this.archimate4Exchange) {
      throw new Error(this.archimate4ExchangeOffered ? ARCHIMATE4_EXCHANGE_OFF : EXCHANGE_VERSION_NOT_READ);
    }
    const metamodel = version.metamodel;
    // Validating anyway was for the model open until now (Req 6.17).
    this.validatedAnyway = null;
    await this.loadMetamodel(metamodel);
    // The import in a task of its own. Loading the metamodel ends with the palette and the panels made again, about a
    // second; in the same task as the import, a large file held the page for 5.5 s at once (LM-5).
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
    const store = this.components.store;
    // An import is no edit: what the file says is not stamped (a layout made after it is).
    return this.withoutStamps(() => {
      const { modelIri } = this.session.newModel({
        label: parsed.name ?? fileName.replace(/\.[^.]+$/, ''),
        metamodelIris: [metamodel],
      });
      // The fresh model's empty default view is not wanted: the file brings views.
      const emptyDefault = this.session.activeViewIri;
      const RDF_TYPE = namedNode(NAMESPACES.rdf + 'type') as unknown as NamedNode;
      const OWL_CLASS = namedNode(NAMESPACES.owl + 'Class') as unknown as NamedNode;
      // A few dozen types, asked about for each of thousands of concepts.
      const known = new Map<string, boolean>();
      const knownClass = (iri: string): boolean => {
        let is = known.get(iri);
        if (is === undefined) {
          is = store.getQuads(namedNode(iri) as unknown as NamedNode, RDF_TYPE, OWL_CLASS).length > 0;
          known.set(iri, is);
        }
        return is;
      };
      // One change for whoever follows the store — the validation worker one message, not one a write — and the
      // model written to the store's copy alone, given to Oxigraph when SPARQL asks (key design decision 75; the
      // kernel's KD-28): written quad by quad, it held the page for 8 of the 12 s a large file took.
      const report = this.inBulk(() =>
        this.batched(() => {
          const imported = applyExchangeModel(parsed, {
            store,
            elements: this.components.elementManager,
            relationships: this.components.relationshipManager,
            views: this.components.viewManager,
            modelIri,
            ...(this.session.namespace() ? { modelNamespace: this.session.namespace()!.namespace } : {}),
            knownClass,
            // Its types and a view's viewpoint the version's, the viewpoint of the name the file gives as the converter
            // resolves it.
            version,
          });
          if (imported.viewCount > 0 && emptyDefault) this.components.viewManager.deleteView(emptyDefault);
          return imported;
        }),
      );
      const adopted = this.session.adopt({ metamodelIris: [metamodel] });
      this.scheduleValidation();
      return { ...report, modelIri: adopted.modelIri, viewIri: adopted.viewIri, autoPlaced: adopted.autoPlaced };
    });
  }

  // ── Validation ─────────────────────────────────────────────────────────

  /** Validate soon (debounced), or now when the delay is 0. */
  /** Whether a validation is due or running — its findings not yet published. */
  validationPending(): boolean {
    return this.validationTimer !== null || (this.service?.busy ?? false);
  }

  scheduleValidation(): void {
    // Off: nothing is validated, nothing is due (Req 6.16).
    if (!this.service) return;
    if (this.validationDelayMs <= 0) {
      this.runValidation();
      return;
    }
    if (this.validationTimer) clearTimeout(this.validationTimer);
    this.validationTimer = setTimeout(() => {
      this.validationTimer = null;
      this.runValidation();
    }, this.validationDelayMs);
  }

  /**
   * The shapes to validate against: every `shapes` graph of every loaded
   * metamodel, the core shapes, and anything loaded through the legacy
   * `loadShapes`. Cached until the metamodels change, so the validator can
   * keep its compiled engine.
   */
  shapesGraph(): Quad[] {
    if (this.shapesCache) return this.shapesCache;
    const quads: Quad[] = [];
    const off = new Set(this.shapesOff.shapes);
    for (const g of this.shapesGraphIris()) {
      const graph = this.graphQuads(g);
      quads.push(...graph);
      // A document switched off whole: its advice, the shapes it gains later included (Req 6.13).
      if (this.shapesOff.documents.has(g)) for (const s of switchableShapes(graph)) off.add(s.iri);
    }
    const switched = switchShapesOff(quads, off);
    this.switchedOff = switched.length - quads.length;
    this.shapesCache = switched;
    return switched;
  }

  /** The shapes graphs validation reads: the legacy one, the core shapes, every loaded metamodel's `shapes`. */
  private shapesGraphIris(): string[] {
    const graphs = new Set<string>([LEGACY_SHAPES_GRAPH, ...(this.coreGraphs.coreShapes ?? [])]);
    for (const m of this.metamodels) for (const g of m.graphsByRole.shapes ?? []) graphs.add(g);
    return [...graphs];
  }

  private graphQuads(graph: string): Quad[] {
    return this.components.store.getQuads(null, null, null, namedNode(graph) as unknown as NamedNode);
  }

  /**
   * The loaded shapes documents that give advice, each with its switchable shapes — `sh:Warning` or `sh:Info`, every
   * property shape under them too (the kernel's KD-20) — for *File › Settings… › Validation* (Req 6.13). A document
   * is named by its `dcterms:title`, else its IRI; one with only rules (Violations) is not listed.
   */
  shapeDocuments(): Array<{ iri: string; title: string; shapes: SwitchableShape[] }> {
    if (this.shapeDocumentsCache) return this.shapeDocumentsCache;
    const store = this.components.store;
    const title = namedNode(`${NAMESPACES.dcterms}title`) as unknown as NamedNode;
    this.shapeDocumentsCache = this.shapesGraphIris().flatMap((iri) => {
      const shapes = switchableShapes(this.graphQuads(iri));
      if (shapes.length === 0) return [];
      const titles = store.getQuads(namedNode(iri) as unknown as NamedNode, title, null, namedNode(iri) as unknown as NamedNode);
      const named = titles.find((q) => (q.object as { language?: string }).language === 'en') ?? titles[0];
      return [{ iri, title: named?.object.value ?? iri, shapes }];
    });
    return this.shapeDocumentsCache;
  }

  /** The loaded shapes that may be switched off, by IRI: a finding of one offers its switch (Req 6.13). */
  switchableShapeIris(): ReadonlySet<string> {
    return new Set(this.shapeDocuments().flatMap((d) => d.shapes.map((s) => s.iri)));
  }

  /**
   * Switch advice off in validation, as *File › Settings… › Validation* keeps it in this browser (Req 6.13): whole
   * documents — the advice they give now and later — and single shapes. A rule cannot be switched off; one named is
   * passed over. Validates again.
   */
  setShapesSwitchedOff(off: { documents?: readonly string[]; shapes?: readonly string[] }): void {
    this.shapesOff = { documents: new Set(off.documents ?? []), shapes: new Set(off.shapes ?? []) };
    this.shapesCache = null;
    this.validationSetupDirty = true;
    this.scheduleValidation();
  }

  /** What is switched off, as last set. */
  shapesSwitchedOff(): { documents: string[]; shapes: string[] } {
    return { documents: [...this.shapesOff.documents], shapes: [...this.shapesOff.shapes] };
  }

  /** How many loaded shapes of advice validation leaves out: what the Validation tab says. */
  switchedOffCount(): number {
    this.shapesGraph();
    return this.switchedOff;
  }

  /**
   * Which properties take one value, or one per language — for the room and
   * the Git merge: the built-in rules and the loaded metamodels'
   * (`rdf-engine/single-valued.ts`), read from every graph but the model's.
   * Cached until the metamodels change.
   */
  singleValued(): SingleValued {
    if (this.singleValuedCache) return this.singleValuedCache;
    const store = this.components.store;
    this.singleValuedCache = SingleValued.from({
      getQuads: (s, p, o) => store.getQuads(s, p, o).filter((q) => q.graph.termType !== 'DefaultGraph'),
    });
    return this.singleValuedCache;
  }

  /**
   * The data to validate: the model, plus the `rdfs:subClassOf` axioms — a
   * shape targeting `am4:ActiveStructureElement` reaches an
   * `am4:ApplicationComponent` only through them, and SHACL reads class
   * membership from the data graph.
   */
  validationDataGraph(): Quad[] {
    const store = this.components.store;
    const data = modelQuads(store);
    const subClassOf = store.getQuads(null, namedNode(NAMESPACES.rdfs + 'subClassOf') as unknown as NamedNode, null);
    // `sh:class` checks on values the model *references* — the viewpoint a
    // view conforms to, the metamodel a model conforms to — need those
    // resources' types, which live in the metamodel graphs.
    const rdfType = namedNode(NAMESPACES.rdf + 'type') as unknown as NamedNode;
    const referenced = new Set<string>();
    for (const q of data) if (q.object.termType === 'NamedNode' && q.predicate.value !== rdfType.value) referenced.add(q.object.value);
    const types: Quad[] = [];
    for (const iri of referenced) {
      for (const q of store.getQuads(namedNode(iri) as unknown as NamedNode, rdfType)) {
        if (q.graph.termType !== 'DefaultGraph') types.push(q);
      }
    }
    return [...data, ...subClassOf, ...types];
  }

  /**
   * The shapes graph split for validation (`relationship-validity.ts`): the
   * relationship shapes the loaded relationship tables cover are checked by
   * lookup in the tables, the rest by SHACL. Cached with the shapes.
   */
  relationshipCheck(): { shapes: Quad[]; split: TableShapes; tables: TablePermissions; closure: TypeClosure } {
    const shapes = this.shapesGraph();
    if (this.relationshipCheckCache?.shapes === shapes) return this.relationshipCheckCache;
    const store = this.components.store;
    const closure = typeClosure(store);
    const tables = readPermittedPermissions(store);
    const formOf = new Map<string, string>();
    for (const q of store.getQuads(null, namedNode(NAMESPACES.arch + 'unqualifiedForm') as unknown as NamedNode, null)) {
      if (q.subject.termType === 'NamedNode' && q.object.termType === 'NamedNode') formOf.set(q.subject.value, q.object.value);
    }
    const relationship = NAMESPACES.arch + 'QualifiedRelationship';
    const split = splitTableShapes(shapes, tables, formOf, (c) => closure(c).includes(relationship));
    this.relationshipCheckCache = { shapes, split, tables, closure };
    return this.relationshipCheckCache;
  }

  /**
   * Validate the model now and publish the report: at once where validation
   * runs on this thread (Node, the tests), when the worker answers in the
   * browser — a report a later request superseded is not published, nor one
   * of a service validation was switched off from meanwhile. Off, nothing
   * is validated (Req 6.16).
   */
  runValidation(): void | Promise<void> {
    const service = this.service;
    if (!service) return;
    const shapes = this.shapesGraph();
    if (shapes.length === 0) return;
    try {
      if (this.validationSetupDirty) {
        service.setup(this.validationSetup(shapes));
        this.validationSetupDirty = false;
      }
      if (!this.validationFollowsStore) service.load(encodeQuads(modelQuads(this.components.store)));
      const outcome = service.validate();
      if (outcome instanceof Promise) {
        return outcome.then(
          (report) => {
            if (report && this.service === service) this.publishValidation(report);
          },
          (err: unknown) => console.warn('[app] Validation failed', err),
        );
      }
      this.publishValidation(outcome);
    } catch (err: unknown) {
      console.warn('[app] Validation failed', err);
    }
  }

  private publishValidation(report: ValidationReport): void {
    this.components.eventBus.emit('validation-updated', {
      conforms: report.conforms,
      resultCount: report.results.length,
      results: report.results,
    });
  }

  // ── Wiring ─────────────────────────────────────────────────────────────

  /**
   * Wire event handlers on the EventBus so that model mutations
   * propagate to all interested UI panels and trigger validation.
   */
  private wireEvents(): void {
    const { eventBus, elementManager } = this.components;

    // Another model, or the same one replaced: validated, or held for its size, as it is now (Req 6.17) — before the
    // validation it is due is scheduled, below.
    eventBus.on('model-loaded', () => {
      this.heldForSize = this.pastLimit();
      this.settleValidation();
    });

    for (const type of [
      'element-created',
      'element-deleted',
      'element-updated',
      'relationship-created',
      'relationship-deleted',
      'model-changed',
      'model-loaded',
    ] as const) {
      eventBus.on(type, () => this.scheduleValidation());
    }

    // ── Dirty tracking: edits make the model dirty, open/save make it clean ──
    for (const type of [
      'element-created',
      'element-deleted',
      'element-updated',
      'relationship-created',
      'relationship-deleted',
      'model-changed',
      'views-changed',
    ] as const) {
      eventBus.on(type, () => {
        this.dirty = true;
      });
    }
    eventBus.on('model-loaded', () => {
      this.dirty = false;
      this.provenance?.endActivity();
    });
    eventBus.on('model-saved', () => {
      this.dirty = false;
      // The next edit is another editing activity.
      this.provenance?.endActivity();
    });

    // ── Property edits → RDF store. Text gets a language tag: the Linked.Archi
    //    shapes reject a plain-string skos:prefLabel. ──
    eventBus.on('property-edited', (event) => {
      const detail = event.detail as
        | { elementIri?: string; property?: string; value?: string; language?: string }
        | undefined;
      if (detail?.elementIri && detail.property && detail.value !== undefined) {
        const value = TEXT_PREDICATES.has(detail.property)
          ? DataFactory.literal(detail.value, detail.language ?? 'en')
          : DataFactory.literal(detail.value);
        elementManager.updateProperty(detail.elementIri, detail.property, value as never);
        eventBus.emit('model-changed', { origin: 'properties', iri: detail.elementIri });
      }
    });

    // ── Palette drag (legacy event path) → element in the model and the open view ──
    eventBus.on('palette-drag', (event) => {
      const detail = event.detail as {
        typeIri?: string; modelIri?: string;
        x?: number; y?: number; width?: number; height?: number;
      } | undefined;
      if (detail?.typeIri && detail.modelIri) {
        const position = {
          x: detail.x ?? 0, y: detail.y ?? 0,
          width: detail.width ?? 130, height: detail.height ?? 60,
        };
        const elem = elementManager.createElement(detail.typeIri, detail.modelIri);
        // Placed into the open view, when there is one: an element is a model
        // concept, its position belongs to a view.
        const viewIri = this.session.activeViewIri;
        if (viewIri) this.components.viewManager.addElementToView(viewIri, elem.value, position);
        // `iri` / `typeIri` / `bounds` are what DiagramCanvas listens for;
        // `elementIri` is the shape the rest of the app already uses.
        eventBus.emit('element-created', {
          elementIri: elem.value,
          iri: elem.value,
          typeIri: detail.typeIri,
          bounds: position,
        });
      }
    });

    // The palette is regenerated by the UI on `metamodel-loaded` (mount-ui):
    // generating one here too, and dropping it, cost a read of the whole store
    // (1.6 s with a 347 000-triple model, Task 22).
  }

  private afterMetamodelsChanged(): void {
    this.shapesCache = null;
    this.shapeDocumentsCache = null;
    this.singleValuedCache = null;
    this.validationSetupDirty = true;
    this.components.eventBus.emit('metamodels-changed', {
      metamodelIris: this.metamodels.map((m) => m.metamodelIri),
    });
    this.scheduleValidation();
  }

  private emitMetamodelLoaded(loaded: LoadedMetamodel): void {
    const { metamodelIri, info, notationSetIri, manifestGraphIri } = loaded;
    this.components.eventBus.emit('metamodel-loaded', {
      metamodelIri,
      name: info.name,
      version: info.version,
      notationSetIri,
      manifestGraphIri,
    });
  }
}

/**
 * What the console is told of a validation in the worker that took more than a second, by part — the SPARQL-based
 * rules and the references too, which can take the longest on a large model — and the rules that took half a
 * second or more, by name, slowest first (the kernel's KD-30: two published rules once took 111 of 120 s, and the
 * note could not say which); or `undefined` for a quick one.
 */
export function slowValidationNote(t: PlainReport['timing']): string | undefined {
  const sparql = t.sparql ?? 0;
  const references = t.references ?? 0;
  const total = t.shacl + t.tables + sparql + references;
  if (total <= 1000) return undefined;
  const what = t.nodes === 'all' ? 'the whole model' : `${t.nodes} nodes`;
  const local = (iri: string) => iri.slice(Math.max(iri.lastIndexOf('#'), iri.lastIndexOf('/')) + 1) || iri;
  const slowest = t.slowRules?.length ? `; slowest: ${t.slowRules.map((r) => `${local(r.shape)} ${r.ms} ms`).join(', ')}` : '';
  return `[app] Validated ${what} in the worker in ${total} ms: SHACL ${t.shacl} ms, tables ${t.tables} ms, SPARQL-based rules ${sparql} ms, references ${references} ms${slowest}`;
}

/** Options for {@link createApp}. */
export interface CreateAppOptions {
  /**
   * Where metamodel documents come from. Default: `bundled-first` in a browser
   * (fast and offline for the bundled languages, network for the rest),
   * `offline` elsewhere (tests and tools never touch the network unasked).
   */
  assetMode?: AssetMode;
  /** The exact metamodel documents of a host's editing snapshot. */
  assetSource?: AssetSource;
  /**
   * Where the published catalogue of metamodels is read from: meta.linked.archi
   * unless `assetMode` is `offline`, when only the bundled copy is read.
   */
  catalogueSource?: AssetSource;
  /** Metamodels to load at startup; ArchiMate 4.0 when omitted. */
  metamodels?: string[];
  /** Validation debounce in ms; 0 validates synchronously. */
  validationDelayMs?: number;
  /**
   * Where the model is validated: in a worker where the environment has workers
   * (the browser, the desktop app) unless `inline` is asked for; on this thread
   * otherwise (Node, the tests).
   */
  validation?: 'auto' | 'inline';
  /**
   * Whether the model is validated from the start (default true): the app asks the *Validation* module
   * (`index.ts`, Req 6.16), and {@link App.setValidationOn} switches it afterwards.
   */
  validate?: boolean;
  /** Start a new, empty model (default true). */
  newModel?: boolean;
  /** Record the provenance of edits as they are made; the app does (`index.ts`), tools and tests do not unless asked. */
  recordEdits?: boolean;
  /**
   * Base new models' namespaces are minted under (`{base}{notation}/{uuid}/`);
   * `https://example.org/` by default. Each model records its own namespace,
   * which can be changed afterwards.
   */
  base?: string;
  /**
   * Where uploaded files are kept between sessions (Req 1.18): the browser's IndexedDB, by channel, by default; memory
   * where there is none, and for a host's editing snapshot, whose documents are the host's.
   */
  uploadStore?: UploadStore;
}

/**
 * Factory function that creates and wires the full application.
 *
 * Instantiates all layers in dependency order:
 * Platform → RDF Engine → Metamodel Manager → Model Manager → Import/Export
 */
export async function createApp(options: CreateAppOptions = {}): Promise<App> {
  // 1. Platform
  const platform = await createPlatformService();

  // 2. RDF Engine
  //    OxigraphRdfStore.create() awaits the WASM instantiation that the
  //    browser build of Oxigraph requires; it is a no-op under Node. The
  //    observable wrapper is what undo/redo and collaboration listen to.
  const parser = new N3TtlParser();
  const serializer = new N3TtlSerializer();
  const store = new ObservableRdfStore(await OxigraphRdfStore.create());
  const validator = new RdfShaclValidator();

  // 3. Metamodel Manager
  const assetMode: AssetMode =
    options.assetMode ?? (typeof window !== 'undefined' && typeof document !== 'undefined' ? 'bundled-first' : 'offline');
  const uploaded = new UploadedAssetSource();
  // The uploads kept from earlier sessions, taken before anything loads: a startup metamodel, or the metamodel a model
  // conforms to, may be one of them (Req 1.18).
  const uploads = new Uploads(
    uploaded,
    options.uploadStore ?? (options.assetSource ? new MemoryUploadStore() : createUploadStore(scopedName('la-gram-uploads'))),
  );
  try {
    await uploads.restore();
  } catch (err: unknown) {
    console.warn('[app] The uploaded files kept in the browser could not be read', err);
  }
  const metamodelLoader = new N3MetamodelLoader(
    parser,
    store,
    options.assetSource
      ? new ChainedAssetSource([uploaded, options.assetSource])
      : createAssetSource(assetMode, uploaded, { allowedPrefixes: [] }, { version: ASSETS_VERSION }),
  );
  const paletteGenerator = new SparqlPaletteGenerator(store);
  const viewpointManager = new SparqlViewpointManager(store);

  // 3a. Core documents, then the startup metamodels. A failure here (missing
  //     assets, no network) must not stop the app from starting: without a
  //     metamodel the palette is simply empty, which is recoverable, whereas a
  //     rejected createApp() leaves a blank screen.
  let coreGraphs: Partial<Record<BundledAssetRole, string[]>> = {};
  try {
    coreGraphs = await metamodelLoader.loadCoreAssets();
  } catch (err: unknown) {
    console.warn('[app] Core assets could not be loaded', err);
  }
  const wanted = options.metamodels && options.metamodels.length > 0 ? options.metamodels : [DEFAULT_METAMODEL.metamodelIri];
  const loaded: LoadedMetamodel[] = [];
  for (const iri of wanted) {
    const result = await loadMetamodelReporting(metamodelLoader, iri);
    if (result) loaded.push(result);
  }

  // 4. Model Manager
  const elementManager = new OxigraphElementManager(store);
  const relationshipManager = new OxigraphRelationshipManager(store);
  const viewManager = new OxigraphViewManager(store);
  const modelOperations = new ModelOperations(parser, serializer, store);

  // 5. Import/Export
  const ttlFileIO = new TtlFileIO(parser, serializer, store, platform);

  // 6. Event Bus
  const eventBus = new EventBus();

  const app = new App(
    {
      platform, parser, serializer, store, validator,
      metamodelLoader, paletteGenerator, viewpointManager,
      elementManager, relationshipManager, viewManager,
      modelOperations, ttlFileIO, eventBus,
    },
    loaded[0] ?? null,
    {
      coreGraphs,
      uploaded,
      uploads,
      validationDelayMs: options.validationDelayMs ?? 0,
      ...(options.recordEdits ? { recordEdits: true } : {}),
      createValidation: () =>
        createValidationService({
          inline: options.validation === 'inline',
          onTiming: (t) => {
            const note = slowValidationNote(t);
            if (note) console.info(note);
          },
        }),
      ...(options.validate === false ? { validate: false } : {}),
      additionalMetamodels: loaded.slice(1),
      // The published catalogue is read from meta.linked.archi whatever the mode
      // but offline: bundled-first would always answer from the bundle, and a
      // newly published metamodel would wait for a new la-gram.
      ...(options.catalogueSource
        ? { catalogueSource: options.catalogueSource }
        : assetMode === 'offline'
          ? {}
          : { catalogueSource: new RemoteAssetSource() }),
      ...(options.base && !namespaceProblem(options.base) ? { base: ensureNamespace(options.base) } : {}),
    },
  );
  if (options.newModel !== false) app.newModel();
  return app;
}

/**
 * Load a metamodel, reporting rather than throwing on failure.
 *
 * Partial loads are normal and expected: a manifest references derivation
 * rules and document templates the editor has no use for. Those are logged in
 * one line so a missing layer is visible instead of silent.
 */
async function loadMetamodelReporting(loader: MetamodelLoader, iri: string): Promise<LoadedMetamodel | null> {
  try {
    const loaded = await loader.loadMetamodelByIri(iri);

    const graphCount = loaded.assets.filter((asset) => asset.outcome === 'loaded').length;
    console.info(
      `[app] Loaded metamodel ${loaded.info.name || loaded.metamodelIri} ` +
        `(${graphCount} graphs, notation set ${loaded.notationSetIri ?? 'none'}).`,
    );

    const notLoaded = loaded.assets.filter(
      (asset) => asset.outcome === 'not-bundled' || asset.outcome === 'unavailable' || asset.outcome === 'skipped',
    );
    if (notLoaded.length > 0) {
      console.info(
        `[app] ${notLoaded.length} referenced graphs were not loaded: ` +
          notLoaded.map((asset) => `${asset.documentIri} (${asset.outcome})`).join(', '),
      );
    }
    for (const asset of loaded.assets.filter((a) => a.outcome === 'error')) {
      console.warn(
        `[app] Metamodel asset failed to load: <${asset.documentIri}> via ${asset.via} — ${asset.message}`,
      );
    }

    return loaded;
  } catch (err: unknown) {
    console.error(
      `[app] Failed to load the metamodel <${iri}> — starting without it.`,
      err,
    );
    return null;
  }
}

/** Label of a concept, for UI callers that hold only the App. */
export function conceptLabel(app: App, iri: string): string {
  return labelOf(app.components.store, iri);
}
