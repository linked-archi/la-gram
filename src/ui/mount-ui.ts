/**
 * UI mounting — instantiates every panel/view and wires it to the App.
 *
 * `app-shell` only renders the layout grid plus named slots — `toolbar`,
 * `explorer` (the model tree, left), `canvas`, `properties` / `validation` /
 * `sparql` (the bottom panel's tabs), `palette` (right) and `rdf` (far right).
 * Nothing fills those slots unless something creates the panel elements, wires them to
 * the App's components and appends them as light-DOM children of the shell —
 * that is this module's job, together with executing what the toolbar, the
 * model tree and the canvas ask for.
 *
 * Importing the panel modules here is also what registers their custom
 * elements: the `@customElement(...)` decorators only run as an import side
 * effect.
 *
 * ## Who changes the model
 *
 * Panels never write the store: they emit events. Canvas gestures write through
 * the canvas's own undoable commands; everything else (the property panel, the
 * model tree, the toolbar) is executed here or by the App. After a change that
 * did not come from the canvas, the canvas reconciles itself with the store
 * (`syncFromStore`), so there is one source of truth and no second copy to keep
 * in step.
 */

import { DataFactory } from 'n3';
import type { NamedNode, Quad, Term } from '@rdfjs/types';

import type { App } from '../app.js';
import type { PaletteDefinition, ViewpointInfo } from '@linked.archi/kernel/metamodel-manager/interfaces.js';
import type { ValidationResult } from '@linked.archi/kernel/rdf-engine/interfaces.js';
import { ObservableRdfStore } from '@linked.archi/kernel/rdf-engine/observable-store.js';
import { NAMESPACES } from '@linked.archi/kernel/rdf-engine/namespaces.js';
import { DEFAULT_MODEL_BASE, ensureNamespace, modelIriIn } from '@linked.archi/kernel/rdf-engine/iri.js';
import { languageOf } from '@linked.archi/kernel/rdf-engine/single-valued.js';
import type { RelationshipInfo, ViewKind } from '@linked.archi/kernel/model-manager/interfaces.js';
import { MemoryVersionStore, VersionHistory, createVersionStore, quadsOf } from '@linked.archi/kernel/model-manager/version-history.js';
import { scopedName } from '../storage-scope.js';
import type { HistoryCommitDetail, HistoryGitSource, HistoryPanel, HistoryRestoreDetail } from './panels/history-panel.js';
import { ModelContentsIndex, hasLabel, labelOf, modelQuads, statementsOf, typeClosure, type TypeClosure } from '@linked.archi/kernel/model-manager/model-queries.js';
import { contextNameChange } from '@linked.archi/kernel/model-manager/context-names.js';
import { pictureChange, pictureOf } from '@linked.archi/kernel/model-manager/element-pictures.js';
import { STYLE_KEYS, detachedLooks, lookValues, type Appearance, type AppearanceChanges, type AppearanceKey } from '@linked.archi/kernel/model-manager/appearance.js';
import {
  conceptStyleChange,
  contextLooksOf,
  deleteConceptLookChange,
  removeConceptLookChange,
  savedLookOf,
} from '@linked.archi/kernel/model-manager/concept-styles.js';
import {
  namedStyleOf,
  newNamedStyleChange,
  newStyleSetChange,
  styleSetsEditChange,
  styleSetsOf,
  type StyleSetEdit,
} from '@linked.archi/kernel/model-manager/style-sets.js';
import { stylesBasedOn } from '@linked.archi/kernel/model-manager/style-values.js';
import './panels/style-sets-editor.js';
import './panels/overlays-editor.js';
import { overlayNamedTwice, overlaysEditOf, type OverlaysEdit } from './panels/overlays-editor.js';
import './panels/own-definitions-list.js';
import { definitionsCount, definitionsText } from './panels/own-definitions-list.js';
import { ownDefinitions } from './own-definitions.js';
import { appearanceOfFigure, type AppearanceSelection } from './appearance-selection.js';
import { contextChoices } from './presentation-contexts.js';
import { relationshipNamesShown, rememberRelationshipNamesShown } from './relationship-names.js';
import { notationOnly, rememberNotationOnly } from './notation-only.js';
import { CSV_SEPARATORS, csvSeparatorField, rememberCsvSeparator, type CsvSeparatorName } from './csv-separator.js';
import { importCsv, type PickedFile } from './csv-import.js';
import { csvText } from '../csv/csv-text.js';
import { catalogTable } from '../csv/catalog-table.js';
import { propertyShapes } from './property-shapes.js';
import type { CatalogNaming } from './views/catalog-rows.js';
import { annotationsSeen, annotationsSwitched, overlayTicked, overlaysSeen, rememberAnnotationsSeen, type AnnotationsSeen } from './annotations-shown.js';
import { deleteOverlayChange, newOverlayChange, overlaysOf, renameOverlayChange } from '@linked.archi/kernel/model-manager/overlays.js';
import { ANNOTATIONS_OFF, NEW_OVERLAY, drawingTargetsOf, hasLooseAnnotations, overlayHolds, overlayToDrawIn, overlaysInOrder, sameOverlayName } from './canvas/annotating.js';
import { figureBarOpen, rememberFigureBarOpen } from './figure-bar.js';
import {
  KIND_FOLDER_NAMES,
  applyFolderChange,
  combine,
  deleteFolder,
  folderLayout,
  folderPath,
  folderWithin,
  groupFolder,
  moveToFolder,
  newFolder,
  renameFolder,
  type FolderChange,
  type FolderKind,
} from '@linked.archi/kernel/model-manager/folders.js';
import { confirmationQuads, derivationDetails } from '@linked.archi/kernel/model-manager/derivations.js';
import { IRI, conceptTypeAmong, humanize, localName as localNameOf, nn } from '@linked.archi/kernel/model-manager/vocabulary.js';
import type { LinkInfo, NodeInfo } from '@linked.archi/kernel/model-manager/interfaces.js';
import { accountText } from '@linked.archi/kernel/model-manager/provenance.js';
import { fromTextField } from './canvas/canvas-clipboard.js';
import {
  arrangeSettings,
  GRID_SIZES,
  gridSettings,
  rememberArrangeSettings,
  rememberGridSettings,
  rememberSizeSettings,
  sizeSettings,
  type ArrangeSettings,
  type GridSettings,
  type SizeSettings,
} from './arrange-settings.js';
import { REFERENCE_WORDS, type ArrangeDialog, type ArrangeQuickAction } from './panels/canvas-toolbar.js';
import { FIT_LIMIT, type Alignment, type GridAxis, type SizeDimension, type SizeReference } from '../layout/arrange-geometry.js';
import { gridNote, layOutInTurn, layoutView, loadedBands, type ArrangeDeps } from './arrange-view.js';
import { hasSize, unplacedDiagrams } from '../layout/unplaced.js';
import { applyViewLayout } from '../layout/view-layout.js';
import { layout as layOut } from '../layout/layout-service.js';
import { withRouterRoutes, withViewRouterRoutes } from '../layout/reroute.js';
import type { LineShape } from '../layout/line-shapes.js';
import type { DrawingOrderChange } from '@linked.archi/kernel/model-manager';
import { unchangedMessage } from './canvas/drawing-order-actions.js';
import { withNeighbourBands } from '../layout/bands.js';
import { workerEngine } from '../layout/elk-engine.js';
import { DEFAULT_LAYOUT_OPTIONS, type LayoutDirection, type LayoutInput, type LayoutResult, type LayoutSpacing } from '../layout/layout-types.js';
import { relationshipClassOf as relationshipClassIn } from '@linked.archi/kernel/model-manager/cascade.js';
import {
  listQuestions,
  offeredQuestions,
  runModelChecks,
  type ModelQuestion,
  type QuestionBindings,
} from '@linked.archi/kernel/model-manager/questions.js';
import { PropertyCatalog, curieOf } from '@linked.archi/kernel/model-manager/property-catalog.js';
import {
  collectCustomProperty,
  customPropertiesOf,
  customPropertyConversion,
  customPropertyConversionInModel,
  customPropertyFromProperty,
  customPropertyFromPropertyInModel,
  customPropertyQuads,
  customPropertyRename,
  customPropertyRenameInModel,
  definedPropertyId,
  setCustomPropertyValue,
} from '@linked.archi/kernel/model-manager/custom-properties.js';
import { MODEL_FORMATS, formatInfo, partitionModel, storePartitionContext, type ModelFormat, type SerializationProfile } from '@linked.archi/kernel/import-export/model-io.js';
import { conceptStatements, viewMembers, viewStatements } from '@linked.archi/kernel/model-manager/rdf-scope.js';
import { ViewHistory, type ViewPlace, type ViewVisit } from './view-history.js';
import { exportPng, exportSvg, inlineImages } from '../import-export/svg-png-exporter.js';
import { exportMessage, leftOutAnything } from '../import-export/archimate-exporter.js';
import { withUntitledFolders } from '../import-export/untitled-folders.js';
import { fileNameOf } from '../import-export/file-name.js';
import { profilesNotImported } from '../import-export/exchange-profiles.js';
import { exportedDifferentlyMessage, importedMessage, notKeptMessage } from '../import-export/archimate-importer.js';
import { copyPicture } from '../import-export/image-clipboard.js';
import { aboutBlocks, BUILD, downloadBlocks, isMacPlatform, runtimeOf, shortcutBlocks, systemOf, versionText, type AboutContext } from './help.js';
import { isElectronEnvironment } from '../platform/platform-factory.js';
import { desktopBridge, isDesktopMenuCommand } from '../platform/desktop-bridge.js';
import type { ModelEventHandler } from './event-bus.js';
import { BusyIndicator, nextPaint, type Loader, type LoaderOptions } from './busy.js';
import { noViewNotice } from './no-view.js';
import { NO_LOCKS, heldAmongDeleted, refusal, whoHas, type Held, type Locks } from './locks.js';
import { LaViews, SESSION_VIEWS_KEY, type FullScreenRequest, type PaneSide, type ViewListRequest } from './dock/views.js';
import type { LaViewList, ViewListChoice } from './panels/view-list.js';
import { detailLines, domDialogs, type DetailBlock, type DetailsOptions, type Dialogs, type FormField, type FormValues, type ToastOptions } from './dialogs.js';
import { PersonalSettings } from '../settings.js';
import type { CatalogueEntry } from '@linked.archi/kernel/metamodel-manager/catalogue.js';
import {
  DEFAULT_OFFERED_METAMODELS,
  choicesAfter,
  isOffered,
  type MetamodelChoices,
  type OfferedMetamodels,
} from '../offered-metamodels.js';
import { CATALOGUE_KIND_LABELS } from '@linked.archi/kernel/metamodel-manager/catalogue.js';

// Side-effect imports: register the custom elements.
import './app-shell.js';
import './panels/app-toolbar.js';
import './panels/view-list.js';
import './panels/palette-panel.js';
import './panels/canvas-toolbar.js';
import './panels/find-bar.js';
import './linked-archi-mark.js';
import type { FindQueryDetail, FindStepDetail } from './panels/find-bar.js';
import { textsMatch, type CanvasSearchState } from './canvas/canvas-search.js';
import './panels/property-panel.js';
import { fieldName } from './panels/property-panel.js';
import { hasFolders } from './panels/model-explorer.js';
import { conceptsInViews, readConceptProperties } from './model-tree-facts.js';
import { elementCopyQuads } from './element-duplicate.js';
import { collectCustomPropertyValue, type PairValue } from './custom-property-values.js';
import './panels/validation-panel.js';
import './panels/sparql-editor.js';
import './views/catalog-view.js';
import './views/matrix-view.js';
import './panels/rdf-panel.js';
import './panels/graph-panel.js';
import './panels/history-panel.js';
import './panels/type-guide-panel.js';

import { SESSION_ARRANGEMENT_KEY, type AppShell } from './app-shell.js';
import type { PanelId, Workbench } from './workbench.js';
import type { AppToolbar, FileMenuItem, FileSubmenu, LabelledIri, ToolbarCommand, ToolbarCommandDetail } from './panels/app-toolbar.js';
import type { ModuleSwitch } from '../modules.js';
import type {
  PalettePanel,
  PaletteDragDetail,
  PaletteHoverDetail,
  PaletteAxisChangeDetail,
} from './panels/palette-panel.js';
import type { CanvasToolbar, ToolbarFigureDetail, ToolbarPicturesDetail, ToolbarToolDetail } from './panels/canvas-toolbar.js';
import type {
  PropertyPanel,
  PropertyEditDetail,
  PropertyRenameDetail,
  PropertyConvertDetail,
  PropertyMakeCustomDetail,
  PropertySetDetail,
  PropertyChangeDetail,
  PropertyAnalysis,
  PropertyHeading,
  AppearanceChangeDetail,
  LookScopeChangeDetail,
  HighlightOverlayDetail,
  HighlightToggleDetail,
  ConceptLookChangeDetail,
  ContextNameChangeDetail,
  ContextPictureChangeDetail,
  LabelExpressionChangeDetail,
  ReferenceViewChangeDetail,
  StyleActionDetail,
  TypeChoiceGroup,
} from './panels/property-panel.js';
import type {
  ModelExplorer,
  ExplorerSelectDetail,
  ExplorerActionDetail,
  ExplorerDragDetail,
  ExplorerMoveDetail,
  TreeTypeIcon,
} from './panels/model-explorer.js';
import type { ValidationPanel, ValidationNavigateDetail, ValidationSwitchesDetail, FocusDescription } from './panels/validation-panel.js';
import { validationHeldNote } from './panels/validation-panel.js';
import type { SparqlEditor } from './panels/sparql-editor.js';
import type { TypeGuidePanel } from './panels/type-guide-panel.js';
import type { CatalogView, CatalogSelectDetail } from './views/catalog-view.js';
import type { CatalogEditDetail } from './views/catalog-edits.js';
import type { MatrixView } from './views/matrix-view.js';
import type { RdfPanel, RdfDownloadDetail, RdfPanelContent, RdfPanelRequest, RdfSelectDetail } from './panels/rdf-panel.js';
import type { GraphPanel, GraphDownloadDetail, GraphNewViewDetail, GraphOpenSparqlDetail, GraphTypeLook, GraphTypeOption } from './panels/graph-panel.js';
import type { ResultsViewRequestDetail, SparqlSelectDetail } from './panels/sparql-editor.js';
import { mostSpecificType, relationshipGraph } from '@linked.archi/kernel/model-manager/relationship-graph.js';
import { planView, placeNodes, type ConceptKinds } from '@linked.archi/kernel/model-manager/view-from-results.js';
import { readTypeGuide, type TypeGuide } from '@linked.archi/kernel/metamodel-manager/type-guide.js';
import { ASSETS_VERSION, assetUrl } from '../bundled-assets.js';
import {
  elementIconDataUri,
  iconHref,
  NOTATION_DEFAULTS,
  relationshipIconDataUri,
  setUploadedIcons,
  withElementIcons,
  withRelationshipIcons,
} from './canvas/notation-shapes.js';
import { carriesFiles, entriesFromDrop, pickUploadEntries, readUploadFiles, type UploadEntry } from '../upload/upload-files.js';
import { describeUpload } from '../upload/describe-upload.js';
import { NotationStyleRegistry } from './canvas/notation-styles.js';
import { undoBringsBack } from './canvas/undo-steps.js';
import { setValueLimits } from './canvas/recorded-change.js';

// The diagram canvas is a plain class, not a custom element: it takes a host
// DOM node in its constructor and manages that subtree itself.
import { FIT_TO_TEXT_ACTIONS } from './canvas/fit-to-text-actions.js';
import {
  DiagramCanvas,
  type CanvasContextAction,
  type CarriedDrag,
  type LostDrag,
  type DeleteFromModelRequest,
  type DrawRelationshipsQuestion,
  type RetypeElementRequest,
  takenByDiagram,
  FIGURE_SIZES,
} from './canvas/diagram-canvas.js';
import { canvasLabelSource, describeCanvasConcept } from './canvas/canvas-model-readers.js';
import { buildClassClosure, type ClassClosure } from './canvas/relationship-resolution.js';
import type { FittedToText, ShapedLines } from './canvas/canvas-arrange.js';

const { namedNode } = DataFactory;

/** Model IRI used for elements dropped onto the canvas before a model is loaded. */
export const DEFAULT_MODEL_IRI = modelIriIn(DEFAULT_MODEL_BASE);

/** How many folders last moved into *Move to folder…* offers first. */
const RECENT_FOLDERS = 5;

/** What a group's concepts are called, several of them. */
const KIND_PLURALS: Record<FolderKind, string> = { view: 'views', element: 'elements', relationship: 'relationships' };

/** CSS marker on shapes with SHACL violations. */
export const VIOLATION_MARKER = 'la-violation';
/** The largest model validated by itself, in triples, unless chosen otherwise in Settings › Validation (Req 6.17). */
export const DEFAULT_VALIDATION_LIMIT = 200_000;
/** The limits Settings › Validation offers, besides any size. */
const VALIDATION_LIMITS = [100_000, 200_000, 500_000, 1_000_000];

/** The page's title with a model open: its name, marked "•" while it has unsaved changes. */
export function modelTitle(modelName: string, dirty: boolean): string {
  return `${dirty ? '• ' : ''}${modelName.trim() || 'Untitled model'} — la-gram`;
}

/** Joins words as a sentence lists them, such as "a, b and c". */
function listed(words: readonly string[]): string {
  return words.length < 2 ? words.join('') : `${words.slice(0, -1).join(', ')} and ${words.at(-1)}`;
}

/** Empty palette used until a metamodel is loaded. */
function emptyPalette(): PaletteDefinition {
  return { elementGroups: [], relationshipTypes: [] };
}

/** Which element occupies the centre (canvas) slot. */
export type CanvasViewKind = 'diagram' | 'catalog' | 'matrix';

/** Handles to everything mounted into the shell. */
/** Where *Split* opens a pane (Req 24.1): beside the pane in use, or under it. */
export type SplitOrientation = 'side-by-side' | 'stacked';

export interface MountedUi {
  shell: AppShell;
  /** The panels, by id: shown, hidden, folded and maximized through it (WB-DD-3). The shell, as la-gram asks it. */
  workbench: Workbench;
  /** The bar across the top: file, metamodels, views, collaboration. */
  appToolbar: AppToolbar;
  palettePanel: PalettePanel;
  /** The global-tool strip above the diagram. */
  canvasToolbar: CanvasToolbar;
  modelExplorer: ModelExplorer;
  propertyPanel: PropertyPanel;
  validationPanel: ValidationPanel;
  sparqlEditor: SparqlEditor;
  catalogView: CatalogView;
  matrixView: MatrixView;
  /** Show or hide the model tree, on the left (shown by default). */
  setExplorerOpen(open: boolean): void;
  /** Whether the model tree is shown. */
  isExplorerOpen(): boolean;
  /** Show or hide the palette, on the right (shown by default). */
  setPaletteOpen(open: boolean): void;
  /** Whether the palette is shown. */
  isPaletteOpen(): boolean;
  /** Open a tab of the bottom panel: properties, validation or the SPARQL editor. */
  showBottomTab(tab: PanelId): void;
  /** The model as RDF (Turtle, …), far right; hidden until opened. */
  rdfPanel: RdfPanel;
  /** The relationships around the selected element, as a graph (the Graph tab). */
  graphPanel: GraphPanel;
  /** The model's commits (the History tab). */
  historyPanel: HistoryPanel;
  /** What the metamodel says about the selected type, under the model tree. */
  typeGuidePanel: TypeGuidePanel;
  /** Show or hide the RDF panel. */
  setRdfPanelOpen(open: boolean): void;
  /** Whether the RDF panel is shown. */
  isRdfPanelOpen(): boolean;
  /** Host element handed to diagram-js / the DiagramCanvas renderer — the pane in use's (Req 24). */
  canvasHost: HTMLElement;
  /** The pane in use's canvas. */
  diagramCanvas: DiagramCanvas;
  /**
   * Split the views (Req 24, WB-21): a pane more, showing `viewIri` — the view in use unless said — beside the pane in
   * use (`side-by-side`) or under it (`stacked`), and put in use.
   */
  split(orientation: SplitOrientation, viewIri?: string): Promise<void>;
  /**
   * *Open beside* (Req 24.5, VT-DD-17): the view in a tab of the place beside the place in use — of the others, the one
   * used last — its tab there if it has one, else a new tab after that place's open tab; with one place, in a pane more
   * beside the pane in use. Put in use.
   */
  openBeside(viewIri: string): Promise<void>;
  /**
   * A view opened by its name, as the model tree and the Properties tab open one (Req 24.13, VT-DD-13 Rule 1): in its
   * tab — the place in use's, else the one used last — else in a new tab after the tab in use; put in use, no visit of
   * the tab in use before it.
   */
  openByName(viewIri: string): Promise<void>;
  /** *Open in a new tab* (WB-21): the view in a pane more, a tab after the tab in use, in its place, put in use. */
  openInNewTab(viewIri: string): Promise<void>;
  /**
   * The view opened in a place as its ＋ opens one (Req 24.11): its tab there put in use, else a new tab after the
   * place's open tab. The place is the pane in use's unless given, by its id in the views' dock.
   */
  openInPlace(viewIri: string, place?: string): Promise<void>;
  /** *All tabs in one place* (Req 24.1, VT-DD-7): every tab moved into the pane in use's place, none closed. */
  join(): void;
  /**
   * A change of the whole model — these N-Triples lines `removed` from it, these `added`, made by `apply` — recorded as
   * one step to undo where it can be undone (Req 9.14, VT-DD-8): when it takes the view in use away, a diagram it
   * leaves is put in use first. The step is recorded on the diagram or the catalog in use after that. False where
   * nothing records it, a matrix in use, or a tab on a view gone before: `apply` has run all the same.
   */
  recordWholeChange(change: { removed: readonly string[]; added: readonly string[] }, apply: () => void): boolean;
  /**
   * What the dialog of *Open this version* says of undo. It asks before the version is read, so the answer goes by the
   * tab in use now: undo takes `what` back, or cannot, or, with a catalog or a matrix in use, when it cannot.
   */
  wholeChangeUndo(what: string): string;
  /** Every pane but the one in use closed — for the tests: another model opened closes them in `onModelLoaded`. */
  closeOtherPanes(): void;
  /** Put a pane in use, by its place among the panes, in the order they were opened. */
  usePane(index: number): void;
  /**
   * The panes, in the order they were opened: each one's id in the views' dock, what it shows, which is in use, the
   * place its tab is in, and whether its tab is the open one there.
   */
  panes(): Array<{
    id: string;
    element: HTMLElement;
    canvas: DiagramCanvas;
    kind: CanvasViewKind;
    viewIri?: string;
    inUse: boolean;
    place: string | undefined;
    shown: boolean;
    /** Whether its view is drawn in it: one brought back and not shown since is not (Req 24.14). */
    drawn: boolean;
    /** Whether the model changed while it was not shown, not brought up to date yet (Req 24.14). */
    stale: boolean;
  }>;
  /** The views' dock (WB-DD-14). */
  views: LaViews;
  /** Put a marker on these concepts in every pane, and in a pane opened later: what collaborators hold. */
  setCanvasMarkers(marker: string, iris: ReadonlySet<string>): void;
  /**
   * Takes what the other people in the room hold (Req 7.9, `locks.ts`), for every pane and for a pane opened later.
   * What one of them has selected cannot be moved, resized, deleted, re-routed or retyped in this window.
   */
  setLocks(locks: Locks): void;
  /**
   * Ends a drag on a diagram that holds what the model no longer has, as Esc does, in whichever pane the drag is
   * (`DiagramCanvas.endDragOfGone`). Call it after somebody else's change has reached the store and before the window
   * follows the change.
   *
   * @returns What the drag held, or `undefined` if no drag was ended.
   */
  endDragOfGone(): LostDrag | undefined;
  /** Switch the centre area between the diagram, catalog and matrix views. */
  setActiveCanvasView(kind: CanvasViewKind): void;
  /** Currently visible centre view. */
  activeCanvasView(): CanvasViewKind;
  /**
   * Regroup the palette along another classification axis (e.g. "Aspect"
   * instead of "Domain"). Ignored when the metamodel does
   * not publish the axis.
   */
  setPaletteAxis(axisIri: string | undefined): void;
  /** Select a concept everywhere (tree, properties, canvas). */
  selectConcept(iri: string | undefined): void;
  /** Execute a toolbar command, as if picked. */
  runCommand(detail: ToolbarCommandDetail): Promise<void>;
  /** The dialogs the UI asks with (scripted in tests): for modules. */
  dialogs: Dialogs;
  /** Say something: a toast — kept until closed, `sticky` — and `notify` on the event bus. */
  report(message: string, level?: 'info' | 'warning' | 'error', options?: ToastOptions): void;
  /**
   * Ask before the model is replaced, as File › Open does: when it has unsaved
   * changes, or is shared in a room. `false` when the user says no.
   */
  confirmReplace(what: string): Promise<boolean>;
  /**
   * Lays out the diagrams that the model just opened gives no positions for (Req 21.9), as part of opening it.
   *
   * @param opened What opening the model returned.
   * @returns What was laid out, to say after opening. An empty string if nothing was.
   */
  layOutOpened(opened: { autoPlaced: number }): Promise<string>;
  /** Open a model file's text as File › Open does — the model replaced — and say what it did. */
  openModelText(text: string, fileName: string): Promise<void>;
  /** Run work under the loader, saying what is opening (Req 11.13): shown and painted first, gone after. */
  busy<T>(message: string, work: () => T | Promise<T>): Promise<T>;
  /**
   * Covers the window with the loader until the returned loader is closed, for work whose end the caller learns of, such
   * as an answer from a server. The loader can offer *Cancel*.
   */
  cover(message: string, options?: LoaderOptions): Loader;
  /**
   * A module's entries in the File menu. `items` is asked each time the menu
   * opens, so an entry can name the model's state; `run` runs one, its failure
   * reported. Returns what takes the entries away.
   */
  addFileMenu(moduleId: string, items: () => ModuleMenuItem[], run: (itemId: string) => Promise<void>): () => void;
  /** The modules File › Settings… switches, and what switches one. */
  setModuleSwitches(list: () => ModuleSwitch[], toggle: (id: string, on: boolean) => Promise<void>): void;
  /**
   * Switches la-gram's *Annotations* module on or off (Req 3.50).
   *
   * While the module is off, no canvas draws annotations or highlights, and the interface offers no action on them.
   * The model is not changed. If the open model has annotations, a notice says once that they are not drawn.
   *
   * @param offered Whether a user can switch the module on, which is the default. Pass `false` when the deployment
   *   makes the module unavailable. The notice is then never shown. Until the first call the interface does not know
   *   whether the module is offered, so it shows no notice before then, even when `MountOptions.annotations` started
   *   it with the module off.
   */
  setAnnotations(on: boolean, offered?: boolean): void;
  /** What the Metamodels menu offers where a user has not chosen (Req 19.8): the deployment's, else la-gram's own. */
  setOfferedMetamodels(offered: OfferedMetamodels): void;
  /** A part's own section of File › Settings…. Returns what takes it away. */
  addSettingsSection(section: SettingsSection): () => void;
  /**
   * Asked before Model settings moves the model's IRIs into another namespace,
   * after the room's own question: a module says what the move means to it —
   * Git, of a model saved to a repository. `false` from any keeps the model as
   * it is. Returns what takes it away.
   */
  addNamespaceCheck(check: (move: NamespaceMoveRequest) => Promise<boolean>): () => void;
  /**
   * What a module shows of the model in Model settings, after its name and namespace — Git, where the model is
   * kept and the account its edits are recorded under (Req 18.30): read-only fields, asked for each time the
   * dialog opens; nothing a module gives is applied. Returns what takes them away.
   */
  addModelSettingsInfo(fields: (modelIri: string) => FormField[]): () => void;
  /**
   * A module's tab in the bottom panel, after la-gram's own: `element` is shown
   * in it. Returns what shows it, sets its badge, and takes it away.
   */
  addBottomTab(tab: { id: string; label: string; element: HTMLElement }): BottomTabHandle;
  /** A concept as the model tree and the Validation tab name it: its name, its type in words. */
  describeConcept(iri: string): FocusDescription;
  /** A property as the Properties tab names it (`Name`, `Documentation`). */
  propertyName(predicate: string): string;
  /** A class as the palette and the model tree name it (`Application Component`). */
  typeName(iri: string): string;
  /**
   * A class and the classes above it, as the loaded metamodels and the model say: what a change's words need to
   * name a concept by its type, never by a class it is typed with beside it (the kernel's `DiffWords`).
   */
  classesAbove(iri: string): readonly string[];
  /**
   * The bound file's Git history for the History tab (Task 21): `source` gives
   * it for a model, `undefined` for one not bound. Returns what takes it away.
   */
  setGitHistory(source: (modelIri: string) => HistoryGitSource | undefined): () => void;
  /** Refresh every panel from the store. */
  refresh(): void;
  /** Detach listeners and remove the shell from the document. */
  dispose(): void;
}

/** A move Model settings is about to make ({@link MountedUi.addNamespaceCheck}). */
export interface NamespaceMoveRequest {
  /** The model, by its IRI before the move. */
  modelIri: string;
  /** Its namespace now. */
  from: string;
  /** The namespace its IRIs move into. */
  to: string;
}

/** A module's tab of the bottom panel ({@link MountedUi.addBottomTab}). */
export interface BottomTabHandle {
  /** Open it, unfolding the panel. */
  show(): void;
  /** A small count on it; none for `undefined`. `said` is what assistive technology reads for it (WB-14). */
  setBadge(text: string | undefined, said?: string): void;
  /** Take it away (another tab opens if it was open). */
  remove(): void;
}

/** A part's section of File › Settings… ({@link MountedUi.addSettingsSection}, Req 19.5). */
export interface SettingsSection {
  id: string;
  title: string;
  /** A line under the title. */
  detail?: string;
  /** A filter box at the top of the section's tab, with this placeholder: for a long list (Req 6.13). */
  filter?: string;
  /**
   * The section's fields with their current values, asked each time the dialog
   * opens; a field the deployment sets is `disabled` (Req 19.6).
   */
  fields(): FormField[] | Promise<FormField[]>;
  /** The problem with the section's values, or `null`. */
  validate?(values: FormValues): string | null;
  /** Keep the section's values (its own fields, by their own names). */
  apply(values: FormValues): Promise<void> | void;
}

/** An entry a module puts in the File menu ({@link MountedUi.addFileMenu}). */
export interface ModuleMenuItem {
  id: string;
  label: string;
  hint?: string;
  /** Beside Open or beside Save. */
  section: 'open' | 'save';
  /** The module's submenu after Save, which holds it instead (*Git ▸*). */
  submenu?: FileSubmenu;
}

/** Options for {@link mountUi}. */
export interface MountOptions {
  /** Dialog implementation; the DOM one by default, scripted in tests. */
  dialogs?: Dialogs;
  /** Pick a file to open; an `<input type=file>` by default. */
  pickFile?: (accept: string) => Promise<PickedFile | null>;
  /** Hand a file to the user; a download by default. */
  saveFile?: (content: string | Blob, fileName: string, mediaType: string) => Promise<void> | void;
  /** Start with the RDF panel open (`?rdf=1`). Hidden by default. */
  rdfOpen?: boolean;
  /** The host handles the draft, model files and metamodel pins. */
  editingSession?: boolean;
  /** Preferred language for RDF labels from the host. */
  language?: string;
  /** Whether la-gram's *Annotations* module is on when the interface starts. The default is on (Req 3.50). */
  annotations?: boolean;
}

const sessionFileCommands = new Set<ToolbarCommand>([
  'new-model', 'open-model', 'import-archimate', 'export-archimate', 'save', 'save-no-geometry', 'model-settings', 'rename-model',
  'add-metamodel', 'switch-metamodel', 'unload-metamodel', 'load-metamodel-iri', 'upload-asset', 'forget-uploads', 'share',
  'room-details', 'copy-room-address', 'leave-room', 'delete-room',
]);

/** Let the user pick a file with a hidden input. */
function defaultPickFile(accept: string): Promise<PickedFile | null> {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = accept;
    input.style.display = 'none';
    input.addEventListener('change', async () => {
      const file = input.files?.[0];
      input.remove();
      if (!file) return resolve(null);
      const bytes = new Uint8Array(await file.arrayBuffer());
      resolve({ name: file.name, text: new TextDecoder().decode(bytes), bytes });
    });
    input.addEventListener('cancel', () => {
      input.remove();
      resolve(null);
    });
    document.body.append(input);
    input.click();
  });
}

/** Download a file. */
function defaultSaveFile(content: string | Blob, fileName: string, mediaType: string): void {
  const blob = typeof content === 'string' ? new Blob([content], { type: `${mediaType};charset=utf-8` }) : content;
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** The element that has the focus, through the shadow roots it is in. */
function deepActiveElement(): HTMLElement | undefined {
  let active: Element | null = globalThis.document?.activeElement ?? null;
  while (active?.shadowRoot?.activeElement) active = active.shadowRoot.activeElement;
  return active instanceof HTMLElement && active !== document.body ? active : undefined;
}

/**
 * Create every panel, wire it to the App's components, and mount it into an
 * `<app-shell>` under `root`.
 */
export function mountUi(app: App, root: HTMLElement, options: MountOptions = {}): MountedUi {
  /** The page's own title (index.html's), put back when the UI is taken down. */
  const pageTitle = globalThis.document?.title ?? '';
  const {
    eventBus,
    store,
    validator,
    elementManager,
    relationshipManager,
    viewManager,
    viewpointManager,
    paletteGenerator,
  } = app.components;
  const dialogs = options.dialogs ?? domDialogs;
  const pickFile = options.pickFile ?? defaultPickFile;
  // Icons of an uploaded notation are drawn from the uploaded images (Req 1.17).
  setUploadedIcons((iri) => app.uploads.iconFor(iri));
  const saveFile = options.saveFile ?? defaultSaveFile;
  const session = app.session;

  // ── Shell ────────────────────────────────────────────────────────────
  // `eventBus` must be assigned before the shell connects, because
  // AppShell.connectedCallback subscribes to whatever bus it holds at
  // that moment. Detaching and re-appending an existing shell re-runs
  // connectedCallback so the subscription targets the App's bus.
  const existing = root.querySelector('app-shell') as AppShell | null;
  const shell: AppShell = existing ?? document.createElement('app-shell');
  shell.remove();
  shell.eventBus = eventBus;
  // The editing session keeps its arrangement apart from la-gram's own (Req 11.16): set before the workbench is first
  // asked anything, when the shell makes its dock and reads the arrangement.
  if (options.editingSession) shell.arrangementKey = SESSION_ARRANGEMENT_KEY;
  // The panels are shown, folded and maximized through the workbench, by their ids, never through how the shell lays
  // them out (WB-DD-3). The shell stays the element the panels are appended to.
  const workbench: Workbench = shell;
  // The arrangement kept could not be restored: the default was put in its place, and that is said once (WB-7).
  if (workbench.restoreFailed) {
    dialogs.toast('The panels were put back as they are at first: the arrangement kept could not be restored.', 'info');
  }
  /** What stops each listener to the workbench, when the UI is taken down. */
  const workbenchListeners: Array<() => void> = [];

  // The class hierarchy changes with the loaded metamodels; both closures are
  // rebuilt on `metamodel-loaded`.
  let closure: TypeClosure = typeClosure(store);
  // The model's contents for the tree, the RDF panel and the Graph tab, kept up
  // to date by the store's changes rather than read whole after each (Task 22).
  const contentsIndex = new ModelContentsIndex(store, () => closure);
  const stopIndexing = (store as Partial<ObservableRdfStore>).subscribe?.((change) => contentsIndex.note(change));
  // The loaded metamodels say which properties can have only one value. Undo and redo give those no second one.
  if (store instanceof ObservableRdfStore) setValueLimits(store, () => app.singleValued());
  // A folder with no name shown as *Untitled 2*, not by its IRI (AX-37).
  const modelContents = () => withUntitledFolders(store, contentsIndex.contents(viewManager.getViews()));
  let classClosure: ClassClosure = buildClassClosure(store);
  const closureLookup: ClassClosure = (typeIri) => classClosure(typeIri);
  // The types a model keeps itself are in the class hierarchy too (key design decision 99): one declared or taken
  // away — a file imported or opened, another model, a collaborator's change — leaves both closures and the palette
  // as they were made when the metamodel loaded. Noted as the model changes, and followed before what is drawn next
  // (`followOwnTypes`): the palette reads the whole store, too much for every change (Task 22).
  let ownTypesChanged = false;
  const stopTypeWatch = (store as Partial<ObservableRdfStore>).subscribe?.((change) => {
    const declares = (q: Quad) => q.predicate.value === IRI.subClassOf;
    if (change.added.some(declares) || change.removed.some(declares)) ownTypesChanged = true;
  });

  const describe = (iri: string) => describeCanvasConcept(store, iri, closure, options.language);

  // ── Top: app toolbar ─────────────────────────────────────────────────
  const appToolbar = document.createElement('app-toolbar');
  appToolbar.slot = 'toolbar';
  appToolbar.editingSession = options.editingSession ?? false;
  // la-gram's documentation: the published one, the release's or the alpha's, wherever la-gram runs. The
  // licences file is the build's own, beside the web app; the desktop app has no site, so the published one.
  appToolbar.channel = BUILD.channel ?? '';
  const appBase = isElectronEnvironment() ? undefined : document.baseURI;
  // The bundled catalogue, then the published one (App.loadCatalogue); what the menu offers of it is worked out again
  // as each arrives (Req 19.8, below).
  appToolbar.catalogue = [];
  let catalogueArrived = (entries: CatalogueEntry[]): void => {
    appToolbar.catalogue = entries;
  };
  if (!options.editingSession) {
    void app.loadCatalogue((entries) => catalogueArrived(entries));
  }

  // ── Right: palette ───────────────────────────────────────────────────
  const palettePanel = document.createElement('palette-panel');
  palettePanel.slot = 'palette';
  palettePanel.palette = emptyPalette();

  // ── Left: model tree ─────────────────────────────────────────────────
  const modelExplorer = document.createElement('model-explorer');
  modelExplorer.slot = 'explorer';

  // ── Bottom, "Properties" tab: property panel ─────────────────────────
  // No element manager: edits travel as events to the App, which tags text
  // with its language — the one place that knows the shapes want it.
  const propertyPanel = document.createElement('property-panel');
  propertyPanel.slot = 'properties';
  // *Suggested for ‹type›* is a module, off unless switched on (Req 3.36): the app's switchboard turns it on.
  propertyPanel.suggestions = false;
  propertyPanel.rdfStore = store;
  propertyPanel.nameOf = (iri) => (hasLabel(store, iri) ? labelOf(store, iri) : undefined);
  propertyPanel.shapesGraph = app.shapesGraph();
  // The value of a link added there is picked from the model's concepts, by name.
  propertyPanel.concepts = () => {
    const contents = modelContents();
    const byName = new Intl.Collator('en').compare;
    const named = <T extends { label: string }>(list: readonly T[]) => [...list].sort((a, b) => byName(a.label, b.label));
    return [
      ...named(contents.elements).map((c) => ({ iri: c.iri, label: c.label, detail: c.typeLabel, groupLabel: 'Elements' })),
      ...named(contents.relationships).map((r) => ({ iri: r.iri, label: r.label, detail: r.typeLabel, groupLabel: 'Relationships' })),
      // A view with no name by the end of its IRI, as the tree lists it.
      ...named(contents.views).map((v) => ({ iri: v.iri, label: v.label || localNameOf(v.iri), detail: 'View', groupLabel: 'Views' })),
    ];
  };

  // ── Centre: the views — any number of panes, in a dock of their own (Req 24, WB-DD-14) ──
  const canvasArea = document.createElement('div');
  canvasArea.slot = 'canvas';
  canvasArea.className = 'la-canvas-area';

  // The global tools (connect / lasso / hand) live in this strip rather than
  // in diagram-js's own in-canvas palette, which would duplicate the sidebar.
  // One strip over every pane: it acts on the pane in use (WB-25).
  const canvasToolbar = document.createElement('canvas-toolbar');

  // The palette drives the closure-aware domain/range matching on the context
  // pad, so it has to be readable as it changes.
  let currentPalette: PaletteDefinition = emptyPalette();
  // How a type looks outside the canvas — the Graph tab, a new view's sizes —
  // read the way the canvas reads it: the palette entry, else the palette's
  // notation index (Req 2.16). Updated wherever `currentPalette` is.
  const lookStyles = new NotationStyleRegistry(currentPalette);
  // A type's label in the catalog and matrix views, as the palette shows it.
  const typeLabelOf = (typeIri: string): string => lookStyles.labelFor(typeIri) ?? labelOf(store, typeIri);
  // Their membership changed (an element added to or taken out of the view).
  const onViewMembersChange = (e: Event): void => {
    eventBus.emit('views-changed', { viewIri: (e as CustomEvent<{ viewIri: string }>).detail.viewIri });
  };

  // What label expressions read (core-vis 0.7's arch-vis:labelExpression): the model's
  // statements, names, type names, and the prefixes the vocabularies in use declare —
  // worked out again only when the model or the metamodels change, not for every label.
  let labelPrefixes: ReturnType<typeof app.modelIO.collectPrefixes> | undefined;
  const forgetLabelPrefixes = (): void => {
    labelPrefixes = undefined;
  };
  const labelSource = canvasLabelSource(
    store,
    describe,
    () => (labelPrefixes ??= app.modelIO.collectPrefixes(session.modelIri)),
    () => app.activePresentationContext(),
    options.language,
  );
  eventBus.on('model-changed', forgetLabelPrefixes);
  eventBus.on('metamodel-loaded', forgetLabelPrefixes);


  /**
   * A pane of the views (Req 24): the view it shows — a diagram on its own canvas, a catalogue, a matrix — and its own
   * history of views; its tab in the views' dock names it (WB-20). Made when opened and destroyed when closed (split
   * view's SV-DD-4).
   */
  interface Pane {
    /** Its panel's id in the views' dock, and its slot's name (WB-DD-14). */
    id: string;
    element: HTMLElement;
    /** The diagram's host, handed to diagram-js. */
    host: HTMLElement;
    canvas: DiagramCanvas;
    catalog: CatalogView;
    matrix: MatrixView;
    kind: CanvasViewKind;
    /** The view it shows. */
    viewIri: string | undefined;
    /** Its visits, for Back and Forward: each opening is one, and the view it leaves keeps where it was. */
    history: ViewHistory;
    /**
     * Whether its view is drawn in it. One brought back with its model, or moved to another namespace, while not shown
     * is drawn when it is shown (Req 24.14, VT-DD-12).
     */
    drawn: boolean;
    /** Whether the model changed while it was not shown: it is brought up to date when it is (VT-DD-12). */
    stale: boolean;
    /** Its view being drawn under the loader: what showing it again waits for, rather than drawing it twice. */
    drawing: Promise<void> | undefined;
    /**
     * The concept to select in a tab opened behind the tab in use by a link under *Appears in views*. It is selected once,
     * when the tab is first opened (Req 24.15). `undefined` for any other tab, and once the concept has been selected.
     */
    toSelect: string | undefined;
    dispose(): void;
  }

  /** A pane's id, its panel's in the views' dock: new for each pane made, and a kept pane's own when restored (WB-23). */
  const newPaneId = (): string => `pane-${globalThis.crypto?.randomUUID?.().slice(0, 8) ?? Math.random().toString(36).slice(2, 10)}`;

  /** Returns what the catalogs name their columns and values from: the same as the Properties tab (Req 12.5). */
  const catalogNaming = (): CatalogNaming => {
    let prefixes: ReturnType<typeof app.modelIO.collectPrefixes> | undefined;
    return {
      shapesOf: propertyShapes(store, app.shapesGraph(), propertyPanel.nameOf),
      nameOf: propertyPanel.nameOf,
      curieOf: (iri) => curieOf(iri, (prefixes ??= app.modelIO.collectPrefixes(session.modelIri))),
    };
  };

  const makePane = (id = newPaneId()): Pane => {
    const element = document.createElement('div');
    element.className = 'la-pane';

    const host = document.createElement('div');
    host.className = 'la-diagram-host';

    const catalog = document.createElement('catalog-view');
    catalog.rdfStore = store;
    catalog.viewManager = viewManager;
    catalog.typeLabelOf = typeLabelOf;
    catalog.classesAbove = (iri) => closure(iri);
    catalog.naming = catalogNaming;
    catalog.exportCsv = () => runCommand({ command: 'export-csv' });
    catalog.importCsv = () => runCommand({ command: 'import-csv' });
    catalog.hidden = true;
    catalog.addEventListener('view-members-change', onViewMembersChange);
    catalog.addEventListener('catalog-select', (e) => onCatalogSelect(e));

    const matrix = document.createElement('matrix-view');
    matrix.rdfStore = store;
    matrix.viewManager = viewManager;
    matrix.typeLabelOf = typeLabelOf;
    matrix.classesAbove = (iri) => closure(iri);
    matrix.hidden = true;
    matrix.addEventListener('view-members-change', onViewMembersChange);

    element.append(host, catalog, matrix);
    // Linked.Archi's mark at the diagram's bottom right, over it, not in it (Req 15.16): hidden with the host while the
    // pane shows a catalog or a matrix, and never in an export, drawn from the diagram's SVG.
    host.append(document.createElement('linked-archi-mark'));

    const canvas: DiagramCanvas = new DiagramCanvas({
      container: host,
      eventBus,
      // The diagram changed under an open search: the find bar's count anew (Req 23.5).
      onSearchUpdated: (state) => {
        if (canvas === diagramCanvas) showCanvasSearch(state);
      },
      findBarArea: () => (canvasFind.hidden ? undefined : canvasFind.getBoundingClientRect()),
      elementManager,
      relationshipManager,
      paletteDefinition: currentPalette,
      modelIri: session.modelIri ?? DEFAULT_MODEL_IRI,
      classClosure: closureLookup,
      rdfStore: store,
      viewManager,
      ...(store instanceof ObservableRdfStore ? { changeStore: store } : {}),
      describeElement: describe,
      confirmDeleteFromModel: (request: DeleteFromModelRequest) => confirmModelDelete(request),
      confirmRetypeElement: (request: RetypeElementRequest) =>
        dialogs.confirm(
          `Change ${request.label} to ${request.toLabel}?`,
          request.notPermitted.length === 1
            ? `One of its relationships is not permitted between a ${request.toLabel} and the other end. It is kept, and validation will flag it until it is changed or deleted.`
            : `${request.notPermitted.length} of its relationships are not permitted between a ${request.toLabel} and the other end. They are kept, and validation will flag them until they are changed or deleted.`,
          { confirmLabel: 'Change type', details: request.notPermitted },
        ),
      confirmDrawRelationships: (question: DrawRelationshipsQuestion) => confirmDrawRelationships(question),
      onContextAction: (action, iri, overlay) => onCanvasContextAction(action, iri, overlay),
      canMoveToFolder: () => hasFolders(modelContents()),
      onToolChanged: (tool) => {
        if (canvas === diagramCanvas) canvasToolbar.activeTool = tool ?? undefined;
      },
      onNotice: (message, level) => dialogs.toast(message, level),
      onPastedInto: (overlays) => overlays.forEach((overlay) => showOverlay(overlay)),
      nameOfHeld: (iri) => heldName(iri),
      // Copy and paste on the canvas: where a copy comes from, its Turtle's prefixes, and what to do with
      // elements of types no loaded metamodel defines, pasted from another model.
      clipboard: {
        source: () => {
          const own = session.namespace();
          return { ...(own ? { namespace: own.namespace } : {}), metamodelIris: session.metamodelIris(), ...(BUILD.version ? { version: BUILD.version } : {}) };
        },
        prefixes: () => app.modelIO.collectPrefixes(session.modelIri),
        chooseUnknownTypes: async (typeIris) => {
          const names = typeIris.map((iri) => typeLabelOf(iri) || localNameOf(iri)).join(', ');
          const answer = await dialogs.choose(`Paste elements of types this model does not define?`, [
            { value: 'keep', label: 'Paste them, unclassified', detail: `No loaded metamodel defines ${names}.` },
            { value: 'skip', label: 'Leave them out', detail: 'With the relationships that end on them.' },
          ]);
          return answer === 'keep' || answer === 'skip' ? answer : null;
        },
      },

    });
    canvas.labelSource = labelSource;

    // Showing, hiding or resizing a side panel, or the divider moved, resizes the canvas; diagram-js caches the
    // viewbox size (zoom-to-fit, scrolling) until told.
    const resize =
      typeof ResizeObserver !== 'undefined'
        ? new ResizeObserver(() => (canvas.getDiagram()?.get('canvas') as { resized(): void } | undefined)?.resized())
        : undefined;
    resize?.observe(host);

    // A cell edited in place (Req 12.6), written as the Properties tab's edits are: that value replaced, the others
    // left. A step on the pane's own canvas, which keeps the catalog's steps while the pane shows it — whichever pane
    // is in use as the cell is left — so that undo in the catalog's tab takes it back, as a diagram's tab takes back
    // its own. A custom property's empty cell: a pair of its name added, its value written as its column's are.
    const onCatalogEdit = (e: Event): void => {
      const edit = (e as CustomEvent<CatalogEditDetail>).detail;
      changeProperties(edit.elementIri, () => writeCatalogEdit(edit), canvas);
    };
    catalog.addEventListener('catalog-edit', onCatalogEdit);
    // The elements of a type added to the catalog, or one taken out: a step on its tab's canvas, as an edit is.
    catalog.record = (apply) => canvas.recordChange(apply);
    // Taking an element out of a catalog is its *Delete from view*, which the lock holds (Req 7.9).
    catalog.mayRemove = (iri) => !canvas.lockRefuses([iri]);

    const pane: Pane = {
      id,
      element,
      host,
      canvas,
      catalog,
      matrix,
      kind: 'diagram',
      viewIri: undefined,
      history: new ViewHistory((iri) => Boolean(viewManager.getView?.(iri))),
      drawn: false,
      stale: false,
      drawing: undefined,
      toSelect: undefined,
      dispose: () => {
        // The tab can close while a cell is being edited, for example because somebody else deletes the catalog.
        catalog.saveEdit();
        resize?.disconnect();
        element.removeEventListener('pointerdown', onPress, true);
        element.removeEventListener('focusin', onPress);
        catalog.removeEventListener('view-members-change', onViewMembersChange);
        catalog.removeEventListener('catalog-edit', onCatalogEdit);
        matrix.removeEventListener('view-members-change', onViewMembersChange);
        canvas.destroy();
        element.remove();
      },
    };
    // Pressed or focused, the pane is the one in use (SV-3) — before diagram-js sees the press.
    const onPress = (): void => usePane(pane);
    element.addEventListener('pointerdown', onPress, true);
    element.addEventListener('focusin', onPress);
    return pane;
  };

  const firstPane = makePane();
  /** The panes, in the order they were opened; one unless split. */
  const panes: Pane[] = [firstPane];
  /** The panes put in use, the last first: the pane in use closed, the one used before it is put in use (WB-21). */
  let used: Pane[] = [firstPane];
  /** The pane in use (SV-3): what everything that acts on the open view acts on. */
  let pane = firstPane;
  /**
   * The pane in use, and the last tab opened behind from it (`openBehind`): the next one opened behind goes after that
   * one. Forgotten once another pane is put in use.
   */
  let behind: { from: Pane; last: Pane } | undefined;
  // The pane in use's parts, under the names the rest of this file has always used.
  let canvasHost = firstPane.host;
  let catalogView = firstPane.catalog;
  let matrixView = firstPane.matrix;
  let diagramCanvas = firstPane.canvas;
  let viewHistory = firstPane.history;
  // The views' dock (WB-DD-14), under the canvas toolbar, which stays one over every pane (WB-25).
  const views = new LaViews();
  if (options.editingSession) views.recordKey = SESSION_VIEWS_KEY;
  canvasArea.append(canvasToolbar, views);
  views.addPane(firstPane.id, firstPane.element, { title: '' });
  const paneById = (id: string): Pane | undefined => panes.find((p) => p.id === id);
  // A pane's tab pressed, or a pane dropped: in use (SV-3). Its ×: closed (WB-20).
  const onPaneUse = (e: Event): void => {
    const p = paneById((e as CustomEvent<{ id: string }>).detail.id);
    if (p) usePane(p);
  };
  const onPaneClose = (e: Event): void => {
    const p = paneById((e as CustomEvent<{ id: string }>).detail.id);
    if (p) closePane(p);
  };
  views.addEventListener('pane-use', onPaneUse);
  views.addEventListener('pane-close', onPaneClose);

  // ── ＋ after each place's tabs: the list of views (Req 24.11, VT-DD-3) ──
  /** The list open under a ＋, if any: one at a time. */
  let viewList: LaViewList | undefined;
  const onViewList = (e: Event): void => {
    const { place, anchor } = (e as CustomEvent<ViewListRequest>).detail;
    const shown = viewList;
    if (shown) {
      // ＋ pressed again closes its list, as a toggle; another place's ＋ opens that place's.
      const again = shown.anchor === anchor;
      shown.close(again);
      if (again) return;
    }
    const list = document.createElement('la-view-list');
    list.views = viewManager.getViews().map(({ iri, label, type }) => ({ iri, label, type }));
    list.here = new Set(views.panesOf(place).flatMap((id) => paneById(id)?.viewIri ?? []));
    list.addEventListener('view-list-choose', (c) => void chooseFromList(place, (c as CustomEvent<ViewListChoice>).detail));
    list.addEventListener('view-list-closed', () => {
      if (viewList === list) viewList = undefined;
    });
    viewList = list;
    list.open(anchor);
  };
  /** A view chosen from a place's list opens there; a kind of view, made, opens in a new tab there (Req 24.11). */
  const chooseFromList = async (place: string, choice: ViewListChoice): Promise<void> => {
    if ('viewIri' in choice) await openInPlace(choice.viewIri, place);
    else await newView(choice.kind, undefined, place);
  };
  views.addEventListener('view-list', onViewList);
  /** The places changed — a tab dragged out to an edge, or among another place's tabs: whether the views are split. */
  const onPlacesChange = (): void => {
    showPanes();
    syncSelectionMarks();
  };
  views.addEventListener('places-change', onPlacesChange);

  // ── The views full screen (Req 24.16, VT-DD-23) ──────────────────────
  /**
   * Full screen asked for from a place's tabs — double-clicked, or its ⤢ — or ended by its ⤡: the views maximized over
   * the workspace, as the workbench maximizes a panel, then that place shown alone among them; or put back. Esc, a side
   * panel shown or hidden, or a panel maximized put them back as they put back a maximized panel (Req 11.6).
   */
  const onFullScreen = (e: Event): void => {
    const { place } = (e as CustomEvent<FullScreenRequest>).detail;
    if (place === undefined) {
      workbench.restore();
      return;
    }
    workbench.maximize('views');
    views.showAlone(place);
  };
  views.addEventListener('full-screen', onFullScreen);
  // The views' dock follows the workbench, whatever put the views back: full screen while they are maximized.
  views.fullScreen = workbench.isMaximized('views');
  workbenchListeners.push(
    workbench.onDidChange((change) => {
      if (change.type === 'maximized') views.fullScreen = workbench.isMaximized('views');
    }),
  );
  /** Each pane's canvas: what is said to every canvas — the palette, the switches, markers — is said to each. */
  const eachCanvas = (act: (canvas: DiagramCanvas) => void): void => {
    for (const p of panes) act(p.canvas);
  };

  // ── A drag carried into another pane (Req 24.10) ─────────────────────
  //
  // A palette entry, a toolbar figure or a tree row dragged — or placements moved — over a pane not in use: that pane
  // is put in use and the drag goes on in it, as if begun there. diagram-js keeps a drag to the diagram it began on, out
  // of whose reach another pane's diagram lies: the drag is ended on the one and begun again on the other.
  /** A drag that the pane in use, showing a catalog or a matrix, could not begin: begun on the first diagram reached. */
  let unstarted: CarriedDrag | undefined;
  const onPanesMouseMove = (e: MouseEvent): void => {
    const path = e.composedPath();
    const over = panes.find((p) => p !== pane && p.kind === 'diagram' && p.viewIri && path.includes(p.host));
    const carried = over ? (unstarted ?? diagramCanvas.carriedDrag()) : undefined;
    if (!over || !carried) return;
    const from = diagramCanvas;
    unstarted = undefined;
    // In use first, so that what ending the drag gives back there — the selection it had — is not said to the panels.
    usePane(over);
    from.cancelDrag();
    diagramCanvas.carryOn(carried, e);
  };
  /** Let go, pressed again, or Esc: a drag not begun is over, as diagram-js ends one. */
  const forgetUnstarted = (e: Event): void => {
    if (e.type !== 'keyup' || (e as KeyboardEvent).key === 'Escape') unstarted = undefined;
  };
  const ENDING_UNSTARTED = ['mousedown', 'mouseup', 'keyup'] as const;
  views.addEventListener('mousemove', onPanesMouseMove);
  for (const type of ENDING_UNSTARTED) document.addEventListener(type, forgetUnstarted, true);

  // ── Bottom, "Validation" and "SPARQL Query" tabs ─────────────────────
  const validationPanel = document.createElement('validation-panel');
  validationPanel.slot = 'validation';
  validationPanel.validator = validator;
  validationPanel.labelFor = (iri) => labelOf(store, iri);
  // As the tree lists it: a relationship without a name by its ends, an element without one as unnamed.
  const describeAsListed = (iri: string): { name: string; type?: string; unnamed?: boolean } => {
    const concept = contentsIndex.concept(iri);
    if (!concept) {
      const view = viewManager.getView?.(iri);
      return view ? { name: view.label || 'Untitled view', type: 'View' } : { name: labelOf(store, iri) };
    }
    if (concept.kind === 'model') return { name: concept.summary.label, type: 'Model' };
    const unnamed = concept.kind !== 'relationship' && !hasLabel(store, iri);
    return { name: unnamed ? 'Unnamed' : concept.summary.label, type: concept.summary.typeLabel, ...(unnamed ? { unnamed } : {}) };
  };
  validationPanel.describe = describeAsListed;

  /**
   * The name that a refusal gives something that somebody else in the room has selected (Req 7.9), as the model tree
   * lists it: a relationship without a name by its ends, a view by its name. An element without a name, a figure and
   * a reference to a view have no name, and the refusal then says that something is selected.
   */
  const heldName = (iri: string): string | undefined => {
    const concept = contentsIndex.concept(iri);
    if (concept?.kind === 'relationship') return concept.summary.label;
    if (concept) return hasLabel(store, iri) ? concept.summary.label : undefined;
    return viewManager.getView?.(iri)?.label || undefined;
  };
  /**
   * Tells the person that an action changes nothing, because somebody else in the room has these selected (Req 7.9).
   *
   * @returns Whether there was anything to tell. `true` means that the action must not go on.
   */
  const lockRefuses = (held: readonly Held[]): boolean => {
    if (held.length > 0) dialogs.toast(refusal(held, heldName), 'warning');
    return held.length > 0;
  };
  /**
   * What somebody else in the room has selected and the deletion of a view would delete: the view, the references to
   * it in other views, and the relationships that it is an end of. What is drawn in the view is not counted. Whoever
   * has something selected there has the view open, and *Delete view* asks about the people who have it open.
   */
  const heldWithView = (viewIri: string): Held[] => {
    const quads = viewManager.collectViewQuads(viewIri);
    const drawnInIt = new Set(quads.filter((q) => q.predicate.value === IRI.visView && q.object.value === viewIri).map((q) => q.subject.value));
    return heldAmongDeleted(locksOfOthers, quads).filter((held) => !drawnInIt.has(held.iri));
  };
  validationPanel.fieldNameFor = (predicate) => fieldName(predicate, undefined, propertyPanel.nameOf);
  // No data graph: the panel shows the app's reports (`validation-updated`), and
  // a copy of every graph would only be held in memory (Task 22).
  validationPanel.shapesGraph = app.shapesGraph();
  // An app started with validation off says so (Req 6.16), or one whose model is past the limit (Req 6.17).
  const heldAtStart = app.validationHeld;
  validationPanel.off = heldAtStart?.why === 'off';
  if (heldAtStart?.why === 'size') validationPanel.held = { triples: heldAtStart.triples, limit: heldAtStart.limit };

  const sparqlEditor = document.createElement('sparql-editor');
  sparqlEditor.slot = 'sparql';
  sparqlEditor.rdfStore = store;

  const graphPanel = document.createElement('graph-panel');
  graphPanel.slot = 'graph';

  // ── Bottom, "History" tab: the model's commits ───────────────────────
  const historyPanel = document.createElement('history-panel');
  historyPanel.slot = 'history';
  const versionHistory = new VersionHistory(store, options.editingSession
    ? new MemoryVersionStore()
    : createVersionStore(scopedName('la-gram-history')));
  const typeGuidePanel = document.createElement('type-guide-panel');
  typeGuidePanel.slot = 'guide';

  // ── Far right: the model as RDF ──────────────────────────────────────
  // Hidden by default; the toolbar's "RDF" toggles it. It serializes through
  // the same path as Save — the whole model, or the open view's or the
  // selection's statements written the same way — and it does no work at all
  // while hidden.
  /** What the RDF panel shows, and what it downloads, for a scope. */
  const rdfContent = (request: RdfPanelRequest): RdfPanelContent & { fileName?: string; mediaType?: string } => {
    const { format, profile, scope, selectedIris } = request;
    if (scope === 'model') {
      const contents = modelContents();
      return {
        text: app.saveModel(format, profile, { provenance: request.provenance }).text,
        stats: {
          elements: contents.elements.length + contents.unclassified.length,
          relationships: contents.relationships.length,
          views: contents.views.length,
          triples: modelQuads(store).length,
        },
      };
    }
    const viewIri = session.activeViewIri;
    const iris = scope === 'view' ? (viewIri ? [viewIri] : []) : selectedIris;
    if (iris.length === 0) return { text: '' };
    const all = scope === 'view' ? viewStatements(store, iris[0]!) : conceptStatements(store, iris, viewIri);
    // Without geometry, what Save would leave out is left out here too — and from the count; without
    // provenance, the provenance.
    // Partitioned as the whole model would be: which resources are folders and former names is the store's to say.
    const parts = partitionModel(all, session.modelIri, storePartitionContext(store));
    const left = new Set([...(profile === 'no-geometry' ? parts.views : []), ...(request.provenance === false ? parts.provenance : [])]);
    const quads = left.size > 0 ? all.filter((q) => !left.has(q)) : all;
    const contents = modelContents();
    const subjects = new Set(quads.map((q) => q.subject.value));
    const count = (list: Array<{ iri: string }>) => list.filter((c) => subjects.has(c.iri)).length;
    const caption = iris.length === 1 ? labelOf(store, iris[0]!) : `${iris.length} selected`;
    const info = formatInfo(format);
    return {
      text: quads.length > 0 ? app.modelIO.serialize(session.modelIri, { format, quads }) : '',
      stats: {
        elements: count(contents.elements) + count(contents.unclassified),
        relationships: count(contents.relationships),
        views: count(contents.views),
        triples: quads.length,
      },
      caption,
      fileName: `${fileNameOf(iris.length === 1 ? caption : 'selection', 'rdf')}.${info.extension}`,
      mediaType: info.mediaType,
    };
  };
  const rdfPanel = document.createElement('rdf-panel');
  rdfPanel.slot = 'rdf';
  rdfPanel.source = rdfContent;

  // ── Attach to the document ───────────────────────────────────────────
  shell.append(appToolbar, modelExplorer, typeGuidePanel, canvasArea, propertyPanel, validationPanel, sparqlEditor, graphPanel, historyPanel, palettePanel, rdfPanel);
  root.appendChild(shell);

  // ── Model tree data ──────────────────────────────────────────────────
  const placedInView = (): ReadonlySet<string> => {
    const viewIri = session.activeViewIri;
    if (!viewIri || typeof viewManager.getNodes !== 'function') return new Set();
    // What the view shows, kept as its shapes move (Task 22).
    const placed = (viewManager as { placedIn?(viewIri: string): ReadonlySet<string> }).placedIn;
    if (placed) return placed.call(viewManager, viewIri);
    return new Set([
      ...viewManager.getNodes(viewIri).map((n) => n.elementIri),
      ...viewManager.getLinks(viewIri).map((l) => l.relationshipIri),
    ]);
  };
  modelExplorer.contentsProvider = modelContents;
  modelExplorer.placedProvider = placedInView;
  // An element's own picture for the presentation chosen, as its row's icon (core 0.5.0) — read once per element and
  // presentation while the model stays as it is (key design decision 67): the tree draws its rows again at every
  // selection, and each read crossed into Oxigraph, about 50 ms a click with a model of 350 000 triples. Over a store
  // that does not tell of every write, read each time.
  const treePictures = new Map<string, string | undefined>();
  let treePicturesFor: string | undefined;
  const watchedStore = store as Partial<ObservableRdfStore>;
  const stopPictureWatch = watchedStore.onEveryWrite?.(() => treePictures.clear());
  modelExplorer.pictureProvider = (iri) => {
    const context = app.activePresentationContext();
    if (!stopPictureWatch) return pictureOf(store, iri, context);
    if (context !== treePicturesFor) {
      treePictures.clear();
      treePicturesFor = context;
    }
    if (treePictures.has(iri)) return treePictures.get(iri);
    const picture = pictureOf(store, iri, context);
    treePictures.set(iri, picture);
    return picture;
  };
  modelExplorer.eventBus = eventBus;
  modelExplorer.activeViewIri = session.activeViewIri;
  // What the filter's conditions read of the model beyond the tree's rows (Req 10.19–10.20): a type ticked keeps its
  // kinds, by the loaded metamodels' hierarchy; *Show only* lists element types as the palette groups them.
  modelExplorer.filterFacts = {
    kindsOf: (typeIri) => closure(typeIri),
    inViews: () => conceptsInViews(store),
    properties: (concepts) => readConceptProperties(store, concepts, propertyPanel.nameOf),
    typeGroups: () => currentPalette.elementGroups,
  };

  // ── Selection routing ────────────────────────────────────────────────
  /**
   * A figure — a group, a shape, a note, a reference — in the open view, by its node: drawing, with no model element
   * behind it. Not a view's IRI, which keys the references to it there as an element's keys its boxes (VC-DD-1).
   */
  const figureOf = (iri: string) => {
    const viewIri = session.activeViewIri;
    const node = viewIri ? viewManager.getNode?.(viewIri, iri) : undefined;
    return node?.nodeIri === iri ? node.figure : undefined;
  };
  /** The view a reference in the open view opens, when the model has it: what selecting the reference selects (VC-1). */
  const referencedViewOf = (iri: string): string | undefined => {
    const figure = figureOf(iri);
    return figure?.kind === 'reference' && figure.view && viewManager.getView?.(figure.view) ? figure.view : undefined;
  };

  /** A line drawn from a figure, in the open view: the link standing for no relationship. */
  const connectorOf = (iri: string) => {
    const viewIri = session.activeViewIri;
    return viewIri ? viewManager.getLinks(viewIri).find((link) => link.linkIri === iri && link.connector) : undefined;
  };

  const analysisFor = (iri: string): PropertyAnalysis | undefined => {
    // A figure, or a line drawn from one, relates to nothing and appears in its one view.
    if (figureOf(iri) || connectorOf(iri)) return undefined;
    const info = describe(iri);
    if (!info) return undefined;
    const views = (typeof viewManager.viewsContaining === 'function' ? viewManager.viewsContaining(iri) : []).map((v) => ({
      iri: v,
      label: viewManager.getView?.(v)?.label || localNameOf(v),
    }));
    const rel = relationshipManager.getRelationship?.(iri);
    if (rel) {
      return {
        relationships: [],
        views,
        ends: {
          sourceIri: rel.sourceIri,
          sourceLabel: labelOf(store, rel.sourceIri),
          targetIri: rel.targetIri,
          targetLabel: labelOf(store, rel.targetIri),
        },
      };
    }
    const relationships = (relationshipManager.getRelationshipsOf?.(iri) ?? []).map((r) => {
      const out = r.sourceIri === iri;
      const other = out ? r.targetIri : r.sourceIri;
      return {
        iri: r.iri,
        direction: out ? ('out' as const) : ('in' as const),
        typeLabel: labelOf(store, r.classIri),
        otherIri: other,
        otherLabel: labelOf(store, other),
      };
    });
    return { relationships, views };
  };

  /** What an annotation's heading says beside its kind (AL-1): the name of its overlay; nothing for the diagram's. */
  const annotationOf = (overlay: string | undefined): Pick<PropertyHeading, 'annotation' | 'annotationNamed'> => {
    if (!overlay) return {};
    const overlays = overlaysOf(store);
    return { annotation: overlays.find((o) => o.iri === overlay)?.name ?? localNameOf(overlay), annotationNamed: overlays.length > 1 };
  };
  const headingFor = (iri: string): PropertyHeading => {
    // A line drawn from a figure: what it joins.
    const connector = connectorOf(iri);
    if (connector) {
      const endName = (nodeIri: string, conceptIri: string): string => {
        const figure = figureOf(nodeIri);
        if (figure) {
          const unnamed = { group: 'a group', note: 'a note', reference: 'a view reference', shape: 'a shape' } as const;
          return figure.text || unnamed[figure.kind];
        }
        return labelOf(store, conceptIri) || localNameOf(conceptIri);
      };
      return {
        kind: 'Line',
        ...annotationOf(connector.overlay),
        line: { from: endName(connector.sourceNodeIri, connector.sourceElementIri), to: endName(connector.targetNodeIri, connector.targetElementIri) },
      };
    }
    // A figure says what it is — no type to change, no model element.
    const figure = figureOf(iri);
    if (figure) {
      const kind = ({ group: 'Group', note: 'Note', reference: 'View reference', shape: 'Shape' } as const)[figure.kind];
      const { kind: figureKind, fillColor, lineColor, fontColor } = figure;
      const viewIri = session.activeViewIri;
      return {
        kind,
        ...annotationOf(viewIri ? viewManager.getNode?.(viewIri, iri)?.overlay : undefined),
        ...(figure.kind === 'shape' && figure.shapeType ? { typeLabel: humanize(localNameOf(figure.shapeType)) } : {}),
        // A reference says which view it opens — one the model does not have: one selected otherwise is its view's.
        ...(figure.kind === 'reference' && figure.view ? { typeLabel: labelOf(store, figure.view) || localNameOf(figure.view) } : {}),
        ...(figure.kind === 'reference' ? { reference: referenceHeading(figure.view, iri) } : {}),
        figure: { kind: figureKind, ...(fillColor ? { fillColor } : {}), ...(lineColor ? { lineColor } : {}), ...(fontColor ? { fontColor } : {}) },
      };
    }
    const types = statementsOf(store, namedNode(iri) as unknown as NamedNode, namedNode(NAMESPACES.rdf + 'type') as unknown as NamedNode).map((q) => q.object.value);
    // Headed as the model's list has it: by its type, never by a class it is typed with beside it (Req 2.28).
    const typeIri = conceptTypeAmong(types, closure);
    const all = new Set(types.flatMap((t) => closure(t)));
    const kind = types.includes(NAMESPACES.arch + 'Model')
      ? 'Model'
      : all.has(NAMESPACES.arch + 'View')
        ? 'View'
        : all.has(NAMESPACES.arch + 'QualifiedRelationship')
          ? 'Relationship'
          : 'Element';
    // A derived relationship: what derived it, from what, and whether it is confirmed.
    const details = kind === 'Relationship' ? derivationDetails(store, iri) : undefined;
    const derivation = details && {
      certainty: details.certainty,
      confirmed: details.confirmed,
      ...(details.rule ? { rule: localNameOf(details.rule) } : {}),
      premises: details.premises.map((premise) => ({ iri: premise, label: labelOf(store, premise) })),
    };
    const shown = derivation && !derivation.confirmed ? (derivation.certainty === 'valid' ? 'Derived relationship' : 'Potential relationship') : kind;
    // A view: the views holding a reference to it, read from its presence in them (`arch:inView`, VR-DD-8) — and,
    // selected by a reference to it on the canvas, that reference: its own text and *Opens* (VC-1, VC-DD-3).
    const referencedFrom = kind === 'View' ? referencingViews(iri) : [];
    const selectedReference = kind === 'View' ? diagramCanvas.selectedReference() : undefined;
    return {
      kind: shown,
      ...(typeIri ? { typeIri, typeLabel: labelOf(store, typeIri) } : {}),
      ...(derivation ? { derivation } : {}),
      ...(referencedFrom.length > 0 ? { referencedFrom } : {}),
      ...(selectedReference?.viewIri === iri ? { reference: referenceHeading(iri, selectedReference.nodeIri) } : {}),
    };
  };

  /**
   * What the panel says of a reference (VR-8): its node and its own text — its `skos:prefLabel`, an empty one too —
   * the view it opens, named when the model has it, and the model's views it can open instead: every one but the
   * view it is drawn in.
   */
  const referenceHeading = (viewIri: string | undefined, nodeIri: string): NonNullable<PropertyHeading['reference']> => {
    const opened = viewIri ? viewManager.getView?.(viewIri) : undefined;
    const holder = session.activeViewIri;
    const own = statementsOf(store, namedNode(nodeIri) as unknown as NamedNode, namedNode(NAMESPACES.skos + 'prefLabel') as unknown as NamedNode)
      .map((q) => q.object as { value: string; language?: string })[0];
    return {
      nodeIri,
      ...(own ? { text: own.value, ...(own.language ? { textLanguage: own.language } : {}) } : {}),
      ...(viewIri ? { viewIri } : {}),
      ...(opened ? { viewLabel: opened.label || localNameOf(opened.iri) } : {}),
      views: viewManager
        .getViews(session.modelIri)
        .filter((view) => view.iri !== holder)
        .map((view) => ({ iri: view.iri, label: view.label || localNameOf(view.iri), kind: view.type })),
    };
  };

  /** The views a view is presented in — which hold a reference to it (Req 3.23) — by name. */
  const referencingViews = (viewIri: string): Array<{ iri: string; label: string }> =>
    viewManager
      .viewsContaining(viewIri)
      .filter((holder) => holder !== viewIri)
      .flatMap((holder) => {
        const view = viewManager.getView?.(holder);
        return view ? [{ iri: view.iri, label: view.label || localNameOf(view.iri) }] : [];
      })
      .sort((a, b) => a.label.localeCompare(b.label) || a.iri.localeCompare(b.iri));

  // ── Under the tree: what the metamodel says about the selected type ──
  /** What the metamodels say about a type; cached until metamodels or the model change. */
  const guides = new Map<string, TypeGuide | undefined>();
  typeGuidePanel.guideSource = (iri) => {
    if (!guides.has(iri)) guides.set(iri, readTypeGuide(store, iri));
    return guides.get(iri);
  };
  /** What the guide describes for a concept: its type — for a view, the viewpoint it follows. */
  const guideIriFor = (iri: string): string => {
    const heading = headingFor(iri);
    const viewpointIri = heading.kind === 'View' ? viewManager.getView?.(iri)?.viewpointIri : undefined;
    return viewpointIri ?? heading.typeIri ?? '';
  };
  /** The guide shows a type picked in the palette, not the selection's. */
  let guideFromPalette = false;
  typeGuidePanel.folded = workbench.isFolded('guide');
  // The guide's header and the RDF panel's ⤢ ask; the workbench folds and maximizes (WB-DD-3).
  const onGuideFoldToggle = (): void => workbench.fold('guide', !workbench.isFolded('guide'));
  typeGuidePanel.addEventListener('guide-fold-toggle', onGuideFoldToggle);
  const onRdfMaximizeToggle = (): void => (workbench.isMaximized('rdf') ? workbench.restore() : workbench.maximize('rdf'));
  rdfPanel.addEventListener('rdf-maximize-toggle', onRdfMaximizeToggle);
  // The guide shows whether it is folded, and the RDF panel whether it is over the workspace.
  workbenchListeners.push(
    workbench.onDidChange((change) => {
      if (change.type === 'folded') typeGuidePanel.folded = workbench.isFolded('guide');
      else if (change.type === 'maximized') rdfPanel.maximized = workbench.isMaximized('rdf');
    }),
  );

  let selecting = false;
  /**
   * @param options.theView `iri` is the open view, shown because nothing is
   *   selected on the canvas: neither revealed in the tree nor taking the
   *   type guide from a palette pick.
   */
  /**
   * The scope of the Appearance, Figure and Image tabs: the look for the
   * presentation chosen, or for every one — `undefined` for the default, which
   * the canvas works out. Chosen with the panel's scope bar; forgotten when the
   * selection or the presentation changes.
   */
  let lookScope: 'context' | 'every' | 'overlay' | undefined;
  /**
   * The overlay that the scope bar's *Highlight in* is about: the one chosen in its list, or the one whose highlight was
   * just changed there. `undefined` for the default, which the canvas works out. Forgotten with {@link lookScope}, and
   * when another overlay is chosen in *Draw in*, which the default follows (Req 3.53).
   */
  let lookOverlay: string | undefined;
  /**
   * The look of what is selected on the canvas, in that scope — with what the model has for the Style row (core-vis
   * 0.11): its style sets, and, where the selected draw one element or relationship, its name and its own look.
   */
  const selectedLook = (): AppearanceSelection | undefined => {
    const selection = diagramCanvas.selectedAppearance(lookScope, lookOverlay);
    const style = selection?.style;
    const modelIri = session.modelIri;
    if (!selection || !style || !modelIri) return selection;
    const sets = styleSetsOf(store, modelIri).map((set) => ({
      iri: set.iri,
      name: set.name,
      styles: set.styles.map(({ iri, name, definition, look, contextLooks }) => ({
        iri,
        name,
        ...(definition ? { definition } : {}),
        look,
        ...(contextLooks ? { contextLooks } : {}),
      })),
    }));
    // An element's placements, or a relationship's lines — not a view's references, nor figures — of a concept with a
    // name: an unnamed relationship's would be called by its IRI.
    const drawsConcept = selection.targets.every((t) => t.kind === 'element' || t.kind === 'relationship');
    const concept = drawsConcept && style.concept && hasLabel(store, style.concept) ? style.concept : undefined;
    const name = concept ? labelOf(store, concept) : undefined;
    const saved = concept ? savedLookOf(store, concept) : undefined;
    const savedContextLooks = concept && saved ? contextLooksOf(store, concept) : undefined;
    const basedOn = style.basedOn;
    const basedOnName = basedOn ? (namedStyleOf(store, basedOn)?.name ?? (saved?.iri === basedOn ? `${name}’s look` : undefined)) : undefined;
    return {
      ...selection,
      style: {
        ...style,
        sets,
        ...(concept && name
          ? {
              own: {
                name,
                ...(saved
                  ? { saved: { iri: saved.iri, name: `${name}’s look`, look: saved.look, ...(savedContextLooks ? { contextLooks: savedContextLooks } : {}) } }
                  : {}),
              },
            }
          : {}),
        ...(basedOnName ? { basedOnName } : {}),
        ...(basedOn ? { uses: stylesBasedOn(store, nn(basedOn)).length } : {}),
      },
    };
  };

  /** @param options.together The other concepts selected with `iri` on the canvas: the tree marks them too (Req 10.6). */
  const selectConcept = (
    iri: string | undefined,
    options: { fromCanvas?: boolean; fromGraph?: boolean; theView?: boolean; together?: readonly string[] } = {},
  ): void => {
    if (selecting) return;
    selecting = true;
    try {
      propertyPanel.selectedIri = iri ?? '';
      // One concept; the canvas says when there are several (Req 3.34).
      propertyPanel.selectedIris = iri ? [iri] : [];
      // Its look in the view, for what is selected on the canvas — not a concept picked in the tree.
      // Another selection: the tabs' scope back to its default.
      lookScope = undefined;
      lookOverlay = undefined;
      propertyPanel.appearance = iri && options.fromCanvas && !options.theView ? selectedLook() : undefined;
      propertyPanel.heading = iri ? headingFor(iri) : undefined;
      propertyPanel.analysis = iri ? analysisFor(iri) : undefined;
      propertyPanel.typeChoices = typeChoicesFor(propertyPanel.heading);
      // A palette pick stays until something is selected: starting to create
      // it clears the canvas selection, and so may a click on empty canvas.
      if (iri && !(options.theView && guideFromPalette)) {
        typeGuidePanel.guideIri = guideIriFor(iri);
        guideFromPalette = false;
      } else if (!iri && !guideFromPalette) {
        typeGuidePanel.guideIri = '';
      }
      // Marked in the tree with those selected together, and revealed while it follows the selection; else marked
      // where their rows show (Req 10.6, 10.22).
      if (iri && !options.theView) modelExplorer.showSelected(iri, options.together);
      else modelExplorer.selectedIri = iri ?? '';
      catalogView.selectedIri = iri ?? '';
      rdfPanel.selectedIri = iri ?? '';
      rdfPanel.selectedIris = iri ? [iri] : [];
      graphPanel.selectedIri = iri ?? '';
      // The graph centres on the selected element — unless the pick came from
      // the graph itself, which would re-centre it under the pointer.
      if (iri && !options.fromGraph && isElement(iri)) graphPanel.rootIri = iri;
      if (iri && !options.fromCanvas) diagramCanvas.reveal(iri);
      if (!options.fromCanvas) eventBus.emit('selection-changed', { iri });
      syncSelectionMarks();
    } finally {
      selecting = false;
    }
  };

  const onExplorerSelect = (e: Event): void => {
    selectConcept((e as CustomEvent<ExplorerSelectDetail>).detail.iri);
  };
  const onCatalogSelect = (e: Event): void => {
    selectConcept((e as CustomEvent<CatalogSelectDetail>).detail.iri);
  };
  const onValidationNavigate = (e: Event): void => {
    void revealAnywhere((e as CustomEvent<ValidationNavigateDetail>).detail.focusNodeIri);
  };
  /** Nothing selected: the open view is, as a click on it in the tree selects it — its properties shown. */
  const selectTheView = (): void => {
    selectConcept(openViewIri(), { fromCanvas: true, theView: true });
  };
  const onCanvasSelection: ModelEventHandler = (event) => {
    if (selecting) return;
    const iri = event.detail?.iri as string | undefined;
    if (!iri) {
      selectTheView();
      return;
    }
    // A reference is its view's placement: selected, the view is — with the reference's look and own text (VC-1).
    const iris = (event.detail?.iris as string[] | undefined) ?? [iri];
    const selected = [...new Set(iris.map((one) => referencedViewOf(one) ?? one))];
    // The concepts among them — not a figure or a line from one (Req 3.34).
    const concepts = selected.filter(
      (one) =>
        !figureOf(one) &&
        !connectorOf(one) &&
        store.getQuads(namedNode(one) as unknown as NamedNode, namedNode(NAMESPACES.rdf + 'type') as unknown as NamedNode).some((q) => q.graph.termType === 'DefaultGraph'),
    );
    // The rest of the panels follow the first; the tree marks every concept (Req 10.6), the RDF panel shows them all,
    // and the Properties tab the concepts among them (Req 3.34).
    selectConcept(referencedViewOf(iri) ?? iri, { fromCanvas: true, together: concepts });
    rdfPanel.selectedIris = selected;
    const first = propertyPanel.selectedIri;
    propertyPanel.selectedIris = concepts.length > 1 && concepts.includes(first) ? [first, ...concepts.filter((c) => c !== first)] : first ? [first] : [];
  };

  modelExplorer.addEventListener('explorer-select', onExplorerSelect);
  validationPanel.addEventListener('validation-navigate', onValidationNavigate);

  // ── The loader while something large opens (Req 11.13, busy.ts) ─────────
  const busy = new BusyIndicator();
  /**
   * Shapes and lines from which opening a diagram shows the loader first: a view of 3 000 takes about half a second to
   * draw. Below, a view opens at once, as before — no frame waited for.
   */
  const LOADER_FROM_SHAPES = 500;
  /**
   * Open a view as the tree, the toolbar and the panels do: a large diagram under the loader, painted before the view
   * is drawn, which holds the page until it is. Await it before acting on the view opened.
   */
  const openView = async (viewIri: string): Promise<void> => {
    // Shown already in the pane in use: nothing to open (VT-DD-9 e). Opened again, it was drawn afresh, which forgets
    // its undo steps — the tab one is in, named again from the tree or a panel.
    if (viewIri === pane.viewIri && viewIri === session.activeViewIri) return;
    const shapes = viewIri !== pane.viewIri ? shapesToDraw(viewIri) : 0;
    if (shapes < LOADER_FROM_SHAPES) {
      session.openView(viewIri);
      return;
    }
    await busy.while(openingSaid(viewIri, shapes), () => session.openView(viewIri));
  };
  /** The shapes and lines a diagram draws, which decide the loader; a catalog and a matrix none. */
  const shapesToDraw = (viewIri: string): number =>
    viewManager.getView?.(viewIri)?.type === 'Diagram' ? viewManager.getNodes(viewIri).length + viewManager.getLinks(viewIri).length : 0;
  /** What the loader says while a view of so many shapes is drawn. */
  const openingSaid = (viewIri: string, shapes: number): string =>
    `Opening ${viewManager.getView?.(viewIri)?.label || 'the view'} (${shapes.toLocaleString('en')} shapes)…`;

  /**
   * Show a concept, as the model tree, the Validation tab, a query's results, the RDF panel and the Properties tab reveal
   * one (Req 24.13, VT-DD-13 Rule 1): selected on the canvas when the view in use has it; else in a tab whose diagram
   * has it — the place in use's, else the one used last (VT-DD-14) — put in use; else in a new tab after the tab in use,
   * on the first diagram by name that has it; else just selected in the tree.
   */
  const revealAnywhere = async (iri: string): Promise<void> => {
    if (diagramCanvas.reveal(iri)) {
      selectConcept(iri, { fromCanvas: true });
      return;
    }
    const containing = typeof viewManager.viewsContaining === 'function' ? viewManager.viewsContaining(iri) : [];
    const diagrams = containing.filter((v) => viewManager.getView?.(v)?.type === 'Diagram');
    const tab = tabWhere((p) => p.kind === 'diagram' && diagrams.includes(p.viewIri ?? ''));
    const first = [...diagrams].sort(byName)[0];
    if (tab) {
      usePane(tab);
      await bringUp(tab);
      diagramCanvas.reveal(iri);
    } else if (first) {
      await openInNewTab(first);
      diagramCanvas.reveal(iri);
    }
    selectConcept(iri, { fromCanvas: true });
  };
  /** Views in the order of their names, as ＋'s list has them. */
  const byName = (a: string, b: string): number =>
    (viewManager.getView?.(a)?.label ?? '').localeCompare(viewManager.getView?.(b)?.label ?? '', undefined, { sensitivity: 'base', numeric: true });

  // ── An element's type: from the property panel ───────────────────────
  /** An element can be changed to any loaded element type; other concepts show theirs read-only. */
  /**
   * What the *Type* of the selected concept offers: an element's, the loaded element types as the palette groups them;
   * a relationship's, the types its ends permit, best-ranked first, by their category (Req 4.23).
   */
  const typeChoicesFor = (heading: { kind: string } | undefined): readonly TypeChoiceGroup[] | undefined => {
    if (heading?.kind === 'Element') return currentPalette.elementGroups;
    if (heading?.kind !== 'Relationship' || !propertyPanel.selectedIri) return undefined;
    const groups = new Map<string, TypeChoiceGroup & { elements: Array<{ iri: string; label: string }> }>();
    for (const type of diagramCanvas.relationshipTypeChoices(propertyPanel.selectedIri)) {
      const category = type.category || 'Relationships';
      if (!groups.has(category)) groups.set(category, { category, elements: [] });
      groups.get(category)!.elements.push({ iri: type.iri, label: type.label });
    }
    return groups.size > 0 ? [...groups.values()] : undefined;
  };
  const onPropertyRetype = (e: Event): void => {
    const { elementIri, typeIri, reply } = (e as CustomEvent<{ elementIri: string; typeIri: string; reply?: (changed: boolean) => void }>).detail;
    if (propertyPanel.heading?.kind === 'Relationship') {
      reply?.(diagramCanvas.retypeRelationship(elementIri, typeIri));
      return;
    }
    void diagramCanvas.retypeElement(elementIri, typeIri).then((changed) => reply?.(changed));
  };
  propertyPanel.addEventListener('property-retype', onPropertyRetype);

  // ── Export the open diagram (File menu, the canvas's right-click menu) ─
  /**
   * Saves the open diagram as an SVG or a PNG file named after the view, with
   * its pictures in the file (Req 14.2): a PNG is drawn from an SVG, which
   * loads nothing from outside itself, and an SVG file is opened away from the
   * app. A picture that cannot be read is reported — linked still in an SVG,
   * left out of a PNG.
   */
  const exportView = async (format: 'svg' | 'png'): Promise<void> => {
    if (!showsDiagram()) {
      dialogs.toast('Open a diagram view to export it.', 'warning');
      return;
    }
    const name = fileNameOf(viewManager.getView?.(session.activeViewIri ?? '')?.label, 'view');
    const annotations = annotationsDrawnNote();
    const { svg, missing } = await inlineImages(exportSvg(diagramCanvas.toSvg()), { dropMissing: format === 'png' });
    if (format === 'svg') {
      await saveFile(svg, `${name}.svg`, 'image/svg+xml');
    } else {
      // Twice its size: sharp on a high-density screen, in a document or a slide.
      await saveFile(await exportPng(svg, undefined, undefined, 2), `${name}.png`, 'image/png');
    }
    const exported = `Exported the view as ${format.toUpperCase()}${annotations}`;
    if (missing.length > 0) {
      const [what, it] = missing.length === 1 ? ['a picture', 'it'] : [`${missing.length} pictures`, 'them'];
      const instead = format === 'svg' ? `the SVG links to ${it} instead` : `the PNG leaves ${it} out`;
      const why = `read ${what} to put in the file, so ${instead}: ${missing.join(', ')}`;
      dialogs.toast(annotations ? `${exported}, but could not ${why}` : `Could not ${why}`, 'warning');
    } else if (annotations) {
      // Saying nothing would leave which picture it is to be found out (AL-7); a view with no annotations has one.
      dialogs.toast(`${exported}.`, 'info');
    }
  };

  /**
   * What an export or a copy of the open view says of its annotations (AL-7, decision 7): it draws them as the canvas
   * does — with them while they are shown, without them while hidden. Nothing for a view that has none, annotation or
   * highlight, whose picture is the same either way.
   */
  const annotationsDrawnNote = (): string => {
    const viewIri = session.activeViewIri;
    // While the *Annotations* module is off, a picture of a view never has annotations, so an export and a copy say
    // nothing about them (Req 3.50).
    if (!viewIri || !annotating) return '';
    const inView = new Set(
      [...viewManager.getNodes(viewIri), ...viewManager.getLinks(viewIri)].flatMap(({ overlay, overlayAppearances }) => [
        ...(overlay ? [overlay] : []),
        ...Object.keys(overlayAppearances ?? {}),
      ]),
    );
    if (inView.size === 0) return '';
    const overlays = overlaysInOrder(store);
    const here = overlays.filter(({ iri }) => inView.has(iri));
    const hidden = here.filter(({ iri }) => !shownOverlays().includes(iri));
    // An annotation whose overlay is not in the model has no name to say. It is drawn while the switch is on.
    const loose = inView.size > here.length;
    if (!annotationsOn() || (hidden.length === here.length && !loose)) return ', without its annotations, which are hidden';
    if (overlays.length < 2 || here.length === 0) return ', with its annotations';
    const names = (some: typeof here): string => listed(some.map(({ name }) => `"${name}"`));
    const drawn = here.filter((overlay) => !hidden.includes(overlay));
    const without = hidden.length > 0 ? `, without ${names(hidden)}, which ${hidden.length === 1 ? 'is' : 'are'} hidden` : '';
    return `${drawn.length > 0 ? `, with the annotations ${names(drawn)}` : ', with its annotations'}${without}`;
  };

  /**
   * Puts the open diagram on the clipboard (Req 14.4), drawn as *Export view* draws it: a PNG at twice its
   * size, to paste as a picture; an SVG, as vector where the browser writes it and as its markup. Runs in the
   * click's own handler — the clipboard item is made before the picture is drawn — so the click still counts.
   */
  const copyView = (format: 'svg' | 'png'): void => {
    if (!showsDiagram()) {
      dialogs.toast('Open a diagram view to copy it.', 'warning');
      return;
    }
    const annotations = annotationsDrawnNote();
    const drawn = inlineImages(exportSvg(diagramCanvas.toSvg()), { dropMissing: format === 'png' });
    const picture = drawn.then<string | Blob>(({ svg }) => (format === 'svg' ? svg : exportPng(svg, undefined, undefined, 2)));
    void copyPicture(format, picture).then(
      async () => {
        const { missing } = await drawn;
        const name = format === 'svg' ? 'SVG' : 'PNG';
        if (missing.length === 0) {
          dialogs.toast(`Copied the view as ${name}${annotations}: paste it where you want it.`, 'info');
          return;
        }
        const [what, it] = missing.length === 1 ? ['a picture', 'it'] : [`${missing.length} pictures`, 'them'];
        const instead = format === 'svg' ? `the SVG links to ${it} instead` : `the PNG leaves ${it} out`;
        dialogs.toast(`Copied the view as ${name}${annotations}, but could not read ${what}, so ${instead}: ${missing.join(', ')}`, 'warning');
      },
      (error: unknown) => dialogs.toast(`Copy failed: ${error instanceof Error ? error.message : String(error)}`, 'error'),
    );
  };

  // ── Export the open catalog (its toolbar, the File menu) ─────────────
  /**
   * Saves the open catalog as a CSV file that is named after it (Req 12.8). The file has what the catalog listed when the
   * export was asked for, because in a room somebody else can change or delete the catalog while the dialog is open.
   */
  const exportCsv = async (): Promise<void> => {
    if (catalogView.hidden) {
      dialogs.toast('Open a catalog to save it as CSV.', 'warning');
      return;
    }
    // The text in a cell that is still open belongs in the file.
    catalogView.saveEdit();
    const contents = catalogView.contents();
    const table = contents && catalogTable(contents, typeLabelOf);
    if (!table || table.rows.length === 0) {
      dialogs.toast('This catalog lists no elements yet, so there is nothing to save.', 'warning');
      return;
    }
    const name = fileNameOf(viewManager.getView?.(catalogView.viewIri)?.label, 'catalog');
    const count = table.rows.length === 1 ? '1 element' : `${table.rows.length} elements, each in a row of its own`;
    const values = await dialogs.form('Export CSV', [csvSeparatorField()], {
      message: `${name}.csv will have ${count}.`,
      confirmLabel: 'Export',
    });
    if (!values) return;
    const separator = values['separator'] as CsvSeparatorName;
    rememberCsvSeparator(separator);
    await saveFile(csvText([table.headings, ...table.rows], CSV_SEPARATORS[separator]), `${name}.csv`, 'text/csv');
  };

  // ── Import a CSV file into the open catalog (its toolbar) ────────────
  /** Imports a CSV file into the open catalog (Req 12.9 to 12.13), after a review of what it would change. */
  const importCsvFile = async (): Promise<void> => {
    if (catalogView.hidden) {
      dialogs.toast('Open a catalog to import a CSV file into it.', 'warning');
      return;
    }
    // The text in a cell that is still open is part of what the file is compared with.
    catalogView.saveEdit();
    // Another tab can be in use by the time the import is made, for example because somebody else deletes the catalog.
    const { canvas } = pane;
    const viewIri = catalogView.viewIri;
    const deleted = new AbortController();
    const stopWatching = (store as Partial<ObservableRdfStore>).subscribe?.(() => {
      if (!viewManager.getView?.(viewIri)) deleted.abort();
    });
    // The messages stay until their × closes them, as those of an ArchiMate import do (Req 13.36).
    const say = (message: string, level: 'info' | 'warning' | 'error'): void => report(message, level, { sticky: true });
    try {
      await importCsv({
        dialogs,
        catalogName: viewManager.getView?.(viewIri)?.label || 'Catalog',
        deleted: deleted.signal,
        pickFile,
        busy: (message, work) => busy.while(message, work),
        target: () => ({
          store,
          viewIri,
          reading: { typeLabelOf, classesAbove: (iri) => closure(iri), naming: catalogNaming() },
          elementTypes: new Map(currentPalette.elementGroups.flatMap(({ elements }) => elements.map(({ iri, label }) => [iri, label]))),
          properties: propertyCatalog,
        }),
        carryOut: ({ listed, edits }) => {
          // The identifier is looked up among all the definitions of the model, and a file can have thousands of rows.
          const ids = new Map<string, string | undefined>();
          const propertyIdOf = (name: string): string | undefined => {
            if (!ids.has(name)) ids.set(name, definedPropertyId(store, name));
            return ids.get(name);
          };
          const write = (): void => {
            for (const { iri } of listed) viewManager.addMember?.(viewIri, iri);
            for (const { detail } of edits) writeCatalogEdit(detail, propertyIdOf);
          };
          changeProperties(viewIri, () => asOneChange(write), canvas);
          if (listed.length > 0) eventBus.emit('views-changed', { viewIri });
        },
        report: say,
      });
    } catch (error) {
      say(error instanceof Error ? error.message : String(error), 'error');
    } finally {
      stopWatching?.();
    }
  };

  // ── The canvas's right-click menu: what the rest of the app does ─────
  const onCanvasContextAction = (action: CanvasContextAction, iri: string, overlay?: string): void => {
    switch (action) {
      case 'export-svg':
      case 'export-png':
        void exportView(action === 'export-svg' ? 'svg' : 'png').catch((error: unknown) =>
          dialogs.toast(`Export failed: ${error instanceof Error ? error.message : String(error)}`, 'error'),
        );
        return;
      case 'copy-svg':
      case 'copy-png':
        copyView(action === 'copy-svg' ? 'svg' : 'png');
        return;
      // A figure, with the figures selected with it, into the annotations, out of them (AL-10), or into another overlay
      // (Req 3.53). In an overlay that is hidden, it would vanish: that overlay is shown first, as choosing it shows it.
      case 'make-annotation':
      case 'move-annotation':
      case 'make-diagram': {
        const selected = diagramCanvas.selectedIris();
        const iris = selected.includes(iri) ? selected : [iri];
        if (action === 'make-diagram') {
          diagramCanvas.makePartOfDiagram(iris);
          return;
        }
        if (action === 'move-annotation') {
          if (!overlay) return;
          showOverlay(overlay);
          diagramCanvas.moveAnnotations(iris, overlay);
          return;
        }
        showOverlay(diagramCanvas.overlayForAnnotations());
        diagramCanvas.makeAnnotations(iris);
        return;
      }
      // What is selected highlighted (AL-5): drawn only while the annotations are, so they are shown first — and its
      // highlight taken away, in the one overlay that the entry names.
      case 'highlight':
        showOverlay(diagramCanvas.overlayForAnnotations());
        diagramCanvas.highlightSelected();
        return;
      case 'remove-highlight':
        diagramCanvas.removeSelectedHighlights();
        return;
      case 'properties':
        selectConcept(iri, { fromCanvas: true });
        workbench.show('properties');
        return;
      case 'reveal-tree':
        setExplorerOpen(true);
        modelExplorer.revealIri(iri);
        return;
      case 'history':
        showConceptHistory(iri);
        return;
      case 'graph':
        selectConcept(iri, { fromCanvas: true });
        graphPanel.rootIri = iri;
        workbench.show('graph');
        return;
      case 'ask':
        // The questions about it, in the SPARQL tab, where the one picked runs.
        selectConcept(iri, { fromCanvas: true });
        workbench.show('sparql');
        sparqlEditor.openQuestions({ focus: iri });
        return;
      case 'copy-iri':
        void Promise.resolve(globalThis.navigator?.clipboard?.writeText(iri))
          .then(() => dialogs.toast('IRI copied'))
          .catch(() => dialogs.toast(`IRI: ${iri}`));
        return;
      // The model tree's own actions, on a relationship or the open view.
      case 'rename':
      case 'show-source':
      case 'show-target':
        void handleExplorerAction({ action, iri, kind: 'relationship' });
        return;
      case 'rename-view':
      case 'set-viewpoint':
      case 'duplicate-view':
      case 'delete-view':
        void handleExplorerAction({ action, iri, kind: 'view' });
        return;
      case 'arrange-view':
        void arrangeView();
        return;
      case 'arrange-relationships':
        void arrangeRelationshipsDialog();
        return;
      case 'align-to-grid':
        void alignToGridDialog();
        return;
      case 'sizes':
        void sizesDialog();
        return;
      // Draw relationships… (Req 10.29): the selected's — the one right-clicked, or those selected with it — or the view's.
      case 'draw-relationships':
      case 'draw-view-relationships':
        void drawRelationshipsChosen(action === 'draw-view-relationships' ? 'view' : 'selection');
        return;
      // Fit to text (Req 22.13), from an element's or a figure's right-click menu: it, or those selected with it.
      case 'fit-text':
      case 'fit-text-width':
      case 'fit-text-height':
        fitToText(FIT_TO_TEXT_ACTIONS.find((entry) => entry.action === action)!.dimension);
        return;
      // Line shape (Req 22.9), from a line's right-click menu: the line, or the lines selected with it.
      case 'line-straight':
      case 'line-right-angles':
      case 'line-horizontal-first':
      case 'line-vertical-first':
        sayShaped(diagramCanvas.shapeLines(action.slice('line-'.length) as LineShape));
        return;
      // Drawing order (DO-3), from an element's or a figure's right-click menu, or its keys.
      case 'order-front':
      case 'order-forward':
      case 'order-backward':
      case 'order-back': {
        const change = action.slice('order-'.length) as DrawingOrderChange;
        sayReordered(change, diagramCanvas.reorderSelection(change));
        return;
      }
      case 'move-to-folder': {
        // The one right-clicked and the others selected of its kind.
        const kind = kindOfConcept(iri);
        if (!kind) return;
        const kindOf = layoutNow().kindOf;
        const selected = diagramCanvas.selectedIris();
        const iris = selected.includes(iri) ? [iri, ...selected.filter((other) => other !== iri && kindOf.get(other) === kind)] : [iri];
        void moveToFolderAsked(iris, kind);
        return;
      }
    }
  };

  // ── Property panel → model ───────────────────────────────────────────
  // Each edit is one step on the open view's undo stack (`recordChange`) — a
  // catalog's too (Req 12.6); with no view open, or a matrix, it is made as it is.

  /**
   * Make a property change, on the pane in use's canvas or on `on`, a catalog's own; tell the app when the canvas did
   * not record it (it does when it did).
   */
  const changeProperties = (elementIri: string, apply: () => void, on: DiagramCanvas = diagramCanvas): void => {
    if (!on.recordChange(apply)) eventBus.emit('model-changed', { origin: 'properties', iri: elementIri });
  };

  /** Runs a change that writes the model many times. The others in a room, and what else follows the model, get it as one. */
  const asOneChange = (apply: () => void): void => {
    const batching = store as Partial<ObservableRdfStore>;
    if (batching.batch) batching.batch(apply);
    else apply();
  };

  /**
   * The term a value from the panel stands for: an IRI chosen from the shape's
   * list, a literal of the shape's datatype (bs:orphan → xsd:boolean), text in
   * its language, or — typed — an IRI when it looks like one.
   */
  const termFor = (d: { predicate: string; value: string; isIri?: boolean; datatype?: string; language?: string }): Term =>
    (d.isIri || (!d.datatype && !d.language && /^(https?|urn):/.test(d.value))
      ? DataFactory.namedNode(d.value)
      : d.language
        ? DataFactory.literal(d.value, d.language)
        : d.datatype
          ? DataFactory.literal(d.value, DataFactory.namedNode(d.datatype))
          : // A language chosen as none (`''`, Req 3.33) is none; unsaid, documentation text is English.
            DataFactory.literal(
              d.value,
              d.language === undefined && (d.predicate.startsWith(NAMESPACES.skos) || d.predicate.startsWith(NAMESPACES.dcterms)) ? 'en' : undefined,
            )) as unknown as Term;

  /** The element's own values of a property (not the metamodel's), matching `value` and, when given, `language`. */
  const valuesOf = (elementIri: string, predicate: string, value: string, language?: string): Quad[] =>
    store
      .getQuads(namedNode(elementIri) as unknown as NamedNode, namedNode(predicate) as unknown as NamedNode)
      .filter(
        (q) =>
          q.graph.termType === 'DefaultGraph' &&
          q.object.value === value &&
          (language === undefined || ((q.object as { language?: string }).language ?? '') === language),
      );

  /** Replace one value of a property — only it: the name in another language stays. */
  /** The concepts a change is made to: every one selected (Req 3.34), or the one. */
  const changedConcepts = (d: { elementIri: string; elementIris?: string[] }): string[] =>
    d.elementIris && d.elementIris.length > 1 ? d.elementIris : [d.elementIri];

  /** A concept's custom properties called `name` — and, given, with `value` among their values (Req 3.28, 3.34). */
  const pairsNamed = (iri: string, name: string, value?: string): string[] =>
    customPropertiesOf(store, iri)
      .filter((p) => p.name === name && (value === undefined || p.value === value || p.values.some((v) => v.value === value)))
      .map((p) => p.iri);

  /** The value of the pair `pair` of `iri` that says `value`: the one to change, where the pair has several (the kernel's KD-42). */
  const pairValueSaying = (iri: string, pair: string, value: string): PairValue | undefined =>
    customPropertiesOf(store, iri)
      .find((p) => p.iri === pair)
      ?.values.find((v) => v.value === value);

  /** Every value of a property on a concept, in the model (not the metamodel's). */
  const allValuesOf = (iri: string, predicate: string): Quad[] =>
    store
      .getQuads(namedNode(iri) as unknown as NamedNode, namedNode(predicate) as unknown as NamedNode)
      .filter((q) => q.graph.termType === 'DefaultGraph');

  const addValue = (iri: string, d: PropertyChangeDetail | PropertySetDetail): void => {
    // A custom property: a pair, as the converters write one (Req 3.28). By the name of a property the model defines,
    // a value of that definition, so that an export writes it under it (Req 3.44; the kernel's KD-47).
    if (d.customName !== undefined) {
      store.addQuads(customPropertyQuads(store, iri, d.customName, d.value, definedPropertyId(store, d.customName)));
      return;
    }
    store.addQuads([DataFactory.quad(DataFactory.namedNode(iri), DataFactory.namedNode(d.predicate), termFor(d) as never) as unknown as Quad]);
  };

  const removeValues = (iri: string, d: PropertyChangeDetail): void => {
    const custom = d.customName !== undefined ? pairsNamed(iri, d.customName, d.all ? undefined : d.value) : undefined;
    // One value of a pair, where the row shows one: the others stay, and a pair's only value goes with its pair.
    const valueOf = (pair: string, of: PairValue | undefined) => (of ? collectCustomPropertyValue(store, iri, pair, of) : collectCustomProperty(store, iri, pair));
    // A custom property goes with its pair: the one shown, or — several selected — each one's by its name and value.
    const stale = d.pair && !d.elementIris
      ? valueOf(d.pair, d.pairValue)
      : custom
        ? custom.flatMap((pair) => valueOf(pair, d.all ? undefined : pairValueSaying(iri, pair, d.value)))
        : d.all
          ? allValuesOf(iri, d.predicate)
          : valuesOf(iri, d.predicate, d.value);
    if (stale.length > 0) store.removeQuads(stale);
  };

  /**
   * Returns the values that an edited value replaces: the value that was there when the edit began. Somebody else may
   * have changed it since. A property that takes one value, such as a name in one language, then loses the value that it
   * has now. Any other property loses nothing, so it keeps the text of both people (Req 3.54).
   */
  const replacedBy = (term: Term, iri: string, d: PropertyEditDetail): Quad[] => {
    // An empty value counts too: the text of a view reference can be written empty.
    const edited = d.previous !== undefined ? valuesOf(iri, d.predicate, d.previous, d.previousLanguage) : [];
    if (edited.length > 0) return edited;
    const limit = app.singleValued().limitOf(d.predicate, () => allValuesOf(iri, NAMESPACES.rdf + 'type').map((q) => q.object.value));
    if (!limit) return [];
    return allValuesOf(iri, d.predicate).filter((q) => limit !== 'one-per-language' || languageOf(q.object) === languageOf(term));
  };

  /**
   * Replaces one value of a property, on each concept selected (Req 3.34). The property's other values stay, such as the
   * name in another language. The change is not a step to undo yet: call it in {@link changeProperties}.
   */
  const writeEdit = (d: PropertyEditDetail): void => {
    for (const iri of changedConcepts(d)) {
      // A custom property's value: its pair's, as plain text (Req 3.28) — several selected, each one's by its name.
      // The value the row shows, where its pair has several (the kernel's KD-42).
      if (d.pair && !d.elementIris) {
        if (d.customName === undefined || customPropertiesOf(store, iri).some((p) => p.iri === d.pair)) {
          setCustomPropertyValue(store, d.pair, d.value, d.pairValue);
        } else {
          // Somebody else has deleted the property since the edit began. It is added again, so that the text is not lost.
          const { language, currency } = d.pairValue ?? {};
          store.addQuads(customPropertyQuads(store, iri, d.customName, d.value, definedPropertyId(store, d.customName), language, currency));
        }
        continue;
      }
      if (d.customName !== undefined) {
        for (const pair of pairsNamed(iri, d.customName, d.previous ?? '')) {
          setCustomPropertyValue(store, pair, d.value, pairValueSaying(iri, pair, d.previous ?? ''));
        }
        continue;
      }
      const term = termFor(d);
      const replaced = replacedBy(term, iri, d);
      if (replaced.length > 0) store.removeQuads(replaced);
      store.addQuads([DataFactory.quad(DataFactory.namedNode(iri), DataFactory.namedNode(d.predicate), term as never) as unknown as Quad]);
    }
  };

  /**
   * Writes an edited cell of a catalog, as {@link writeEdit} writes an edit in the Properties tab. An empty cell of a
   * custom property gets a new one of that name (Req 12.6). `propertyIdOf` returns the identifier of the property that
   * the model defines by a name.
   */
  const writeCatalogEdit = (d: CatalogEditDetail, propertyIdOf = (name: string) => definedPropertyId(store, name)): void => {
    const { elementIri: iri, customName: name, value, language, currency } = d;
    if (name === undefined || d.pair) writeEdit(d);
    else store.addQuads(customPropertyQuads(store, iri, name, value, propertyIdOf(name), language, currency));
  };

  /** Replaces one value of a property, as one step to undo in the view in use. */
  const editProperty = (d: PropertyEditDetail): void => changeProperties(d.elementIri, () => writeEdit(d));
  const onPropertyEdit = (e: Event): void => editProperty((e as CustomEvent<PropertyEditDetail>).detail);
  const onPropertyAdd = (e: Event): void => {
    const d = (e as CustomEvent<PropertyChangeDetail>).detail;
    changeProperties(d.elementIri, () => {
      for (const iri of changedConcepts(d)) addValue(iri, d);
    });
  };
  const onPropertyRemove = (e: Event): void => {
    const d = (e as CustomEvent<PropertyChangeDetail>).detail;
    changeProperties(d.elementIri, () => {
      for (const iri of changedConcepts(d)) removeValues(iri, d);
    });
  };
  /** A property made the same on each selected (Req 3.34): its values replaced by one, in one undoable step. */
  const onPropertySet = (e: Event): void => {
    const d = (e as CustomEvent<PropertySetDetail>).detail;
    changeProperties(d.elementIri, () => {
      for (const iri of changedConcepts(d)) {
        removeValues(iri, { elementIri: iri, predicate: d.predicate, value: '', all: true, ...(d.customName !== undefined ? { customName: d.customName } : {}) });
        addValue(iri, d);
      }
    });
  };
  /**
   * A custom property renamed, every value of it, on its concept or across the model: one undoable step, and none when
   * nothing changes (Req 3.29).
   */
  const onPropertyRename = (e: Event): void => {
    const d = (e as CustomEvent<PropertyRenameDetail>).detail;
    // The name that the property has now: somebody else may have renamed it while the new name was typed (Req 3.54).
    const name = customPropertiesOf(store, d.elementIri).find((p) => p.iri === d.pair)?.name ?? d.name;
    const { removed, added } = d.everywhere
      ? customPropertyRenameInModel(store, d.name, d.to)
      : customPropertyRename(store, d.elementIri, name, d.to);
    if (removed.length === 0 && added.length === 0) return;
    changeProperties(d.elementIri, () => {
      if (removed.length > 0) store.removeQuads(removed);
      if (added.length > 0) store.addQuads(added);
    });
  };
  /**
   * A custom property made a property, on its concept or across the model: one undoable step (Req 3.35, the kernel's
   * KReq 4.12). A value the property does not take stays a custom property, and a toast says which.
   */
  const onPropertyConvert = (e: Event): void => {
    const d = (e as CustomEvent<PropertyConvertDetail>).detail;
    const { removed, added, kept } = d.everywhere
      ? customPropertyConversionInModel(store, d.name, d.predicate, d.target)
      : customPropertyConversion(store, d.elementIri, d.name, d.predicate, d.target);
    if (removed.length > 0 || added.length > 0) {
      changeProperties(d.elementIri, () => {
        if (removed.length > 0) store.removeQuads(removed);
        if (added.length > 0) store.addQuads(added);
      });
    }
    if (kept.length > 0) {
      const values = [...new Set(kept.map((k) => k.value))];
      const shown = values.slice(0, 3).map((v) => (v === '' ? 'an empty one' : `“${v}”`)).join(', ') + (values.length > 3 ? ', …' : '');
      const what = kept.length === 1 ? 'value stays a custom property' : 'values stay custom properties';
      dialogs.toast(`${kept.length} ${what}: ${d.label} does not take ${shown}.`, 'warning');
    }
  };
  /** A property's values made a custom property of its name, on its concept or across the model: one undoable step (Req 3.35). */
  const onPropertyMakeCustom = (e: Event): void => {
    const d = (e as CustomEvent<PropertyMakeCustomDetail>).detail;
    const { removed, added } = d.everywhere
      ? customPropertyFromPropertyInModel(store, d.predicate, d.name)
      : customPropertyFromProperty(store, d.elementIri, d.predicate, d.name);
    if (removed.length === 0 && added.length === 0) return;
    changeProperties(d.elementIri, () => {
      if (removed.length > 0) store.removeQuads(removed);
      if (added.length > 0) store.addQuads(added);
    });
  };
  const onPanelNavigate = (e: Event): void => {
    void revealAnywhere((e as CustomEvent<{ iri: string }>).detail.iri);
  };
  /**
   * Opens the view of a link under *Appears in views* or *Referenced from* (Req 3.23). A click opens it in its tab or in
   * a new one (Req 24.13), and a middle-click in a new tab behind the tab in use (Req 24.15). The concept whose views
   * *Appears in views* lists is selected in the view: at once after a click, and when the tab is first opened after a
   * middle-click.
   */
  const onPanelOpenView = async (e: Event): Promise<void> => {
    const { viewIri, iri, behind: openedBehind } = (e as CustomEvent<{ viewIri: string; iri?: string; behind?: boolean }>).detail;
    if (openedBehind) {
      openBehind(viewIri, iri);
      return;
    }
    await openByName(viewIri);
    if (iri && pane.kind === 'catalog') selectConcept(iri);
    else if (iri) diagramCanvas.reveal(iri);
  };

  /**
   * Open the view a reference opens — or, not in the model, say so (Req 3.23): the canvas's double-click, pad and menu,
   * and the panel's *Open*. A link followed, in the tab in use, a visit ← comes back from (Req 24.13, VT-DD-13 Rule 2).
   */
  const openReferencedView = (viewIri: string | undefined): void => {
    if (viewIri && viewManager.getView?.(viewIri)) void openView(viewIri);
    else dialogs.toast('The view this reference opens is not in the model.', 'warning');
  };
  const onOpenReferencedView: ModelEventHandler = (event) => {
    const viewIri = event.detail?.viewIri as string | undefined;
    const known = Boolean(viewIri && viewManager.getView?.(viewIri));
    // *Open beside* (SV-5), *Open in a new tab* (WB-21), and a middle-click, behind (Req 24.15).
    if (known && event.detail?.beside === true) void openBeside(viewIri!);
    else if (known && event.detail?.newTab === true) void openInNewTab(viewIri!);
    else if (known && event.detail?.behind === true) openBehind(viewIri!);
    else openReferencedView(viewIri);
  };
  /**
   * Zoomed into from an element or a relationship it refines (VC-6): a link followed, the view opens in the tab in use,
   * and Back comes back (Req 24.13, VT-DD-13 Rule 2).
   */
  const onOpenView: ModelEventHandler = (event) => {
    const viewIri = event.detail?.viewIri as string | undefined;
    if (viewIri && viewManager.getView?.(viewIri)) void openView(viewIri);
  };
  eventBus.on('open-view', onOpenView);
  const onReferenceOpen = (e: Event): void => openReferencedView((e as CustomEvent<{ viewIri?: string }>).detail.viewIri);
  /** The panel's *Change…*: the reference opens another view, one undoable step (VR-DD-4). */
  const onReferenceViewChange = (e: Event): void => {
    const { nodeIri, viewIri } = (e as CustomEvent<ReferenceViewChangeDetail>).detail;
    const holderIri = session.activeViewIri;
    const setReferenceView = viewManager.setReferenceView?.bind(viewManager);
    if (!holderIri || !setReferenceView) return;
    changeProperties(nodeIri, () => setReferenceView(holderIri, nodeIri, viewIri));
  };
  eventBus.on('open-referenced-view', onOpenReferencedView);
  propertyPanel.addEventListener('reference-open', onReferenceOpen);
  propertyPanel.addEventListener('reference-view-change', onReferenceViewChange);
  propertyPanel.addEventListener('property-edit', onPropertyEdit);
  propertyPanel.addEventListener('property-add', onPropertyAdd);
  propertyPanel.addEventListener('property-remove', onPropertyRemove);
  propertyPanel.addEventListener('property-rename', onPropertyRename);
  propertyPanel.addEventListener('property-set', onPropertySet);
  propertyPanel.addEventListener('property-convert', onPropertyConvert);
  propertyPanel.addEventListener('property-make-custom', onPropertyMakeCustom);
  propertyPanel.addEventListener('panel-navigate', onPanelNavigate);
  const onConfirmDerivation = (e: Event): void => confirmDerivation((e as CustomEvent<{ iri: string }>).detail.iri);
  propertyPanel.addEventListener('confirm-derivation', onConfirmDerivation);
  propertyPanel.addEventListener('panel-open-view', onPanelOpenView);

  // ── Palette → diagram-js `create` ────────────────────────────────────
  //
  // `palette-panel` starts the gesture from `mousedown` (and `click`, for
  // click-to-place) and hands the raw event over. `Dragging.init` binds
  // `mousemove`/`mouseup` on `document`, so a press that begins in the sidebar
  // is tracked all the way onto the canvas; diagram-js computes the drop
  // position, shows the preview, applies snapping, and mints the RDF element
  // inside the resulting `shape.create` command.
  const onPaletteDragStart = (e: Event): void => {
    const detail = (e as CustomEvent<PaletteDragDetail>).detail;
    if (!detail?.iri) return;
    // The picked type is what the guide under the tree describes, until something is selected.
    typeGuidePanel.guideIri = detail.iri;
    guideFromPalette = true;
    clearTimeout(paletteHover);
    typeGuidePanel.previewIri = '';

    if (detail.kind === 'relationship') {
      // A relationship type is not a shape, so there is nothing to drag onto the
      // canvas. Picking one arms the connect tool with that type preselected.
      diagramCanvas.setPreferredRelationshipType(detail.iri);
      diagramCanvas.activateTool('connect', detail.sourceEvent);
      return;
    }

    // The model has no view to draw in (key design decision 150).
    if (noView.isConnected) return;
    // With a catalog or a matrix in use, begun on the first pane's diagram the pointer reaches (Req 24.10).
    if (activeKind !== 'diagram') unstarted = { kind: 'new', typeIri: detail.iri };
    else diagramCanvas.startCreate(detail.iri, detail.sourceEvent);
  };
  palettePanel.addEventListener('palette-drag-start', onPaletteDragStart);

  /**
   * The palette entry under the pointer is shown in the About box under the
   * tree — its name, IRI and definition — after a pause, so sweeping across
   * the palette does not churn it; once one is shown the next follows at once.
   * Off the palette, the box shows what it showed before.
   */
  let paletteHover: ReturnType<typeof setTimeout> | undefined;
  const onPaletteHover = (e: Event): void => {
    const { iri } = (e as CustomEvent<PaletteHoverDetail>).detail;
    clearTimeout(paletteHover);
    const delay = iri ? (typeGuidePanel.previewIri ? 60 : 350) : 250;
    paletteHover = setTimeout(() => (typeGuidePanel.previewIri = iri ?? ''), delay);
  };
  palettePanel.addEventListener('palette-hover', onPaletteHover);

  // ── Model tree → canvas and model ────────────────────────────────────
  const onExplorerDrag = (e: Event): void => {
    const { iri, kind, sourceEvent } = (e as CustomEvent<ExplorerDragDetail>).detail;
    // A view's row makes a reference to that view where it is let go (Req 3.23); an element's places it. The canvas
    // keeps its selection meanwhile: let go in the tree, nothing is selected again on the canvas, so the tree, which
    // follows the selection, stays where the drop was (Req 10.23).
    // Either way, its relationships to what the diagram shows are drawn once the user says so (Req 10.28).
    const options = { keepSelection: true, askToDraw: true };
    // Only a diagram takes what is dragged from the tree: a catalog or a matrix, nothing (VR-1) — another pane's
    // diagram, once the pointer reaches it (Req 24.10).
    if (activeKind !== 'diagram') unstarted = kind === 'view' ? { kind: 'reference', viewIri: iri, ...options } : { kind: 'existing', iri, ...options };
    else if (kind === 'view') diagramCanvas.startCreateReference(iri, sourceEvent, options);
    else diagramCanvas.startPlaceExisting(iri, sourceEvent, options);
  };
  const onExplorerActivate = (e: Event): void => {
    const { iri, kind } = (e as CustomEvent<ExplorerSelectDetail>).detail;
    // A view named: in its tab, or a new one (Req 10.4, 24.13).
    if (kind === 'view') void openByName(iri);
    else if (kind === 'model') void runCommand({ command: 'model-settings' });
    else void revealAnywhere(iri);
  };
  const onExplorerAction = (e: Event): void => {
    void handleExplorerAction((e as CustomEvent<ExplorerActionDetail>).detail);
  };
  modelExplorer.addEventListener('explorer-drag-start', onExplorerDrag);
  modelExplorer.addEventListener('explorer-activate', onExplorerActivate);
  modelExplorer.addEventListener('explorer-action', onExplorerAction);
  // Ctrl/⌘+C in the model tree: its selected elements and relationships, to paste into a diagram (Req 10.17).
  const onTreeCopy = (e: ClipboardEvent): void => {
    if (e.defaultPrevented || !e.composedPath().includes(modelExplorer) || fromTextField(e)) return;
    if (diagramCanvas.copyConcepts(modelExplorer.selectedConcepts(), e.clipboardData)) e.preventDefault();
  };
  document.addEventListener('copy', onTreeCopy);

  const renameConcept = async (iri: string): Promise<void> => {
    const current = labelOf(store, iri);
    const name = await dialogs.prompt('Rename', 'Name', current);
    if (!name) return;
    editProperty({
      elementIri: iri,
      predicate: NAMESPACES.skos + 'prefLabel',
      value: name,
      language: 'en',
      ...(hasLabel(store, iri) ? { previous: current } : {}),
    });
  };

  const handleExplorerAction = async (detail: ExplorerActionDetail): Promise<void> => {
    const { action, iri } = detail;
    switch (action) {
      case 'rename-model':
        return runCommand({ command: 'rename-model' });
      case 'model-settings':
        return runCommand({ command: 'model-settings' });
      // From the model, a group or a folder (Req 10.16): in the folder chosen, opened.
      case 'new-diagram':
        return newView('Diagram', detail.kind === 'folder' ? detail.iri || undefined : undefined);
      case 'new-catalog':
        return newView('Catalog', detail.kind === 'folder' ? detail.iri || undefined : undefined);
      case 'new-matrix':
        return newView('Matrix', detail.kind === 'folder' ? detail.iri || undefined : undefined);
      case 'new-element':
        return newElement(detail.iri || undefined, detail.typeIri);
      case 'open-view':
        await openByName(iri);
        return;
      case 'open-view-beside':
        await openBeside(iri);
        return;
      case 'open-view-in-new-tab':
        await openInNewTab(iri);
        return;
      // A middle-click on a view's row (Req 24.15): in a new tab behind the tab in use.
      case 'open-view-behind':
        openBehind(iri);
        return;
      case 'reference-in-view':
        // A reference to it at the centre of the open diagram, selected (VR-2); offered only when one can be made.
        if (activeKind !== 'diagram' || !diagramCanvas.placeReference(iri, { askToDraw: true })) {
          dialogs.toast('Open another diagram view to reference this view in.', 'warning');
        }
        return;
      case 'rename-view': {
        const name = await dialogs.prompt('Rename view', 'Name', viewManager.getView?.(iri)?.label ?? '');
        if (name) session.renameView(iri, name);
        return;
      }
      case 'duplicate-view': {
        // The copy is filed where the view is — in its folder, else in none (Req 10.27) — in the same change as the
        // copy, which collaborators receive as one update; then opened in a new tab after the tab in use, which keeps
        // its view (Req 24.12, VT-DD-5), and shown in the tree.
        const modelIri = session.modelIri;
        const folderIri = modelContents().folders?.find((f) => f.members.includes(iri))?.iri;
        let copy = '';
        const duplicate = (): void => {
          copy = session.duplicateView(iri);
          if (folderIri && modelIri) applyFolderChange(store, moveToFolder(store, copy, folderIri, modelIri));
        };
        asOneChange(duplicate);
        modelExplorer.refresh();
        await openPane(copy, 'tab');
        modelExplorer.revealIri(copy);
        return;
      }
      case 'delete-view': {
        // In a room, the lock is asked before the question and again after it, because a dialog takes time (Req 7.9).
        // A view that somebody else has open is not refused: the question names them. It is asked once more if
        // somebody opens the view while it is asked, so that nobody's open view is deleted without their name said.
        let named: readonly string[] | undefined;
        for (;;) {
          if (lockRefuses(heldWithView(iri))) return;
          const viewers = locksOfOthers.open.get(iri) ?? [];
          if (named && viewers.every((name) => named!.includes(name))) break;
          named = viewers;
          const view = viewManager.getView?.(iri);
          // The references to it in other views are deleted with it (`collectViewQuads`): counted, by holder (VR-DD-5) —
          // and the relationships it is an end of, as an element's are (VC-7).
          const references = (viewManager.referencesTo?.(iri) ?? []).filter((reference) => reference.holderIri !== iri);
          const holders = new Set(references.map((reference) => reference.holderIri)).size;
          const relationships = relationshipManager.getRelationshipsOf?.(iri).length ?? 0;
          const parts = [
            ...(references.length > 0 ? [`${plural(references.length, 'reference')} to it, in ${plural(holders, 'other view')},`] : []),
            ...(relationships > 0 ? [`${plural(relationships, 'relationship')} with it`] : []),
          ];
          const one = references.length + relationships === 1;
          const withIt = parts.length > 0 ? ` ${parts.join(' and ')} ${one ? 'is' : 'are'} deleted with it.` : '';
          const open = viewers.length > 0 ? ` ${whoHas(viewers)} it open.` : '';
          const ok = await dialogs.confirm(
            'Delete view',
            `Delete the view "${view?.label ?? iri}"?${open} The elements and relationships it shows stay in the model.${withIt}`,
            { confirmLabel: 'Delete view', danger: true },
          );
          if (!ok) return;
        }
        // The view in use, with another tab to take over: that tab is put in use first, as on closing (VT-DD-8). Then
        // the deletion is one step on the undo stack of the diagram in use — undone, the view comes back with its
        // references — and the references to it there leave the canvas with it; its tabs close (Req 24.7). The view in
        // use deleted with no other tab, another view opens in it, afresh.
        if (iri === pane.viewIri) {
          const other = nextInUse(pane, (p) => p.viewIri !== iri);
          if (other) usePane(other);
        }
        if (iri !== session.activeViewIri) diagramCanvas.recordChange(() => session.deleteView(iri));
        else session.deleteView(iri);
        return;
      }
      case 'set-viewpoint': {
        const choice = await chooseViewpoint(viewManager.getView?.(iri)?.viewpointIri);
        if (choice !== null) session.setViewpoint(iri, choice || undefined);
        return;
      }
      case 'add-to-view':
        if (!showsDiagram()) {
          dialogs.toast('Open a diagram view to place it in.', 'warning');
        } else if (detail.kind === 'relationship') {
          if (!diagramCanvas.drawExistingRelationship(iri)) {
            dialogs.toast('Place both of its elements in this view first.', 'warning');
          }
        } else if (!diagramCanvas.placeExisting(iri, undefined, { askToDraw: true })) {
          dialogs.toast('This element cannot be placed here.', 'warning');
        }
        return;
      case 'reveal':
        void revealAnywhere(iri);
        return;
      case 'rename':
        return renameConcept(iri);
      case 'delete-from-model':
        await deleteFromModel(iri);
        return;
      case 'show-source':
      case 'show-target': {
        const rel = relationshipManager.getRelationship?.(iri);
        if (rel) void revealAnywhere(action === 'show-source' ? rel.sourceIri : rel.targetIri);
        return;
      }
      case 'confirm-derivation':
        confirmDerivation(iri);
        return;
      case 'show-history':
        showConceptHistory(iri);
        return;
      case 'new-folder':
        return newFolderIn(detail.folderKind, detail.kind === 'folder' && iri ? iri : undefined);
      case 'rename-folder':
        return renameFolderAt(iri);
      case 'move-to-folder': {
        const kind = detail.folderKind ?? kindOfConcept(iri);
        return kind ? moveToFolderAsked(detail.iris ?? [iri], kind) : undefined;
      }
      case 'delete-folder':
        return deleteFolderAsked(iri);
      case 'duplicate':
        duplicateElement(iri);
        return;
      case 'copy': {
        // Copied to paste into a diagram (Req 10.17).
        const iris = detail.iris ?? [iri];
        if (diagramCanvas.copyConceptsFromMenu(iris)) {
          const one = iris.length === 1;
          const what = detail.kind === 'relationship' ? (one ? 'relationship' : 'relationships') : one ? 'element' : 'elements';
          dialogs.toast(`Copied ${iris.length} ${what}: paste into a diagram to place ${one ? 'it' : 'them'}.`);
        }
        return;
      }
    }
  };

  // ── New views and elements, from the toolbar and the model tree (Req 10.16) ──

  /**
   * A new view of a kind, named — and given a viewpoint — in a dialog, in `folderIri` when given; opened in a new tab
   * after the tab in use, or, made from a place's ＋, after that place's open tab (Req 24.11, 24.12, VT-DD-5), which
   * keeps its view.
   */
  const newView = async (kind: ViewKind, folderIri?: string, place?: string): Promise<void> => {
    const name = await dialogs.prompt(`New ${kind.toLowerCase()}`, 'Name', `New ${kind.toLowerCase()}`);
    if (name === null) return;
    // The metamodels expect every view to declare its viewpoint; offer
    // the choice up front (none is allowed, and settable later).
    const viewpoint = viewpointManager.getViewpoints().length > 0 ? await chooseViewpoint() : '';
    const viewIri = session.createView(kind, {
      label: name,
      ...(viewpoint ? { viewpointIri: viewpoint } : {}),
      ...(folderIri ? { folderIri } : {}),
      open: false,
    });
    if (folderIri) {
      usedFolder(folderIri);
      modelExplorer.refresh();
      // Shown in its folder, folded until now, as an element made in one is (Req 10.22).
      modelExplorer.revealIri(viewIri);
    }
    // The place's open tab as it is now: another, if its tab closed while the name was asked for; the place gone,
    // the tab in use.
    const from = (place === undefined ? undefined : paneById(views.openTabOf(place) ?? '')) ?? pane;
    // The model had no view: the view opens in the pane that showed none.
    if (from === pane && !pane.viewIri) await openView(viewIri);
    else await openPane(viewIri, 'tab', from);
  };

  /**
   * A new element of the model, of a type the loaded metamodels define — `typeIri`, else one chosen from the
   * palette's types — named in a dialog, its type's name offered; in `folderIri` when given. In no view: the
   * tree selects it, to be dragged onto a diagram. One undoable step.
   */
  const newElement = async (folderIri?: string, typeIri?: string): Promise<void> => {
    const modelIri = session.modelIri;
    if (!modelIri) return;
    const types = currentPalette.elementGroups.flatMap((group) =>
      group.elements.filter((type) => !type.isAbstract).map((type) => ({ type, group: group.category })),
    );
    if (types.length === 0) {
      dialogs.toast('No element types: load a metamodel first (Metamodels).', 'warning');
      return;
    }
    const chosen =
      typeIri ??
      (await dialogs.choose(
        'New element',
        types.map(({ type, group }) => ({ value: type.iri, label: type.label, group })),
      ));
    if (!chosen) return;
    const type = types.find((t) => t.type.iri === chosen)?.type;
    const name = await dialogs.prompt(`New ${type?.label ?? 'element'}`, 'Name', type?.label ?? 'New element');
    if (name === null) return;
    let iri = '';
    changeProperties(modelIri, () => {
      iri = elementManager.createElement(chosen, modelIri, { label: name.trim() || (type?.label ?? 'New element') }).value;
      if (folderIri) applyFolderChange(store, moveToFolder(store, iri, folderIri, modelIri));
    });
    if (!iri) return;
    usedFolder(folderIri);
    modelExplorer.refresh();
    modelExplorer.revealIri(iri);
    selectConcept(iri);
  };

  /**
   * Another element like `iri` (Req 10.27): what it says of itself, its names with " (copy)" after them
   * (`elementCopyQuads`), in the model and in its folder, in no view. The tree reveals and selects it, as a new
   * element, ready to be dragged onto a diagram. One undoable step.
   */
  const duplicateElement = (iri: string): void => {
    const modelIri = session.modelIri;
    if (!modelIri) return;
    const contents = modelContents();
    // Of the type the model's list gives the original; else the one it is drawn with, the same rule (Req 2.28).
    const typeIri = [...contents.elements, ...contents.unclassified].find((e) => e.iri === iri)?.typeIri ?? describe(iri)?.typeIri;
    if (!typeIri) return;
    const folderIri = contents.folders?.find((f) => f.members.includes(iri))?.iri;
    let copy = '';
    changeProperties(modelIri, () => {
      copy = elementManager.createElement(typeIri, modelIri).value;
      store.addQuads(elementCopyQuads(store, iri, copy));
      if (folderIri) applyFolderChange(store, moveToFolder(store, copy, folderIri, modelIri));
    });
    if (!copy) return;
    modelExplorer.refresh();
    modelExplorer.revealIri(copy);
    selectConcept(copy);
  };

  // ── The model's folders (Req 10.13–10.15) ────────────────────────────

  /** Folders moved into, most recent first: offered first the next time. */
  let recentFolders: string[] = [];
  const usedFolder = (iri: string | undefined): void => {
    if (iri) recentFolders = [iri, ...recentFolders.filter((f) => f !== iri)].slice(0, RECENT_FOLDERS);
  };

  /** Make a folder change as one step on the open view's undo stack, then show `reveal` in the tree. */
  const changeFolders = (change: FolderChange, reveal?: string): void => {
    if (change.remove.length === 0 && change.add.length === 0) return;
    changeProperties(session.modelIri ?? '', () => applyFolderChange(store, change));
    modelExplorer.refresh();
    if (reveal) modelExplorer.revealIri(reveal);
  };

  const layoutNow = () => folderLayout(modelContents());

  /** A folder in another, or at the top of a group — in the folder standing for it, made with it when there is none. */
  const newFolderIn = async (kind: FolderKind | undefined, parentIri?: string): Promise<void> => {
    const modelIri = session.modelIri;
    if (!modelIri || (!parentIri && !kind)) return;
    const name = await dialogs.prompt('New folder', 'Name', 'New folder');
    if (!name) return;
    const group = parentIri ? undefined : groupFolder(store, modelIri, layoutNow(), kind!);
    const made = newFolder(store, modelIri, name, parentIri ?? group!.iri);
    changeFolders(group ? combine(group.change, made.change) : made.change, made.iri);
  };

  const renameFolderAt = async (iri: string): Promise<void> => {
    const current = modelContents().folders?.find((f) => f.iri === iri)?.label ?? '';
    const name = await dialogs.prompt('Rename folder', 'Name', current);
    if (!name || name === current) return;
    changeFolders(renameFolder(store, iri, name), iri);
  };

  /**
   * Move concepts of a group — or one folder — into a folder of the group, or out of their folders (a folder: to the
   * top of its group), as one step (Req 10.14). The tree stays as it is: the folder flashes — dropped in the tree
   * (`dropped`), the tree flashes it itself — and nothing is revealed, whether or not the tree follows the selection
   * (Req 10.23).
   */
  const moveInto = (iris: string[], kind: FolderKind, folderIri?: string, dropped = false): void => {
    const modelIri = session.modelIri;
    if (!modelIri || iris.length === 0) return;
    const layout = layoutNow();
    const movingFolder = iris.length === 1 && layout.byIri.has(iris[0]);
    const group = movingFolder && !folderIri ? groupFolder(store, modelIri, layout, kind) : undefined;
    try {
      const change = combine(...(group ? [group.change] : []), ...iris.map((iri) => moveToFolder(store, iri, folderIri ?? group?.iri, modelIri)));
      usedFolder(folderIri);
      changeFolders(change);
      if (!dropped) modelExplorer.showMoved(kind, folderIri);
    } catch (error) {
      dialogs.toast((error as Error).message, 'warning');
    }
  };

  /**
   * Ask where concepts of a group — or a folder — go: the group's folders, any
   * but the one moving and those inside it, each with the folders it is in; the
   * ones last moved into first.
   */
  const moveToFolderAsked = async (iris: string[], kind: FolderKind): Promise<void> => {
    if (!session.modelIri || iris.length === 0) return;
    const layout = layoutNow();
    const folder = iris.length === 1 && layout.byIri.has(iris[0]) ? iris[0] : undefined;
    const candidates = [...layout.kinds]
      .filter(([iri, kinds]) => kinds.has(kind) && !(folder && folderWithin(layout, iri, folder)))
      .map(([iri]) => ({ f: layout.byIri.get(iri)!, path: folderPath(layout, iri) }))
      .sort((a, b) => [...a.path, a.f.label].join('\u0000').localeCompare([...b.path, b.f.label].join('\u0000')));
    const recent = recentFolders.map((iri) => candidates.find((c) => c.f.iri === iri)).filter((c): c is (typeof candidates)[number] => Boolean(c));
    const option = (c: (typeof candidates)[number], group?: string) => ({
      value: c.f.iri,
      label: c.f.label,
      ...(c.path.length > 0 ? { detail: `in ${c.path.join(' ▸ ')}` } : {}),
      ...(group ? { group } : {}),
    });
    const groupName = KIND_FOLDER_NAMES[kind];
    const current = folder
      ? layout.byIri.get(folder)?.parentIri
      : iris.length === 1
        ? candidates.find((c) => c.f.members.includes(iris[0]))?.f.iri
        : undefined;
    const choice = await dialogs.choose(
      iris.length > 1 ? `Move ${iris.length} ${KIND_PLURALS[kind]} to folder` : 'Move to folder',
      [
        folder
          ? { value: '', label: `— At the top of ${groupName} —` }
          : { value: '', label: '— No folder —', detail: `Directly under ${groupName}` },
        ...recent.map((c) => option(c, 'Recent')),
        ...candidates.map((c) => option(c, recent.length > 0 ? 'All folders' : undefined)),
      ],
      current && layout.kinds.get(current)?.has(kind) ? current : '',
    );
    if (choice === null) return;
    moveInto(iris, kind, choice || undefined);
  };

  /** A concept's group, as the folders take it. */
  const kindOfConcept = (iri: string): FolderKind | undefined => layoutNow().kindOf.get(iri);

  const deleteFolderAsked = async (iri: string): Promise<void> => {
    const modelIri = session.modelIri;
    if (!modelIri) return;
    const layout = layoutNow();
    const folder = layout.byIri.get(iri);
    const parent = folder?.parentIri ? layout.byIri.get(folder.parentIri) : undefined;
    // The parent is shown when it is a folder of its own, not one standing for a group or the model.
    const shownParent = parent && layout.kinds.has(parent.iri) ? parent : undefined;
    const ok = await dialogs.confirm(
      'Delete folder',
      shownParent
        ? `Delete the folder "${folder?.label ?? iri}"? What it holds stays in the model and moves to "${shownParent.label}".`
        : `Delete the folder "${folder?.label ?? iri}"? What it holds stays in the model and moves up to the top of its group.`,
      { confirmLabel: 'Delete folder', danger: true },
    );
    if (!ok) return;
    changeFolders(deleteFolder(store, iri, modelIri, layout.modelFolder?.iri), shownParent?.iri);
  };

  const onExplorerMove = (e: Event): void => {
    const { iris, kind, folderIri } = (e as CustomEvent<ExplorerMoveDetail>).detail;
    moveInto(iris, kind, folderIri, true);
  };
  modelExplorer.addEventListener('explorer-move', onExplorerMove);

  /**
   * Confirm a potential derivation: state its triple and the qualified predicate
   * leading to it, and its membership of the model — one undoable step.
   */
  const confirmDerivation = (iri: string): void => {
    const quads = confirmationQuads(store, iri, session.modelIri);
    if (quads.length === 0) return;
    changeProperties(iri, () => store.addQuads(quads));
  };

  /** Delete from the model — through the canvas when it is drawn, so it is undoable. */
  const deleteFromModel = async (iri: string): Promise<void> => {
    const result = await diagramCanvas.deleteFromModel(iri);
    if (result) {
      selectTheView();
      // The canvas has drawn the deletion, and has its undo step. So this is no change from elsewhere, after which the
      // canvas would draw the whole diagram at every undo and redo.
      eventBus.emit('model-changed', { origin: 'canvas', viewIri: diagramCanvas.currentView() });
    }
  };

  /** How many relationships the question about drawing them names, one by one. */
  const DRAW_QUESTION_LISTED = 10;

  /** A concept as the questions about drawing relationships name it: a relationship by its name, else its type. */
  const drawnName = (concept: string): string => {
    const rel = relationshipManager.getRelationship?.(concept);
    if (rel && !hasLabel(store, concept)) return labelOf(store, rel.classIri);
    return viewManager.getView?.(concept)?.label || labelOf(store, concept);
  };

  /**
   * Placed from the tree with relationships to what the view shows: draw them all, or none (Req 10.28) — each named
   * by its type and its ends, a relationship at an end by its name or its type. Placed again, the same, drawn to the
   * new placement whether another placement draws them or not.
   */
  const confirmDrawRelationships = ({ iri, relationships, again }: DrawRelationshipsQuestion): Promise<boolean> => {
    const count = relationships.length;
    const listed = relationships
      .slice(0, DRAW_QUESTION_LISTED)
      .map((r) => `${labelOf(store, r.classIri)}: ${drawnName(r.sourceIri)} → ${drawnName(r.targetIri)}`);
    if (count > DRAW_QUESTION_LISTED) listed.push(`and ${count - DRAW_QUESTION_LISTED} more`);
    const them = count === 1 ? 'it' : 'them';
    // Placed again: drawn to this placement, another placement drawing them or not.
    const question = again
      ? `"${drawnName(iri)}" has ${plural(count, 'relationship')} with what this view shows. Draw ${them} to this placement too?`
      : `"${drawnName(iri)}" has ${plural(count, 'relationship')} with what this view shows. Draw ${them} too?`;
    return dialogs.confirm(
      'Draw relationships',
      question,
      {
        confirmLabel: count === 1 ? 'Draw it' : `Draw all ${count}`,
        cancelLabel: count === 1 ? "Don't draw" : 'Draw none',
        details: listed,
        // Not drawn now, they are drawn later, those chosen (Req 10.29).
        hint: 'Later: Draw relationships… on its right-click menu draws those you choose.',
      },
    );
  };

  /**
   * *Draw relationships…* (Req 10.29): what the open view does not draw of the relationships of the selected — or,
   * `view`, of everything it shows — each a switch under its type, all on at first; those left on drawn as one step,
   * and said. Nothing to draw, it says so.
   */
  const drawRelationshipsChosen = async (scope: 'selection' | 'view'): Promise<void> => {
    if (!diagramOpen()) return;
    const found = diagramCanvas.relationshipsNotDrawn(scope);
    if (!found) return;
    const { relationships, concepts } = found;
    const count = relationships.length;
    const whose =
      scope === 'view' ? 'What this view shows' : concepts.length === 1 ? `"${drawnName(concepts[0]!)}"` : `The ${concepts.length} selected`;
    const has = scope === 'selection' && concepts.length > 1 ? 'have' : 'has';
    // A further placement: drawn to it, whether another placement draws them or not (key design decision 87).
    const drawer = scope === 'view' ? 'it' : found.again ? (concepts.length === 1 ? 'this placement' : 'the selected placements') : 'the view';
    if (count === 0) {
      dialogs.toast(
        scope === 'view'
          ? 'This view draws every relationship between what it shows.'
          : `${whose} ${has} no relationship with what this view shows that ${drawer} does not draw.`,
        'info',
      );
      return;
    }
    const byType = new Map<string, RelationshipInfo[]>();
    for (const rel of relationships) {
      const type = labelOf(store, rel.classIri);
      byType.set(type, [...(byType.get(type) ?? []), rel]);
    }
    const fields: FormField[] = [...byType].flatMap(([type, rels]): FormField[] => [
      { name: `type:${type}`, label: `${type} (${rels.length})`, type: 'group', layout: 'list' },
      ...rels.map((rel): FormField => ({ name: rel.iri, label: `${drawnName(rel.sourceIri)} → ${drawnName(rel.targetIri)}`, type: 'checkbox', value: true })),
    ]);
    const message =
      scope === 'view'
        ? `${whose} has ${plural(count, 'relationship')} it does not draw. Untick those to leave out.`
        : `${whose} ${has} ${plural(count, 'relationship')} with what this view shows that ${drawer} does not draw. Untick those to leave out.`;
    const values = await dialogs.form('Draw relationships', fields, {
      message,
      confirmLabel: 'Draw',
      validate: (v) => (relationships.some((rel) => v[rel.iri] === true) ? null : 'Tick a relationship to draw, or Cancel.'),
    });
    if (!values) return;
    const chosen = new Set(relationships.filter((rel) => values[rel.iri] === true).map((rel) => rel.iri));
    const { drawn, left } = diagramCanvas.drawRelationshipsNotDrawn(found, chosen);
    const notDrawn = left > 0 ? `${plural(left, 'relationship')} not drawn: ${left === 1 ? 'it ends' : 'they end'} on a relationship left out, or the view changed` : '';
    if (drawn > 0) dialogs.toast(`Drew ${plural(drawn, 'relationship')}${notDrawn ? `; ${notDrawn}` : ''}.`, 'info');
    else dialogs.toast(`${notDrawn.charAt(0).toUpperCase()}${notDrawn.slice(1)}.`, 'warning');
  };

  const confirmModelDelete = (request: DeleteFromModelRequest): Promise<boolean> => {
    const viewLabels = request.views.map((v) => viewManager.getView?.(v)?.label || v);
    return dialogs.confirm(
      request.kind === 'element' ? 'Delete element from model' : 'Delete relationship from model',
      request.views.length > 0
        ? `"${request.label}" will be removed from the model and from every view it appears in:`
        : `"${request.label}" will be removed from the model.`,
      {
        confirmLabel: 'Delete from model',
        danger: true,
        details: [
          ...viewLabels,
          ...(request.kind === 'element' ? ['— and every relationship connected to it'] : []),
        ],
      },
    );
  };

  // ── Canvas toolbar → diagram-js tool services ────────────────────────
  const onToolbarTool = (e: Event): void => {
    const detail = (e as CustomEvent<ToolbarToolDetail>).detail;
    if (!detail?.tool) return;
    diagramCanvas.setPreferredRelationshipType(undefined);
    diagramCanvas.activateTool(detail.tool, detail.sourceEvent);
  };
  canvasToolbar.addEventListener('toolbar-tool', onToolbarTool);

  // Relationships' names on their lines: off unless switched on, remembered per browser.
  const showRelationshipNames = (shown: boolean): void => {
    canvasToolbar.relationshipNames = shown;
    eachCanvas((canvas) => canvas.setRelationshipNamesShown(shown));
  };
  showRelationshipNames(relationshipNamesShown());
  const onRelationshipNames = (event: Event): void => {
    const shown = (event as CustomEvent<{ shown: boolean }>).detail?.shown === true;
    rememberRelationshipNamesShown(shown);
    showRelationshipNames(shown);
  };
  canvasToolbar.addEventListener('relationship-names', onRelationshipNames);

  // The notation alone, without the look set in the view: off unless switched on, remembered per browser.
  const showNotationOnly = (on: boolean): void => {
    canvasToolbar.notationOnly = on;
    // The Appearance tab says so: what is set there is not drawn meanwhile.
    propertyPanel.notationOnly = on;
    eachCanvas((canvas) => canvas.setNotationOnly(on));
  };
  showNotationOnly(notationOnly());
  // What a concept's own look shows where it sets nothing: its type, as the open view's notation draws it.
  propertyPanel.notationLookOf = (typeIri, kind) => diagramCanvas.notationLookOf(typeIri, kind);
  const onNotationOnly = (event: Event): void => {
    const on = (event as CustomEvent<{ on: boolean }>).detail?.on === true;
    rememberNotationOnly(on);
    showNotationOnly(on);
  };
  canvasToolbar.addEventListener('notation-only', onNotationOnly);

  // Whether la-gram's *Annotations* module is on. It starts on unless the mount options say otherwise, and
  // `setAnnotations`, below, changes it (Req 3.50).
  let annotating = options.annotations !== false;

  // Annotations — what the model's overlays draw over a diagram to present it, and the highlights they lay over it:
  // shown unless switched off, remembered per browser (AL-3). The panes shown are drawn again now, the others when
  // next shown (VT-DD-12).
  // With several overlays, each is shown and hidden by itself as well (Req 3.51).
  let seen: AnnotationsSeen = annotationsSeen();
  const overlayIris = (): string[] => overlaysInOrder(store).map(({ iri }) => iri);
  /** Returns the model's overlays that are drawn, by IRI. */
  const shownOverlays = (): string[] => overlaysSeen(seen, overlayIris());
  /**
   * Returns whether the switch is on. It is off as well while every overlay of the model is hidden by itself, which
   * happens when somebody deletes the only one that was shown.
   */
  const annotationsOn = (): boolean => seen.on && (overlayIris().length === 0 || shownOverlays().length > 0);
  /** Tells the toolbar and every pane which overlays are shown. */
  const applySeen = (): void => {
    const on = annotationsOn();
    const overlays = overlaysInOrder(store);
    const shown = new Set(shownOverlays());
    canvasToolbar.annotations = on;
    canvasToolbar.overlays = overlays.map(({ iri, name }) => ({ iri, name, shown: shown.has(iri) }));
    canvasToolbar.hasAnnotations = overlays.length > 0 || hasLooseAnnotations(store);
    for (const p of panes) {
      const now = p.drawn && p.kind === 'diagram' && (p === pane || views.isShown(p.id));
      p.canvas.setAnnotationsShown(on, now, seen.hidden);
      if (p.drawn && !now) p.stale = true;
    }
  };
  /** Shows and hides overlays as a person chose, and remembers it in this browser. */
  const see = (next: AnnotationsSeen): void => {
    if (next.on === seen.on && next.hidden === seen.hidden) return;
    seen = next;
    rememberAnnotationsSeen(seen);
    applySeen();
    // Nobody draws into what is hidden: back to the diagram (AL-1).
    if (drawIn && !(drawIn === NEW_OVERLAY ? annotationsOn() : shownOverlays().includes(drawIn))) drawInto(undefined);
    // The Appearance tab shows a highlight only while its overlay is shown.
    const { overlay } = propertyPanel.appearance ?? {};
    if (overlay && !shownOverlays().includes(overlay.iri)) followOverlays();
    else if (propertyPanel.appearance) propertyPanel.appearance = selectedLook();
  };
  /**
   * Shows the overlay that something is about to be put in, so that nobody adds what they cannot see. Without an
   * overlay, or for {@link NEW_OVERLAY}, the overlay is still to be made, and turning the switch on is enough.
   */
  const showOverlay = (overlay: string | undefined): void => {
    const overlays = overlayIris();
    see(overlay && overlays.includes(overlay) ? overlayTicked(seen, overlays, overlay, true) : { ...seen, on: true });
  };
  const onAnnotations = (event: Event): void =>
    see(annotationsSwitched(seen, overlayIris(), (event as CustomEvent<{ shown: boolean }>).detail?.shown === true));
  canvasToolbar.addEventListener('annotations', onAnnotations);
  const onOverlayShown = (event: Event): void => {
    const { overlay, shown } = (event as CustomEvent<{ overlay: string; shown: boolean }>).detail;
    see(overlayTicked(seen, overlayIris(), overlay, shown));
  };
  canvasToolbar.addEventListener('overlay-shown', onOverlayShown);
  // The workspace's editing session has no *Model settings*, which is where overlays are renamed and deleted (Req 3.52).
  canvasToolbar.managesOverlays = !options.editingSession;
  canvasToolbar.addEventListener('manage-overlays', () => void editModelSettings('annotations.list'));

  // Where drawing goes (decision 13; AL-1): the diagram, or an overlay — the model's, or, where it has none, the one
  // its first annotation makes. Told to every pane; not kept, so that every model opens on the diagram.
  let drawIn: string | undefined;
  const drawInto = (asked: string | undefined): void => {
    // While the *Annotations* module is off, ignore the overlay asked for, so that new items go into the diagram
    // (Req 3.50).
    const target = annotating ? asked : undefined;
    drawIn = target;
    canvasToolbar.drawingInto = target ?? '';
    for (const p of panes) p.canvas.setDrawingInto(target);
    // Choosing an overlay shows it, since nobody draws on what is hidden.
    if (target) showOverlay(target);
  };
  /**
   * Puts the Appearance tab back on the overlay that the canvas works out, after a choice that changes which one that
   * is (Req 3.53). A tab that shows the look under the highlight goes on showing it.
   */
  const followOverlays = (): void => {
    lookOverlay = undefined;
    if (lookScope === 'overlay') lookScope = undefined;
    if (propertyPanel.appearance) propertyPanel.appearance = selectedLook();
  };
  const onDrawIn = (event: Event): void => {
    drawInto((event as CustomEvent<{ target: string }>).detail?.target || undefined);
    followOverlays();
  };
  canvasToolbar.addEventListener('draw-in', onDrawIn);

  /**
   * Asks for a name and makes another overlay with it, as one undoable step. What is drawn next goes into it. The
   * overlay is made at once, also if nothing is drawn in it later (Req 3.52).
   */
  const newOverlay = async (): Promise<void> => {
    const values = await dialogs.form(
      'New annotations',
      [{ name: 'name', label: 'Name', value: '', hint: 'What they are for, such as a meeting or a review. They are shown and hidden by this name.' }],
      {
        confirmLabel: 'Create',
        validate: ({ name }) => {
          if (!String(name).trim()) return 'The annotations need a name.';
          const same = overlaysInOrder(store).find((overlay) => sameOverlayName(overlay.name, String(name)));
          return same ? `The model has annotations named "${same.name}" already. Choose them in Draw in, or give another name.` : null;
        },
      },
    );
    const modelIri = session.modelIri;
    if (!values || !modelIri) return;
    const change = newOverlayChange(store, modelIri, String(values['name']));
    changeProperties(modelIri, () => applyChange(change));
    drawInto(change.iri);
    followOverlays();
  };
  canvasToolbar.addEventListener('new-overlay', () => void newOverlay());

  // The switch is offered while the model has an overlay, or an annotation whose overlay is gone. A model that nobody
  // annotates has nothing to show or hide (AL-3).
  // The chooser lists the model's overlays, and keeps to what the model has: the overlay just made by the first
  // annotation — or put back by a redo, or by a collaborator — chosen in place of the one to make; the one chosen
  // undone, or deleted, the one to make again where none is left, else the diagram.
  const showAnnotationControls = (): void => {
    const overlays = overlaysInOrder(store);
    applySeen();
    canvasToolbar.drawingTargets = drawingTargetsOf(store);
    if (drawIn === NEW_OVERLAY && overlays.length > 0) drawInto(overlays[0]!.iri);
    else if (drawIn && drawIn !== NEW_OVERLAY && !overlays.some((overlay) => overlay.iri === drawIn)) {
      drawInto(overlays.length === 0 ? NEW_OVERLAY : undefined);
    }
  };
  showAnnotationControls();

  // Applies the state of the *Annotations* module to the toolbar and to every pane (Req 3.50). While the module is
  // off, no pane draws annotations or highlights, even if the *Annotations* switch is remembered as on, and the
  // toolbar, the pad, the right-click menu and the Appearance tab offer no action on them. The model is not changed.
  // Visible panes are drawn again at once. Hidden panes are marked stale, so that they are drawn again when they are
  // next shown (VT-DD-12).
  const applyAnnotating = (): void => {
    canvasToolbar.annotating = annotating;
    for (const p of panes) {
      const now = p.drawn && p.kind === 'diagram' && (p === pane || views.isShown(p.id));
      p.canvas.setAnnotating(annotating, now);
      if (p.drawn && !now) p.stale = true;
    }
    // While the module is off, new items go into the diagram.
    if (!annotating) drawInto(undefined);
    // Give the Appearance tab the look of what is selected on the canvas again, if anything is selected there. The
    // canvas offers no highlight scope while the module is off, so a tab that showed a highlight now shows the look
    // under the highlight.
    if (propertyPanel.appearance) propertyPanel.appearance = selectedLook();
  };
  // Whether a user can switch the module on. It is `false` when the deployment makes the module unavailable, and
  // `undefined` until `setAnnotations` is first called, which happens once the deployment's configuration is read.
  let annotationsOffered: boolean | undefined;
  // Whether the notice has been shown for the open model since the module was last switched.
  let annotationsSaid = false;
  // Shows the notice that the model's annotations are not drawn, at most once for each model while the module stays
  // off. Without the notice, a user could conclude that a model annotated by someone else has no annotations. A model
  // gets the notice when an overlay holds an annotation or a highlight. An overlay that holds nothing is left in the
  // model when its last annotation is removed, and such a model has no annotations to see.
  //
  // This function is called when a model opens and at every call of `setAnnotations`, because a call can tell the
  // interface that the module is offered without switching the module. It is also called when the model changes,
  // because a collaborator may add the model's first annotation.
  const sayAnnotationsOff = (): void => {
    if (annotating || annotationsSaid || !annotationsOffered) return;
    if (overlaysOf(store).every((overlay) => overlay.members + overlay.highlights === 0) && !hasLooseAnnotations(store)) return;
    annotationsSaid = true;
    dialogs.toast(ANNOTATIONS_OFF, 'info');
  };
  const setAnnotations = (on: boolean, offered = true): void => {
    annotationsOffered = offered;
    if (annotating !== on) {
      annotating = on;
      annotationsSaid = false;
      applyAnnotating();
    }
    sayAnnotationsOff();
  };
  if (!annotating) applyAnnotating();

  // The format painter, from the toolbar's button; its state shown on the button.
  const onFormatPainter = (): void => diagramCanvas.toggleFormatPainter();
  canvasToolbar.addEventListener('format-painter', onFormatPainter);
  const onArrangeView = (): void => void arrangeView();
  canvasToolbar.addEventListener('arrange-view', onArrangeView);
  // The arrange options (Req 22): the menu's dialogs, the quick actions, the buttons kept in step with the selection.
  canvasToolbar.sizeReference = sizeSettings().reference;
  canvasToolbar.fitDimension = sizeSettings().fit;
  canvasToolbar.grid = gridSettings();
  const onArrangeSelection = (): void => {
    const available = diagramCanvas.arrangeAvailability();
    canvasToolbar.arrangeSelected = available.selected;
    canvasToolbar.linesSelected = available.lines;
  };
  eventBus.on('selection-changed', onArrangeSelection);
  eventBus.on('view-opened', onArrangeSelection);
  const onArrangeDialog = (event: Event): void => {
    const dialog = (event as CustomEvent<{ dialog: ArrangeDialog }>).detail?.dialog;
    if (dialog === 'relationships') void arrangeRelationshipsDialog();
    else if (dialog === 'grid') void alignToGridDialog();
    else if (dialog === 'sizes') void sizesDialog();
  };
  canvasToolbar.addEventListener('arrange-dialog', onArrangeDialog);
  const onArrangeQuick = (event: Event): void => {
    const action = (event as CustomEvent<{ action: ArrangeQuickAction }>).detail?.action;
    if (!action || !diagramOpen()) return;
    if (action.startsWith('align-') && action !== 'align-to-grid') {
      diagramCanvas.alignSelection(action.slice('align-'.length) as Alignment);
    } else if (action === 'distribute-horizontal' || action === 'distribute-vertical') {
      diagramCanvas.distributeSelection(action === 'distribute-horizontal' ? 'horizontal' : 'vertical');
    } else if (action === 'match-width' || action === 'match-height' || action === 'match-size') {
      diagramCanvas.matchSizes(sizeSettings().reference, action === 'match-width' ? 'width' : action === 'match-height' ? 'height' : 'both');
    } else if (action === 'default-size') {
      sayResized(diagramCanvas.defaultSizes());
    } else if (action === 'fit-text') {
      fitToText(sizeSettings().fit);
    } else if (action === 'align-to-grid') {
      const grid = gridSettings();
      sayAligned(diagramCanvas.alignToGrid(grid.axis, grid.grid), grid);
    } else if (action === 'arrange-relationships') {
      sayRouted(diagramCanvas.arrangeRelationships());
    }
  };
  canvasToolbar.addEventListener('arrange-quick', onArrangeQuick);
  // Fit to text's menu (Req 22.13): the way picked, at once, and what the button does from then on.
  const onFitToText = (event: Event): void => {
    const dimension = (event as CustomEvent<{ dimension: SizeDimension }>).detail?.dimension;
    if (!dimension || !diagramOpen()) return;
    rememberSizeSettings({ ...sizeSettings(), fit: dimension });
    canvasToolbar.fitDimension = dimension;
    fitToText(dimension);
  };
  canvasToolbar.addEventListener('fit-to-text', onFitToText);
  // Match to (Req 22.15): what the match buttons match to from then on, as *Sizes…* keeps it; nothing resized yet.
  const onMatchReference = (event: Event): void => {
    const reference = (event as CustomEvent<{ reference: SizeReference }>).detail?.reference;
    if (!reference) return;
    rememberSizeSettings({ ...sizeSettings(), reference });
    canvasToolbar.sizeReference = reference;
    dialogs.toast(`Match width, Match height and Match size now match to ${REFERENCE_WORDS[reference]}.`, 'info');
  };
  canvasToolbar.addEventListener('match-reference', onMatchReference);
  // Line shape (Req 22.9): the selected lines given the shape picked in the toolbar's menu.
  const onLineShape = (event: Event): void => {
    const shape = (event as CustomEvent<{ shape: LineShape }>).detail?.shape;
    if (shape && diagramOpen()) sayShaped(diagramCanvas.shapeLines(shape));
  };
  canvasToolbar.addEventListener('line-shape', onLineShape);
  // Drawing order (DO-2, DO-3): the selected elements and figures, from the toolbar's Order menu.
  const onDrawingOrder = (event: Event): void => {
    const change = (event as CustomEvent<{ change: DrawingOrderChange }>).detail?.change;
    if (change && diagramOpen()) sayReordered(change, diagramCanvas.reorderSelection(change));
  };
  canvasToolbar.addEventListener('drawing-order', onDrawingOrder);
  const onFormatPainterChanged: ModelEventHandler = (event) => {
    canvasToolbar.formatPainter = (event.detail?.state as 'off' | 'pick' | 'paint' | undefined) ?? 'off';
  };
  eventBus.on('format-painter-changed', onFormatPainterChanged);
  propertyPanel.addEventListener('notation-only', onNotationOnly);

  // Figures — groups, notes, shapes — from the toolbar's second row: open or closed, remembered per browser.
  canvasToolbar.figuresOpen = figureBarOpen();
  const onFiguresOpen = (event: Event): void => {
    const open = (event as CustomEvent<{ open: boolean }>).detail?.open === true;
    rememberFigureBarOpen(open);
    canvasToolbar.figuresOpen = open;
  };
  canvasToolbar.addEventListener('figures-open', onFiguresOpen);
  const onFigureDragStart = (event: Event): void => {
    const detail = (event as CustomEvent<ToolbarFigureDetail>).detail;
    if (!detail) return;
    diagramCanvas.startCreateFigure(detail.kind, detail.shapeType, detail.sourceEvent, detail.preset);
  };
  canvasToolbar.addEventListener('figure-drag-start', onFigureDragStart);
  // *Picture…* (Req 3.49): the files chosen put on the diagram in use, in sight.
  const onPicturesChosen = (event: Event): void => {
    const files = (event as CustomEvent<ToolbarPicturesDetail>).detail?.files ?? [];
    if (files.length === 0) return;
    if (!diagramCanvas.takesPictures()) {
      dialogs.toast('Open a diagram to put pictures on it.', 'warning');
      return;
    }
    void diagramCanvas.placePictureFiles(files);
  };
  canvasToolbar.addEventListener('pictures-chosen', onPicturesChosen);

  // The look of what is selected on the canvas, from the Appearance tab: one undoable step for every one of them.
  const onAppearanceChange = (event: Event): void => {
    const detail = (event as CustomEvent<AppearanceChangeDetail>).detail;
    const changes = detail?.changes;
    const viewIri = session.activeViewIri;
    const targets = propertyPanel.appearance?.targets ?? [];
    if (!changes || !viewIri || targets.length === 0) return;
    // A highlight (AL-5): the overlay's style laid over each, as one undoable step; the scope stays the annotations'.
    if (detail.overlay) {
      diagramCanvas.writeHighlight(
        targets.map((target) => target.iri),
        detail.overlay,
        changes,
      );
      lookScope = 'overlay';
      lookOverlay = detail.overlay;
      propertyPanel.appearance = selectedLook();
      return;
    }
    if (!viewManager.setAppearance) return;
    // For one presentation context — its style for it (core-vis 0.7) — or for every one; and, written for every one,
    // what the context's own says of the same taken away, so that it shows there too.
    const cleared = detail.clearContext
      ? (Object.fromEntries(detail.clearContext.keys.map((key) => [key, null])) as AppearanceChanges)
      : undefined;
    // An element it draws as its icon now, or as a box again, takes that figure's size in the same step (Req 2.14).
    const elements = targets.filter((target) => target.kind === 'element').map((target) => target.iri);
    diagramCanvas.recordLookChange(() => {
      for (const target of targets) {
        viewManager.setAppearance!(viewIri, target.iri, changes, detail.context);
        if (cleared && detail.clearContext && target.kind === 'element') viewManager.setAppearance!(viewIri, target.iri, cleared, detail.clearContext.context);
      }
    }, elements);
    // The scope a change is made in stays the tabs' until the selection or the presentation changes: a change that
    // empties the presentation's own look (Remove image, a picture given up for its element's) does not switch them
    // to every presentation.
    if (diagramCanvas.presentationContextInUse) lookScope = detail.context ? 'context' : 'every';
    eachCanvas((canvas) => canvas.refreshLabels());
    propertyPanel.appearance = selectedLook();
  };
  propertyPanel.addEventListener('appearance-change', onAppearanceChange);

  // The scope bar: the look for the presentation chosen, or for every one — or the highlight in the annotations
  // (AL-5), which are shown for it, a highlight being drawn only while they are.
  const onLookScopeChange = (event: Event): void => {
    const detail = (event as CustomEvent<LookScopeChangeDetail>).detail;
    lookScope = detail?.overlay ? 'overlay' : detail?.everyContext ? 'every' : 'context';
    if (lookScope === 'overlay') showOverlay(propertyPanel.appearance?.overlay?.iri);
    propertyPanel.appearance = selectedLook();
  };
  propertyPanel.addEventListener('look-scope-change', onLookScopeChange);

  // The scope bar's *Highlight in ‹name›* (AL-5): ticked, what is selected highlighted in that overlay, as from the
  // right-click menu — the annotations shown first — and the tab on its highlight; cleared, that overlay's highlight
  // taken away and the tab on its own look.
  const onHighlightToggle = (event: Event): void => {
    const detail = (event as CustomEvent<HighlightToggleDetail>).detail;
    if (!detail?.overlay) return;
    if (detail.on) {
      showOverlay(detail.overlay);
      diagramCanvas.highlightSelected(detail.overlay);
      lookScope = 'overlay';
    } else {
      diagramCanvas.removeSelectedHighlights(detail.overlay);
      lookScope = undefined;
    }
    // The tab stays on this overlay, also where another one highlights the same thing.
    lookOverlay = detail.overlay;
    propertyPanel.appearance = selectedLook();
  };
  propertyPanel.addEventListener('highlight-toggle', onHighlightToggle);

  // Another overlay chosen in the list of *Highlight in* (Req 3.53): shown, as choosing one in *Draw in* shows it, and
  // the tab on its highlight if it has one here, else on the look under it.
  const onHighlightOverlay = (event: Event): void => {
    const overlay = (event as CustomEvent<HighlightOverlayDetail>).detail?.overlay;
    if (!overlay) return;
    showOverlay(overlay);
    lookScope = undefined;
    lookOverlay = overlay;
    propertyPanel.appearance = selectedLook();
  };
  propertyPanel.addEventListener('highlight-overlay', onHighlightOverlay);

  // The Label tab: what the selected elements' labels say, in the presentation context chosen or in every one.
  const onLabelExpressionChange = (event: Event): void => {
    const detail = (event as CustomEvent<LabelExpressionChangeDetail>).detail;
    const viewIri = session.activeViewIri;
    const targets = (propertyPanel.appearance?.targets ?? []).filter((t) => t.kind === 'element');
    const write = viewManager.setLabelExpression?.bind(viewManager);
    if (!detail || !viewIri || targets.length === 0 || !write) return;
    const context = diagramCanvas.presentationContextInUse;
    diagramCanvas.recordChange(() => {
      for (const target of targets) {
        if (detail.all) {
          if (context) write(viewIri, target.iri, context, null);
          write(viewIri, target.iri, undefined, null);
        } else if (detail.everyContext || !context) {
          write(viewIri, target.iri, undefined, detail.expression);
          // So that it shows in this context too.
          if (context) write(viewIri, target.iri, context, null);
        } else write(viewIri, target.iri, context, detail.expression);
      }
    });
    eachCanvas((canvas) => canvas.refreshLabels());
    propertyPanel.appearance = selectedLook();
  };
  propertyPanel.addEventListener('label-expression-change', onLabelExpressionChange);

  // Names by presentation: an element's name for one audience (core 0.5.0's SKOS-XL names), undoably.
  const onContextNameChange = (event: Event): void => {
    const detail = (event as CustomEvent<ContextNameChangeDetail>).detail;
    if (!detail) return;
    changeProperties(detail.elementIri, () => {
      const { remove, add } = contextNameChange(store, detail.elementIri, detail.context, detail.name);
      if (remove.length > 0) store.removeQuads(remove);
      if (add.length > 0) store.addQuads(add);
    });
    eachCanvas((canvas) => canvas.refreshLabels());
    propertyPanel.reload();
  };
  propertyPanel.addEventListener('context-name-change', onContextNameChange);

  // Pictures by presentation: an element's own picture for every audience, or for one (core 0.5.0), undoably.
  const onContextPictureChange = (event: Event): void => {
    const detail = (event as CustomEvent<ContextPictureChangeDetail>).detail;
    if (!detail) return;
    changeProperties(detail.elementIri, () => {
      const { remove, add } = pictureChange(store, detail.elementIri, detail.context ?? undefined, detail.url);
      if (remove.length > 0) store.removeQuads(remove);
      if (add.length > 0) store.addQuads(add);
    });
    eachCanvas((canvas) => canvas.refreshLabels());
    propertyPanel.reload();
    modelExplorer.requestUpdate();
  };
  propertyPanel.addEventListener('context-picture-change', onContextPictureChange);

  // ── Looks to share, and an element's own (core-vis 0.11) ─────────────
  const applyChange = (change: { remove: Quad[]; add: Quad[] }): void => {
    if (change.remove.length > 0) store.removeQuads(change.remove);
    if (change.add.length > 0) store.addQuads(change.add);
  };
  /** What is drawn and what it is drawn with again, and the tabs, after a look changed in the model. */
  const lookChanged = (): void => {
    eachCanvas((canvas) => canvas.refreshLabels());
    if (propertyPanel.appearance) propertyPanel.appearance = selectedLook();
    propertyPanel.reload();
  };
  /** A node's or a link's info in the open view, by its IRI. */
  const drawnInfo = (viewIri: string, iri: string): NodeInfo | LinkInfo | undefined =>
    viewManager.getNode(viewIri, iri) ?? viewManager.getLinks(viewIri).find((link) => link.linkIri === iri);
  /** A node's or a link's own style in a scope: for one presentation context, or for every one — a figure's in it. */
  const ownIn = (info: NodeInfo | LinkInfo, context: string | undefined): Appearance | undefined =>
    context ? info.contextAppearances?.[context] : 'figure' in info && info.figure ? appearanceOfFigure(info.figure) : info.appearance;

  /**
   * The Style row's actions (Req 3.38–3.40): a named style saved from the look shown; the selected detached from what
   * they are based on; the look saved as their element's own; *Manage styles…*, File › Settings… › Styles at the style
   * based on. Each one undoable step, after any question asked.
   */
  const onStyleAction = async (event: Event): Promise<void> => {
    const detail = (event as CustomEvent<StyleActionDetail>).detail;
    const viewIri = session.activeViewIri;
    const modelIri = session.modelIri;
    const selection = propertyPanel.appearance;
    const targets = selection?.targets ?? [];
    const setAppearance = viewManager.setAppearance?.bind(viewManager);
    if (!detail || !viewIri || !modelIri || !selection || !setAppearance) return;
    // The look shown, of the tab's fields: what a named style is made of, or updated from.
    const look = lookValues(detail.look);
    /** Every one selected based on `iri`, its own values for what that style sets taken away so the style shows. */
    const baseOn = (iri: string, given: Appearance): void => {
      const cleared = Object.fromEntries(Object.keys(lookValues(given)).map((key) => [key, null])) as AppearanceChanges;
      if (detail.overlay) {
        // Its highlight in that style (AL-5): the overlay's style based on it, the overlay made with it where it is the
        // one a first annotation makes.
        const into = overlayToDrawIn(store, modelIri, detail.overlay);
        if (!into || !viewManager.setOverlayAppearance) return;
        for (const target of targets) viewManager.setOverlayAppearance(viewIri, target.iri, into, { ...cleared, basedOn: iri });
        return;
      }
      for (const target of targets) setAppearance(viewIri, target.iri, { ...cleared, basedOn: iri }, detail.context);
    };
    /** The named style's look made `look` for the tab's fields: what it set that the look does not, taken away. */
    const replacing = (current: Appearance): AppearanceChanges =>
      Object.fromEntries(selection.fields.filter((key) => look[key] !== undefined || current[key] !== undefined).map((key) => [key, look[key] ?? null])) as AppearanceChanges;
    switch (detail.action) {
      case 'save': {
        const sets = styleSetsOf(store, modelIri);
        const A_NEW_SET = '';
        const values = await dialogs.form(
          'Save as style',
          [
            { name: 'name', label: 'Name', value: '', hint: 'What it is called wherever a diagram element is given it: "Strategic", "To retire".' },
            ...(sets.length > 0
              ? [
                  {
                    name: 'set',
                    label: 'Style set',
                    type: 'select' as const,
                    value: sets[0]!.iri,
                    options: [...sets.map((set) => ({ value: set.iri, label: set.name })), { value: A_NEW_SET, label: 'A new set' }],
                  },
                ]
              : []),
            {
              name: 'setName',
              label: sets.length > 0 ? 'New set' : 'Style set',
              value: sets.length > 0 ? '' : 'Standard styles',
              hint: sets.length > 0 ? 'Its name, when A new set is chosen.' : 'The set it is kept in, in the model: a new one.',
            },
            { name: 'definition', label: 'What it is for', value: '', hint: 'Optional.' },
          ],
          {
            confirmLabel: 'Save',
            message: 'The look shown becomes a style the model’s diagrams can use. What is selected is given it, and follows it as it changes.',
            validate: (v) => {
              if (!String(v.name ?? '').trim()) return { message: 'A style needs a name.', field: 'name' };
              const newSet = sets.length === 0 || v.set === A_NEW_SET;
              return newSet && !String(v.setName ?? '').trim() ? { message: 'A new set needs a name.', field: 'setName' } : null;
            },
          },
        );
        if (!values) return;
        changeProperties(modelIri, () => {
          let setIri = sets.length > 0 ? String(values.set ?? '') : A_NEW_SET;
          if (setIri === A_NEW_SET) {
            const made = newStyleSetChange(store, modelIri, String(values.setName));
            applyChange(made);
            setIri = made.iri;
          }
          const definition = String(values.definition ?? '').trim();
          const made = newNamedStyleChange(setIri, String(values.name), look, definition ? { definition } : {});
          applyChange(made);
          baseOn(made.iri, look);
        });
        break;
      }
      case 'detach': {
        const overlay = detail.overlay;
        if (overlay) {
          // A highlight keeps the look it had (AL-5): what the style gives, for every presentation, written in where the
          // highlight sets none — a highlight being the same in every presentation.
          changeProperties(modelIri, () => {
            for (const target of targets) {
              const info = drawnInfo(viewIri, target.iri);
              const highlight = info?.overlayAppearances?.[overlay];
              if (!info || !highlight?.basedOn || !viewManager.setOverlayAppearance) continue;
              const base = lookValues(info.basedOnLooks?.[highlight.basedOn]);
              const given = (Object.keys(base) as AppearanceKey[]).filter((key) => highlight[key] === undefined);
              viewManager.setOverlayAppearance(viewIri, target.iri, overlay, {
                ...(Object.fromEntries(given.map((key) => [key, base[key]])) as AppearanceChanges),
                basedOn: null,
              });
            }
          });
          break;
        }
        // Each keeps the look it had, in every presentation: what it was based on written in where its own style sets
        // none — for its style for every presentation, that style's looks for each on its style for it (core-vis 0.11).
        changeProperties(modelIri, () => {
          for (const target of targets) {
            const info = drawnInfo(viewIri, target.iri);
            const own = info ? ownIn(info, detail.context) : undefined;
            if (!info || !own?.basedOn) continue;
            const every = ownIn(info, undefined);
            const before = { ...(every ? { appearance: every } : {}), ...(info.contextAppearances ? { contextAppearances: info.contextAppearances } : {}) };
            const after = detachedLooks({ ...info, ...before }, (base, context) => base === own.basedOn && context === detail.context);
            const write = (from: Appearance | undefined, to: Appearance | undefined, context: string | undefined) => {
              const changes = Object.fromEntries(
                STYLE_KEYS.filter((key) => from?.[key] !== to?.[key]).map((key) => [key, to?.[key] ?? null]),
              ) as AppearanceChanges;
              if (Object.keys(changes).length > 0) setAppearance(viewIri, target.iri, changes, context);
            };
            write(before.appearance, after.appearance, undefined);
            const contexts = new Set([...Object.keys(before.contextAppearances ?? {}), ...Object.keys(after.contextAppearances ?? {})]);
            for (const context of contexts) write(before.contextAppearances?.[context], after.contextAppearances?.[context], context);
          }
        });
        break;
      }
      case 'manage':
        // Where the model's styles are changed, renamed and deleted, for every presentation and for each.
        await openStyleSettings(detail.style);
        return;
      case 'save-own': {
        const concept = detail.concept;
        if (!concept) return;
        const saved = savedLookOf(store, concept);
        const name = labelOf(store, concept);
        // A look of its own the selected are not based on is not replaced unasked.
        if (saved && selection.style?.basedOn !== saved.iri) {
          const ok = await dialogs.confirm(
            `${name}’s look`,
            `"${name}" has a look of its own. Replace it with the look shown? Its diagram elements based on it are drawn so.`,
            { confirmLabel: 'Replace' },
          );
          if (!ok) return;
        }
        changeProperties(concept, () => {
          applyChange(conceptStyleChange(store, concept, undefined, replacing(saved?.look ?? {})));
          const now = savedLookOf(store, concept);
          if (now) baseOn(now.iri, look);
        });
        break;
      }
    }
    lookChanged();
  };
  propertyPanel.addEventListener('style-action', onStyleAction);

  /**
   * An element's or a relationship's own look (Req 3.40), at the foot of the Appearance tab: changed for every
   * presentation or one; a presentation's taken away; or the whole deleted — after asking, what is based on it keeping
   * what it gave.
   */
  const onConceptLookChange = async (event: Event): Promise<void> => {
    const detail = (event as CustomEvent<ConceptLookChangeDetail>).detail;
    if (!detail) return;
    const concept = detail.conceptIri;
    const context = detail.context ?? undefined;
    if (detail.remove && !context) {
      const saved = savedLookOf(store, concept);
      const uses = saved ? stylesBasedOn(store, nn(saved.iri)).length : 0;
      const name = labelOf(store, concept);
      const ok = await dialogs.confirm(
        `Delete ${name}’s look`,
        uses > 0
          ? `Delete the look of its own "${name}" has, for every presentation and for each? ${uses === 1 ? 'The diagram element based on it keeps' : `The ${uses} diagram elements based on it keep`} the look they have, no longer following it.`
          : `Delete the look of its own "${name}" has, for every presentation and for each? No diagram element is based on it.`,
        { confirmLabel: 'Delete', danger: true },
      );
      if (!ok) return;
    }
    changeProperties(concept, () =>
      applyChange(
        !detail.remove
          ? conceptStyleChange(store, concept, context, detail.changes ?? {})
          : context
            ? removeConceptLookChange(store, concept, context)
            : deleteConceptLookChange(store, concept),
      ),
    );
    lookChanged();
  };
  propertyPanel.addEventListener('concept-look-change', onConceptLookChange);

  // ── Palette generation ───────────────────────────────────────────────
  let currentMetamodelIri: string | undefined;
  let currentAxisIri: string | undefined;

  /** Icons a metamodel names that do not load: drawn from the notation instead. */
  const brokenIcons = new Set<string>();
  const triedIcons = new Set<string>();
  let iconRepair: ReturnType<typeof setTimeout> | undefined;
  const isBroken = (url: string): boolean => brokenIcons.has(url);
  /** The model tree's type icons as read, for the notation's version they were read for (Req 10.24). */
  const treeTypeIcons = new Map<string, TreeTypeIcon | undefined>();
  let treeTypeIconsFor = -1;
  /**
   * Try each icon the palette names (once); one that does not load — the
   * ArchiMate 3.2 ontology names relationship images never published, and a
   * notation may name glyphs not yet published — is swapped for a drawn one, in
   * the palette and the canvas's menus: an element type's figure, a
   * relationship type's line.
   */
  const tryIcons = (palette: PaletteDefinition): void => {
    if (typeof Image !== 'function') return;
    const failed = (iconUrl: string) => () => {
      brokenIcons.add(iconUrl);
      iconRepair ??= setTimeout(() => {
        iconRepair = undefined;
        currentPalette = withElementIcons(withRelationshipIcons(currentPalette, isBroken), isBroken);
        palettePanel.palette = currentPalette;
        eachCanvas((canvas) => canvas.updatePaletteDefinition(currentPalette, { iconsOnly: true }));
        // The tree's relationship icons, drawn in place of the ones that do not load.
        treeTypeIcons.clear();
        modelExplorer.requestUpdate();
      }, 50);
    };
    const named = [
      ...palette.elementGroups.flatMap((g) => g.elements),
      ...palette.relationshipTypes,
    ];
    for (const { iconUrl } of named) {
      if (!iconUrl || iconUrl.startsWith('data:') || triedIcons.has(iconUrl)) continue;
      triedIcons.add(iconUrl);
      const href = iconHref(iconUrl, assetUrl);
      if (!href) {
        failed(iconUrl)();
        continue;
      }
      const probe = new Image();
      probe.onerror = failed(iconUrl);
      probe.src = href;
    }
  };

  const regeneratePalette = (): void => {
    const context = app.activePresentationContext();
    // The loaded metamodels' default sets in load order: the primary's styles
    // the palette when no context chooses, the others are the fallback layers
    // for classes the active set does not describe (Req 2.16).
    const defaultNotationSetIris = app
      .loadedMetamodels()
      .flatMap((m) => (m.notationSetIri ? [m.notationSetIri] : []));
    // In load order too: the first language's classification stays the default grouping.
    const metamodelIris = app.loadedMetamodels().map((m) => m.metamodelIri);
    // Each with the documents it loaded: what the palette says is missing from it (Req 2.24).
    const checkedMetamodels = app.loadedMetamodels().map((m) => ({
      iri: m.metamodelIri,
      label: (m.info?.name || m.metamodelIri).replace(/\s+Metamodel$/i, ''),
      documents: (m.assets ?? []).filter((a) => a.outcome === 'loaded' || a.outcome === 'already-loaded').map((a) => a.documentIri),
      conceptDocuments: (m.assets ?? []).filter((a) => a.via === 'arch:modelConcepts').map((a) => a.documentIri),
    }));
    // A type its notation publishes no icon for — or one that does not load —
    // is shown with one drawn from its notation: an element type's figure, a
    // relationship type's line and ends.
    const generated = withRelationshipIcons(
      paletteGenerator.generatePalette(currentMetamodelIri, {
        preferredLanguage: options.language,
        ...(metamodelIris.length > 0 ? { metamodelIris } : {}),
        ...(checkedMetamodels.length > 0 ? { metamodels: checkedMetamodels } : {}),
        ...(currentAxisIri ? { axisIri: currentAxisIri } : {}),
        ...(context ? { presentationContextIri: context } : {}),
        ...(defaultNotationSetIris.length > 0 ? { defaultNotationSetIris } : {}),
      }),
      isBroken,
    );
    tryIcons(generated);
    const palette = withElementIcons(generated, isBroken);
    // The active axis may differ from the requested one when the metamodel does
    // not publish it; follow what the generator actually used.
    currentAxisIri = palette.activeAxisIri;
    currentPalette = palette;
    lookStyles.update(palette);
    // Types by their prefixed names (`am4:Serving`), from the loaded vocabularies' prefixes.
    const prefixes = app.modelIO.collectPrefixes();
    const prefixedName = (iri: string): string => curieOf(iri, prefixes);
    palettePanel.prefixedName = prefixedName;
    typeGuidePanel.prefixedName = prefixedName;
    palettePanel.palette = palette;
    eachCanvas((canvas) => canvas.updatePaletteDefinition(palette));
    propertyPanel.typeChoices = typeChoicesFor(propertyPanel.heading);
  };

  /** Both closures and the palette made again, where a type of the model's own was declared or taken away since they were. */
  const followOwnTypes = (): void => {
    if (!ownTypesChanged) return;
    ownTypesChanged = false;
    classClosure = buildClassClosure(store);
    closure = typeClosure(store);
    contentsIndex.invalidate();
    regeneratePalette();
  };

  const onAxisChange = (e: Event): void => {
    const detail = (e as CustomEvent<PaletteAxisChangeDetail>).detail;
    currentAxisIri = detail.axisIri;
    regeneratePalette();
  };
  palettePanel.addEventListener('palette-axis-change', onAxisChange);
  palettePanel.addEventListener('palette-show-assets', () => void runCommand({ command: 'show-assets' }));

  // ── Views on the canvas ──────────────────────────────────────────────
  /** Switches the pane in use to a diagram, a catalog or a matrix, and hides what the pane shows for the other two. */
  const setActiveCanvasView = (kind: CanvasViewKind): void => {
    activeKind = kind;
    pane.kind = kind;
    canvasHost.hidden = kind !== 'diagram';
    showCanvasToolbar();
    catalogView.hidden = kind !== 'catalog';
    matrixView.hidden = kind !== 'matrix';
  };
  let activeKind: CanvasViewKind = 'diagram';

  /** Returns whether the pane in use shows a diagram. Otherwise it shows a catalog, a matrix or the notice `noView`. */
  const showsDiagram = (): boolean => activeKind === 'diagram' && !noView.isConnected;

  /**
   * Shows the canvas toolbar while the pane in use shows a diagram, because the tools work on a diagram only. Otherwise
   * the toolbar keeps its room, empty (VT-DD-10): the tabs lie under it, and would move up under the pointer as a
   * catalog's tab is pressed.
   */
  const showCanvasToolbar = (): void => {
    canvasToolbar.style.visibility = showsDiagram() ? '' : 'hidden';
  };

  const viewpointOf = (viewIri: string | undefined): ViewpointInfo | undefined => {
    const vpIri = viewIri ? viewManager.getView?.(viewIri)?.viewpointIri : undefined;
    if (!vpIri) return undefined;
    return viewpointManager.getViewpoints().find((v) => v.iri === vpIri);
  };

  const kindOfView = (viewIri: string | undefined): CanvasViewKind => {
    const type = viewIri ? viewManager.getView?.(viewIri)?.type : undefined;
    return type === 'Catalog' ? 'catalog' : type === 'Matrix' ? 'matrix' : 'diagram';
  };

  /**
   * What a pane's canvas shows for its view: a diagram drawn; for a catalog none, the catalog's steps kept on it from
   * now on (Req 12.6); for a matrix none. Each begins its steps afresh.
   */
  const showOnCanvas = (canvas: DiagramCanvas, kind: CanvasViewKind, viewIri: string | undefined): void => {
    if (kind === 'catalog' && viewIri) canvas.showCatalog(viewIri);
    else canvas.showView(kind === 'diagram' ? viewIri : undefined);
  };

  /**
   * Returns the session's open view, or `undefined` if the model does not have that view. The session goes on naming a
   * view that is gone while the model has no view at all, as can happen in a room (key design decision 150), and while
   * undo can bring the view back (`holds`).
   */
  const openViewIri = (): string | undefined => {
    const viewIri = session.activeViewIri;
    return viewIri && viewManager.getView && !viewManager.getView(viewIri) ? undefined : viewIri;
  };

  /** The notice in place of the diagram while the model has no view. */
  const noView = noViewNotice(() => void newView('Diagram'));
  /** Shows the notice in the pane in use if the model has no view that could be open there, and removes it otherwise. */
  const showNoView = (): void => {
    const none = !pane.viewIri && session.modelIri !== undefined && modelHeld() && viewManager.getViews().length === 0;
    if (none) pane.element.append(noView);
    else noView.remove();
    showCanvasToolbar();
  };

  /** Put the session's open view on screen, in the pane in use, with its viewpoint applied. */
  const showActiveView = (): void => {
    const viewIri = openViewIri();
    const kind = kindOfView(viewIri);
    // Another view takes the place of a catalog, for example because somebody else has deleted the catalog.
    if (catalogView.viewIri !== viewIri) catalogView.saveEdit();
    pane.viewIri = viewIri;
    setActiveCanvasView(kind);
    showOnCanvas(diagramCanvas, kind, viewIri);
    pane.drawn = true;
    pane.stale = false;
    // A catalog lists, and a matrix indexes, the elements the view presents (arch:inView).
    catalogView.viewIri = kind === 'catalog' && viewIri ? viewIri : '';
    matrixView.viewIri = kind === 'matrix' && viewIri ? viewIri : '';
    if (kind === 'catalog') catalogView.refresh();
    if (kind === 'matrix') matrixView.refresh();
    showNoView();
    followActiveView();
  };

  /** What follows the open view, drawn already: the viewpoint, the tree, the toolbar, the panes' headers. */
  const followActiveView = (): void => {
    const viewIri = session.activeViewIri;
    setActiveCanvasView(pane.kind);
    const viewpoint = viewpointOf(viewIri);
    palettePanel.activeViewpoint = viewpoint && viewpoint.permittedElements.length > 0 ? viewpoint : undefined;
    const permitted = viewpoint ? new Set(viewpoint.permittedElements) : undefined;
    diagramCanvas.setViewpointFilter(permitted && permitted.size > 0 ? (typeIri) => permitted.has(typeIri) : undefined);

    modelExplorer.activeViewIri = viewIri;
    refreshToolbar();
    showPanes();
  };

  // ── The views at once: the panes (Req 24, WB-20..WB-23) ────
  /** The marker on what the pane in use has selected, in the other panes (SV-8). */
  const SELECTED_ELSEWHERE_MARKER = 'la-selected-elsewhere';
  let syncSelection = views.syncSelection;
  /** Being put in use: the session's open view is the pane's, its drawing kept (split view's SV-DD-1). */
  let switchingPane = false;
  /** A tab's command stack, the one its diagram's undo and redo work on. */
  const stackOf = (p: Pane): unknown => (p.canvas.getDiagram() as unknown as { get(name: string): unknown } | null)?.get('commandStack');
  /**
   * Whether the tab in use holds its view gone (VT-DD-8): undo there brings it back, because of the steps undo takes
   * back, the last to touch the view's `rdf:type arch:View` statement took it away — a change of the whole model that
   * found no diagram to hand over to (`handOverFor`). As the stack says, so again on redo, and after another such
   * change; not once undo has brought the view back, nor after a step that brought it back otherwise, nor once another
   * view opens in the tab, which clears its steps.
   */
  const holds = (p: Pane): boolean => {
    const viewIri = p.viewIri;
    if (p !== pane || p.kind !== 'diagram' || !viewIri) return false;
    // A view there is not held, and its steps, a whole model each where a restore is among them, are not walked.
    if (viewManager.getView?.(viewIri)) return false;
    return undoBringsBack(
      stackOf(p),
      (q) => q.subject.value === viewIri && q.predicate.value === IRI.rdfType && q.object.value === IRI.View && q.graph.termType === 'DefaultGraph',
    );
  };
  /** A view opened by a hand-over (`handOver`): no view the person opened, so a maximized panel stays so. */
  let handingOver = false;
  /** What other collaborators hold: marked and locked in every pane, and in a pane opened later. */
  let heldByOthers: { marker?: string; iris: ReadonlySet<string> } = { iris: new Set() };
  let locksOfOthers: Locks = NO_LOCKS;

  /**
   * The panes' tabs, each its view's name, which pane is in use, and the toolbar's *Split* — as the panes are now. The
   * views are split while their tabs are in more than one place (Req 24.1, VT-DD-7): only then is the pane in use
   * outlined, and *Split* pressed.
   */
  const showPanes = (): void => {
    const split = views.placeCount > 1;
    for (const p of panes) {
      const info = p.viewIri ? viewManager.getView?.(p.viewIri) : undefined;
      // A catalog's and a matrix's with its kind (WB-20); the view kept with the pane (WB-23).
      const none = noView.isConnected ? 'No view' : '';
      const title = info ? `${info.label || 'Untitled view'}${info.type !== 'Diagram' ? ` (${info.type.toLowerCase()})` : ''}` : none;
      // The tab that holds its view gone keeps the view's name, which undo brings back (`holds`).
      if (info || !holds(p)) views.setPane(p.id, { title, view: p.viewIri });
      p.element.classList.toggle('la-pane-in-use', split && p === pane);
    }
    appToolbar.split = split;
    appToolbar.syncSelection = syncSelection;
  };

  /** A marker on exactly these concepts in a pane: at once if it is shown, else kept until it is (VT-DD-12). */
  const markPane = (p: Pane, marker: string, iris: ReadonlySet<string>): void => {
    if (views.isShown(p.id)) p.canvas.setMarkers(marker, iris);
    else p.canvas.keepMarkers(marker, iris);
  };

  /** Whether *Sync selection*'s outlines may be on a pane: taken off once as it is turned off, then left (VT-DD-12). */
  let outlining = false;
  /**
   * Outline in every other pane what is selected in the pane in use (SV-8, WB-22): on its canvas by a marker, in a
   * catalog by its row. Nothing with *Sync selection* off, or one pane: the outlines taken off once, and no pane walked
   * on each selection after. A pane not shown is outlined when it is (VT-DD-12).
   */
  const syncSelectionMarks = (): void => {
    const on = syncSelection && panes.length > 1;
    if (!on && !outlining) return;
    outlining = on;
    const selected = !on ? [] : activeKind === 'diagram' ? diagramCanvas.selectedIris() : propertyPanel.selectedIri ? [propertyPanel.selectedIri] : [];
    const marked = new Set(selected);
    for (const p of panes) {
      markPane(p, SELECTED_ELSEWHERE_MARKER, p !== pane ? marked : new Set<string>());
      // A catalog not shown is told when it is; the outlines taken off, each at once.
      if (p !== pane && p.kind === 'catalog' && (!on || views.isShown(p.id))) p.catalog.selectedIri = selected.find((iri) => isElement(iri)) ?? '';
    }
  };

  /**
   * A pane's view drawn in it as the store has it — a diagram on its canvas, a catalog listed, a matrix indexed — the
   * part for its kind shown.
   */
  const drawInPane = (p: Pane): void => {
    const { viewIri, kind } = p;
    p.host.hidden = kind !== 'diagram';
    p.catalog.hidden = kind !== 'catalog';
    p.matrix.hidden = kind !== 'matrix';
    p.canvas.setModelIri(session.modelIri ?? DEFAULT_MODEL_IRI);
    showOnCanvas(p.canvas, kind, viewIri);
    p.catalog.viewIri = kind === 'catalog' && viewIri ? viewIri : '';
    p.matrix.viewIri = kind === 'matrix' && viewIri ? viewIri : '';
    if (kind === 'catalog') p.catalog.refresh();
    if (kind === 'matrix') p.matrix.refresh();
    p.drawn = true;
    p.stale = false;
    p.canvas.showKeptMarkers();
    // The panels follow this selection when the tab is put in use, or at once if it already is.
    const iri = kind === 'diagram' ? takeToSelect(p) : undefined;
    if (iri) p.canvas.reveal(iri);
  };

  /**
   * Returns the concept that a tab opened behind still has to select, and forgets it, so that it is selected there once.
   * Returns `undefined` if there is none, or if the view no longer shows the concept.
   */
  const takeToSelect = (p: Pane): string | undefined => {
    const { toSelect, viewIri } = p;
    p.toSelect = undefined;
    return toSelect && viewIri && viewManager.viewsContaining(toSelect).includes(viewIri) ? toSelect : undefined;
  };

  /** A pane drawn already brought up to date from the store (SV-7): its diagram synced, its catalog or matrix read again. */
  const refreshPane = (p: Pane): void => {
    if (p.kind === 'diagram') p.canvas.syncFromStore();
    else if (p.kind === 'catalog') p.catalog.refresh();
    else p.matrix.refresh();
    p.stale = false;
  };

  /**
   * A pane shown brought up to date (Req 24.14, VT-DD-12): its view drawn if it is not — a large diagram under the loader
   * (Req 11.13), which an earlier call's drawing is waited for, not done again — else synced if the model changed while
   * it was not shown, and the marks kept for it put on. Resolves once it is drawn.
   */
  const bringUp = (p: Pane): Promise<void> => {
    if (!panes.includes(p) || !p.viewIri) return Promise.resolve();
    if (!p.drawn) return (p.drawing ??= drawUnderLoader(p).finally(() => (p.drawing = undefined)));
    if (p.stale) {
      refreshPane(p);
      // What changed while the tab was hidden can be out of sight in a diagram that is still kept whole (Req 24.17).
      p.canvas.fitAgain();
    }
    p.canvas.showKeptMarkers();
    return Promise.resolve();
  };
  /** A pane's view drawn, under the loader from 500 shapes (Req 11.13). */
  const drawUnderLoader = async (p: Pane): Promise<void> => {
    const viewIri = p.viewIri!;
    // Closed meanwhile, or drawn: nothing to draw. Moved to another namespace meanwhile: its view there.
    const draw = (): void => {
      if (panes.includes(p) && p.viewIri && !p.drawn) drawInPane(p);
    };
    const shapes = shapesToDraw(viewIri);
    if (shapes < LOADER_FROM_SHAPES) draw();
    else await busy.while(openingSaid(viewIri, shapes), draw);
  };

  /**
   * A pane's tab opened — pressed, moved, or another tab of its place closed (VT-DD-12): the pane brought up to date,
   * then outlined as *Sync selection* says, unless it was put in use, which outlines the panes.
   */
  const onPaneShown = (e: Event): void => {
    const p = paneById((e as CustomEvent<{ id: string }>).detail.id);
    if (p) void bringUp(p).then(() => (p !== pane ? syncSelectionMarks() : undefined));
  };
  views.addEventListener('pane-shown', onPaneShown);

  /**
   * Put a pane in use (SV-3): its canvas takes the keys and the clipboard, the find bar moves to it, and the
   * session opens its view — drawn already, its zoom, selection and undo steps kept, brought up to date if the model
   * changed meanwhile; one brought back with its model and not drawn yet is drawn (Req 24.14) — so that everything
   * that acts on the open view follows.
   */
  const usePane = (next: Pane): void => {
    if (!panes.includes(next)) return;
    // Its tab in the accent colour, open in its group (WB-22).
    views.usePane(next.id);
    // Brought up to date, as any pane shown (VT-DD-12): synced, or drawn if it never was — a large one under the loader,
    // once the panels follow it.
    void bringUp(next);
    used = [next, ...used.filter((p) => p !== next)];
    if (next === pane) return;
    behind = undefined;
    const searching = !canvasFind.hidden;
    if (searching) diagramCanvas.endSearch();
    diagramCanvas.setInUse(false);
    // Left, the tab that holds its view gone closes now, its steps with it, as the next change would close it: put in
    // use again, nothing would follow it, the session opening no view that is gone (VT-DD-8).
    if (holds(pane)) syncPanes();
    pane = next;
    canvasHost = next.host;
    catalogView = next.catalog;
    matrixView = next.matrix;
    diagramCanvas = next.canvas;
    viewHistory = next.history;
    diagramCanvas.setInUse(true);
    canvasToolbar.activeTool = undefined;
    canvasHost.append(canvasFind);
    if (next.viewIri) {
      switchingPane = true;
      try {
        session.openView(next.viewIri);
      } finally {
        switchingPane = false;
      }
    }
    if (searching) {
      if (next.kind === 'diagram') showCanvasSearch(diagramCanvas.search(canvasFind.query));
      else canvasFind.hidden = true;
    }
  };

  /**
   * Bring the panes up to date from the store (SV-7, SV-DD-2), once for a burst of changes: every pane shown but the one
   * in use — which what changed it has drawn — and every tab's name, one pane's too (VT-DD-9 b). A pane not shown waits,
   * brought up to date when it is (Req 24.14, VT-DD-12). A pane whose view is gone — deleted here, by undo, by a
   * collaborator, from Git — closes, shown or not, the pane in use's too (Req 24.7, VT-DD-8): the pane that comes into
   * use is the one closing it chooses; with no other, another view of the model opens in it. The tab in use stays on its
   * view gone while undo there brings it back (`holds`). While the model has no view, the pane shows a notice in place
   * of one, and opens the first view that anybody makes.
   *
   * Nothing while a model opens: from the file read, which replaces the store, to the model adopted (`App.openModel`),
   * the views of the model before are gone and the new model is not yet the session's. A view opened then would be
   * drawn before the model is ready, and the panes closed then would be kept as the model before's, wiping its record.
   * In a room, likewise between the updates of a collaborator who opened another model: it reaches the room as two,
   * the model removed, then the new one (`modelHeld`). `model-loaded` settles the panes after.
   */
  let panesDue = false;
  const syncPanes = (): void => {
    if (panesDue) return;
    panesDue = true;
    queueMicrotask(() => {
      panesDue = false;
      if (app.openingModel || (app.collaborationRoom !== undefined && !modelHeld())) return;
      const gone = (p: Pane): boolean => !p.viewIri || !viewManager.getView?.(p.viewIri);
      for (const p of [...panes]) {
        if (p === pane) continue;
        if (gone(p)) {
          closePane(p);
          continue;
        }
        if (views.isShown(p.id)) refreshPane(p);
        else p.stale = true;
      }
      const empty = !pane.viewIri && panes.length === 1 && session.modelIri !== undefined;
      if (empty || (pane.viewIri && gone(pane) && !holds(pane))) {
        if (panes.length > 1) closePane(pane);
        else {
          // Another of the model's views, a diagram first; none made, as the session's own `ensureView` would: a view
          // made here would reach every collaborator, one from each whose tab showed the view gone. With none left,
          // the canvas is cleared, so that nothing is drawn into the view that is gone.
          const left = viewManager.getViews();
          const next = left.find((v) => v.type === 'Diagram') ?? left[0];
          if (next) void openView(next.iri);
          else if (!empty) showActiveView();
        }
      }
      showNoView();
      showPanes();
      syncSelectionMarks();
    });
  };

  /**
   * Whether the store holds the session's model: not between the updates of a collaborator who opened another model,
   * nor while a model's file opens, between its read and its adoption.
   */
  const modelHeld = (): boolean => {
    const model = session.modelIri;
    if (!model) return true;
    return store
      .getQuads(namedNode(model) as unknown as NamedNode, namedNode(NAMESPACES.rdf + 'type') as unknown as NamedNode)
      .some((q) => q.object.value === NAMESPACES.arch + 'Model' && q.graph.termType === 'DefaultGraph');
  };

  /**
   * Show a view in a pane not in use, as it is opened in the one in use — its own history begun, drawn: at once if the
   * pane is shown, else when it is (VT-DD-12).
   */
  const showInPane = (p: Pane, viewIri: string): void => {
    p.viewIri = viewIri;
    p.kind = kindOfView(viewIri);
    p.history.clear();
    p.history.visit(viewIri);
    p.drawn = false;
    if (views.isShown(p.id)) void bringUp(p);
  };

  /** A pane more, for the views' dock: not in use until put in use, its keys unbound, marked as the others are. */
  const addPane = (id?: string): Pane => {
    const next = makePane(id);
    // Not in use until it shows its view: its keys unbound, the events about the open view not its own.
    next.canvas.setInUse(false);
    next.canvas.setRelationshipNamesShown(canvasToolbar.relationshipNames);
    next.canvas.setNotationOnly(canvasToolbar.notationOnly);
    next.canvas.setAnnotating(annotating, false);
    next.canvas.setAnnotationsShown(annotationsOn(), false, seen.hidden);
    next.canvas.setDrawingInto(drawIn);
    next.canvas.setLocks(locksOfOthers);
    if (heldByOthers.marker) next.canvas.setMarkers(heldByOthers.marker, heldByOthers.iris);
    panes.push(next);
    return next;
  };

  /**
   * A pane more (WB-20, WB-21) on `viewIri`, opened from the pane `from` — the pane in use unless said — beside it,
   * under it, or as a tab after it, in its place; put in use.
   */
  const openPane = async (viewIri: string, side: PaneSide, from: Pane = pane): Promise<void> => {
    if (!viewManager.getView?.(viewIri)) return;
    const next = addPane();
    views.addPane(next.id, next.element, { title: '', from: from.id, side });
    markViolations();
    usePane(next);
    await openView(viewIri);
    showPanes();
    syncSelectionMarks();
  };

  /** *Split* (SV-1, WB-21): the view in use — or `viewIri` — in a pane more, beside the pane in use or under it. */
  const split = async (orientation: SplitOrientation, viewIri = session.activeViewIri): Promise<void> => {
    if (viewIri) await openPane(viewIri, orientation === 'stacked' ? 'below' : 'beside');
  };

  /**
   * The pane to put in use when `leaving`, the pane in use, closes or its view goes (Req 24.4, VT-DD-6): of those that
   * may be, the one used last in its place, else the one used last anywhere; none if no other may be.
   */
  const nextInUse = (leaving: Pane, may: (p: Pane) => boolean = () => true): Pane | undefined => {
    const place = views.placeOf(leaving.id);
    const others = [...used, ...panes].filter((p, i, all) => p !== leaving && panes.includes(p) && may(p) && all.indexOf(p) === i);
    return others.find((p) => views.placeOf(p.id) === place) ?? others[0];
  };

  /**
   * Close a pane (SV-4): closing the pane in use puts in use the one used last in its place, else the one used last
   * (VT-DD-6). The last pane stays.
   */
  const closePane = (closing: Pane): void => {
    if (panes.length < 2 || !panes.includes(closing)) return;
    if (closing === pane) usePane(nextInUse(closing)!);
    panes.splice(panes.indexOf(closing), 1);
    used = used.filter((p) => p !== closing);
    views.removePane(closing.id);
    closing.dispose();
    showPanes();
    syncSelectionMarks();
  };

  /**
   * *Open beside* (SV-5, WB-21; Req 24.5, VT-DD-17): the view in a tab of the place beside the place in use — of the
   * others, the one whose pane was used last — its tab there if it has one, else a new tab after that place's open tab,
   * no view there replaced; put in use. With one place, in a pane more beside the pane in use.
   */
  const openBeside = async (viewIri: string): Promise<void> => {
    if (!viewManager.getView?.(viewIri)) return;
    const beside = [...used, ...panes].find((p) => p !== pane && panes.includes(p) && !views.sameGroup(p.id, pane.id));
    const place = beside && views.placeOf(beside.id);
    if (place === undefined) await openPane(viewIri, 'beside');
    else await openInPlace(viewIri, place);
  };

  /**
   * Of the tabs that `show` what is asked for, the one a view named or a concept revealed puts in use (VT-DD-14): in the
   * place in use, else elsewhere; the one used last of several.
   */
  const tabWhere = (show: (p: Pane) => boolean): Pane | undefined => {
    const place = views.placeOf(pane.id);
    const tabs = [...used, ...panes].filter((p, i, all) => panes.includes(p) && all.indexOf(p) === i && show(p));
    return tabs.find((p) => views.placeOf(p.id) === place) ?? tabs[0];
  };

  /**
   * A view opened by its name (Req 24.13, VT-DD-13 Rule 1) — a double-click or *Open* in the model tree, *Appears in
   * views* and *Referenced from* in the Properties tab: in its tab (`tabWhere`), brought up to date, else in a new tab
   * after the tab in use. Either is put in use, and is no visit of the tab in use before it, whose *Back* stays as it was.
   */
  const openByName = async (viewIri: string): Promise<void> => {
    if (!viewManager.getView?.(viewIri)) return;
    const tab = tabWhere((p) => p.viewIri === viewIri);
    if (tab) {
      usePane(tab);
      await bringUp(tab);
    } else await openInNewTab(viewIri);
  };

  /** *Open in a new tab* (WB-21): the view in a pane more, a tab after the tab in use, in its place, put in use. */
  const openInNewTab = (viewIri: string): Promise<void> => openPane(viewIri, 'tab');

  /**
   * A view opened behind (Req 24.15, VT-DD-20) — a middle-click on a view's row in the model tree, on a view reference
   * or on a view's link in the Properties tab: a new tab, whether or not the view has one, after the tab in use and after
   * the tabs opened behind from it since it was put in use, in the order they were opened, as a browser opens links.
   * Not put in use: the tab in use stays open and in use, and the new tab is drawn when it is first opened (VT-DD-12).
   *
   * @param iri A concept to select in the new tab when it is first opened.
   */
  const openBehind = (viewIri: string, iri?: string): void => {
    if (!viewManager.getView?.(viewIri)) return;
    const last = behind?.from === pane && panes.includes(behind.last) && views.sameGroup(behind.last.id, pane.id) ? behind.last : pane;
    const next = addPane();
    next.toSelect = iri;
    views.addPane(next.id, next.element, { title: '', from: last.id, side: 'tab', behind: true });
    behind = { from: pane, last: next };
    showInPane(next, viewIri);
    markViolations();
    showPanes();
    syncSelectionMarks();
  };

  /** *Next tab* and *Previous tab* (Req 24.15): the tab after or before the tab in use in its place, the last's next the first. */
  const stepTab = (by: 1 | -1): void => {
    const place = views.placeOf(pane.id);
    const tabs = place === undefined ? [] : views.panesOf(place).flatMap((id) => paneById(id) ?? []);
    const at = tabs.indexOf(pane);
    if (tabs.length < 2 || at < 0) return;
    usePane(tabs[(at + by + tabs.length) % tabs.length]!);
  };

  /**
   * A view opened in a place, as its ＋ opens one (Req 24.11): its tab there put in use — the one used last, if it has
   * more than one — else a new tab after the place's open tab.
   */
  const openInPlace = async (viewIri: string, place = views.placeOf(pane.id)): Promise<void> => {
    if (!viewManager.getView?.(viewIri) || place === undefined) return;
    const here = views.panesOf(place).flatMap((id) => paneById(id) ?? []);
    const tab = used.find((p) => here.includes(p) && p.viewIri === viewIri) ?? here.find((p) => p.viewIri === viewIri);
    if (tab) {
      usePane(tab);
      return;
    }
    await openPane(viewIri, 'tab', paneById(views.openTabOf(place) ?? '') ?? pane);
  };

  /** *All tabs in one place* (Req 24.1, VT-DD-7): every tab moved into the pane in use's place, none closed. */
  const joinPlaces = (): void => {
    views.join(pane.id);
    showPanes();
    syncSelectionMarks();
  };

  /** Every pane but the one in use closed — the tests': another model opened closes them in `onModelLoaded` (SV-9). */
  const closeOtherPanes = (): void => {
    for (const p of [...panes]) if (p !== pane) closePane(p);
  };

  /**
   * What comes first in a change of the whole model recorded as a step to undo — a checkpoint restored (Req 9.14), a
   * merge, a conflict's side chosen — that `keeps` these views (VT-DD-8). Recorded on a tab whose view the change takes
   * away, the step would go with that tab, as it closes or another view opens in it; and only a diagram records one:
   * - `stay`: the view in use is kept — the step recorded on it when it is a diagram, on a catalog or a matrix not —
   *   or the tab in use holds its view gone (`holds`): another view opened in it would clear the step that undo
   *   brings the view back by, so the change is recorded there too, a step more to undo;
   * - `use`: of the tabs on a diagram the change keeps, the one used last in the place, else anywhere, put in use;
   * - `open`: else such a diagram opened in the tab in use, whose steps begin again with this one;
   * - `hold`: no diagram kept, the diagram in use stays on its view gone, which undo there brings back, as before the
   *   tabs (`holds`);
   * - `none`: no diagram kept and a catalog or a matrix in use that the change takes away, or a tab on a view gone
   *   before the change that undo does not bring back: nothing records the step, as the tab goes, or another view, one
   *   the change brings, opens in it, clearing its steps.
   *
   * A tab that shows no view, because the model has none (`syncPanes`), stays as well, and records no step.
   */
  type HandOver = { to: 'stay' | 'hold' | 'none' } | { to: 'use'; tab: Pane } | { to: 'open'; viewIri: string };
  const handOverFor = (keeps: (viewIri: string) => boolean): HandOver => {
    if (!pane.viewIri) return { to: 'stay' };
    // A view gone before the change has no statement in it: `keeps` would say yes.
    const here = Boolean(viewManager.getView?.(pane.viewIri));
    if (here ? keeps(pane.viewIri) : holds(pane)) return { to: 'stay' };
    const stays = (viewIri: string | undefined): boolean => Boolean(viewIri && keeps(viewIri) && viewManager.getView?.(viewIri));
    const tab = nextInUse(pane, (p) => p.kind === 'diagram' && stays(p.viewIri));
    if (tab) return { to: 'use', tab };
    const diagram = viewManager.getViews().find((v) => v.type === 'Diagram' && stays(v.iri));
    if (diagram) return { to: 'open', viewIri: diagram.iri };
    return { to: pane.kind === 'diagram' && here ? 'hold' : 'none' };
  };
  /** Whether the step will be recorded: on a diagram or a catalog, but not on a matrix or in a tab that shows no view. */
  const recordsStep = (handing: HandOver): boolean =>
    handing.to === 'stay' ? pane.kind !== 'matrix' && Boolean(pane.viewIri) : handing.to !== 'none';
  /**
   * What a change of the whole model's dialog says of undo, before it is asked (VT-DD-8). With the hand-over known,
   * whether the step is recorded. Without it — *Open this version*, which asks before the version is read — as the
   * tab in use is now:
   *
   * - a diagram there, or one holding its view gone, records it whatever the change keeps;
   * - a catalog records it if the version has that catalog, and hands over to a diagram that the version has otherwise;
   * - a matrix records none, unless the change takes its view away and keeps a diagram.
   *
   * A tab that shows no view records none.
   */
  const undoSaid = (what: string, handing?: HandOver): string => {
    const undone = (view: string): string => `Undo, in the ${view} in use after it, takes ${what} back while that ${view} stays open.`;
    if (handing && recordsStep(handing)) return undone(handing.to === 'stay' ? pane.kind : 'diagram');
    switch (pane.kind) {
      case 'matrix':
        return `With a matrix in use it ${handing ? 'cannot be undone' : 'may not be undoable'}: open a diagram first to be able to undo it.`;
      case 'catalog':
        return handing
          ? 'It cannot be undone, because it removes the catalog in use: open a diagram first to be able to undo it.'
          : `${undone('view')} If the version has neither the catalog in use nor one of the model's diagrams, it cannot be undone.`;
      default:
        return !handing && (viewManager.getView?.(pane.viewIri ?? '') || holds(pane))
          ? undone('diagram')
          : 'It cannot be undone, because no view is open.';
    }
  };
  const handOver = (handing: HandOver): void => {
    if (handing.to === 'use') usePane(handing.tab);
    else if (handing.to === 'open') {
      handingOver = true;
      try {
        session.openView(handing.viewIri);
      } finally {
        handingOver = false;
      }
    }
  };
  /**
   * The change made by `apply` recorded as one step to undo, handed over first: a tab left on its view gone holds it
   * by that step (`holds`). False where nothing records it: `apply` has run all the same.
   */
  const recordWholeChange = (keeps: (viewIri: string) => boolean, apply: () => void): boolean => {
    const handing = handOverFor(keeps);
    handOver(handing);
    // Not on a tab whose steps are about to go: undo would seem to have it until they do.
    if (!recordsStep(handing)) {
      apply();
      return false;
    }
    return diagramCanvas.recordChange(apply);
  };

  /**
   * The views these N-Triples lines make views: by the `arch:View` statement the view manager knows a view by. Only
   * those lines are read, so a whole checkpoint is not.
   */
  const viewsIn = (lines: readonly string[]): Set<string> => {
    const typed = ` <${IRI.rdfType}> <${IRI.View}> .`;
    return new Set(quadsOf(lines.filter((line) => line.endsWith(typed))).map((q) => q.subject.value));
  };

  /** A view put in use: the pane that shows it — the one used last — else a new tab after the tab in use. */
  const putViewInUse = async (viewIri: string): Promise<void> => {
    if (pane.viewIri === viewIri || !viewManager.getView?.(viewIri)) return;
    const showing = used.find((p) => panes.includes(p) && p.viewIri === viewIri) ?? panes.find((p) => p.viewIri === viewIri);
    if (showing) usePane(showing);
    else await openPane(viewIri, 'tab');
  };

  /**
   * The panes a model had when last split in this browser, put back when it opens again (WB-23): each on its view, those
   * shown drawn — a large one under the loader — the one in use last; the others when first shown (Req 24.9, 24.14). A
   * view gone since closes its pane; with fewer than two left, the one pane stays.
   */
  const restorePanes = async (model: string): Promise<void> => {
    const kept = views.kept(model);
    if (!kept || panes.length > 1) return;
    const live = kept.panes.filter((p) => Boolean(viewManager.getView?.(p.view)));
    if (live.length < 2) return;
    const before = pane;
    if (!views.restore(kept)) return;
    for (const gone of kept.panes) if (!live.includes(gone)) views.removePane(gone.id);
    const made = live.map(({ id, view }) => {
      const p = addPane(id);
      views.slotPane(id, p.element);
      // On its view, drawn once shown (VT-DD-12).
      p.viewIri = view;
      p.kind = kindOfView(view);
      p.history.visit(view);
      return p;
    });
    markViolations();
    const inUse = made.find((p) => p.id === kept.inUse) ?? made[0]!;
    // Put in use in turn: only those shown, a tab not open staying so.
    const shown = [...made.filter((m) => m !== inUse && views.isShown(m.id)), inUse];
    // The pane there was is out of the dock: a kept one is put in use, and it goes.
    usePane(shown[0]!);
    panes.splice(panes.indexOf(before), 1);
    used = used.filter((p) => p !== before);
    before.dispose();
    for (const p of shown) {
      // Closed meanwhile, or another model opened while a view was drawn.
      if (!panes.includes(p) || session.modelIri !== model) return;
      usePane(p);
      await bringUp(p);
    }
    showPanes();
    syncSelectionMarks();
  };

  /**
   * The panes of the model opened (WB-23): put back if it was split here, then kept under it as they change — at once
   * if split. One pane writes nothing: a model opened, its views not all there yet, keeps the panes it had.
   */
  const settlePanes = async (restore: boolean): Promise<void> => {
    const model = session.modelIri;
    if (restore && model) await restorePanes(model);
    if (session.modelIri !== model) return;
    views.model = model;
    if (panes.length > 1) views.keep();
  };

  // ── Property suggestions ─────────────────────────────────────────────
  /**
   * What the property panel offers when adding a property: what applies to the
   * selected concept's type, what the model already uses, documentation, and
   * the rest folded away; or any name, CURIE or IRI typed
   * (`model-manager/property-catalog.ts`). Object properties are not offered:
   * a relationship is drawn on the canvas, where it becomes a qualified
   * resource as well as a triple.
   */
  const propertyCatalog = new PropertyCatalog(store, {
    closure: () => closure,
    prefixes: () => app.modelIO.collectPrefixes(session.modelIri),
    modelNamespace: () => session.namespace()?.namespace ?? DEFAULT_MODEL_BASE,
  });
  propertyPanel.catalog = propertyCatalog;
  // Every change to the model, also one no `model-changed` announces: the panel reads the concept again once writes
  // pause, so what others have is current (Req 3.24).
  const stopPanelWatch = (store as Partial<ObservableRdfStore>).subscribe?.(() => propertyPanel.storeChanged());

  // ── Search on the canvas (Req 23.1–23.5) ──────
  // Its find bar over the diagram's top right, inside the host: hidden with it while a catalog or a matrix is open.
  const canvasFind = document.createElement('find-bar');
  canvasFind.floating = true;
  canvasFind.label = 'Search the diagram';
  canvasFind.selectAllOption = true;
  canvasFind.hidden = true;
  canvasHost.append(canvasFind);
  /** How many of the model's elements and relationships match by name or type, and are not in the open view (Req 23.4). */
  const elsewhereCount = (query: string): number => {
    const viewIri = session.activeViewIri;
    if (!query.trim() || !viewIri) return 0;
    const inView = new Set([
      ...viewManager.getNodes(viewIri).map((n) => n.elementIri),
      ...viewManager.getLinks(viewIri).map((l) => l.relationshipIri),
    ]);
    const contents = modelContents();
    return [...contents.elements, ...contents.relationships.filter((r) => !r.derivation)].filter(
      (c) => !inView.has(c.iri) && textsMatch([c.label, c.typeLabel], query),
    ).length;
  };
  /** What the find bar shows of the search. */
  function showCanvasSearch(state: CanvasSearchState): void {
    canvasFind.count = state.count;
    canvasFind.current = state.current;
    const more = elsewhereCount(state.query);
    canvasFind.elsewhere = more > 0 ? `${more} more in other views` : '';
  }
  /** Open the canvas's search — its field focused, its text selected; opened again, it searches its text again. */
  const openCanvasSearch = (): void => {
    const wasHidden = canvasFind.hidden;
    canvasFind.hidden = false;
    void canvasFind.focusField();
    if (wasHidden && canvasFind.query) showCanvasSearch(diagramCanvas.search(canvasFind.query));
  };
  canvasFind.addEventListener('find-query', (e) => showCanvasSearch(diagramCanvas.search((e as CustomEvent<FindQueryDetail>).detail.query)));
  canvasFind.addEventListener('find-step', (e) => showCanvasSearch(diagramCanvas.searchStep((e as CustomEvent<FindStepDetail>).detail.direction)));
  canvasFind.addEventListener('find-select-all', () => diagramCanvas.searchSelectAll());
  canvasFind.addEventListener('find-close', () => {
    canvasFind.hidden = true;
    diagramCanvas.endSearch();
  });
  // What matches elsewhere: the model tree, shown, filtered by the same text.
  canvasFind.addEventListener('find-elsewhere', () => {
    setExplorerOpen(true);
    void modelExplorer.focusFilter(canvasFind.query);
  });
  canvasToolbar.addEventListener('canvas-search', openCanvasSearch);

  // ── Model tree and palette: shown by default, hideable and resizable ──
  /** Show or hide a panel; what follows it — the toolbar's toggle — follows the workbench's change. */
  const setShown = (id: PanelId, shown: boolean): void => (shown ? workbench.show(id) : workbench.hide(id));
  const setExplorerOpen = (open: boolean): void => setShown('model', open);
  const setPaletteOpen = (open: boolean): void => setShown('palette', open);
  // The toolbar's toggles say what is shown, whatever showed it.
  appToolbar.explorerOpen = workbench.isShown('model');
  appToolbar.paletteOpen = workbench.isShown('palette');
  workbenchListeners.push(
    workbench.onDidChange((change) => {
      if (change.type !== 'shown') return;
      if (change.id === 'model') appToolbar.explorerOpen = change.shown;
      else if (change.id === 'palette') appToolbar.paletteOpen = change.shown;
    }),
  );

  // ── Graph tab: the relationships around the selected element ─────────
  /**
   * An element of the model — not a relationship, a view, the model, or a
   * class of a metamodel (typed in its named graph) — can be a graph's root.
   */
  const isElement = (iri: string): boolean => {
    const types = store
      .getQuads(namedNode(iri) as unknown as NamedNode, namedNode(NAMESPACES.rdf + 'type') as unknown as NamedNode)
      .filter((q) => q.graph.termType === 'DefaultGraph')
      .map((q) => q.object.value);
    if (types.length === 0) return false;
    if (store.getQuads(namedNode(iri) as unknown as NamedNode, namedNode(NAMESPACES.arch + 'source') as unknown as NamedNode).length > 0) return false;
    const all = new Set(types.flatMap((t) => closure(t)));
    return !all.has(NAMESPACES.arch + 'View') && !all.has(NAMESPACES.arch + 'Model');
  };
  /**
   * How the Graph tab draws a type: as the canvas would — the palette entry,
   * else the notation index, so a type the palette does not list keeps its
   * resolved colour or line. Labels stay the palette's, else the store's.
   */
  const graphLook = (typeIri: string | undefined): GraphTypeLook => {
    if (!typeIri) return { label: 'Unknown' };
    const element = lookStyles.elementType(typeIri);
    // A type the palette lists as a relationship is drawn as one, whatever the index holds.
    const relationship = element ? undefined : lookStyles.relationshipType(typeIri);
    const style = relationship ? undefined : lookStyles.styleFor(typeIri);
    if (element || style) {
      const icon = iconHref(style?.iconSymbol ?? element?.iconSymbol?.url, assetUrl);
      return {
        label: lookStyles.labelFor(typeIri) ?? labelOf(store, typeIri),
        ...(style?.fillColor ? { color: style.fillColor } : {}),
        ...(icon ? { icon } : {}),
      };
    }
    const line = lookStyles.relationshipStyleFor(typeIri);
    if (relationship || line) {
      return {
        label: relationship?.label ?? labelOf(store, typeIri),
        ...(line?.lineStyle ? { lineStyle: line.lineStyle } : {}),
        ...(line?.sourceDecor ? { sourceDecor: line.sourceDecor } : {}),
        ...(line?.targetDecor ? { targetDecor: line.targetDecor } : {}),
      };
    }
    return { label: labelOf(store, typeIri) };
  };
  /**
   * A type's icon in the model tree, as its notation draws it (Req 10.24), looked up as the canvas and the Graph tab
   * look it up: an element type's fill colour with its glyph, else its figure; a relationship type's published icon,
   * else its line and ends drawn.
   */
  const treeTypeIcon = (typeIri: string): TreeTypeIcon | undefined => {
    const element = lookStyles.elementType(typeIri);
    const relationship = element ? undefined : lookStyles.relationshipType(typeIri);
    const style = relationship ? undefined : lookStyles.styleFor(typeIri);
    if (element || style) {
      const glyph = iconHref(style?.iconSymbol ?? element?.iconSymbol?.url, assetUrl);
      return { ...(style?.fillColor ? { color: style.fillColor } : {}), ...(glyph ? { glyph } : { picture: elementIconDataUri(style) }) };
    }
    const line = lookStyles.relationshipStyleFor(typeIri);
    if (!relationship && !line) return undefined;
    const published = relationship?.iconUrl && !isBroken(relationship.iconUrl) ? iconHref(relationship.iconUrl, assetUrl) : null;
    return { picture: published ?? relationshipIconDataUri(line) };
  };
  // Read once for each type while the notation stays as it is (`lookStyles.version`), or until an icon is found not to
  // load: the tree draws every row again at each selection.
  modelExplorer.typeIconProvider = (typeIri) => {
    if (treeTypeIconsFor !== lookStyles.version) {
      treeTypeIcons.clear();
      treeTypeIconsFor = lookStyles.version;
    }
    if (!treeTypeIcons.has(typeIri)) treeTypeIcons.set(typeIri, treeTypeIcon(typeIri));
    return treeTypeIcons.get(typeIri);
  };
  const countTypes = (concepts: Array<{ typeIri: string; typeLabel: string }>): GraphTypeOption[] => {
    const byType = new Map<string, GraphTypeOption>();
    for (const c of concepts) {
      const option = byType.get(c.typeIri);
      if (option) option.count += 1;
      else {
        const color = graphLook(c.typeIri).color;
        byType.set(c.typeIri, { iri: c.typeIri, label: c.typeLabel, count: 1, ...(color ? { color } : {}) });
      }
    }
    return [...byType.values()].sort((a, b) => a.label.localeCompare(b.label));
  };
  graphPanel.source = {
    // Each concept drawn by its most specific type, as the tree lists it — not
    // the `arch:ModelConcept` a converted model also types it with.
    graph: (options) =>
      relationshipGraph(store, options, app.modelIO.collectPrefixes(session.modelIri), mostSpecificType((t) => closure(t))),
    types: () => {
      const contents = modelContents();
      return { elements: countTypes(contents.elements), relationships: countTypes(contents.relationships) };
    },
    look: graphLook,
    turtle: (quads) => app.modelIO.serializeQuads(quads, session.modelIri, 'turtle'),
    label: (iri) => labelOf(store, iri),
  };
  /** The graph and the history work only while on screen (WB-DD-3, `isVisible`). */
  const onBottomPanelChanged = (): void => {
    graphPanel.active = workbench.isVisible('graph');
    const shown = workbench.isVisible('history');
    if (shown !== historyShown) {
      historyShown = shown;
      void refreshHistory(shown);
    }
  };

  // ── History: commit, compare, restore ────────────────────────────────
  let historyShown = false;
  /** The bound file's Git history, from the Git module while it runs. */
  let gitHistory: ((modelIri: string) => HistoryGitSource | undefined) | undefined;
  historyPanel.diffOptions = () => ({ singleValued: app.singleValued() });
  // With the classes above each type, so that a change names a concept by its type and never by a class beside it (Req 2.28).
  historyPanel.words = { typeName: typeLabelOf, propertyName: (p) => fieldName(p, undefined, propertyPanel.nameOf), classesAbove: (iri) => closure(iri) };
  /** While the tab is shown: the bound file's Git history — read again when the tab opens (`opened`). */
  const showGitHistory = (opened = false): void => {
    if (!historyShown) return;
    const modelIri = session.modelIri;
    historyPanel.git = modelIri ? gitHistory?.(modelIri) : undefined;
    if (opened) historyPanel.reloadGit();
  };
  /** The open model's commits, and — while the tab is shown — its working state to compare with. */
  const refreshHistory = async (opened = false): Promise<void> => {
    const modelIri = session.modelIri;
    historyPanel.canCommit = Boolean(modelIri);
    historyPanel.prefixes = app.modelIO.collectPrefixes(modelIri);
    try {
      historyPanel.commits = modelIri ? await versionHistory.list(modelIri) : [];
    } catch (err: unknown) {
      report(`History unavailable: ${err instanceof Error ? err.message : String(err)}`, 'error');
      historyPanel.commits = [];
    }
    historyPanel.working = historyShown && modelIri ? versionHistory.workingSnapshot() : undefined;
    showGitHistory(opened);
  };
  const setGitHistory = (source: (modelIri: string) => HistoryGitSource | undefined): (() => void) => {
    gitHistory = source;
    showGitHistory(true);
    return () => {
      if (gitHistory !== source) return;
      gitHistory = undefined;
      historyPanel.git = undefined;
    };
  };
  /**
   * *Show history* (Req 18.33): the History tab, its list the versions that changed the concept — named as the
   * tree lists it. *Show all* takes the filter off, and so does another model.
   */
  const showConceptHistory = (iri: string): void => {
    historyPanel.concept = { iri, name: describeAsListed(iri).name };
    workbench.show('history');
  };
  const onHistoryShowAll = (): void => {
    historyPanel.concept = undefined;
  };
  /** The concept the History tab is filtered to, by the name it has now — while the model still has it. */
  const followHistoryConcept = (): void => {
    const shown = historyPanel.concept;
    if (!shown || !(contentsIndex.concept(shown.iri) || viewManager.getView?.(shown.iri))) return;
    const { name } = describeAsListed(shown.iri);
    if (name !== shown.name) historyPanel.concept = { iri: shown.iri, name };
  };
  const onDiffSelect = (e: Event): void => {
    const { iri } = (e as CustomEvent<{ iri: string }>).detail;
    // Only what the model has now: a concept the version compared had, and the model no longer does, is not there to show.
    if (store.getQuads(namedNode(iri) as never, null, null, DataFactory.defaultGraph() as never).length > 0) selectConcept(iri);
  };
  const onHistoryCommit = async (e: Event): Promise<void> => {
    const modelIri = session.modelIri;
    if (!modelIri) return;
    const { message } = (e as CustomEvent<HistoryCommitDetail>).detail;
    try {
      await versionHistory.commit(modelIri, message, app.currentEditor()?.name);
      dialogs.toast('Checkpoint saved');
    } catch (err: unknown) {
      report(`The checkpoint could not be saved: ${err instanceof Error ? err.message : String(err)}`, 'error');
    }
    await refreshHistory();
  };
  const onHistoryRestore = async (e: Event): Promise<void> => {
    const { id } = (e as CustomEvent<HistoryRestoreDetail>).detail;
    const commit = historyPanel.commits.find((c) => c.id === id);
    if (!commit) return;
    // Recorded where it can be undone: on a diagram or a catalog the checkpoint has too (VT-DD-8, Req 12.6) — and said
    // so before it is asked.
    const restored = viewsIn(commit.triples);
    const keeps = (viewIri: string): boolean => restored.has(viewIri);
    const undo = undoSaid('the restore', handOverFor(keeps));
    const go = await dialogs.confirm(
      'Restore this checkpoint',
      `The model becomes the checkpoint of ${new Date(commit.timestamp).toLocaleString()}${commit.message ? ` ("${commit.message}")` : ''}. ` +
        `Changes since the last checkpoint are replaced — save a checkpoint first to keep them. ${undo}`,
      { confirmLabel: 'Restore', ...(app.collaborationRoom ? { details: [`It is restored for everyone in room "${app.collaborationRoomName}".`] } : {}) },
    );
    if (!go) return;
    // A version restored is that version, its stamps with it: no edit to record.
    const restore = versionHistory.restorer(commit);
    if (!recordWholeChange(keeps, () => app.withoutStamps(restore))) eventBus.emit('model-changed', { origin: 'history' });
    eventBus.emit('views-changed', {});
    await refreshHistory();
  };
  historyPanel.addEventListener('history-commit', onHistoryCommit);
  historyPanel.addEventListener('history-restore', onHistoryRestore);
  historyPanel.addEventListener('history-show-all', onHistoryShowAll);
  historyPanel.addEventListener('diff-select', onDiffSelect);
  // Any change may put them on screen or take them off: a tab opened, a fold, a panel over the workspace.
  workbenchListeners.push(workbench.onDidChange(onBottomPanelChanged));
  // The Graph tab may be the one left open last time.
  queueMicrotask(onBottomPanelChanged);
  const onGraphSelect = (e: Event): void => {
    const { iri } = (e as CustomEvent<{ iri: string }>).detail;
    selectConcept(iri, { fromGraph: true });
  };
  const onGraphRoot = (e: Event): void => {
    const { iri } = (e as CustomEvent<{ iri: string }>).detail;
    graphPanel.rootIri = iri;
    selectConcept(iri, { fromGraph: true });
  };
  const onGraphDownload = (e: Event): void => {
    const { text, fileName, mediaType } = (e as CustomEvent<GraphDownloadDetail>).detail;
    void saveFile(text, fileName, mediaType);
  };
  const onGraphOpenSparql = (e: Event): void => {
    // The tab first: the editor lays its text out when it is visible.
    workbench.show('sparql');
    sparqlEditor.run((e as CustomEvent<GraphOpenSparqlDetail>).detail.query);
  };
  const onGraphNewView = (e: Event): void => {
    const { iris, centres, label } = (e as CustomEvent<GraphNewViewDetail>).detail;
    void newViewFrom(iris, { label, centres });
  };
  graphPanel.addEventListener('graph-select', onGraphSelect);
  graphPanel.addEventListener('graph-root', onGraphRoot);
  graphPanel.addEventListener('graph-download', onGraphDownload);
  graphPanel.addEventListener('graph-open-sparql', onGraphOpenSparql);
  graphPanel.addEventListener('graph-new-view', onGraphNewView);

  // ── A new view from results: the Graph tab's and the SPARQL tab's ────
  const conceptKinds: ConceptKinds = {
    isElement,
    endsOf: (iri) => {
      const end = (predicate: string) =>
        store
          .getQuads(namedNode(iri) as unknown as NamedNode, namedNode(predicate) as unknown as NamedNode)
          .find((q) => q.graph.termType === 'DefaultGraph' && q.object.termType === 'NamedNode')?.object.value;
      const source = end(NAMESPACES.arch + 'source');
      const target = end(NAMESPACES.arch + 'target');
      return source && target ? { source, target } : undefined;
    },
  };
  /**
   * An element's size on a new view: its notation's default, from the palette entry or the notation index, for the
   * type it is drawn as, never for a class it is typed with beside it (Req 2.28).
   */
  const sizeOf = (iri: string): { width: number; height: number } => {
    const style = lookStyles.styleFor(describe(iri)?.typeIri);
    return { width: style?.defaultWidth ?? NOTATION_DEFAULTS.width, height: style?.defaultHeight ?? NOTATION_DEFAULTS.height };
  };
  /**
   * Make a view of the elements and relationships among `iris` — laid out as
   * drawn when `centres` places them all (the Graph tab), else as a tree;
   * following `viewpoint` when given (a question's).
   */
  // ── Automatic layout (Req 21) ──────────────────────────────────────
  const layoutDeps = (): ArrangeDeps => ({
    store,
    views: viewManager,
    typeOf: (iri) => describe(iri)?.typeIri,
    labelOf: (iri) => labelOf(store, iri),
    relationshipTypeOf: (iri) => relationshipClassIn(store, iri),
    closure: (typeIri) => closureLookup(typeIri),
    engine: workerEngine,
  });
  /** Elements and the relationships between them, not yet placed, laid out by ELK: bounds by element, routes by relationship. */
  const layoutPlan = async (elements: readonly string[], relationships: readonly string[]) => {
    const settings = arrangeSettings();
    const bands = settings.bands ? loadedBands(store) : new Map<string, number>();
    const bandOf = (type: string | undefined) =>
      type === undefined ? undefined : [type, ...closureLookup(type)].map((t) => bands.get(t)).find((b) => b !== undefined);
    const input: LayoutInput = {
      nodes: elements.map((iri) => {
        const type = describe(iri)?.typeIri;
        const band = bandOf(type);
        return {
          id: iri,
          ...sizeOf(iri),
          ...(band !== undefined ? { band } : {}),
          key: [String(band ?? 999).padStart(4, '0'), type ?? '', labelOf(store, iri).toLowerCase(), iri].join('|'),
        };
      }),
      edges: relationships.flatMap((id) => {
        const ends = conceptKinds.endsOf(id);
        if (!ends) return [];
        return [{ id, source: ends.source, target: ends.target, kind: localNameOf(relationshipClassIn(store, id) ?? '') === 'Association' ? ('association' as const) : ('other' as const) }];
      }),
    };
    const result = await layOut(bands.size > 0 ? withNeighbourBands(input) : input, {
      ...DEFAULT_LAYOUT_OPTIONS,
      direction: settings.direction,
      spacing: settings.spacing,
      bands: bands.size > 0,
    }, workerEngine);
    // The lines routed as *Arrange relationships* routes them (Req 22.2), around the elements ELK placed.
    const nodes = [...result.bounds].map(([id, b]) => ({ id, x: b.x, y: b.y, width: b.width, height: b.height }));
    return withRouterRoutes(result, nodes, input.edges.map((e) => ({ id: e.id, source: e.source, target: e.target })));
  };
  /**
   * Lays out what the model just opened gives no positions for (Req 21.9): the first diagram, if the session has placed
   * the elements on it because no view had a shape, and every diagram whose shapes have no position. It is part of
   * opening the model. So there is no step to undo, no change to save, and no date of modification.
   *
   * @returns What was laid out, to say after opening. An empty string if nothing was.
   */
  const layOutOpened = async ({ autoPlaced }: { autoPlaced: number }): Promise<string> => {
    const open = session.activeViewIri;
    if (autoPlaced && open) {
      const result = await layoutView(layoutDeps(), open, arrangeSettings());
      // The session's own grid stays when the layout gives a grid as well.
      if (result.engine !== 'grid' && session.activeViewIri === open) writeOpenedLayout(open, result);
      const note = gridNote(result.reason);
      return `${autoPlaced} elements laid out${note ? ` (${note})` : ''}`;
    }
    // The open diagram first, because it is on the screen.
    const unplaced = unplacedDiagrams(store, viewManager).sort((a, b) => Number(b === open) - Number(a === open));
    if (unplaced.length === 0) return '';
    const total = unplaced.length.toLocaleString('en');
    const loader = busy.show(`Laying out ${plural(unplaced.length, 'diagram')}…`);
    let painted = performance.now();
    try {
      return await layOutInTurn(
        unplaced,
        async (viewIri, timeoutMs) => {
          const sizeOfNode = (node: NodeInfo) =>
            hasSize(store, node) ? node.bounds : node.figure ? FIGURE_SIZES[node.figure.kind] : sizeOf(node.elementIri);
          const result = await layoutView(layoutDeps(), viewIri, arrangeSettings(), { sizeOf: sizeOfNode, timeoutMs });
          // Another model can have been opened while ELK was at work.
          if (!viewManager.getView(viewIri)) return undefined;
          writeOpenedLayout(viewIri, result);
          return result;
        },
        async (turn) => {
          if (unplaced.length === 1) return;
          loader.say(`Laying out ${turn.toLocaleString('en')} of ${total} diagrams…`);
          // Writing the results holds the page, so let the browser paint now and then.
          if (performance.now() - painted < 200) return;
          await nextPaint();
          painted = performance.now();
        },
      );
    } finally {
      loader.close();
    }
  };
  /** Writes the layout of a diagram of the model just opened, and shows it in the panes that have drawn the diagram. */
  const writeOpenedLayout = (viewIri: string, result: LayoutResult): void => {
    const routed = withViewRouterRoutes(viewManager, viewIri, result);
    app.withoutStamps(() => applyViewLayout(viewManager, viewIri, routed));
    for (const p of panes) {
      if (p.viewIri !== viewIri || p.kind !== 'diagram' || !p.drawn) continue;
      p.canvas.syncFromStore();
      p.canvas.fitAgain();
    }
  };
  /** *Arrange view…* (Req 21.11): the open diagram, or what is selected, laid out as asked — one step to undo. */
  const arrangeView = async (): Promise<void> => {
    const viewIri = session.activeViewIri;
    if (!viewIri || viewManager.getView(viewIri)?.type !== 'Diagram') {
      dialogs.toast('Open a diagram view to arrange it.', 'warning');
      return;
    }
    const selected = diagramCanvas.selectedPlacements();
    // In a room, the lock is asked three times, because the dialog and the layout take time (Req 7.9): here about
    // the least that the dialog can choose, then about what it chose, then about what the layout places.
    if (diagramCanvas.lockRefusesMoving(selected.length > 0 ? selected : undefined)) return;
    const settings = arrangeSettings();
    const hasBands = loadedBands(store).size > 0;
    const values = await dialogs.form(
      'Arrange view',
      [
        ...(selected.length > 0
          ? [
              {
                name: 'scope',
                label: 'Arrange',
                type: 'select' as const,
                value: 'selection',
                options: [
                  { value: 'view', label: 'The whole view' },
                  { value: 'selection', label: selected.length === 1 ? 'The selected element, and what is in it' : `The ${selected.length} selected, and what is in them` },
                ],
              },
            ]
          : []),
        {
          name: 'direction',
          label: 'Direction',
          type: 'select' as const,
          value: settings.direction,
          hint: 'The way relationships lead, from their source to their target.',
          options: [
            { value: 'DOWN', label: 'Down' },
            { value: 'RIGHT', label: 'Right' },
            { value: 'UP', label: 'Up' },
            { value: 'LEFT', label: 'Left' },
          ],
        },
        {
          name: 'spacing',
          label: 'Spacing',
          type: 'select' as const,
          value: settings.spacing,
          options: [
            { value: 'compact', label: 'Compact' },
            { value: 'normal', label: 'Normal' },
            { value: 'roomy', label: 'Roomy' },
          ],
        },
        ...(hasBands
          ? [
              {
                name: 'bands',
                label: 'Group by band',
                type: 'checkbox' as const,
                value: settings.bands,
                hint: "Keep elements in the bands their metamodel orders — in ArchiMate, Business above Application above Technology.",
              },
            ]
          : []),
      ],
      { confirmLabel: 'Arrange' },
    );
    if (!values) return;
    const chosen: ArrangeSettings = {
      direction: values.direction as LayoutDirection,
      spacing: values.spacing as LayoutSpacing,
      bands: hasBands ? values.bands === true : settings.bands,
    };
    rememberArrangeSettings(chosen);
    const only = values.scope === 'selection' ? new Set(selected) : undefined;
    if (diagramCanvas.lockRefusesMoving(only)) return;
    // ELK places the elements; the lines are routed as *Arrange relationships* routes them (Req 22.2).
    const result = withViewRouterRoutes(viewManager, viewIri, await layoutView(layoutDeps(), viewIri, chosen, only ? { only } : {}));
    if (session.activeViewIri !== viewIri) return;
    if (diagramCanvas.lockRefusesMoving(result.bounds.keys())) return;
    diagramCanvas.recordChange(() => applyViewLayout(viewManager, viewIri, result));
    const [placed, routed] = [result.bounds.size, result.routes.size];
    const note = gridNote(result.reason);
    dialogs.toast(
      `Arranged ${placed} element${placed === 1 ? '' : 's'}` +
        (routed > 0 ? ` and ${routed} relationship${routed === 1 ? '' : 's'}` : '') +
        (note ? `; ${note}` : '') +
        '.',
      note ? 'warning' : 'info',
    );
  };

  /** Whether a diagram is open to arrange; says so where none is. */
  const diagramOpen = (): boolean => {
    const viewIri = session.activeViewIri;
    if (viewIri && viewManager.getView(viewIri)?.type === 'Diagram') return true;
    dialogs.toast('Open a diagram view to arrange it.', 'warning');
    return false;
  };
  const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;
  // Each of these is given `undefined` when the lock refused the step (Req 7.9). The canvas has then told the person
  // who has what selected, so nothing more is said.
  const sayRouted = (routed: number | undefined): void => {
    if (routed === undefined) return;
    dialogs.toast(routed > 0 ? `Arranged ${plural(routed, 'relationship')}.` : 'The relationships are routed so already.', 'info');
  };
  /** Said only when nothing changed (DO-2): the change itself is in sight. */
  const sayReordered = (change: DrawingOrderChange, reordered: { selected: number; changed: number } | undefined): void => {
    if (reordered?.changed === 0) dialogs.toast(unchangedMessage(change, reordered.selected), 'info');
  };
  /** What *Line shape* did (LS-6): how many lines it shaped, or that they are shaped so, and what it left as it was. */
  const sayShaped = (result: ShapedLines | undefined): void => {
    if (!result) return;
    const { shaped, unchanged, kept } = result;
    const left = kept > 0 ? `${kept} left as ${kept === 1 ? 'it is' : 'they are'}` : '';
    if (shaped > 0) dialogs.toast(`Shaped ${plural(shaped, 'line')}${left ? `; ${left}` : ''}.`, 'info');
    else if (unchanged > 0) dialogs.toast(`${unchanged === 1 ? 'The line is' : 'The lines are'} shaped so already${left ? `; ${left}` : ''}.`, 'info');
    else if (kept > 0)
      dialogs.toast(
        `${kept === 1 ? 'The line is' : 'The lines are'} left as ${kept === 1 ? 'it is' : 'they are'}: a line ending on a line or on its own element, or between elements that overlap or hold one another, keeps its route.`,
        'warning',
      );
    else dialogs.toast('Select a line to give it a shape.', 'info');
  };
  const sayAligned = (moved: number | undefined, grid: GridSettings): void => {
    if (moved === undefined) return;
    dialogs.toast(moved > 0 ? `Aligned ${plural(moved, 'element')} to the ${grid.grid} px grid.` : `On the ${grid.grid} px grid already.`, 'info');
  };
  const sayResized = (resized: number | undefined): void => {
    if (resized === undefined) return;
    dialogs.toast(resized > 0 ? `Resized ${plural(resized, 'element')} to the default size.` : 'At the default size already.', 'info');
  };
  /** What *Fit to text* did (Req 22.13): how many it fitted, that they fit already, and what it left as it was, and why. */
  const sayFitted = (result: FittedToText | undefined, dimension: SizeDimension): void => {
    if (!result) return;
    const { resized, unchanged, unfit } = result;
    const one = (n: number, single: string, several: string) => (n === 1 ? single : several);
    const why =
      dimension === 'both'
        ? `no size up to ${FIT_LIMIT} px shows all of ${one(unfit, 'its', 'their')} text`
        : `${one(unfit, 'its', 'their')} ${dimension} alone does not show all of ${one(unfit, 'its', 'their')} text`;
    const left = unfit > 0 ? `${plural(unfit, 'element')} left as ${one(unfit, 'it is', 'they are')}: ${why}` : '';
    if (resized > 0) dialogs.toast(`Fitted ${plural(resized, 'element')} to ${one(resized, 'its', 'their')} text${left ? `; ${left}` : ''}.`, 'info');
    else if (unchanged > 0) dialogs.toast(`${one(unchanged, 'It fits its', 'They fit their')} text already${left ? `; ${left}` : ''}.`, 'info');
    else if (unfit > 0) {
      const instead = dimension === 'both' ? '' : ` — fit its ${dimension === 'width' ? 'height' : 'width'}, or both`;
      dialogs.toast(`${left.charAt(0).toUpperCase()}${left.slice(1)}${instead}.`, 'warning');
    } else dialogs.toast('There is no text inside them to fit.', 'info');
  };
  /** *Fit to text*, its width and height, width or height, on the selected — or the whole view, nothing selected. */
  const fitToText = (dimension: SizeDimension): void => sayFitted(diagramCanvas.fitToText(dimension), dimension);
  /** The *Arrange* field, when something is selected: the whole view, or the selection. */
  const scopeField = (selected: number, whole: string, part: string) =>
    selected > 0
      ? [{ name: 'scope', label: 'Arrange', type: 'select' as const, value: 'selection', options: [{ value: 'view', label: whole }, { value: 'selection', label: part }] }]
      : [];
  const selectedWords = (n: number) => (n === 1 ? 'the selected element' : `the ${n} selected`);

  /** *Arrange relationships…* (Req 22.2): the lines routed again around the elements, which stay. */
  const arrangeRelationshipsDialog = async (): Promise<void> => {
    if (!diagramOpen()) return;
    // The selected lines count as the selection too (LS-9).
    const { selected, lines } = diagramCanvas.arrangeAvailability();
    const ofLines = lines === 1 ? 'the selected line' : `the ${lines} selected lines`;
    const part =
      selected === 0 ? ofLines.replace(/^t/, 'T') : `The relationships of ${selectedWords(selected)}${lines > 0 ? `, and ${ofLines}` : ''}`;
    const values = await dialogs.form(
      'Arrange relationships',
      scopeField(selected + lines, 'Every relationship of the view', part),
      {
        message: 'The lines are routed again at right angles, around the elements in their way; the elements stay where they are.',
        confirmLabel: 'Arrange',
      },
    );
    if (!values) return;
    sayRouted(diagramCanvas.arrangeRelationships(values.scope !== 'selection'));
  };

  /** *Align to grid…* (Req 22.4): top-left corners to the nearest grid line; the grid kept for the quick action. */
  const alignToGridDialog = async (): Promise<void> => {
    if (!diagramOpen()) return;
    const selected = diagramCanvas.arrangeAvailability().selected;
    const settings = gridSettings();
    const values = await dialogs.form(
      'Align to grid',
      [
        ...scopeField(selected, 'The whole view', selectedWords(selected).replace(/^t/, 'T')),
        {
          name: 'grid',
          label: 'Grid',
          type: 'select',
          value: String(settings.grid),
          options: GRID_SIZES.map((g) => ({ value: String(g), label: `${g} px` })),
        },
        {
          name: 'axis',
          label: 'Align',
          type: 'select',
          value: settings.axis,
          hint: "Each element's top-left corner moves to the nearest grid line.",
          options: [
            { value: 'both', label: 'Across and down (x and y)' },
            { value: 'x', label: 'Across only (x)' },
            { value: 'y', label: 'Down only (y)' },
          ],
        },
      ],
      { confirmLabel: 'Align' },
    );
    if (!values) return;
    const chosen: GridSettings = { grid: Number(values.grid), axis: values.axis as GridAxis };
    rememberGridSettings(chosen);
    canvasToolbar.grid = chosen;
    sayAligned(diagramCanvas.alignToGrid(chosen.axis, chosen.grid, values.scope !== 'selection'), chosen);
  };

  /**
   * *Sizes…* (Req 22.5, 22.13): the selected elements' sizes matched — to the largest, the smallest or the median —
   * or each at its default size, or each fitted to its text, the whole view's when nothing is selected. What it
   * matches to, and what fitting changes, are kept for the toolbar's buttons.
   */
  const sizesDialog = async (): Promise<void> => {
    if (!diagramOpen()) return;
    const selected = diagramCanvas.arrangeAvailability().selected;
    const settings = sizeSettings();
    const values = await dialogs.form(
      'Sizes',
      [
        {
          name: 'reference',
          label: 'Make them',
          type: 'select',
          value: selected >= 2 ? settings.reference : 'default',
          options: [
            { value: 'largest', label: 'The largest' },
            { value: 'smallest', label: 'The smallest' },
            { value: 'median', label: 'The median' },
            { value: 'default', label: 'Each its default size' },
            { value: 'fit', label: 'Each fit to its text' },
          ],
        },
        {
          name: 'dimension',
          label: 'Change',
          type: 'select',
          value: settings.dimension,
          hint: 'Each keeps its centre; a group never shrinks below what it holds. The default size sets both; fitted to its text, none is made smaller than its default size.',
          options: [
            { value: 'both', label: 'Width and height' },
            { value: 'width', label: 'Width' },
            { value: 'height', label: 'Height' },
          ],
        },
      ],
      {
        message:
          selected === 0
            ? 'Nothing is selected: the default size, or the fit to the text, applies to every element of the view.'
            : `Resizes ${selectedWords(selected)}.`,
        confirmLabel: 'Resize',
        validate: (v) =>
          v.reference !== 'default' && v.reference !== 'fit' && selected < 2
            ? { message: 'Select two or more elements to match their sizes.', field: 'reference' }
            : null,
      },
    );
    if (!values) return;
    if (values.reference === 'default') {
      sayResized(diagramCanvas.defaultSizes());
      return;
    }
    const dimension = values.dimension as SizeDimension;
    if (values.reference === 'fit') {
      // What fitting changes, for the toolbar's button too; *Change* opens on it next time.
      rememberSizeSettings({ ...settings, dimension, fit: dimension });
      canvasToolbar.fitDimension = dimension;
      fitToText(dimension);
      return;
    }
    const chosen: SizeSettings = { ...settings, reference: values.reference as SizeSettings['reference'], dimension };
    rememberSizeSettings(chosen);
    canvasToolbar.sizeReference = chosen.reference;
    diagramCanvas.matchSizes(chosen.reference, chosen.dimension);
  };

  const newViewFrom = async (
    iris: string[],
    options: { label: string; centres?: Map<string, { x: number; y: number }>; viewpoint?: string },
  ): Promise<void> => {
    const plan = planView(iris, conceptKinds);
    if (plan.elements.length === 0) {
      dialogs.toast('The results mention no elements of this model.', 'warning');
      return;
    }
    const counts = `${plan.elements.length} element${plan.elements.length === 1 ? '' : 's'}, ${plan.relationships.length} relationship${plan.relationships.length === 1 ? '' : 's'}`;
    const label = await dialogs.prompt('New view', `Name — ${counts}`, options.label);
    if (label === null) return;
    const drawn = !!options.centres && plan.elements.every((iri) => options.centres!.has(iri));
    // As drawn in the Graph tab — whose boxes are smaller, closer together, than a diagram's — else laid out
    // by ELK, with its routes (Req 21.10).
    const laidOut = drawn ? undefined : await layoutPlan(plan.elements, plan.relationships);
    const bounds = laidOut?.bounds ?? placeNodes(plan.elements, options.centres!, sizeOf, { spread: 1.3 });
    const viewIri = session.createViewWith(
      label,
      plan.elements.map((iri) => ({ iri, bounds: bounds.get(iri)! })),
      plan.relationships,
      { ...(options.viewpoint ? { viewpointIri: options.viewpoint } : {}), ...(laidOut ? { routes: laidOut.routes } : {}), open: false },
    );
    // In a new tab after the tab in use, which keeps its view (Req 24.12, VT-DD-5).
    await openPane(viewIri, 'tab');
    const following = options.viewpoint ? ` (${labelOf(store, options.viewpoint)})` : '';
    dialogs.toast(`New view "${label.trim()}"${following}: ${counts}.`);
  };
  const onResultsViewRequest = (e: Event): void => {
    const { iris, label, viewpoint } = (e as CustomEvent<ResultsViewRequestDetail>).detail;
    void newViewFrom(iris, { label: label ?? 'Query results', ...(viewpoint ? { viewpoint } : {}) });
  };
  const onSparqlSelect = (e: Event): void => {
    void revealAnywhere((e as CustomEvent<SparqlSelectDetail>).detail.iri);
  };
  sparqlEditor.prefixSource = () => app.modelIO.collectPrefixes(session.modelIri);
  sparqlEditor.addEventListener('results-view-request', onResultsViewRequest);
  sparqlEditor.addEventListener('sparql-select', onSparqlSelect);

  // ── Model questions: the Questions menu, "Ask about this element…", the model checks ──
  /** Every question of the loaded question sets; read again when a metamodel loads. */
  let questionCache: ModelQuestion[] | undefined;
  const allQuestions = (): ModelQuestion[] => (questionCache ??= listQuestions(store));
  /** The open view's viewpoint. */
  const openViewpoint = (): string | undefined =>
    (session.activeViewIri && viewManager.getView?.(session.activeViewIri)?.viewpointIri) || undefined;
  /**
   * The documents of the open model's languages: every graph of the loaded
   * metamodels it declares conformance to — of every loaded one when it
   * declares none. A language's questions mean nothing for a model in another
   * (ArchiMate 4.0's find no `am4:Capability` in an ArchiMate 3.2 model).
   */
  const modelLanguageGraphs = (): Set<string> => {
    const model = session.modelIri;
    const declared = new Set(
      model
        ? [NAMESPACES.arch + 'modelConformsToMetamodel', NAMESPACES.arch + 'conformsToMetamodel'].flatMap((predicate) =>
            store
              .getQuads(namedNode(model) as unknown as NamedNode, namedNode(predicate) as unknown as NamedNode)
              .filter((q) => q.graph.termType === 'DefaultGraph')
              .map((q) => q.object.value),
          )
        : [],
    );
    const loaded = app.loadedMetamodels();
    const used = declared.size > 0 ? loaded.filter((m) => declared.has(m.metamodelIri)) : loaded;
    return new Set(used.flatMap((m) => Object.values(m.graphsByRole).flat() as string[]));
  };
  /** The questions worth offering: those of the open model's languages, the open view's viewpoint's first. */
  const questionsOffered = (): ModelQuestion[] => offeredQuestions(allQuestions(), modelLanguageGraphs(), openViewpoint());
  /**
   * What the workbench binds: the open model, view and its viewpoint; the
   * selected element (`focus`), or two (`from`, `to`); the type picked in the
   * palette (`conceptType`), until something is selected.
   */
  const questionBindings = (): QuestionBindings => {
    const onCanvas = diagramCanvas.selectedIris().filter(isElement);
    const picked = propertyPanel.selectedIri;
    const selected = onCanvas.length > 0 ? onCanvas : picked && isElement(picked) ? [picked] : [];
    return {
      model: session.modelIri,
      view: session.activeViewIri,
      viewpoint: openViewpoint(),
      focus: selected.length === 1 ? selected[0] : undefined,
      from: selected.length === 2 ? selected[0] : undefined,
      to: selected.length === 2 ? selected[1] : undefined,
      conceptType: guideFromPalette && typeGuidePanel.guideIri ? typeGuidePanel.guideIri : undefined,
    };
  };
  sparqlEditor.questionSource = questionsOffered;
  sparqlEditor.bindingSource = questionBindings;
  sparqlEditor.labelFor = (iri) => labelOf(store, iri);

  /** The model checks: the finding questions offered. */
  const modelChecks = (): ModelQuestion[] => questionsOffered().filter((q) => q.isFinding);
  /** Every violation drawn is marked, whatever the Validation tab's scope: the shapes' and the model checks'. */
  const markViolations = (): void => {
    const violations = new Set(validationPanel.allResults.filter((r) => r.severity === 'Violation').map((r) => r.focusNode.value));
    // A pane not shown is marked when it is (VT-DD-12).
    for (const p of panes) markPane(p, VIOLATION_MARKER, violations);
    // Every finding, of any severity and the model checks' too: what the tree's *With findings* keeps (Req 10.19).
    modelExplorer.findings = new Set(validationPanel.allResults.map((r) => r.focusNode.value));
  };
  /**
   * Run the model checks on request (Requirement 12.2) and list their findings
   * beside the SHACL results, until the next run or another model.
   */
  const onModelChecksRequest = async (): Promise<void> => {
    if (validationPanel.checking) return;
    validationPanel.checking = true;
    // "Checking…" shows before the queries hold the main thread.
    await validationPanel.updateComplete;
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
    try {
      const run = runModelChecks(store, modelChecks(), { model: session.modelIri });
      validationPanel.checks = {
        results: run.results,
        ran: run.ran.length,
        failed: run.failed.map(({ question, reason }) => ({ label: question.label, reason })),
        capped: run.capped.map((q) => ({ label: q.label, limit: q.defaultLimit ?? 0 })),
      };
    } catch (err: unknown) {
      report(err instanceof Error ? err.message : String(err), 'error');
    } finally {
      validationPanel.checking = false;
    }
    scopeValidation();
    markViolations();
  };
  const onModelChecksEvent = (): void => void onModelChecksRequest();
  validationPanel.addEventListener('model-checks-request', onModelChecksEvent);
  // Advice…, "N shapes switched off" and a finding's Switch off… open where they are switched — at the finding's
  // shape (Req 6.13).
  const onValidationSwitchesRequest = (e: Event): void => {
    const shape = (e as CustomEvent<ValidationSwitchesDetail>).detail?.shape;
    void openSettings('validation', shape);
  };
  validationPanel.addEventListener('validation-switches-request', onValidationSwitchesRequest);
  /** An edit after the checks ran: their findings may no longer hold. */
  const onEditAfterChecks: ModelEventHandler = () => {
    const checks = validationPanel.checks;
    if (checks && !checks.stale) validationPanel.checks = { ...checks, stale: true };
  };

  // ── RDF panel ────────────────────────────────────────────────────────
  const setRdfPanelOpen = (open: boolean): void => setShown('rdf', open);
  /** The toolbar's toggle says whether it is shown; it serializes the model only while shown, from the selection. */
  const followRdfShown = (shown: boolean): void => {
    appToolbar.rdfOpen = shown;
    rdfPanel.selectedIri = propertyPanel.selectedIri;
    rdfPanel.active = shown;
  };
  followRdfShown(workbench.isShown('rdf'));
  workbenchListeners.push(
    workbench.onDidChange((change) => {
      if (change.type === 'shown' && change.id === 'rdf') followRdfShown(change.shown);
    }),
  );

  // ── Narrow windows: the side panels over the canvas (Req 15.13) ──────
  /** The side panels shown when la-gram became narrow: shown again when it is wide again. */
  let shownWhenWide: { explorer: boolean; palette: boolean; rdf: boolean } | undefined;
  /**
   * Narrower than 1100 px, the side panels lie over the canvas: becoming so closes them, so the canvas is in sight,
   * and becoming wide again shows those that were shown. One opened meanwhile stays open until closed.
   */
  const onNarrow = (narrow: boolean): void => {
    if (narrow) {
      shownWhenWide = { explorer: workbench.isShown('model'), palette: workbench.isShown('palette'), rdf: workbench.isShown('rdf') };
      setExplorerOpen(false);
      setPaletteOpen(false);
      setRdfPanelOpen(false);
      return;
    }
    if (!shownWhenWide) return;
    const shown = shownWhenWide;
    shownWhenWide = undefined;
    if (shown.explorer) setExplorerOpen(true);
    if (shown.palette) setPaletteOpen(true);
    if (shown.rdf) setRdfPanelOpen(true);
  };
  workbenchListeners.push(
    workbench.onDidChange((change) => {
      if (change.type === 'narrow') onNarrow(change.narrow);
    }),
  );
  /**
   * In the dock, a side panel's tab names it and its group's ⤢ lays it over the workspace: its own title and ⤢ go
   * (WB-DD-15). Narrow, it lies over the canvas with no tab row, and has them.
   */
  const followDocked = (): void => {
    const docked = !workbench.narrow;
    modelExplorer.docked = docked;
    palettePanel.docked = docked;
    rdfPanel.docked = docked;
  };
  followDocked();
  workbenchListeners.push(
    workbench.onDidChange((change) => {
      if (change.type === 'narrow') followDocked();
    }),
  );
  const onRdfDownload = (e: Event): void => {
    const request = (e as CustomEvent<RdfDownloadDetail>).detail;
    // The whole model downloads as Save writes it; a view or a concept as the panel shows it.
    if (request.scope === 'model') return save(request.format, request.profile, { provenance: request.provenance });
    const content = rdfContent(request);
    if (content.text && content.fileName) void saveFile(content.text, content.fileName, content.mediaType ?? 'text/plain');
  };
  const onRdfSelect = (e: Event): void => {
    void revealAnywhere((e as CustomEvent<RdfSelectDetail>).detail.iri);
  };
  const onRdfClose = (): void => setRdfPanelOpen(false);
  rdfPanel.addEventListener('rdf-download', onRdfDownload);
  rdfPanel.addEventListener('rdf-select', onRdfSelect);
  rdfPanel.addEventListener('rdf-close', onRdfClose);

  // ── Toolbar state ────────────────────────────────────────────────────
  const presentationContexts = (): LabelledIri[] => {
    const out: Array<{ iri: string; label: string; schemeLabel: string }> = [];
    for (const m of app.loadedMetamodels()) {
      const scheme = m.presentationContextSchemeIri;
      if (!scheme) continue;
      for (const q of store.getQuads(null, namedNode(NAMESPACES.skos + 'inScheme') as unknown as NamedNode, namedNode(scheme) as unknown as NamedNode)) {
        if (out.some((c) => c.iri === q.subject.value)) continue;
        out.push({ iri: q.subject.value, label: labelOf(store, q.subject.value), schemeLabel: labelOf(store, scheme) });
      }
    }
    // Two languages' audiences may share a name — ArchiMate 3.2's and 4.0's do: each then says whose it is.
    return contextChoices(out);
  };

  // ── Back and forward between views: the history ─────────────────────
  // Every way of opening a view comes through `view-opened`; each opening is a
  // visit, and the view it leaves keeps where it was (visible area, selection)
  // for when Back or Forward returns to it. Per model, and per pane (each pane's `history`; the pane in use's is
  // `viewHistory`).
  /** The visit Back or Forward is opening, to put back as it was left. */
  let travelling: ViewVisit | undefined;

  /**
   * The model's name and whether it has unsaved changes: in the toolbar, and in
   * the page's title — the browser tab, the desktop window — as
   * "• Payments platform — la-gram", so a tab or window says which model it holds.
   */
  const showModelName = (): void => {
    const name = session.modelLabel();
    const dirty = app.isDirty();
    appToolbar.modelLabel = name;
    appToolbar.dirty = dirty;
    if (globalThis.document) document.title = modelTitle(name, dirty);
  };

  const refreshToolbar = (): void => {
    showModelName();
    const named = (iri: string | undefined) => (iri ? viewManager.getView?.(iri)?.label || 'Untitled view' : '');
    appToolbar.backLabel = named(viewHistory.peekBack()?.viewIri);
    appToolbar.forwardLabel = named(viewHistory.peekForward()?.viewIri);
    appToolbar.viewpoints = viewpointManager.getViewpoints().map((v) => ({ iri: v.iri, label: v.label }));
    appToolbar.activeViewpointIri = (session.activeViewIri && viewManager.getView?.(session.activeViewIri)?.viewpointIri) || '';
    appToolbar.loadedMetamodels = app.loadedMetamodels().map((m) => ({
      iri: m.metamodelIri,
      label: m.info.name || labelOf(store, m.metamodelIri),
    }));
    // The uploaded metamodels, to add or switch to as the catalogue's are (Req 1.18).
    appToolbar.uploadedMetamodels = app.uploads.metamodels().map((m) => ({ iri: m.iri, label: m.label }));
    appToolbar.hasUploads = !app.uploads.isEmpty;
    // *Export ArchiMate exchange…* for an ArchiMate 3.2 model only, greyed out with why for another (AX-12).
    appToolbar.archimateExportProblem = app.archimateExportProblem() ?? '';
    appToolbar.presentationContexts = presentationContexts();
    appToolbar.activeContextIri = app.activePresentationContext() ?? '';
    // Names by presentation: the same audiences, the chosen one marked.
    propertyPanel.presentationContexts = appToolbar.presentationContexts;
    propertyPanel.activeContextIri = appToolbar.activeContextIri;
  };

  // ── Modules: their File-menu entries, and File › Settings… ──────────
  const moduleMenus = new Map<string, { items: () => ModuleMenuItem[]; run: (itemId: string) => Promise<void> }>();
  let moduleSwitches: { list: () => ModuleSwitch[]; toggle: (id: string, on: boolean) => Promise<void> } | undefined;
  appToolbar.fileMenuItems = (): FileMenuItem[] =>
    [...moduleMenus].flatMap(([moduleId, menu]) =>
      menu.items().map((item) => ({
        command: `${moduleId}:${item.id}`,
        label: item.label,
        section: item.section,
        ...(item.hint ? { hint: item.hint } : {}),
        ...(item.submenu ? { submenu: item.submenu } : {}),
      })),
    );
  const addFileMenu = (moduleId: string, items: () => ModuleMenuItem[], run: (itemId: string) => Promise<void>): (() => void) => {
    const entry = { items, run };
    moduleMenus.set(moduleId, entry);
    appToolbar.requestUpdate();
    return () => {
      if (moduleMenus.get(moduleId) === entry) moduleMenus.delete(moduleId);
      appToolbar.requestUpdate();
    };
  };
  const settingsSections = new Map<string, SettingsSection>();
  const updateSettingsMenu = (): void => {
    appToolbar.settingsMenu = (moduleSwitches?.list().length ?? 0) > 0 || settingsSections.size > 0;
  };
  const setModuleSwitches = (list: () => ModuleSwitch[], toggle: (id: string, on: boolean) => Promise<void>): void => {
    moduleSwitches = { list, toggle };
    updateSettingsMenu();
    validationPanel.canSwitchOn = validationSwitchable();
  };
  const addBottomTab = ({ id, label, element }: { id: string; label: string; element: HTMLElement }): BottomTabHandle => {
    // In the shell, as la-gram's own panels are: the workbench's panel shows the shell's child with its id as `slot`.
    element.slot = id;
    shell.appendChild(element);
    workbench.addPanel({ id, label });
    return {
      show: () => workbench.show(id),
      setBadge: (text, said) => workbench.setBadge(id, text, said),
      remove: () => {
        element.remove();
        workbench.removePanel(id);
      },
    };
  };

  const namespaceChecks = new Set<(move: NamespaceMoveRequest) => Promise<boolean>>();
  const addNamespaceCheck = (check: (move: NamespaceMoveRequest) => Promise<boolean>): (() => void) => {
    namespaceChecks.add(check);
    return () => {
      namespaceChecks.delete(check);
    };
  };

  const modelSettingsInfo = new Set<(modelIri: string) => FormField[]>();
  const addModelSettingsInfo = (fields: (modelIri: string) => FormField[]): (() => void) => {
    modelSettingsInfo.add(fields);
    return () => {
      modelSettingsInfo.delete(fields);
    };
  };

  const addSettingsSection = (section: SettingsSection): (() => void) => {
    settingsSections.set(section.id, section);
    updateSettingsMenu();
    return () => {
      if (settingsSections.get(section.id) === section) settingsSections.delete(section.id);
      updateSettingsMenu();
    };
  };
  /** The modules' switches, as the first section. */
  const modulesSection = (): SettingsSection | undefined => {
    if (!moduleSwitches || moduleSwitches.list().length === 0) return undefined;
    const switches = moduleSwitches;
    return {
      id: 'modules',
      title: 'Modules',
      detail: 'Parts of la-gram that can be switched off. Off, a module shows nothing, loads nothing and talks to no one.',
      fields: () => switches.list().map((m) => ({ name: m.id, label: `${m.label} — ${m.detail}`, type: 'checkbox' as const, value: m.enabled })),
      apply: async (values) => {
        for (const m of switches.list()) {
          const on = values[m.id] === true;
          if (on !== m.enabled) {
            await switches.toggle(m.id, on);
            report(`${m.label} is ${on ? 'on' : 'off'}.`);
          }
        }
      },
    };
  };
  /**
   * File › Settings…: one dialog, a tab per part, applied at once (Req 19.5);
   * opened at the part `open` names (its section id), else at the first — and,
   * with `focus`, at that part's field, scrolled to and marked (Req 6.13).
   */
  const openSettings = async (open?: string, focus?: string): Promise<void> => {
    const sections = [...settingsSections.values(), ...[modulesSection()].filter((s): s is SettingsSection => !!s)];
    if (sections.length === 0) return;
    const fields: FormField[] = [];
    for (const section of sections) {
      fields.push({
        name: section.id,
        label: section.title,
        type: 'section',
        ...(section.detail ? { hint: section.detail } : {}),
        ...(section.filter ? { filter: section.filter } : {}),
      });
      for (const field of await section.fields()) fields.push({ ...field, name: `${section.id}.${field.name}` });
    }
    const own = (values: FormValues, id: string): FormValues =>
      Object.fromEntries(
        Object.entries(values)
          .filter(([name]) => name.startsWith(`${id}.`))
          .map(([name, v]) => [name.slice(id.length + 1), v]),
      );
    const values = await dialogs.form('Settings', fields, {
      message:
        'Kept on this machine, and applied at once — but for Styles, which are the open model’s, saved with it. What the deployment sets is shown, not offered for change.',
      confirmLabel: 'Apply',
      tabs: true,
      ...(open && sections.some((s) => s.id === open) ? { openSection: open } : {}),
      ...(open && focus ? { focusField: `${open}.${focus}` } : {}),
      // A part's problem opens its tab, marked.
      validate: (v) => {
        for (const section of sections) {
          const problem = section.validate?.(own(v, section.id));
          if (problem) return { message: `${section.title}: ${problem}`, field: section.id };
        }
        return null;
      },
    });
    if (!values) return;
    // A module's own settings first: switching it off after is then its last word.
    for (const section of sections) await section.apply(own(values, section.id));
  };

  // ── File › Settings… › Metamodels: which ones the Metamodels menu offers (Req 19.8) ──
  // By default the deployment's list, else la-gram's own (key design decision 68); over it, each user's choices, kept
  // as the entries shown and those hidden where they differ from the default.
  const personalSettings = new PersonalSettings();
  let offeredDefault: OfferedMetamodels = DEFAULT_OFFERED_METAMODELS;
  const iris = (value: unknown): string[] => (Array.isArray(value) ? value.filter((iri): iri is string => typeof iri === 'string') : []);
  const metamodelChoices = (): MetamodelChoices => {
    const kept = personalSettings.get<{ shown: unknown; hidden: unknown }>('metamodels');
    return { shown: iris(kept.shown), hidden: iris(kept.hidden) };
  };
  const refreshOffered = (): void => {
    const choices = metamodelChoices();
    appToolbar.hiddenCatalogue = new Set(appToolbar.catalogue.filter((e) => !isOffered(e.iri, offeredDefault, choices)).map((e) => e.iri));
  };
  catalogueArrived = (entries) => {
    appToolbar.catalogue = entries;
    refreshOffered();
  };
  refreshOffered();
  const setOfferedMetamodels = (offered: OfferedMetamodels): void => {
    offeredDefault = offered;
    refreshOffered();
  };
  addSettingsSection({
    id: 'metamodels',
    title: 'Metamodels',
    detail: 'Which metamodels the Metamodels menu offers. One that is loaded is listed there anyway, and Load by IRI… reaches any.',
    fields: () => {
      const choices = metamodelChoices();
      const entries = appToolbar.catalogue;
      const kinds = (['core', 'language', 'framework', 'extension'] as const).filter((kind) => entries.some((e) => e.kind === kind));
      return kinds.flatMap((kind): FormField[] => [
        { name: `kind:${kind}`, label: CATALOGUE_KIND_LABELS[kind], type: 'group' },
        ...entries
          .filter((e) => e.kind === kind)
          .map((e): FormField => ({ name: e.iri, label: e.label, type: 'checkbox', value: isOffered(e.iri, offeredDefault, choices) })),
      ]);
    },
    apply: (values) => {
      const entries = appToolbar.catalogue.map((e) => e.iri);
      const { shown, hidden } = choicesAfter(entries, (iri) => values[iri] === true, offeredDefault, metamodelChoices());
      personalSettings.set('metamodels', {
        shown: shown.length > 0 ? shown : undefined,
        hidden: hidden.length > 0 ? hidden : undefined,
      });
      refreshOffered();
    },
  });

  // ── File › Settings… › Validation: the advice validation leaves out (Req 6.13) ──
  // Kept as what is switched off: a document whole — and so the advice it gains later — or single shapes. Only
  // advice is offered (the kernel's KD-20): a rule always runs.
  const strings = (value: unknown): string[] =>
    Array.isArray(value) ? value.filter((v): v is string => typeof v === 'string') : [];
  const keptSwitches = (): { documents: string[]; shapes: string[] } => {
    const kept = personalSettings.get<{ documents: unknown; shapes: unknown }>('validation');
    return { documents: strings(kept.documents), shapes: strings(kept.shapes) };
  };
  app.setShapesSwitchedOff(keptSwitches());
  // The largest model validated by itself (Req 6.17): 200 000 triples unless chosen otherwise, kept as chosen — `any`
  // for any size — and absent for the default, so that a new default reaches those who never chose.
  const keptLimit = (): number | undefined => {
    const kept = personalSettings.get<{ limit: unknown }>('validation').limit;
    if (kept === 'any') return undefined;
    return typeof kept === 'number' && Number.isFinite(kept) && kept > 0 ? kept : DEFAULT_VALIDATION_LIMIT;
  };
  app.setValidationLimit?.(keptLimit());
  addSettingsSection({
    id: 'validation',
    title: 'Validation',
    filter: 'Filter by name, message or IRI',
    detail:
      'How large a model is validated by itself, and the advice validation gives — the shapes that report Warnings or Infos — by document. Untick a shape to leave it out; None leaves out its document, and the advice it gains later. Rules, which report Violations, always run. Kept in this browser: la-gram-git and other tools check everything.',
    fields: () => {
      const { documents, shapes } = keptSwitches();
      const offDocuments = new Set(documents);
      const offShapes = new Set(shapes);
      // A list: each shape with what it checks, what its findings say — their values left as … — and its page.
      const said = (message: string) => `“${message.replace(/\{[$?][A-Za-z_][\w]*\}/g, '…')}”`;
      const limit: FormField = {
        name: 'limit',
        label: 'Validate by itself, models up to',
        type: 'select',
        value: String(keptLimit() ?? 'any'),
        options: [
          ...VALIDATION_LIMITS.map((n) => ({ value: String(n), label: `${n.toLocaleString('en')} triples` })),
          { value: 'any', label: 'any size' },
        ],
        hint: 'A larger model, when it opens or grows past it, is not validated until you ask: the Validation tab says so, with Validate anyway.',
      };
      return [limit, ...app.shapeDocuments().flatMap((doc): FormField[] => [
        { name: `document:${doc.iri}`, label: doc.title, type: 'group', layout: 'list' },
        ...doc.shapes.map(
          (s): FormField => ({
            name: s.iri,
            label: `${s.label} (${s.severity})`,
            type: 'checkbox',
            value: !offDocuments.has(doc.iri) && !offShapes.has(s.iri),
            ...(s.definition ? { hint: s.definition } : {}),
            ...(s.messages.length > 0 ? { notes: s.messages.map(said) } : {}),
            link: s.iri,
          }),
        ),
      ])];
    },
    apply: (values) => {
      const chosen = values.limit === 'any' ? 'any' : typeof values.limit === 'string' ? Number(values.limit) : undefined;
      const limit = chosen === undefined || (typeof chosen === 'number' && !(chosen > 0)) ? (keptLimit() ?? 'any') : chosen;
      const loaded = app.shapeDocuments();
      const before = keptSwitches();
      // What was switched off in a document not loaded now stays switched off.
      const shown = new Set(loaded.flatMap((doc) => [doc.iri, ...doc.shapes.map((s) => s.iri)]));
      const documents = before.documents.filter((iri) => !shown.has(iri));
      const shapes = before.shapes.filter((iri) => !shown.has(iri));
      for (const doc of loaded) {
        const off = doc.shapes.filter((s) => values[s.iri] === false).map((s) => s.iri);
        if (off.length === doc.shapes.length) documents.push(doc.iri);
        else shapes.push(...off);
      }
      personalSettings.set('validation', {
        documents: documents.length > 0 ? documents : undefined,
        shapes: shapes.length > 0 ? shapes : undefined,
        limit: limit === DEFAULT_VALIDATION_LIMIT ? undefined : limit,
      });
      app.setShapesSwitchedOff({ documents, shapes });
      app.setValidationLimit(limit === 'any' ? undefined : limit);
    },
  });

  // ── File › Settings… › You: who is recorded with your edits and your commits (Req 9.16, 18.29) ──
  const editorSettings = (): { name?: string; email?: string; recordAccount: boolean } => {
    const kept = personalSettings.get<{ name: unknown; email: unknown; recordAccount: unknown }>('you');
    return {
      ...(typeof kept.name === 'string' && kept.name.trim() ? { name: kept.name.trim() } : {}),
      ...(typeof kept.email === 'string' && kept.email.trim() ? { email: kept.email.trim() } : {}),
      recordAccount: kept.recordAccount !== false,
    };
  };
  const applyEditor = (): void => {
    const { recordAccount, ...you } = editorSettings();
    app.editor = you.name || you.email ? you : undefined;
    app.recordGitAccount = recordAccount;
  };
  applyEditor();
  addSettingsSection({
    id: 'you',
    title: 'You',
    detail:
      'Recorded with your edits, in the model you save — who changed a concept, and when — and as the author of ' +
      'your commits and checkpoints. In a shared room, the others see your name. Kept on this machine. Without a ' +
      'name, your Git account’s is recorded, else your collaboration name in a shared room.',
    fields: () => {
      const you = editorSettings();
      const account = app.gitAccount;
      return [
        {
          name: 'name',
          label: 'Name',
          value: you.name ?? '',
          hint: account?.name ? `As others should see it; empty, your Git account’s: ${account.name}` : 'As others should see it: Ada Lovelace',
        },
        { name: 'email', label: 'Email', value: you.email ?? '', hint: 'Optional: written into the model with your name, and the author’s address of your commits' },
        {
          name: 'account',
          label: 'Git account',
          value: account ? accountText(account) : 'None yet',
          readOnly: true,
          hint: 'Read from GitLab or GitHub with the token you give la-gram, when you open or save a model there',
        },
        {
          name: 'recordAccount',
          label: 'Record my Git account with my edits',
          type: 'checkbox',
          value: you.recordAccount,
          hint: 'Its page and username: one person is then one user in every model, on every machine',
        },
      ];
    },
    validate: (values) => {
      const email = String(values['email'] ?? '').trim();
      return email && !/^[^\s@]+@[^\s@]+$/.test(email) ? 'The email address is not one.' : null;
    },
    apply: (values) => {
      personalSettings.set('you', {
        name: String(values['name'] ?? '').trim(),
        email: String(values['email'] ?? '').trim(),
        ...(values['recordAccount'] === false ? { recordAccount: false } : {}),
      });
      applyEditor();
    },
  });

  // ── File › Settings… › Styles: the open model's style sets (Req 3.39) ──
  // The model's, saved with it — not kept on this machine as the other tabs are — and written as one undoable step.
  let stylesFocus: string | undefined;
  const parsedSets = (value: unknown): StyleSetEdit[] | undefined => {
    try {
      const parsed: unknown = JSON.parse(String(value ?? ''));
      return Array.isArray(parsed) ? (parsed as StyleSetEdit[]) : undefined;
    } catch {
      return undefined;
    }
  };
  addSettingsSection({
    id: 'styles',
    title: 'Styles',
    detail:
      'The open model’s styles, saved with it for everyone who opens it — not on this machine. A style has a look for ' +
      'every presentation and, where an audience sees it otherwise, one for that presentation: click a look to change it. ' +
      'Applied as one step, to undo.',
    fields: () => {
      const modelIri = session.modelIri;
      if (!modelIri) return [];
      const sets: StyleSetEdit[] = styleSetsOf(store, modelIri).map((set) => ({
        iri: set.iri,
        name: set.name,
        styles: set.styles.map(({ iri, name, definition, look, contextLooks }) => ({
          iri,
          name,
          ...(definition ? { definition } : {}),
          look,
          ...(contextLooks ? { contextLooks } : {}),
        })),
      }));
      const focus = stylesFocus;
      return [
        {
          name: 'sets',
          label: 'Style sets',
          type: 'custom',
          value: JSON.stringify(sets),
          element: () => {
            const editor = document.createElement('style-sets-editor');
            editor.sets = sets;
            editor.contexts = propertyPanel.presentationContexts;
            if (focus) editor.focusStyle = focus;
            return editor;
          },
        },
      ];
    },
    validate: (values) => {
      const edited = parsedSets(values['sets']);
      if (!edited) return null;
      return edited.some((set) => !set.name.trim() || set.styles.some((style) => !style.name.trim()))
        ? 'Every style set and every style needs a name.'
        : null;
    },
    apply: (values) => {
      const modelIri = session.modelIri;
      const edited = parsedSets(values['sets']);
      if (!modelIri || !edited) return;
      const change = styleSetsEditChange(store, modelIri, edited);
      if (change.remove.length === 0 && change.add.length === 0) return;
      changeProperties(modelIri, () => applyChange(change));
      lookChanged();
    },
  });
  /** *Manage styles…*: File › Settings… › Styles, open at `style` where it is the model's. */
  const openStyleSettings = async (style?: string): Promise<void> => {
    stylesFocus = style;
    try {
      await openSettings('styles');
    } finally {
      stylesFocus = undefined;
    }
  };

  // ── Toolbar commands ─────────────────────────────────────────────────
  const onToolbarCommand = (e: Event): void => {
    void runCommand((e as CustomEvent<ToolbarCommandDetail>).detail);
  };
  appToolbar.addEventListener('toolbar-command', onToolbarCommand);

  const guardUnsaved = async (what: string): Promise<boolean> => {
    if (app.collaborationRoom) {
      return dialogs.confirm(
        'Shared model',
        `This model is shared in room "${app.collaborationRoomName}". ${what} replaces it for everyone in the room.`,
        { confirmLabel: what, danger: true },
      );
    }
    if (!app.isDirty()) return true;
    return dialogs.confirm('Unsaved changes', `The model has unsaved changes. ${what} anyway?`, {
      confirmLabel: what,
      danger: true,
    });
  };

  const chooseViewpoint = async (current?: string): Promise<string | null> =>
    dialogs.choose(
      'Viewpoint',
      [
        { value: '', label: '— none —', detail: 'Every element type is offered' },
        ...viewpointManager.getViewpoints().map((v) => ({
          value: v.iri,
          label: v.label,
          detail: `${v.permittedElements.length} element types`,
        })),
      ],
      current ?? '',
    );

  const save = (format: ModelFormat, profile: SerializationProfile = 'full', options: { provenance?: boolean } = {}): void => {
    const saved = app.saveModel(format, profile, options);
    void Promise.resolve(saveFile(saved.text, saved.fileName, saved.mediaType)).then(() => {
      eventBus.emit('model-saved', { fileName: saved.fileName });
      refreshToolbar();
    });
  };

  const report = (message: string, level: 'info' | 'warning' | 'error' = 'info', options?: ToastOptions) => {
    dialogs.toast(message, level, options);
    eventBus.emit('notify', { level, message });
  };

  /**
   * Take an upload — several files or a folder, chosen or dropped (Req 1.15–1.17) — under the loader, and say what it
   * did in one message. The entries may still be being read from a dropped folder.
   */
  const uploadEntries = async (pending: Promise<UploadEntry[]> | UploadEntry[]): Promise<void> => {
    try {
      const outcome = await busy.while('Uploading…', async () => {
        const entries = await pending;
        if (entries.length === 0) return null;
        return app.loadAssetFiles(await readUploadFiles(entries));
      });
      if (!outcome) {
        report('Nothing to upload: no file in it.', 'warning');
        return;
      }
      const { message, level } = describeUpload(outcome);
      report(message, level);
    } catch (err: unknown) {
      report(`Could not upload: ${err instanceof Error ? err.message : String(err)}`, 'error');
    } finally {
      refreshToolbar();
    }
  };

  // Files or a folder dropped on the window are uploaded as the menu's dialog takes them (Req 1.15). Only a drag that
  // carries files: the palette's drag onto the canvas carries none. Pictures over a diagram are not: its canvas has
  // taken them, to place them on it (Req 3.49). Asked of the canvas, not of the drag's default, which the dock's
  // panels prevent for every drop over them.
  const onFilesOver = (e: DragEvent): void => {
    if (!carriesFiles(e)) return;
    if (takenByDiagram(e)) {
      root.classList.remove('la-drop-target');
      return;
    }
    e.preventDefault();
    if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
    root.classList.add('la-drop-target');
  };
  const onFilesLeave = (e: DragEvent): void => {
    if (!root.contains(e.relatedTarget as Node | null)) root.classList.remove('la-drop-target');
  };
  const onFilesDrop = (e: DragEvent): void => {
    root.classList.remove('la-drop-target');
    if (takenByDiagram(e) || !carriesFiles(e) || !e.dataTransfer) return;
    e.preventDefault();
    // Taken from the drop now: the browser empties it once this handler returns.
    void uploadEntries(entriesFromDrop(e.dataTransfer));
  };
  if (!options.editingSession) {
    root.addEventListener('dragover', onFilesOver);
    root.addEventListener('dragleave', onFilesLeave);
    root.addEventListener('drop', onFilesDrop);
  }

  /** Open a model file's text as File › Open does, and say what it did — under the loader (Req 11.13). */
  const openModelText = async (text: string, fileName: string): Promise<void> => {
    let laidOut = '';
    const opened = await busy.while(`Opening ${fileName}…`, async () => {
      const result = await app.openModel(text, fileName);
      laidOut = await layOutOpened(result);
      return result;
    });
    report(
      `Opened ${fileName}: ${opened.quadCount} triples` +
        (laidOut ? `, ${laidOut}` : '') +
        (opened.migration.renamed + opened.migration.relationships + opened.migration.placements > 0
          ? ', older vocabulary migrated'
          : '') +
        '.',
    );
    if (opened.missingMetamodels.length > 0) {
      report(`Could not load: ${opened.missingMetamodels.join(', ')}`, 'warning');
    }
  };

  /**
   * Renames and deletes the model's overlays as the list in *Model settings* says, as one undoable step (Req 3.52).
   *
   * If an overlay to delete holds something, the person is asked first. In a room, nothing is deleted while somebody
   * else has something of these overlays selected. When nothing is deleted for one of these reasons, the overlays are
   * still renamed.
   */
  const applyOverlays = async (edit: OverlaysEdit): Promise<void> => {
    const modelIri = session.modelIri;
    if (!modelIri) return;
    const marked = overlaysInOrder(store).filter(({ iri }) => edit.deleted.includes(iri));
    const holding = marked.filter(({ members, highlights }) => members + highlights > 0);
    const refused = () => lockRefuses(heldAmongDeleted(locksOfOthers, marked.flatMap(({ iri }) => deleteOverlayChange(store, viewManager, iri).remove)));
    const confirmed = () =>
      dialogs.confirm(
        'Delete annotations',
        `Delete ${listed(holding.map(({ name }) => `"${name}"`))} with everything in ${holding.length === 1 ? 'it' : 'them'}? The diagrams stay as they are.`,
        { confirmLabel: 'Delete', danger: true, details: holding.map((overlay) => `${overlay.name}: ${overlayHolds(store, overlay)}`) },
      );
    // Somebody can select something while the question is open, so the locks are read again after it.
    const deletes = !refused() && (holding.length === 0 || ((await confirmed()) && !refused()));
    const change: OverlaysEdit = { renamed: { ...edit.renamed }, deleted: deletes ? marked.map(({ iri }) => iri) : [] };
    // An overlay that stays keeps its name, so another one cannot be given that name.
    for (let clash = overlayNamedTwice(overlaysInOrder(store), change); clash; clash = overlayNamedTwice(overlaysInOrder(store), change)) {
      delete change.renamed[clash.iri];
      dialogs.toast(`The model still has annotations named "${clash.name}", so no others were given that name.`, 'warning');
    }
    const renamed = Object.entries(change.renamed);
    if (renamed.length === 0 && change.deleted.length === 0) return;
    changeProperties(modelIri, () => {
      for (const [iri, name] of renamed) applyChange(renameOverlayChange(store, iri, name));
      for (const iri of change.deleted) applyChange(deleteOverlayChange(store, viewManager, iri));
    });
  };

  /**
   * Name, namespace and prefix of the model, in one dialog; after them, what the modules show of it (Git), the model's
   * overlays to rename and delete (Req 3.52), then what the model defines for itself (Req 2.29).
   *
   * @param focusField The name of the field to show first. If the dialog does not have it, it opens as usual.
   */
  const editModelSettings = async (focusField?: string): Promise<void> => {
    const current = session.namespace();
    if (!current) return;
    const modelIri = session.modelIri;
    // Shown, never applied: whatever a module gives is read-only.
    const shown = modelIri ? [...modelSettingsInfo].flatMap((fields) => fields(modelIri)) : [];
    // Its profiles, property definitions and lists of values, to read (Req 2.29): a part of the dialog only where the
    // model has some — la-gram makes none, so an empty one would offer nothing.
    const definitions = ownDefinitions(store);
    const defined = definitionsCount(definitions);
    const ownDefinitionFields: FormField[] = defined
      ? [
          {
            name: 'definitions',
            label: 'Definitions',
            type: 'section',
            hint: `What this model defines for itself and keeps in its file: ${defined}. Listed to read: nothing here changes them.`,
          },
          {
            name: 'definitions.list',
            label: 'The model’s own definitions',
            type: 'custom',
            // As text, for a dialog that shows no control of its own (a scripted one).
            value: definitionsText(definitions),
            element: () => {
              const list = document.createElement('own-definitions-list');
              list.definitions = definitions;
              return list;
            },
          },
        ]
      : [];
    const overlays = annotating ? overlaysInOrder(store) : [];
    const overlayFields: FormField[] =
      overlays.length > 0
        ? [
            {
              name: 'annotations',
              label: 'Annotations',
              type: 'section',
              hint: 'The notes, shapes, lines and highlights drawn over the diagrams to present them. The first in the list is drawn on top.',
            },
            {
              name: 'annotations.list',
              label: 'The model’s annotations',
              type: 'custom',
              element: () => {
                const list = document.createElement('overlays-editor');
                list.overlays = overlays.map((overlay) => ({ iri: overlay.iri, name: overlay.name, holds: overlayHolds(store, overlay) }));
                return list;
              },
            },
          ]
        : [];
    const values = await dialogs.form(
      'Model settings',
      [
        { name: 'label', label: 'Name', value: session.modelLabel() },
        {
          name: 'namespace',
          label: 'Namespace',
          value: current.namespace,
          hint: 'Where the model\'s IRIs are minted, e.g. https://acme.com/ea/payments/',
        },
        { name: 'prefix', label: 'Prefix', value: current.prefix, hint: 'Stands for the namespace in Turtle, m:model, and begins each kind’s prefix: me: for elements, mv: for views' },
        {
          name: 'rename',
          type: 'checkbox',
          label: 'Move the model\'s existing IRIs into the new namespace',
          value: true,
          hint: 'Otherwise only IRIs minted from now on use it.',
        },
        ...shown.map((field) => (field.type === 'section' || field.type === 'group' ? field : { ...field, readOnly: true })),
        ...overlayFields,
        ...ownDefinitionFields,
      ],
      {
        confirmLabel: 'Apply',
        ...(focusField ? { focusField } : {}),
        validate: (v) => {
          if (!String(v['label'])) return 'The model needs a name.';
          const edit = overlaysEditOf(v['annotations.list']);
          if (edit && Object.values(edit.renamed).includes('')) return 'The annotations need a name.';
          const clash = edit && overlayNamedTwice(overlays, edit);
          if (clash) return `The model has annotations named "${clash.name}" already. Give another name.`;
          return app.namespaceProblem(String(v['namespace']), String(v['prefix']));
        },
      },
    );
    if (!values) return;
    // Before the model moves to another namespace. That begins the undo history again, and gives the overlays new IRIs.
    const edit = overlaysEditOf(values['annotations.list']);
    if (edit) await applyOverlays(edit);
    const label = String(values['label']);
    const namespace = ensureNamespace(String(values['namespace']));
    const prefix = String(values['prefix']);
    const rename = values['rename'] === true;
    if (label !== session.modelLabel()) session.renameModel(label);
    if (namespace !== current.namespace || prefix !== current.prefix || !current.declared) {
      const moving = rename && namespace !== current.namespace;
      if (
        moving &&
        app.collaborationRoom &&
        !(await dialogs.confirm(
          'Shared model',
          `This model is shared in room "${app.collaborationRoomName}". Moving it to ${namespace} renames its IRIs for everyone in the room.`,
          { confirmLabel: 'Move' },
        ))
      ) {
        refreshToolbar();
        return;
      }
      // What the move means to a module: Git, of a model saved to a repository (DD-41).
      if (moving && modelIri) {
        for (const check of [...namespaceChecks]) {
          if (!(await check({ modelIri, from: current.namespace, to: namespace }))) {
            refreshToolbar();
            return;
          }
        }
      }
      const moved = app.setModelNamespace(namespace, { prefix, rename });
      report(moved > 0 ? `Moved ${moved} IRIs to ${namespace}.` : `Namespace set to ${namespace}.`);
    }
    refreshToolbar();
  };

  /** A dialog in parts — About, the shortcuts — or, where the dialogs offer none, the same as text. */
  const showDetails = (title: string, blocks: DetailBlock[], options?: DetailsOptions): Promise<void> =>
    dialogs.details ? dialogs.details(title, blocks, options) : dialogs.info(title, detailLines(blocks));

  const runCommand = async (detail: ToolbarCommandDetail): Promise<void> => {
    const { command, value } = detail;
    if (options.editingSession && sessionFileCommands.has(command)) return;
    try {
      switch (command) {
        case 'view-back':
          return travel('back');
        case 'view-forward':
          return travel('forward');
        case 'new-model': {
          if (!(await guardUnsaved('Start a new model'))) return;
          const values = await dialogs.form(
            'New model',
            [
              { name: 'label', label: 'Name', value: 'Untitled model' },
              {
                name: 'namespace',
                label: 'Namespace',
                value: app.suggestNamespace(),
                hint: 'Every IRI of the model is minted here. example.org is a placeholder; use your own domain to publish.',
              },
            ],
            {
              confirmLabel: 'Create',
              validate: (v) => app.namespaceProblem(String(v['namespace']), 'm'),
            },
          );
          if (!values) return;
          app.newModel(String(values['label'] || 'Untitled model'), { namespace: String(values['namespace']) });
          return;
        }
        case 'open-model': {
          if (!(await guardUnsaved('Open another model'))) return;
          const file = await pickFile(MODEL_FORMATS.map((f) => `.${f.extension}`).join(','));
          if (!file) return;
          await openModelText(file.text, file.name);
          return;
        }
        case 'import-archimate': {
          if (!(await guardUnsaved('Import'))) return;
          const file = await pickFile('.xml');
          if (!file) return;
          // What the import says stays until its × closes it, why it failed too (Req 13.36): a file's import is read
          // at the reader's pace, as a Git action's result is (Req 18.31).
          const untilClosed: ToastOptions = { sticky: true };
          const result = await busy
            .while(`Importing ${file.name}…`, async () => {
              const imported = await app.importArchiMate(file.text, file.name);
              await layOutOpened(imported);
              return imported;
            })
            .catch((err: unknown) => {
              report(err instanceof Error ? err.message : String(err), 'error', untilClosed);
              return undefined;
            });
          if (!result) return;
          // The folders too, when the file has them (AX-9), and its profiles (AX4-12, AX-24); and a view made for a
          // file that draws nothing (AX-25).
          report(importedMessage(result), 'info', untilClosed);
          if (result.unrecognizedTypes.length > 0) {
            report(`Skipped unknown types: ${result.unrecognizedTypes.join(', ')}`, 'warning', untilClosed);
          }
          // What was not made of the profiles, and the properties kept as custom properties (AX4-12).
          const notImported = profilesNotImported(result.profiles);
          if (notImported) report(notImported, 'warning', untilClosed);
          // What the file holds that the model does not keep: its export would not hold it (AX-25).
          const notKept = notKeptMessage(result.notKept);
          if (notKept) report(notKept, 'warning', untilClosed);
          // And what it keeps, which an export writes another way than the file does: nothing lost, so no warning.
          const exportedDifferently = exportedDifferentlyMessage(result.notKept);
          if (exportedDifferently) report(exportedDifferently, 'info', untilClosed);
          return;
        }
        case 'export-archimate': {
          // Greyed out for another metamodel's model; said, should it be asked for anyway (AX-12).
          const problem = app.archimateExportProblem();
          if (problem) {
            report(problem, 'warning');
            return;
          }
          const exported = await busy.while(`Exporting ${session.modelLabel()}…`, async () => app.exportArchiMate());
          await Promise.resolve(saveFile(exported.text, exported.fileName, exported.mediaType));
          // What was written, and what the format could not hold (AX-17): that stays until its × closes it, as what an
          // import did not keep does (Req 13.36); what was written alone goes by itself.
          const leftOut = leftOutAnything(exported.report.leftOut);
          report(exportMessage(exported.report, exported.fileName), leftOut ? 'warning' : 'info', leftOut ? { sticky: true } : undefined);
          return;
        }
        case 'save':
          // TriG: the model in its graphs (DD-15), which a Turtle file flattens.
          save('trig');
          return;
        case 'save-as':
          save((value as ModelFormat) ?? 'trig');
          return;
        case 'save-no-geometry':
          save('turtle', 'no-geometry');
          return;
        case 'export-svg':
          await exportView('svg');
          return;
        case 'export-png':
          await exportView('png');
          return;
        case 'export-csv':
          await exportCsv();
          return;
        case 'import-csv':
          await importCsvFile();
          return;
        case 'copy-svg':
        case 'copy-png':
          copyView(command === 'copy-svg' ? 'svg' : 'png');
          return;
        case 'rename-model': {
          const name = await dialogs.prompt('Rename model', 'Model name', session.modelLabel());
          if (name) session.renameModel(name);
          refreshToolbar();
          return;
        }
        case 'model-settings':
          await editModelSettings();
          return;
        case 'about': {
          const context: AboutContext = {
            build: BUILD,
            runtime: runtimeOf(globalThis.navigator?.userAgent ?? ''),
            metamodels: app.loadedMetamodels().map((m) => m.info.name || labelOf(store, m.metamodelIri)),
            ...(ASSETS_VERSION ? { assetsVersion: ASSETS_VERSION } : {}),
            ...(appBase ? { appBase } : {}),
          };
          await showDetails('About la-gram', aboutBlocks(context), { copy: { label: 'Copy version info', text: versionText(context) } });
          return;
        }
        case 'shortcuts':
          await showDetails('Keyboard shortcuts', shortcutBlocks(isMacPlatform(), BUILD.channel, desktopBridge()?.onMenuCommand !== undefined));
          return;
        // The panels' default arrangement back. Where they were is not kept, so it asks first (WB-8).
        case 'reset-panels':
          if (
            await dialogs.confirm(
              'Reset the panels',
              'Put the panels back as they are at first? The model tree and the palette are shown, the tabs under the canvas, nothing floats, and every size is the first one again.',
              { confirmLabel: 'Reset the panels' },
            )
          ) {
            workbench.resetArrangement();
          }
          return;
        case 'download': {
          const system = systemOf(globalThis.navigator?.userAgent ?? '');
          await showDetails('Download the desktop app', downloadBlocks({ ...(system ? { system } : {}), ...(BUILD.channel ? { channel: BUILD.channel } : {}) }));
          return;
        }
        case 'open-view':
          if (value) await openView(value);
          return;
        // *Split* (SV-1, SV-8).
        case 'split':
          if (value === 'side-by-side' || value === 'stacked') await split(value);
          else if (value === 'join') joinPlaces();
          else if (value === 'sync-selection') {
            syncSelection = !syncSelection;
            views.syncSelection = syncSelection;
            showPanes();
            syncSelectionMarks();
          }
          return;
        // The desktop app's menus and their keys (Req 24.15, VT-DD-20), on the place in use.
        case 'next-tab':
        case 'previous-tab':
          stepTab(command === 'next-tab' ? 1 : -1);
          return;
        case 'close-tab':
          closePane(pane);
          return;
        case 'new-view':
          return newView((value as ViewKind) ?? 'Diagram');
        case 'set-viewpoint': {
          // A viewpoint for a view that is gone would leave a statement about nothing in the model.
          const viewIri = openViewIri();
          if (viewIri) session.setViewpoint(viewIri, value || undefined);
          return;
        }
        case 'add-metamodel':
        case 'switch-metamodel': {
          if (!value) return;
          const loaded = await app.loadMetamodel(value, { replace: command === 'switch-metamodel' });
          const failed = loaded.assets.filter((a) => a.outcome === 'error' || a.outcome === 'unavailable');
          report(
            `Loaded ${loaded.info.name || value}` +
              (failed.length > 0 ? ` — ${failed.length} part(s) unavailable (see Show loaded assets)` : ''),
            failed.length > 0 ? 'warning' : 'info',
          );
          return;
        }
        case 'unload-metamodel':
          if (value) app.unloadMetamodel(value);
          return;
        case 'load-metamodel-iri': {
          const iri = await dialogs.prompt(
            'Load metamodel',
            'IRI of an arch:Metamodel (or its manifest)',
            'https://meta.linked.archi/',
          );
          if (!iri) return;
          return runCommand({ command: 'add-metamodel', value: iri });
        }
        case 'upload-asset': {
          // One dialog for files and a folder, chosen or dropped (Req 1.15).
          const entries = dialogs.upload
            ? await dialogs.upload('Upload metamodel or asset files')
            : await pickUploadEntries(false);
          if (!entries) return;
          await uploadEntries(entries);
          return;
        }
        case 'forget-uploads': {
          const count = app.uploads.files().length;
          const confirmed = await dialogs.confirm(
            'Forget uploaded files',
            `Remove the ${count === 1 ? 'uploaded file' : `${count} uploaded files`} from this browser? What is loaded stays loaded until it is unloaded or la-gram is reloaded.`,
            { confirmLabel: 'Forget', danger: true },
          );
          if (!confirmed) return;
          await app.forgetUploads();
          refreshToolbar();
          report('The uploaded files are forgotten.');
          return;
        }
        case 'show-assets': {
          const lines: string[] = [];
          for (const m of app.loadedMetamodels()) {
            lines.push(`■ ${m.info.name || m.metamodelIri}`);
            // What is missing from it, with the types concerned (Req 2.24).
            for (const finding of currentPalette?.completeness?.find((c) => c.metamodelIri === m.metamodelIri)?.findings ?? []) {
              lines.push(`   ⚠ Incomplete: ${finding.message}${finding.types?.length ? `: ${finding.types.join(', ')}` : ''}.`);
            }
            for (const a of m.assets) {
              // An uploaded document with its file (Req 1.16).
              const origin = a.origin ? ` (${a.origin}${a.location ? `: ${a.location}` : ''})` : '';
              lines.push(`   ${a.outcome.padEnd(14)} ${a.role ?? ''} ${a.documentIri}${origin}${a.quadCount ? ` · ${a.quadCount} triples` : ''}`);
            }
          }
          const uploadedFiles = app.uploads.files();
          const named = new Set(uploadedFiles.map((f) => f.documentIri));
          const uploadedLines = [
            ...uploadedFiles.map((f) => `   ${f.path} → ${f.documentIri ?? '(names nothing)'}`),
            ...app.uploaded.list().filter((iri) => !named.has(iri)).map((iri) => `   ${iri}`),
          ];
          if (uploadedLines.length > 0) lines.push('■ Uploaded', ...uploadedLines);
          await dialogs.info('Loaded semantic assets', lines.length > 0 ? lines : ['Nothing loaded.']);
          return;
        }
        case 'set-context':
          app.setPresentationContext(value || undefined);
          return;
        // *Share* and the room's menu are the collaboration module's (`collab/start.ts`), which listens for them.
        case 'share':
        case 'room-details':
        case 'copy-room-address':
        case 'leave-room':
        case 'delete-room':
          eventBus.emit('collab-status', { request: command });
          return;
        case 'module': {
          const [moduleId, ...entry] = (value ?? '').split(':');
          await moduleMenus.get(moduleId)?.run(entry.join(':'));
          return;
        }
        case 'settings':
        case 'modules':
          // From the Metamodels menu's "Choose which to show…": at that tab.
          await openSettings(typeof value === 'string' ? value : undefined);
          return;
        case 'toggle-explorer':
          setExplorerOpen(!workbench.isShown('model'));
          return;
        case 'toggle-palette':
          setPaletteOpen(!workbench.isShown('palette'));
          return;
        case 'toggle-rdf':
          setRdfPanelOpen(!workbench.isShown('rdf'));
          return;
        case 'undo':
        case 'redo': {
          const stack = (diagramCanvas.getDiagram() as unknown as { get(n: string): { undo(): void; redo(): void } } | null)?.get('commandStack');
          if (command === 'undo') stack?.undo();
          else stack?.redo();
          return;
        }
      }
    } catch (err: unknown) {
      report(err instanceof Error ? err.message : String(err), 'error');
    }
  };

  // ── EventBus → panels ────────────────────────────────────────────────
  const refreshGraphs = (): void => {
    const shapes = app.shapesGraph();
    propertyPanel.shapesGraph = shapes;
    validationPanel.shapesGraph = shapes;
    // Not the data graph: the panel shows the app's reports (`validation-updated`);
    // copying the model for it on every load cost seconds on a large model (Task 22).
  };

  /**
   * The Validation tab's view scope follows the open view — what it covers
   * changes with every edit, which validation follows — and the tab's badge
   * counts the violations of the scope shown, as the tab lists them.
   */
  const scopeValidation = (): void => {
    const viewIri = session.activeViewIri;
    validationPanel.viewIris = viewIri ? viewMembers(store, viewIri) : undefined;
    const violations = validationPanel.shownResults.filter((r) => r.severity === 'Violation').length;
    workbench.setBadge('validation', violations > 0 ? String(violations) : undefined, `${violations} violation${violations === 1 ? '' : 's'}`);
  };
  const onValidationScopeChange = (): void => scopeValidation();

  /** Whether the note that the model is past the limit was given, since the last model opened (Req 6.17). */
  let heldNoted = false;
  /** Whether validation can be switched on from the Validation tab: the *Validation* module is offered (Req 6.16). */
  const validationSwitchable = (): boolean => moduleSwitches?.list().some((m) => m.id === 'validation') ?? false;
  /**
   * Validation switched on or off (Req 6.16). Off, the tab says so — the empty report that follows clears the findings,
   * the badge and the marks; on again, it says it is validating until the model's findings come.
   */
  const onValidationSwitched: ModelEventHandler = (event) => {
    const detail = event.detail as { on?: boolean; why?: string; triples?: number; limit?: number } | undefined;
    const on = detail?.on === true;
    validationPanel.off = !on && detail?.why !== 'size';
    // Past the size validated by itself (Req 6.17): said in the tab, its size as it is now, and once in a note as it
    // happens — the tab may be closed. An opening says it twice, as the file is read and as the model is adopted.
    const held =
      !on && detail?.why === 'size' && typeof detail.triples === 'number' && typeof detail.limit === 'number'
        ? { triples: detail.triples, limit: detail.limit }
        : undefined;
    if (held && !heldNoted) {
      report(`Not validated: the model has more than the ${held.limit.toLocaleString('en')} triples la-gram validates by itself. The Validation tab can validate it anyway.`);
      heldNoted = true;
    }
    if (!held) heldNoted = false;
    validationPanel.held = held;
    validationPanel.canSwitchOn = validationSwitchable();
    if (on && app.shapesGraph().length > 0) {
      validationPanel.results = [];
      validationPanel.conforms = true;
      validationPanel.validating = true;
      propertyPanel.findings = [];
      scopeValidation();
      markViolations();
    }
  };
  /** *Switch on* in the Validation tab: the module switched on, as in *File › Settings… › Modules*, and kept. */
  const onValidationOnRequest = (): void => {
    if (!validationSwitchable() || !moduleSwitches) return;
    void moduleSwitches.toggle('validation', true).then(() => report('Validation is on.'));
  };
  validationPanel.addEventListener('validation-on-request', onValidationOnRequest);
  /** *Validate anyway*: the model past the limit validated, until another opens (Req 6.17). */
  const onValidationAnywayRequest = (): void => app.validateAnyway();
  validationPanel.addEventListener('validation-anyway-request', onValidationAnywayRequest);

  const onValidationUpdated: ModelEventHandler = (event) => {
    const detail = event.detail as { conforms?: boolean; results?: ValidationResult[] } | undefined;
    const results = detail?.results ?? [];
    validationPanel.conforms = detail?.conforms ?? true;
    validationPanel.results = results;
    validationPanel.validating = false;
    // What the report leaves out, said beside it, and the findings whose shape may be switched off (Req 6.13).
    validationPanel.switchedOff = app.switchedOffCount();
    validationPanel.switchable = app.switchableShapeIris();
    // The selected concept's show on its properties' rows (Req 3.32).
    propertyPanel.findings = results;
    // The violations show on the Validation tab, which may not be the open one.
    scopeValidation();
    markViolations();
  };

  const onMetamodelLoaded: ModelEventHandler = (event) => {
    // The class hierarchy has just changed, so the closure indexes are stale.
    warmRelationshipTables();
    guides.clear();
    classClosure = buildClassClosure(store);
    closure = typeClosure(store);
    contentsIndex.invalidate();
    const metamodelIri = event.detail?.metamodelIri as string | undefined;
    if (metamodelIri || event.detail?.empty) {
      currentMetamodelIri = metamodelIri;
      regeneratePalette();
      // With the model's own types as they are now.
      ownTypesChanged = false;
    }
    refreshGraphs();
    refreshToolbar();
    diagramCanvas.syncFromStore();
    // Another language's questions, or none.
    questionCache = undefined;
    validationPanel.checksAvailable = modelChecks().length;
  };

  /**
   * Read the relationship tables, permissions and proposal orders while the
   * browser is idle after a model or metamodel loads, rather than when a shape
   * is first selected and its context pad asks — on a large model, the first
   * drag froze for that (Task 22).
   */
  let warming: number | null = null;
  const warmRelationshipTables = (): void => {
    if (warming !== null) return;
    const idle = (globalThis as { requestIdleCallback?(fn: () => void, options?: { timeout: number }): number }).requestIdleCallback;
    const run = () => {
      warming = null;
      const manager = relationshipManager as unknown as Partial<Record<'relationshipTable' | 'directPermissions' | 'drawnPermissions' | 'proposalOrders', () => unknown>>;
      try {
        manager.relationshipTable?.();
        manager.directPermissions?.();
        manager.drawnPermissions?.();
        manager.proposalOrders?.();
      } catch (err: unknown) {
        console.warn('[la-gram] Reading the relationship tables failed', err);
      }
    };
    warming = idle ? idle(run, { timeout: 2000 }) : (setTimeout(run, 200) as unknown as number);
  };

  // ── Back and forward between views (the history is declared with the toolbar) ──
  const placeOnCanvas = (): ViewPlace => {
    // A diagram that is still shown whole is shown whole again on Back, in the size that the pane has by then.
    const viewbox = diagramCanvas.fitsWhole() ? undefined : diagramCanvas.viewport();
    return { ...(viewbox ? { viewbox } : {}), selection: diagramCanvas.selectedIris() };
  };
  /** Back or Forward: leave the open view where it is, and open the visit's view as it was left. */
  const travel = (direction: 'back' | 'forward'): void => {
    viewHistory.leave(placeOnCanvas());
    const visit = direction === 'back' ? viewHistory.back() : viewHistory.forward();
    if (!visit) return;
    // Back to the view shown, over one deleted since: not opened again (VT-DD-9 e), only put back as it was left.
    if (visit.viewIri === pane.viewIri) {
      if (visit.place?.viewbox) diagramCanvas.restoreViewport(visit.place.viewbox);
      diagramCanvas.selectIris(visit.place?.selection ?? []);
      refreshToolbar();
      return;
    }
    travelling = visit;
    void openView(visit.viewIri);
  };
  // Alt+← and Alt+→ — not in a text field, where they move by word, nor under a dialog.
  const onHistoryKey = (e: KeyboardEvent): void => {
    if (!e.altKey || e.ctrlKey || e.metaKey || e.shiftKey || (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight')) return;
    const target = e.composedPath?.()[0] as HTMLElement | undefined;
    if (target && (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName ?? ''))) return;
    if (document.querySelector('.la-dialog')) return;
    e.preventDefault();
    travel(e.key === 'ArrowLeft' ? 'back' : 'forward');
  };
  globalThis.addEventListener?.('keydown', onHistoryKey);

  // Ctrl+O and Ctrl+S (⌘O, ⌘S on a Mac): File › Open… and File › Save, in place of the browser's own — not under
  // a dialog. A field being typed in is left first, so that what it holds is in the model before it is saved.
  const onFileKey = (e: KeyboardEvent): void => {
    const mod = isMacPlatform() ? e.metaKey && !e.ctrlKey : e.ctrlKey && !e.metaKey;
    const key = e.key.toLowerCase();
    if (!mod || e.altKey || e.shiftKey || (key !== 'o' && key !== 's')) return;
    if (document.querySelector('.la-dialog')) return;
    e.preventDefault();
    deepActiveElement()?.blur();
    void runCommand({ command: key === 'o' ? 'open-model' : 'save' });
  };
  globalThis.addEventListener?.('keydown', onFileKey);

  // The desktop app's *Next tab*, *Previous tab* and *Close tab*, from its menus and their keys (Req 24.15, VT-DD-20):
  // not under a dialog or the loader, as the page's own keys are not. A browser keeps those keys: none is taken there.
  const stopMenuCommands = desktopBridge()?.onMenuCommand?.((command) => {
    if (!isDesktopMenuCommand(command) || busy.shown || document.querySelector('.la-dialog')) return;
    void runCommand({ command });
  });

  // A middle-click on one of la-gram's own links — `href="#"`, which acts here and leads nowhere — opens la-gram in no
  // other browser tab (Req 24.15, VT-DD-20). A view's link in the Properties tab opens its view behind, as a view's row
  // in the tree does.
  const onAuxClick = (e: MouseEvent): void => {
    if (e.button !== 1) return;
    if (e.composedPath().some((t) => t instanceof HTMLAnchorElement && t.getAttribute('href') === '#')) e.preventDefault();
  };
  root.addEventListener('auxclick', onAuxClick);

  // Ctrl+F (⌘F on a Mac): the search of where the focus is (Req 23.7) — the RDF panel's in it, the tree's filter in
  // the tree, the canvas's anywhere else while a diagram is open — in place of the browser's own. In the SPARQL
  // editor, with a catalog, a matrix or no view open, or under a dialog, the browser's own.
  // Where the pointer was last pressed: the RDF text and the tree's rows take no focus, so a key pressed after a click
  // on them comes from the page — it goes where the click was.
  let lastPressed: EventTarget[] = [];
  const onPressed = (e: Event): void => {
    lastPressed = e.composedPath?.() ?? [];
  };
  globalThis.addEventListener?.('pointerdown', onPressed, true);
  const onFindKey = (e: KeyboardEvent): void => {
    const mod = isMacPlatform() ? e.metaKey && !e.ctrlKey : e.ctrlKey && !e.metaKey;
    if (!mod || e.altKey || e.shiftKey || e.key.toLowerCase() !== 'f') return;
    if (document.querySelector('.la-dialog')) return;
    const own = e.composedPath?.() ?? [];
    const fromPage = own[0] === document.body || own[0] === document.documentElement || own[0] === document;
    const path = fromPage ? lastPressed : own;
    if (path.includes(sparqlEditor)) return;
    if (path.includes(rdfPanel)) {
      e.preventDefault();
      void rdfPanel.openSearch();
      return;
    }
    if (path.includes(modelExplorer)) {
      e.preventDefault();
      setExplorerOpen(true);
      void modelExplorer.focusFilter();
      return;
    }
    if (!showsDiagram() || !session.activeViewIri) return;
    e.preventDefault();
    openCanvasSearch();
  };
  globalThis.addEventListener?.('keydown', onFindKey);

  /** The model's namespace when it last loaded: where the other panes' views were, if the model has moved since. */
  let namespaceShown = session.namespace()?.namespace;
  /** The IRI of the model that loaded last. A model that the session announces again has this IRI. */
  let modelShown = session.modelIri;
  const onModelLoaded: ModelEventHandler = (event) => {
    // The other panes (SV-9): the same model moved to another namespace keeps their views, under their new IRIs (DD-41
    // keeps the local part); another model closes them, and puts back its own if it was split here (WB-23).
    const previousNamespace = namespaceShown;
    namespaceShown = session.namespace()?.namespace;
    const sameModel = Boolean(event.detail?.previousModelIri);
    // What closes or moves now is not kept as the last model's panes: they stay kept as they were.
    views.model = undefined;
    // The list under a ＋ listed the last model's views.
    viewList?.close(false);
    // Once the model's view has opened, which the session says after this.
    queueMicrotask(() => void settlePanes(!sameModel));
    const movedIri = (iri: string | undefined): string | undefined =>
      iri && previousNamespace && namespaceShown && iri.startsWith(previousNamespace)
        ? namespaceShown + iri.slice(previousNamespace.length)
        : iri;
    // Tell the canvases the new IRIs first. Otherwise each would take its view for another one, and fit it to its pane
    // instead of keeping its zoom and scroll (Req 24.17).
    if (sameModel) for (const p of panes) p.canvas.viewMoved(movedIri(p.canvas.currentView()));
    for (const p of [...panes]) {
      if (p === pane) continue;
      const moved = movedIri(p.viewIri);
      p.toSelect = movedIri(p.toSelect);
      if (sameModel && moved && viewManager.getView?.(moved)) showInPane(p, moved);
      else closePane(p);
    }
    viewHistory.clear();
    pane.viewIri = undefined;
    // Its own types, or none of the last model's, before its view is drawn.
    followOwnTypes();
    warmRelationshipTables();
    // Another model, or this one under other IRIs: the concept the History tab was filtered to is not in it.
    historyPanel.concept = undefined;
    void refreshHistory();
    guides.clear();
    diagramCanvas.setModelIri(session.modelIri ?? DEFAULT_MODEL_IRI);
    // Every model opens on the diagram: drawing never lands in an overlay by a choice made in another (AL-1).
    drawInto(undefined);
    refreshGraphs();
    showActiveView();
    // Nothing selected in another model: its open view is.
    selectTheView();
    // Show the notice for a newly opened model whose annotations are not drawn (Req 3.50). The notice comes after the
    // view is drawn, because la-gram removes a notice after a few seconds and drawing a large view takes part of that
    // time. A model that is announced again does not get the notice a second time. The same model is announced again
    // after a move to another namespace, when the window joins a room that has the model that is shown, and when a
    // file of that model is opened again. A new, empty model that is started in this window is another model even when
    // it is given the IRI of the model before it. A new model that a collaborator starts under that IRI is not
    // recognized as another model, because the session announces nothing for it. If such a model gets annotations,
    // the notice is not shown again.
    const announcedAgain = sameModel || (!event.detail?.fresh && session.modelIri === modelShown);
    if (!announcedAgain) annotationsSaid = false;
    modelShown = session.modelIri;
    sayAnnotationsOff();
    // The findings are the last model's until this one's come — seconds on a
    // large model, where they read as this one's: none shown until then.
    if (app.validationPending?.() && app.shapesGraph().length > 0) {
      validationPanel.results = [];
      validationPanel.conforms = true;
      validationPanel.validating = true;
      propertyPanel.findings = [];
    }
    // The model checks were the last model's; its languages' are offered.
    validationPanel.checks = undefined;
    validationPanel.checksAvailable = modelChecks().length;
    scopeValidation();
    markViolations();
    // The next model past the limit is noted again (Req 6.17).
    heldNoted = false;
  };

  const onViewOpened: ModelEventHandler = () => {
    if (switchingPane) {
      // Another pane put in use (SV-3): its view is drawn already. The panels follow it, and what is selected in it.
      followActiveView();
      const selected = activeKind === 'diagram' ? diagramCanvas.selectedIris() : [];
      const row = activeKind === 'catalog' ? takeToSelect(pane) : undefined;
      if (selected.length > 0) onCanvasSelection({ type: 'selection-changed', detail: { iri: selected[0], iris: selected } });
      else if (row) selectConcept(row);
      else selectTheView();
      rdfPanel.scheduleRefresh();
      scopeValidation();
      syncSelectionMarks();
      return;
    }
    const viewIri = session.activeViewIri;
    const place = travelling?.viewIri === viewIri ? travelling?.place : undefined;
    if (!travelling) {
      if (pane.viewIri && pane.viewIri !== viewIri) viewHistory.leave(placeOnCanvas());
      if (viewIri) viewHistory.visit(viewIri);
    }
    travelling = undefined;
    showActiveView();
    // Back or Forward: the view as it was left.
    if (place) {
      if (place.viewbox) diagramCanvas.restoreViewport(place.viewbox);
      diagramCanvas.selectIris(place.selection ?? []);
    }
    // The RDF panel follows the open view (and draws the selection in it), as does the Validation tab.
    rdfPanel.scheduleRefresh();
    scopeValidation();
    // A view opened from a maximized panel (a new view from results, a
    // revealed concept) is what the user wants to see: put the panel back. Not
    // the RDF panel: a concept picked in it opens its view behind it, and the
    // reading goes on. Nor a view a hand-over opened: the History or Conflicts
    // tab the change was made in stays as it was, as when a tab is put in use.
    // Nor the views full screen, where the view opens in sight (Req 24.16).
    if (!handingOver && !workbench.isMaximized('rdf') && !workbench.isMaximized('views')) workbench.restore();
    syncSelectionMarks();
  };

  const onViewsChanged: ModelEventHandler = (event) => {
    // The open view renamed, or its viewpoint re-pointed, which changes what is greyed out: what follows it, without
    // drawing it again — its zoom, selection and undo steps kept (VT-DD-9 f).
    if (event.detail?.viewIri === session.activeViewIri) followActiveView();
    else refreshToolbar();
    // A view renamed is renamed in its pane's header; deleted, its pane closes (SV-7).
    showPanes();
    syncPanes();
  };

  const onModelChanged: ModelEventHandler = (event) => {
    followOwnTypes();
    // The canvas in use drew what it changed itself; not a catalog's step on another pane's canvas, its cell left as
    // this pane was put in use (Req 12.6), which shows no view.
    if (event.detail?.origin !== 'canvas' || event.detail.viewIri !== diagramCanvas.currentView()) diagramCanvas.syncFromStore();
    propertyPanel.reload();
    // What is not committed yet, while the History tab shows it — and where the model is bound now (a merge rebinds it).
    if (historyShown && session.modelIri) {
      historyPanel.working = versionHistory.workingSnapshot();
      showGitHistory();
      followHistoryConcept();
    }
    // The reference shown pointed at another view — in the panel, by a collaborator, undone: its view is shown (VC-1).
    const shownReference = propertyPanel.heading?.reference?.nodeIri;
    const opens = shownReference && diagramCanvas.selectedReference()?.nodeIri === shownReference ? referencedViewOf(shownReference) : undefined;
    if (opens && opens !== propertyPanel.selectedIri) {
      selectConcept(opens, { fromCanvas: true });
    } else if (propertyPanel.selectedIri) {
      // Undone, redone, changed by a collaborator: the tab shows the look in force.
      if (propertyPanel.appearance) propertyPanel.appearance = selectedLook();
      propertyPanel.heading = headingFor(propertyPanel.selectedIri);
      propertyPanel.analysis = analysisFor(propertyPanel.selectedIri);
      propertyPanel.typeChoices = typeChoicesFor(propertyPanel.heading);
      // A view's viewpoint may have changed — unless the guide shows a palette pick.
      if (!guideFromPalette) typeGuidePanel.guideIri = guideIriFor(propertyPanel.selectedIri);
    }
    // A view renamed — undone, redone, by a collaborator — is renamed in its tabs, one pane's too (VT-DD-9 b).
    showPanes();
    showModelName();
    // A collaborator may have added the model's first annotation while the *Annotations* module is off here. Show the
    // notice in that case, as for a model that is opened with annotations (Req 3.50).
    sayAnnotationsOff();
  };

  const onElementDeleted: ModelEventHandler = (event) => {
    const iri = event.detail?.iri as string | undefined;
    if (iri && iri === propertyPanel.selectedIri && store.getQuads(namedNode(iri) as unknown as NamedNode).length === 0) {
      selectTheView();
    }
  };

  const onContextChanged: ModelEventHandler = () => {
    regeneratePalette();
    refreshToolbar();
    // Another audience: the tabs' scope back to its default; the names and pictures by presentation marked; the
    // tree's pictures for it.
    lookScope = undefined;
    lookOverlay = undefined;
    modelExplorer.requestUpdate();
    if (propertyPanel.appearance) propertyPanel.appearance = selectedLook();
    propertyPanel.reload();
  };

  const onSaved: ModelEventHandler = () => {
    refreshToolbar();
    // Saved to Git: a new commit to list.
    showGitHistory();
  };

  // Anything that changes the model changes the RDF text. The panel ignores
  // this while hidden and debounces it while shown.
  const onAnyModelChange: ModelEventHandler = () => {
    rdfPanel.scheduleRefresh();
    graphPanel.scheduleRefresh();
    if (!catalogView.hidden) catalogView.refresh();
    if (!matrixView.hidden) matrixView.refresh();
    // The other panes, from the store (SV-7), and every tab's name.
    syncPanes();
    // An overlay made, or the last one deleted — here, by a collaborator, or undone; another model opened.
    showAnnotationControls();
  };
  const RDF_REFRESH_EVENTS = [
    'model-changed',
    'model-loaded',
    'views-changed',
    'metamodel-loaded',
    'element-created',
    'element-deleted',
    'element-updated',
    'relationship-created',
    'relationship-deleted',
  ] as const;
  for (const type of RDF_REFRESH_EVENTS) eventBus.on(type, onAnyModelChange);
  const EDIT_EVENTS = [
    'model-changed',
    'views-changed',
    'element-created',
    'element-deleted',
    'element-updated',
    'relationship-created',
    'relationship-deleted',
  ] as const;
  for (const type of EDIT_EVENTS) eventBus.on(type, onEditAfterChecks);
  validationPanel.checksAvailable = modelChecks().length;

  eventBus.on('validation-updated', onValidationUpdated);
  eventBus.on('validation-switched', onValidationSwitched);
  eventBus.on('metamodel-loaded', onMetamodelLoaded);
  eventBus.on('model-loaded', onModelLoaded);
  eventBus.on('view-opened', onViewOpened);
  validationPanel.addEventListener('validation-scope-change', onValidationScopeChange);
  // The view open before these listeners: the first visit.
  if (session.activeViewIri) {
    viewHistory.visit(session.activeViewIri);
    pane.viewIri = session.activeViewIri;
  }
  scopeValidation();
  eventBus.on('views-changed', onViewsChanged);
  eventBus.on('model-changed', onModelChanged);
  eventBus.on('selection-changed', onCanvasSelection);
  eventBus.on('element-deleted', onElementDeleted);
  eventBus.on('relationship-deleted', onElementDeleted);
  eventBus.on('presentation-context-changed', onContextChanged);
  eventBus.on('model-saved', onSaved);

  // The model the App started with.
  if (session.activeViewIri) showActiveView();
  else refreshToolbar();
  if (options.rdfOpen) setRdfPanelOpen(true);
  // Its panes put back, if it was split here (WB-23): once what mounting does in this turn is done. In the editing
  // session, the view the editor opened the model on is in use after (Req 24.9, VT-DD-9 d): the pane that shows it,
  // else a new tab in the place in use — not the pane that was in use when the panes were kept.
  const editorView = options.editingSession ? session.activeViewIri : undefined;
  queueMicrotask(() => void settlePanes(true).then(() => (editorView ? putViewInUse(editorView) : undefined)));

  const refresh = (): void => {
    refreshGraphs();
    modelExplorer.refresh();
    eachCanvas((canvas) => canvas.syncFromStore());
    refreshToolbar();
  };

  const dispose = (): void => {
    if (globalThis.document) document.title = pageTitle;
    setUploadedIcons(null);
    root.removeEventListener('dragover', onFilesOver);
    root.removeEventListener('dragleave', onFilesLeave);
    root.removeEventListener('drop', onFilesDrop);
    root.classList.remove('la-drop-target');
    if (iconRepair) clearTimeout(iconRepair);
    stopIndexing?.();
    stopTypeWatch?.();
    stopPanelWatch?.();
    stopPictureWatch?.();
    eventBus.off('validation-updated', onValidationUpdated);
    eventBus.off('validation-switched', onValidationSwitched);
    eventBus.off('metamodel-loaded', onMetamodelLoaded);
    eventBus.off('model-loaded', onModelLoaded);
    eventBus.off('view-opened', onViewOpened);
    eventBus.off('views-changed', onViewsChanged);
    eventBus.off('model-changed', onModelChanged);
    eventBus.off('model-changed', forgetLabelPrefixes);
    eventBus.off('metamodel-loaded', forgetLabelPrefixes);
    eventBus.off('selection-changed', onCanvasSelection);
    eventBus.off('element-deleted', onElementDeleted);
    eventBus.off('relationship-deleted', onElementDeleted);
    eventBus.off('presentation-context-changed', onContextChanged);
    eventBus.off('model-saved', onSaved);
    for (const type of RDF_REFRESH_EVENTS) eventBus.off(type, onAnyModelChange);
    for (const type of EDIT_EVENTS) eventBus.off(type, onEditAfterChecks);
    rdfPanel.removeEventListener('rdf-download', onRdfDownload);
    rdfPanel.removeEventListener('rdf-select', onRdfSelect);
    rdfPanel.removeEventListener('rdf-close', onRdfClose);
    graphPanel.removeEventListener('graph-select', onGraphSelect);
    graphPanel.removeEventListener('graph-root', onGraphRoot);
    graphPanel.removeEventListener('graph-download', onGraphDownload);
    graphPanel.removeEventListener('graph-open-sparql', onGraphOpenSparql);
    graphPanel.removeEventListener('graph-new-view', onGraphNewView);
    for (const stop of workbenchListeners) stop();
    typeGuidePanel.removeEventListener('guide-fold-toggle', onGuideFoldToggle);
    rdfPanel.removeEventListener('rdf-maximize-toggle', onRdfMaximizeToggle);
    globalThis.removeEventListener?.('keydown', onHistoryKey);
    globalThis.removeEventListener?.('keydown', onFileKey);
    stopMenuCommands?.();
    root.removeEventListener('auxclick', onAuxClick);
    globalThis.removeEventListener?.('keydown', onFindKey);
    globalThis.removeEventListener?.('pointerdown', onPressed, true);
    canvasToolbar.removeEventListener('canvas-search', openCanvasSearch);
    propertyPanel.removeEventListener('property-retype', onPropertyRetype);
    sparqlEditor.removeEventListener('results-view-request', onResultsViewRequest);
    sparqlEditor.removeEventListener('sparql-select', onSparqlSelect);
    historyPanel.removeEventListener('history-commit', onHistoryCommit);
    historyPanel.removeEventListener('history-restore', onHistoryRestore);
    historyPanel.removeEventListener('history-show-all', onHistoryShowAll);
    historyPanel.removeEventListener('diff-select', onDiffSelect);
    appToolbar.removeEventListener('toolbar-command', onToolbarCommand);
    palettePanel.removeEventListener('palette-axis-change', onAxisChange);
    palettePanel.removeEventListener('palette-drag-start', onPaletteDragStart);
    palettePanel.removeEventListener('palette-hover', onPaletteHover);
    clearTimeout(paletteHover);
    canvasToolbar.removeEventListener('toolbar-tool', onToolbarTool);
    canvasToolbar.removeEventListener('relationship-names', onRelationshipNames);
    canvasToolbar.removeEventListener('figures-open', onFiguresOpen);
    canvasToolbar.removeEventListener('figure-drag-start', onFigureDragStart);
    canvasToolbar.removeEventListener('pictures-chosen', onPicturesChosen);
    propertyPanel.removeEventListener('appearance-change', onAppearanceChange);
    propertyPanel.removeEventListener('look-scope-change', onLookScopeChange);
    propertyPanel.removeEventListener('highlight-toggle', onHighlightToggle);
    propertyPanel.removeEventListener('highlight-overlay', onHighlightOverlay);
    propertyPanel.removeEventListener('label-expression-change', onLabelExpressionChange);
    propertyPanel.removeEventListener('context-name-change', onContextNameChange);
    propertyPanel.removeEventListener('context-picture-change', onContextPictureChange);
    propertyPanel.removeEventListener('style-action', onStyleAction);
    propertyPanel.removeEventListener('concept-look-change', onConceptLookChange);
    canvasToolbar.removeEventListener('notation-only', onNotationOnly);
    canvasToolbar.removeEventListener('annotations', onAnnotations);
    canvasToolbar.removeEventListener('overlay-shown', onOverlayShown);
    canvasToolbar.removeEventListener('draw-in', onDrawIn);
    canvasToolbar.removeEventListener('format-painter', onFormatPainter);
    canvasToolbar.removeEventListener('arrange-view', onArrangeView);
    canvasToolbar.removeEventListener('arrange-dialog', onArrangeDialog);
    canvasToolbar.removeEventListener('arrange-quick', onArrangeQuick);
    canvasToolbar.removeEventListener('fit-to-text', onFitToText);
    canvasToolbar.removeEventListener('match-reference', onMatchReference);
    canvasToolbar.removeEventListener('line-shape', onLineShape);
    canvasToolbar.removeEventListener('drawing-order', onDrawingOrder);
    eventBus.off('selection-changed', onArrangeSelection);
    eventBus.off('view-opened', onArrangeSelection);
    eventBus.off('format-painter-changed', onFormatPainterChanged);
    propertyPanel.removeEventListener('notation-only', onNotationOnly);
    modelExplorer.removeEventListener('explorer-select', onExplorerSelect);
    modelExplorer.removeEventListener('explorer-drag-start', onExplorerDrag);
    modelExplorer.removeEventListener('explorer-activate', onExplorerActivate);
    modelExplorer.removeEventListener('explorer-action', onExplorerAction);
    document.removeEventListener('copy', onTreeCopy);
    modelExplorer.removeEventListener('explorer-move', onExplorerMove);
    validationPanel.removeEventListener('validation-navigate', onValidationNavigate);
    validationPanel.removeEventListener('validation-scope-change', onValidationScopeChange);
    validationPanel.removeEventListener('model-checks-request', onModelChecksEvent);
    validationPanel.removeEventListener('validation-switches-request', onValidationSwitchesRequest);
    validationPanel.removeEventListener('validation-on-request', onValidationOnRequest);
    validationPanel.removeEventListener('validation-anyway-request', onValidationAnywayRequest);
    propertyPanel.removeEventListener('property-edit', onPropertyEdit);
    propertyPanel.removeEventListener('property-add', onPropertyAdd);
    propertyPanel.removeEventListener('property-remove', onPropertyRemove);
    propertyPanel.removeEventListener('property-rename', onPropertyRename);
    propertyPanel.removeEventListener('property-set', onPropertySet);
    propertyPanel.removeEventListener('property-convert', onPropertyConvert);
    propertyPanel.removeEventListener('property-make-custom', onPropertyMakeCustom);
    propertyPanel.removeEventListener('panel-navigate', onPanelNavigate);
    propertyPanel.removeEventListener('confirm-derivation', onConfirmDerivation);
    propertyPanel.removeEventListener('panel-open-view', onPanelOpenView);
    propertyPanel.removeEventListener('reference-open', onReferenceOpen);
    propertyPanel.removeEventListener('reference-view-change', onReferenceViewChange);
    eventBus.off('open-referenced-view', onOpenReferencedView);
    eventBus.off('open-view', onOpenView);
    modelExplorer.eventBus = undefined;
    views.removeEventListener('pane-use', onPaneUse);
    views.removeEventListener('pane-close', onPaneClose);
    views.removeEventListener('view-list', onViewList);
    views.removeEventListener('places-change', onPlacesChange);
    views.removeEventListener('full-screen', onFullScreen);
    views.removeEventListener('pane-shown', onPaneShown);
    viewList?.close(false);
    views.removeEventListener('mousemove', onPanesMouseMove);
    for (const type of ENDING_UNSTARTED) document.removeEventListener(type, forgetUnstarted, true);
    views.dispose();
    for (const p of panes) p.dispose();
    // The workbench's dock: left, its listener on the window and dockview's drop targets would keep the shell, and the
    // app with it, once la-gram is off the page.
    shell.dispose();
    shell.remove();
  };

  return {
    shell,
    workbench,
    appToolbar,
    palettePanel,
    canvasToolbar,
    modelExplorer,
    propertyPanel,
    validationPanel,
    sparqlEditor,
    // The pane in use's (Req 24).
    get catalogView() {
      return catalogView;
    },
    get matrixView() {
      return matrixView;
    },
    get canvasHost() {
      return canvasHost;
    },
    get diagramCanvas() {
      return diagramCanvas;
    },
    split: (orientation, viewIri) => split(orientation, viewIri),
    openBeside,
    openByName,
    openInNewTab,
    openInPlace,
    join: () => joinPlaces(),
    recordWholeChange: ({ removed, added }, apply) => {
      // The model moved to another namespace, or another model in its place (DD-41): nothing is handed over, as the
      // session's resync, after, opens a view of the model it then is — the view in use under its new IRI where the
      // move keeps it, else its first diagram, else its first view — a fresh undo history begun. A version with no
      // model statement in place of the one taken away is no other model.
      const model = session.modelIri;
      const typed = ` <${IRI.rdfType}> <${IRI.Model}> .`;
      const replaced = Boolean(model) && removed.includes(`<${model}>${typed}`) && added.some((line) => line.endsWith(typed));
      const gone = viewsIn(removed);
      const back = viewsIn(added);
      return recordWholeChange(replaced ? () => true : (viewIri) => !gone.has(viewIri) || back.has(viewIri), apply);
    },
    wholeChangeUndo: (what) => undoSaid(what),
    closeOtherPanes,
    usePane: (index) => {
      const p = panes[index];
      if (p) usePane(p);
    },
    panes: () =>
      panes.map((p) => ({
        id: p.id,
        element: p.element,
        canvas: p.canvas,
        kind: p.kind,
        ...(p.viewIri ? { viewIri: p.viewIri } : {}),
        inUse: p === pane,
        place: views.placeOf(p.id),
        shown: views.isShown(p.id),
        drawn: p.drawn,
        stale: p.stale,
      })),
    views,
    // A pane not shown is marked, and its locks drawn, when it is (VT-DD-12).
    setCanvasMarkers: (marker, iris) => {
      heldByOthers = { marker, iris };
      for (const p of panes) markPane(p, marker, iris);
    },
    setLocks: (locks) => {
      locksOfOthers = locks;
      for (const p of panes) p.canvas.setLocks(locks, views.isShown(p.id));
    },
    endDragOfGone: () => {
      // One pointer drags in one pane at a time.
      let lost: LostDrag | undefined;
      eachCanvas((canvas) => {
        lost = canvas.endDragOfGone() ?? lost;
      });
      return lost;
    },
    rdfPanel,
    graphPanel,
    historyPanel,
    typeGuidePanel,
    setRdfPanelOpen,
    isRdfPanelOpen: () => workbench.isShown('rdf'),
    setExplorerOpen,
    isExplorerOpen: () => workbench.isShown('model'),
    setPaletteOpen,
    isPaletteOpen: () => workbench.isShown('palette'),
    showBottomTab: (tab: PanelId) => workbench.show(tab),
    setActiveCanvasView,
    activeCanvasView: () => activeKind,
    setPaletteAxis: (axisIri) => {
      currentAxisIri = axisIri;
      regeneratePalette();
    },
    selectConcept: (iri) => selectConcept(iri),
    runCommand,
    dialogs,
    report,
    confirmReplace: guardUnsaved,
    layOutOpened,
    openModelText,
    busy: (message, work) => busy.while(message, work),
    cover: (message, options) => busy.show(message, options),
    addFileMenu,
    setModuleSwitches,
    setAnnotations,
    setOfferedMetamodels,
    addSettingsSection,
    addNamespaceCheck,
    addModelSettingsInfo,
    addBottomTab,
    describeConcept: (iri) => validationPanel.describe?.(iri) ?? { name: labelOf(store, iri) },
    propertyName: (predicate) => fieldName(predicate, undefined, propertyPanel.nameOf),
    typeName: typeLabelOf,
    classesAbove: (iri) => closure(iri),
    setGitHistory,
    refresh,
    dispose,
  };
}
