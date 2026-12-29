/**
 * Property Panel — shows and edits the selected concept (element, relationship,
 * view or model); the bottom panel's Properties tab.
 *
 * Vertical tabs on the left: *‹Kind› information* (ID, type, model, name,
 * definition — always in that order, the name and the definition even when
 * empty), *Properties* (everything else, and the add field, `property-picker.ts`),
 * *Analysis* (relationships) and *Appears in views*. The open tab is remembered.
 *
 * Read without knowing RDF: fields are named in words, a link to another
 * resource shows that resource's name, and the ID its short identifier.
 * Clicking a field's name, or a link, shows the IRIs behind it. An element's
 * type, and the value of a link being added, are picked by name
 * (`named-picker.ts`), their IRIs a switch away.
 *
 * Reads the store directly; SHACL shapes give field types and cardinality.
 * Edits are emitted as events (`property-edit`, `property-add`,
 * `property-remove`) for the host to apply — or written through an
 * ElementManager when one is given.
 */

import { LitElement, html, css, nothing, svg, type TemplateResult } from 'lit';
import { customElement, property, query, state } from 'lit/decorators.js';
import { live } from 'lit/directives/live.js';
import { repeat } from 'lit/directives/repeat.js';
import { until } from 'lit/directives/until.js';
import type { Quad, NamedNode, Term } from '@rdfjs/types';
import { DataFactory } from 'n3';
import type { RdfStore, ValidationResult } from '@linked.archi/kernel/rdf-engine/interfaces.js';
import type { ElementManager, FigureColours, FigureKind, ViewKind } from '@linked.archi/kernel/model-manager/interfaces.js';
import {
  type Appearance,
  type AppearanceChanges,
  type AppearanceKey,
  type FigureMode,
  type ImagePosition,
  imageUri,
  lookValues,
} from '@linked.archi/kernel/model-manager/appearance.js';
import { KEPT_PICTURE_LIMIT } from '../pictures.js';
import { APPEARANCE_FIELDS, isDrawing, type AppearanceSelection, type FigureChoices, type ImageChoices, type ImageScope, type LabelChoices } from '../appearance-selection.js';
import type { PairValue } from '../custom-property-values.js';
import { isOwnClass, typesAbove } from '../own-definitions.js';
import { HIDDEN_FIELDS } from '../concept-properties.js';
import { lookFieldStyles, renderLookFields, renderLookPreview } from './look-fields.js';
import { Typing, keepTyped } from './typed-text.js';
import { modelNameOf } from '@linked.archi/kernel/model-manager/model-queries.js';
import { NAMESPACES } from '@linked.archi/kernel/rdf-engine/namespaces.js';
import { shapesOfModel } from '@linked.archi/kernel/rdf-engine/model-shapes.js';
import { compareProperties, type PropertySuggestion, type ProposedValue, type ResolvedProperty } from '@linked.archi/kernel/model-manager/property-catalog.js';
import { localName } from '@linked.archi/kernel/model-manager/vocabulary.js';
import { contextNamesOf } from '@linked.archi/kernel/model-manager/context-names.js';
import { picturesOf } from '@linked.archi/kernel/model-manager/element-pictures.js';
import { conceptLooksOf } from '@linked.archi/kernel/model-manager/concept-styles.js';
import { fieldName, type NameOf } from '@linked.archi/kernel/model-manager/field-names.js';
import { isQualifiedPredicate } from '@linked.archi/kernel/model-manager/cascade.js';
import { provenanceOf, type ConceptProvenance } from '@linked.archi/kernel/model-manager/provenance.js';
import './named-picker.js';
import './property-picker.js';
import { NamedPicker, type NamedOption, type TypedOption } from './named-picker.js';
import { customKey, customNameOf, suggestionKey, suggestionSentence, type PropertyPickedDetail, type PropertyPicker } from './property-picker.js';
import {
  CUSTOM_PROPERTY,
  customPropertiesOf,
  customPropertyOwners,
  propertyOwners,
  type ConversionTarget,
  type CustomPropertyValue,
} from '@linked.archi/kernel/model-manager/custom-properties.js';

// ── Well-known predicate IRIs ───────────────────────────────────────────

const RDF_TYPE = NAMESPACES.rdf + 'type';
/** What the row of a profile a concept has beside its type is called (Req 2.27), where a type's is *Type*. */
export const PROFILE_FIELD = 'Profile';
const SKOS_PREF_LABEL = NAMESPACES.skos + 'prefLabel';
const SKOS_DEFINITION = NAMESPACES.skos + 'definition';

// SHACL namespace constants for shape-driven form generation
const SH_TARGET_CLASS = NAMESPACES.sh + 'targetClass';
const SH_TARGET_SUBJECTS_OF = NAMESPACES.sh + 'targetSubjectsOf';
const SH_PROPERTY = NAMESPACES.sh + 'property';
const SH_PATH = NAMESPACES.sh + 'path';
const SH_DATATYPE = NAMESPACES.sh + 'datatype';
const SH_MIN_COUNT = NAMESPACES.sh + 'minCount';
const SH_MAX_COUNT = NAMESPACES.sh + 'maxCount';
const SH_NAME = NAMESPACES.sh + 'name';
const SH_IN = NAMESPACES.sh + 'in';
const SH_CLASS = NAMESPACES.sh + 'class';
const SH_NODE_KIND = NAMESPACES.sh + 'nodeKind';
/** Node kinds that admit an IRI: a property so constrained takes links. */
/** A group of the types the *Type* field offers: a palette group's element types, or a category of relationship types. */
export interface TypeChoiceGroup {
  category: string;
  elements: ReadonlyArray<{ iri: string; label: string }>;
}

/**
 * An IRI as shown in the panel: a link that opens what it names in a new window, for an `http:` or `https:` IRI —
 * a metamodel's term resolves to its page, a model's IRI to wherever it is published; any other, as text.
 */
export function iriLink(iri: string) {
  return /^https?:\/\//i.test(iri)
    ? html`<a href=${iri} target="_blank" rel="noopener noreferrer" title="Open ${iri} in a new window">${iri}</a>`
    : iri;
}

const LINK_NODE_KINDS = new Set(['IRI', 'BlankNodeOrIRI', 'IRIOrLiteral'].map((k) => NAMESPACES.sh + k));
const RDF_FIRST = NAMESPACES.rdf + 'first';
const RDF_REST = NAMESPACES.rdf + 'rest';
const RDF_NIL = NAMESPACES.rdf + 'nil';
const XSD_BOOLEAN = NAMESPACES.xsd + 'boolean';

/** A single property row displayed in the panel. */
export interface PropertyEntry {
  /** Full predicate IRI. */
  predicate: string;
  /** The field's name, in words ({@link fieldName}). */
  label: string;
  /** Current value (literal string or IRI). */
  value: string;
  /** An IRI value's name: what the loaded data calls it, else its local name in words. */
  valueLabel?: string;
  /** Whether this is a read-only field (e.g. rdf:type). */
  readonly: boolean;
  /** XSD datatype IRI when known from SHACL shape — or, for a property added, the range its vocabulary declares. */
  datatype?: string;
  /** The value's own datatype, when it is not a plain string: kept when the value is edited where nothing else says. */
  valueDatatype?: string;
  /** Minimum cardinality from SHACL shape. */
  minCount?: number;
  /** Maximum cardinality from SHACL shape. */
  maxCount?: number;
  /** Language tag of the current value, when it is a tagged literal. */
  language?: string;
  /** The value is an IRI (a link to another resource), not a literal. */
  isIri?: boolean;
  /** Listed after the leading fields (type, inModel, prefLabel): a property the modeller added. */
  custom?: boolean;
  /**
   * A relationship's direct statement (`am4:serves` to the element served): its
   * predicate is a relationship type's `arch:unqualifiedForm`. Not listed on the
   * Properties tab — the relationship is drawn, and the Analysis tab lists it.
   */
  drawn?: boolean;
  /** The values the SHACL shape allows (`sh:in`): shown as a choice. */
  choices?: PropertyChoice[];
  /** Shown greyed in the field while it is empty, in place of its default prompt. */
  placeholder?: string;
  /**
   * What emptying the field does, where a name cannot be emptied: `removed`, the value goes — a figure's text, drawn
   * as nothing then; `blank`, it is written empty — a view reference's, drawn as nothing where none of its own would
   * show its view's name.
   */
  emptied?: 'removed' | 'blank';
  /**
   * The value shown is not its own but what it shows without one, greyed — a view reference's view's name.
   * Unchanged, no edit; typed over or emptied, one of its own.
   */
  inherited?: boolean;
  /** A × that takes its own value away, titled so: a view reference's text, back to its view's name. */
  reset?: string;
  /**
   * What the value is of, when not the concept selected: a view reference's own text, shown with its view's
   * information, is the reference's (VC-1).
   */
  subject?: string;
  /**
   * A custom property (the kernel's KD-12, Req 3.28): its pair's IRI, and its name, as written. `predicate` is
   * `schema:additionalProperty`, `label` the name, `value` one `schema:value` of the pair: a pair with several is a
   * row for each (the kernel's KD-42).
   */
  pair?: string;
  customName?: string;
  /** The currency of a custom property's value that is an amount in one — `EUR` (the kernel's KD-43). */
  currency?: string;
  /** Where the row's value is among its pair's values, from 0, when the pair has several. */
  pairIndex?: number;
}

/** What a row is listed, grouped and added to by: its property's IRI, or a custom property's key. */
export function entryKey(entry: PropertyEntry): string {
  return entry.customName !== undefined ? customKey(entry.customName) : entry.predicate;
}

/** `reference-view-change`: the view reference `nodeIri`, in the open view, opens `viewIri` now (Req 3.23). */
export interface ReferenceViewChangeDetail {
  nodeIri: string;
  viewIri: string;
}

/** One allowed value of a property (`sh:in`). */
export interface PropertyChoice {
  value: string;
  label: string;
  isIri: boolean;
}

/** Detail emitted when a property value is edited. */
export interface PropertyEditDetail {
  elementIri: string;
  predicate: string;
  value: string;
  /** Language tag to keep on the new value. */
  language?: string;
  /** The new value is an IRI (chosen from the shape's `sh:in`), not text. */
  isIri?: boolean;
  /** The new literal's datatype, from the property's SHACL shape. */
  datatype?: string;
  /**
   * The value it replaces, as shown; absent or empty when there was none. Somebody else may have changed or removed that
   * value while the new one was typed (Req 3.54).
   */
  previous?: string;
  /** That value's language tag, so a name in another language stays. */
  previousLanguage?: string;
  /** A custom property's value edited: its pair, whose `schema:value` is replaced (the kernel's KD-12). */
  pair?: string;
  /** Which of the pair's values is replaced, where it may have several: the one the row shows (the kernel's KD-42). */
  pairValue?: PairValue;
  /**
   * The custom property's name. With several selected, its value `previous` is replaced on each of them (Req 3.34). With
   * one, the name is there to add the property again, if somebody else has deleted it while its value was typed.
   */
  customName?: string;
  /** Several selected (Req 3.34): every one of them, `elementIri` the first; the value is replaced on each. */
  elementIris?: string[];
}

/** Detail of `property-add` and `property-remove`. */
export interface PropertyChangeDetail {
  elementIri: string;
  predicate: string;
  value: string;
  /** An added value is an IRI (chosen from the shape's `sh:in`), not text. */
  isIri?: boolean;
  /** An added literal's datatype: the property's SHACL shape's, else its range's; or a value proposed's own. */
  datatype?: string;
  /** An added literal's language: a value proposed's, as the other concepts have it. */
  language?: string;
  /** A custom property (the kernel's KD-12): added, its name — `predicate` is then `schema:additionalProperty`. */
  customName?: string;
  /** A custom property removed: its pair. */
  pair?: string;
  /** Which of the pair's values is removed, where it has several: the one the row shows. Its only value goes with the pair. */
  pairValue?: PairValue;
  /** Several selected (Req 3.34): every one of them, `elementIri` the first; the change is made to each. */
  elementIris?: string[];
  /** Removed: every value of the property, not `value` alone (a property whose values differ among those selected). */
  all?: true;
}

/**
 * Detail of `property-set` (Req 3.34): on each of `elementIris`, the property's values — a custom property's, by
 * `customName` — replaced by `value`: what differed among them made the same.
 */
export interface PropertySetDetail {
  elementIri: string;
  elementIris: string[];
  predicate: string;
  value: string;
  isIri?: boolean;
  datatype?: string;
  language?: string;
  customName?: string;
}

/** A row of a list, with the key by which Lit's `repeat` knows it again. */
interface ListRow {
  key: unknown;
  draw: () => TemplateResult;
}

/** A property of several concepts selected (Req 3.34), as the Properties tab lists it. */
interface SharedProperty {
  key: string;
  /** Its first value, from the first concept selected that has it: what names it. */
  first: PropertyEntry;
  /** That concept's values of it. */
  values: PropertyEntry[];
  /** How many of those selected have it, and how many different values they have. */
  holders: number;
  distinct: number;
  /** Every one has it, with the same values. */
  same: boolean;
}

/**
 * Detail of `property-rename`: the concept's custom property `name` — `''`, one without a name — named `to` (Req 3.29,
 * the kernel's KReq 4.11): each of its values; `everywhere`, on everything in the model that has it.
 */
export interface PropertyRenameDetail {
  elementIri: string;
  name: string;
  to: string;
  everywhere?: boolean;
  /** The pair in whose row the new name was typed. Somebody else may have renamed the property meanwhile (Req 3.54). */
  pair?: string;
}

/**
 * Detail of `property-convert` (Req 3.35, the kernel's KReq 4.12): the concept's custom property `name` made the property
 * `predicate` — `label`, its name — each value written as `target` says it takes one; `everywhere`, on everything in the
 * model that has it.
 */
export interface PropertyConvertDetail {
  elementIri: string;
  name: string;
  predicate: string;
  label: string;
  target: ConversionTarget;
  everywhere?: boolean;
}

/**
 * Detail of `property-make-custom` (Req 3.35): the concept's values of `predicate` made its custom property `name`;
 * `everywhere`, the values of everything in the model that has it.
 */
export interface PropertyMakeCustomDetail {
  elementIri: string;
  predicate: string;
  name: string;
  everywhere?: boolean;
}

/** What the analysis section lists about the selected concept. */
export interface PropertyAnalysis {
  /** Relationships with the concept at one end. */
  relationships: Array<{
    iri: string;
    direction: 'out' | 'in';
    typeLabel: string;
    otherIri: string;
    otherLabel: string;
  }>;
  /** Views presenting the concept. */
  views: Array<{ iri: string; label: string }>;
  /** For a relationship: its ends. */
  ends?: { sourceIri: string; sourceLabel: string; targetIri: string; targetLabel: string };
}

/** What the header says about the selected concept. */
export interface PropertyHeading {
  /** "Element", "Relationship", "View", "Model"; "Derived relationship", "Potential relationship"; "Group", "Note", "Shape". */
  kind: string;
  /** A figure — drawing, no model element: its text and its colours are all there is to it. */
  figure?: FigureColours & { kind: FigureKind };
  /**
   * A figure or a line drawn over the diagram, not part of it (AL-1): the name of the overlay it is in. The heading
   * says *Note · annotation*.
   */
  annotation?: string;
  /** Whether the heading also says the name of the overlay, *Note · annotation in Board*: the model has several. */
  annotationNamed?: boolean;
  /** A line drawn from a figure — a note's to what it is about: no relationship, nothing to edit. */
  line?: { from: string; to: string };
  /**
   * A reference to another view (Req 3.23): its node, its own text — none, or one, an empty one too — the view it
   * opens — its name when the model has it — and the model's views it can be pointed at instead, every one but the
   * view it is drawn in. On a view's heading, the reference selected on the canvas, whose view it is (VC-1): its
   * text and *Opens* follow the view's information.
   */
  reference?: {
    nodeIri: string;
    text?: string;
    textLanguage?: string;
    viewIri?: string;
    viewLabel?: string;
    views: Array<{ iri: string; label: string; kind: ViewKind }>;
  };
  /** A view: the views holding a reference to it, by name (*Referenced from*); absent with none. */
  referencedFrom?: Array<{ iri: string; label: string }>;
  typeLabel?: string;
  typeIri?: string;
  /** For a relationship a rule derived: how surely, by which rule, from what, and whether it is confirmed. */
  derivation?: {
    certainty: 'valid' | 'potential';
    confirmed: boolean;
    /** The rule, by local name (`DR3`). */
    rule?: string;
    premises: Array<{ iri: string; label: string }>;
  };
}

/**
 * The look of what is selected on the canvas changed in the Appearance tab:
 * `appearance-change`, for the host to write to every one selected as one
 * undoable step. `null` takes a value back to the default.
 */
export interface AppearanceChangeDetail {
  changes: AppearanceChanges;
  /** The presentation context they are for — the style for it (core-vis 0.7) — else the style for every one. */
  context?: string;
  /** And these keys taken away from the style for this context, so the one for every context shows there. */
  clearContext?: { context: string; keys: AppearanceKey[] };
  /**
   * The overlay whose highlight they are for (AL-5) — the scope bar's third scope — in place of the selected's own
   * style: its IRI, or `urn:la-gram:new-overlay` for the one the first highlight makes.
   */
  overlay?: string;
}

/**
 * The scope bar's choice (`look-scope-change`): the look for every presentation, or for the one chosen — or, with
 * `overlay`, the highlight in the annotations (AL-5).
 */
export interface LookScopeChangeDetail {
  everyContext: boolean;
  overlay?: boolean;
}

/**
 * The scope bar's *Highlight in ‹name›* (`highlight-toggle`, AL-5): ticked, what is selected given a highlight in
 * `overlay`, as the right-click menu's *Highlight* gives it; cleared, that overlay's highlight taken away.
 */
export interface HighlightToggleDetail {
  on: boolean;
  overlay: string;
}

/** Another overlay chosen in the list of the scope bar's *Highlight in* (`highlight-overlay`, Req 3.53), by its IRI. */
export interface HighlightOverlayDetail {
  overlay: string;
}

/** The Image tab's keys: what a picture, where it is and how it is drawn are in a style. */
const IMAGE_SCOPE_KEYS: AppearanceKey[] = ['image', 'imagePosition', 'iconSymbol', 'useElementPicture', 'renderingMode', 'shapeType'];

/**
 * An action of the Appearance tab's Style row (`style-action`, core-vis 0.11), for the host to carry out on what is
 * selected as one undoable step, in the scope edited (`context`: the style for it, else the style for every one):
 *
 * - `save` — a named style made of `look`, in a style set the host asks for with its name, and the selected based on it;
 * - `detach` — the selected based on nothing, keeping the look they had, in every presentation;
 * - `save-own` — `look` made the concept `concept`'s own look for every presentation, and the selected based on it;
 * - `manage` — *File › Settings… › Styles*, where the model's styles are changed, renamed and deleted: at `style`,
 *   the named style based on, when there is one.
 */
export interface StyleActionDetail {
  action: 'save' | 'detach' | 'save-own' | 'manage';
  style?: string;
  concept?: string;
  look?: Appearance;
  context?: string;
  /** In the highlight's scope (AL-5): the overlay whose highlight is based on the style, or detached from it. */
  overlay?: string;
}

/**
 * A concept's own look changed at the foot of the Appearance tab (`concept-look-change`, core-vis 0.11): its look for
 * one presentation context, or — `context` null — for every one, its saved look. `changes` as an appearance's.
 * `remove` takes a look for a context away — what is based on the saved look is drawn there as for every
 * presentation — or, with `context` null, deletes the look as a whole, what is based on it keeping what it gave.
 */
export interface ConceptLookChangeDetail {
  conceptIri: string;
  context: string | null;
  changes?: AppearanceChanges;
  remove?: boolean;
}

/** An element's picture for one presentation context, or — `context` null — for every one (`context-picture-change`); `null` takes it away. */
export interface ContextPictureChangeDetail {
  elementIri: string;
  context: string | null;
  url: string | null;
}

/** A name typed for one presentation context (`context-name-change`); `null` takes it away. */
export interface ContextNameChangeDetail {
  elementIri: string;
  context: string;
  name: string | null;
}

/**
 * The Label tab's change (`label-expression-change`): what the selected say,
 * in the presentation context chosen — or, `everyContext`, in every context,
 * the one for the context chosen taken away so it shows there too; `null`
 * takes it away. `all` takes both away: the notation's or the context's again.
 */
export interface LabelExpressionChangeDetail {
  expression: string | null;
  everyContext: boolean;
  all?: boolean;
}

/** The largest file "Choose file…" keeps in the model as a `data:` URI; a larger picture is linked by its address. */
export { KEPT_PICTURE_LIMIT };

/** Where a picture may be drawn in a node. */
const IMAGE_POSITIONS: ReadonlyArray<[ImagePosition, string]> = [
  ['TopLeft', 'Top left'],
  ['TopCenter', 'Top centre'],
  ['TopRight', 'Top right'],
  ['MiddleLeft', 'Middle left'],
  ['Center', 'Centre'],
  ['MiddleRight', 'Middle right'],
  ['BottomLeft', 'Bottom left'],
  ['BottomCenter', 'Bottom centre'],
  ['BottomRight', 'Bottom right'],
  ['Fill', 'Fill'],
];

/** Predicates whose values are human text: edited with a language tag. */
const TEXT_PREDICATES = new Set([
  SKOS_PREF_LABEL,
  SKOS_DEFINITION,
  NAMESPACES.skos + 'altLabel',
  NAMESPACES.skos + 'note',
  NAMESPACES.rdfs + 'label',
  NAMESPACES.rdfs + 'comment',
  NAMESPACES.dcterms + 'title',
  NAMESPACES.dcterms + 'description',
]);

/**
 * The fields listed first, in this order, under the ID row: what the concept
 * is, which model it belongs to, its name and its definition. Everything else
 * follows.
 */
const LEADING_FIELDS = [RDF_TYPE, NAMESPACES.arch + 'inModel', SKOS_PREF_LABEL, SKOS_DEFINITION];

/**
 * Shown even without a value, ready to fill in: the name and the definition.
 * They are not removed with ×; emptying the definition removes it.
 */
const DEFAULT_FIELDS = [SKOS_PREF_LABEL, SKOS_DEFINITION];

/** Placeholder of an empty default field. */
const DEFAULT_FIELD_PLACEHOLDER: Record<string, string> = {
  [SKOS_PREF_LABEL]: 'Add a name…',
  [SKOS_DEFINITION]: 'Add a definition…',
};

// A colour's code box: what it shows, and what typed or pasted there sets (Req 3.37) — the look's fields' own.
export { colourCode, colourFromText } from './look-fields.js';

// What the tab does not list, which the model tree's filter and a catalog leave out too (Req 10.20, 12.5).
export { HIDDEN_FIELDS };

/**
 * Links made elsewhere, neither removed nor chosen in the panel: the model a concept is in, a relationship's ends (on
 * the canvas), a view's viewpoint (the toolbar's *Viewpoint*) and a model's metamodels (*Metamodels*). *Add a
 * property…* never offers them either (the kernel's property catalog).
 */
const MADE_ELSEWHERE: ReadonlySet<string> = new Set([
  NAMESPACES.arch + 'inModel',
  NAMESPACES.arch + 'source',
  NAMESPACES.arch + 'target',
  NAMESPACES.arch + 'viewConformsToViewpoint',
  NAMESPACES.arch + 'modelConformsToMetamodel',
  NAMESPACES.arch + 'conformsToMetamodel',
]);

/**
 * Whether a row's value is a link that can be removed (Req 3.6): shown by its name and not typed over, but taken away
 * like any other value — not the type, a link made elsewhere ({@link MADE_ELSEWHERE}), or a relationship drawn.
 */
function removableLink(entry: PropertyEntry): boolean {
  return Boolean(entry.isIri) && entry.predicate !== RDF_TYPE && !entry.drawn && !entry.subject && !MADE_ELSEWHERE.has(entry.predicate);
}

/** The core's class of what a model holds: its elements, relationships and views are under it. */
const MODEL_CONCEPT = NAMESPACES.arch + 'ModelConcept';
const RDFS_SUBCLASS_OF = NAMESPACES.rdfs + 'subClassOf';

/** Whether `cls` is a class of what a model holds: under core's `arch:ModelConcept`, as any graph in the store says. */
function isConceptClass(store: RdfStore, cls: string): boolean {
  const seen = new Set<string>();
  const queue = [cls];
  while (queue.length > 0) {
    const c = queue.shift()!;
    if (c === MODEL_CONCEPT) return true;
    if (seen.has(c)) continue;
    seen.add(c);
    const above = store.getQuads({ value: c, termType: 'NamedNode' } as NamedNode, { value: RDFS_SUBCLASS_OF, termType: 'NamedNode' } as NamedNode);
    for (const q of above) if (q.object.termType === 'NamedNode') queue.push(q.object.value);
  }
  return false;
}

/** More individuals than a vocabulary's list of values has: data, picked from the model as any link is. */
const MAX_VALUE_CHOICES = 50;

/**
 * The individuals of `cls` the store holds — a loaded document's, the model's own — each once, by name; none where
 * there are more than {@link MAX_VALUE_CHOICES}.
 */
function individualsOf(store: RdfStore, cls: string, nameOf?: NameOf): string[] {
  const typed = store.getQuads(null, { value: RDF_TYPE, termType: 'NamedNode' } as NamedNode, { value: cls, termType: 'NamedNode' } as NamedNode);
  const iris = [...new Set(typed.filter((q) => q.subject.termType === 'NamedNode').map((q) => q.subject.value))];
  if (iris.length > MAX_VALUE_CHOICES) return [];
  return iris.sort((a, b) => choiceLabel(a, true, nameOf).localeCompare(choiceLabel(b, true, nameOf)) || a.localeCompare(b));
}

/** The members of an RDF list, from its head node, by the statements of each cell. */
function listMembers(bySubject: Map<string, Quad[]>, head: string): Quad['object'][] {
  const members: Quad['object'][] = [];
  const seen = new Set<string>();
  let node = head;
  while (node !== RDF_NIL && !seen.has(node)) {
    seen.add(node);
    const cell = bySubject.get(node) ?? [];
    const first = cell.find((q) => q.predicate.value === RDF_FIRST);
    if (!first) break;
    members.push(first.object);
    node = cell.find((q) => q.predicate.value === RDF_REST)?.object.value ?? RDF_NIL;
  }
  return members;
}

/** SHACL property constraint extracted from a shapes graph. */
export interface ShaclPropertyShape {
  path: string;
  name?: string;
  datatype?: string;
  minCount?: number;
  maxCount?: number;
  /** The allowed values (`sh:in`), in list order. */
  in?: Array<{ value: string; isIri: boolean }>;
  /** Its values are resources (`sh:class`, or a `sh:nodeKind` that admits IRIs). */
  links?: boolean;
  /** The class its values are of (`sh:class`): where that class is a vocabulary's, its individuals are the choice. */
  valueClass?: string;
}

/**
 * Extracts SHACL property shapes relevant to a given RDF type from a shapes graph.
 * Looks for sh:NodeShape with sh:targetClass matching the type, then reads sh:property entries.
 */
export function extractShaclShapes(
  shapesQuads: Quad[],
  typeIri: string,
): ShaclPropertyShape[] {
  const shapes: ShaclPropertyShape[] = [];

  // Find node shapes targeting this class
  const targetClassQuads = shapesQuads.filter(
    (q) => q.predicate.value === SH_TARGET_CLASS && q.object.value === typeIri,
  );

  if (targetClassQuads.length === 0) return shapes;
  const bySubject = bySubjectOf(shapesQuads);
  for (const tcQuad of targetClassQuads) shapes.push(...propertyShapesOf(bySubject, tcQuad.subject.value));

  return shapes;
}

/**
 * The property shapes of the node shapes that apply to whatever has `predicate` (`sh:targetSubjectsOf`): core's
 * `arch:approvalState`, Architecture Processes' `ap:atLifecycleStage`, whose shapes hold for a concept of any type.
 */
export function extractSubjectShapes(shapesQuads: Quad[], predicate: string): ShaclPropertyShape[] {
  const targets = shapesQuads.filter((q) => q.predicate.value === SH_TARGET_SUBJECTS_OF && q.object.value === predicate);
  if (targets.length === 0) return [];
  const bySubject = bySubjectOf(shapesQuads);
  return targets.flatMap((q) => propertyShapesOf(bySubject, q.subject.value));
}

/** A shapes graph's statements by their subject, in their order: read once, not once a shape. */
function bySubjectOf(quads: Quad[]): Map<string, Quad[]> {
  const bySubject = new Map<string, Quad[]>();
  for (const q of quads) {
    const of = bySubject.get(q.subject.value);
    if (of) of.push(q);
    else bySubject.set(q.subject.value, [q]);
  }
  return bySubject;
}

/** The property shapes (`sh:property`) of a node shape, with what the panel reads of each. */
function propertyShapesOf(bySubject: Map<string, Quad[]>, shapeNode: string): ShaclPropertyShape[] {
  const shapes: ShaclPropertyShape[] = [];
  const propLinks = (bySubject.get(shapeNode) ?? []).filter((q) => q.predicate.value === SH_PROPERTY);

  for (const propLink of propLinks) {
    const propNode = propLink.object.value;
    const propQuads = bySubject.get(propNode) ?? [];

    const shape: ShaclPropertyShape = {
      path: propQuads.find((q) => q.predicate.value === SH_PATH)?.object.value ?? '',
    };

    const nameQ = propQuads.find((q) => q.predicate.value === SH_NAME);
    if (nameQ) shape.name = nameQ.object.value;

    const dtQ = propQuads.find((q) => q.predicate.value === SH_DATATYPE);
    if (dtQ) shape.datatype = dtQ.object.value;

    const minQ = propQuads.find((q) => q.predicate.value === SH_MIN_COUNT);
    if (minQ) shape.minCount = parseInt(minQ.object.value, 10);

    const maxQ = propQuads.find((q) => q.predicate.value === SH_MAX_COUNT);
    if (maxQ) shape.maxCount = parseInt(maxQ.object.value, 10);

    const inQ = propQuads.find((q) => q.predicate.value === SH_IN);
    if (inQ) {
      shape.in = listMembers(bySubject, inQ.object.value).map((term) => ({
        value: term.value,
        isIri: term.termType === 'NamedNode',
      }));
    }

    if (propQuads.some((q) => q.predicate.value === SH_CLASS || (q.predicate.value === SH_NODE_KIND && LINK_NODE_KINDS.has(q.object.value)))) {
      shape.links = true;
    }
    const classQ = propQuads.find((q) => q.predicate.value === SH_CLASS && q.object.termType === 'NamedNode');
    if (classQ) shape.valueClass = classQ.object.value;

    if (shape.path) shapes.push(shape);
  }
  return shapes;
}

export type { NameOf } from '@linked.archi/kernel/model-manager/field-names.js';

/**
 * An allowed value's label: its name in the loaded data — reference data names
 * its values — else its local name in words (`SinglePageApp` → `Single Page App`).
 */
function choiceLabel(value: string, isIri: boolean, nameOf?: NameOf): string {
  if (!isIri) return value;
  const named = nameOf?.(value);
  if (named) return named;
  return iriLabel(value)
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2');
}

/** The choice a shape's `sh:in` gives, labelled. */
function choicesOf(shape: ShaclPropertyShape | undefined, nameOf?: NameOf): PropertyChoice[] | undefined {
  if (!shape?.in || shape.in.length === 0) return undefined;
  return shape.in.map((member) => ({ ...member, label: choiceLabel(member.value, member.isIri, nameOf) }));
}

/**
 * Derives a short human-readable label from a full IRI.
 * Uses the fragment after `#` or the last path segment.
 */
function iriLabel(iri: string): string {
  const hashIdx = iri.lastIndexOf('#');
  if (hashIdx !== -1) return iri.slice(hashIdx + 1);
  const slashIdx = iri.lastIndexOf('/');
  if (slashIdx !== -1) return iri.slice(slashIdx + 1);
  return iri;
}

export { fieldName };

/**
 * Builds the list of PropertyEntry objects for a given element IRI
 * by querying the RDF store and optionally enriching with SHACL shape info.
 *
 * Order: type, inModel, prefLabel, definition ({@link LEADING_FIELDS}), then
 * every other property by label — so a property the modeller adds appears under
 * them. The name and the definition are listed even without a value
 * ({@link DEFAULT_FIELDS}), empty, so they can be filled in.
 * `arch:inView` and a relationship's `rdf:reifies` — which la-gram keeps in step
 * with its ends and type — are left out ({@link HIDDEN_FIELDS}), as is the
 * qualified predicate to each relationship (`PropertyPanel._loadProperties`). The panel shows the ID
 * above them all.
 */
export function buildPropertyEntries(
  quads: Quad[],
  shaclShapes: ShaclPropertyShape[],
  nameOf?: NameOf,
): PropertyEntry[] {
  const shapeMap = new Map<string, ShaclPropertyShape>();
  for (const s of shaclShapes) shapeMap.set(s.path, s);

  const entries: PropertyEntry[] = [];

  for (const q of quads) {
    const predicate = q.predicate.value;
    if (HIDDEN_FIELDS.has(predicate)) continue;
    const value = q.object.value;
    const isType = predicate === RDF_TYPE;
    const shape = shapeMap.get(predicate);

    const isIri = q.object.termType === 'NamedNode';
    const language = (q.object as { language?: string }).language || undefined;
    const written = q.object.termType === 'Literal' && !language ? (q.object as { datatype?: { value: string } }).datatype?.value : undefined;
    const valueDatatype = written && written !== NAMESPACES.xsd + 'string' ? written : undefined;
    const custom = !LEADING_FIELDS.includes(predicate);
    const choices = isType ? undefined : choicesOf(shape, nameOf);
    entries.push({
      predicate,
      label: fieldName(predicate, shape, nameOf),
      value,
      ...(isIri ? { valueLabel: choiceLabel(value, true, nameOf) } : {}),
      // Types and links to other resources are shown, not typed over: editing
      // an IRI as free text is how dangling references get made. A link the
      // shape lists its values for (`sh:in`) is a choice among them instead.
      readonly: isType || (isIri && !choices),
      ...(choices ? { choices } : {}),
      datatype: shape?.datatype,
      minCount: shape?.minCount,
      maxCount: shape?.maxCount,
      ...(language ? { language } : {}),
      ...(valueDatatype ? { valueDatatype } : {}),
      ...(isIri ? { isIri } : {}),
      ...(custom ? { custom } : {}),
    });
  }

  if (quads.length > 0) {
    for (const predicate of DEFAULT_FIELDS) {
      if (entries.some((e) => e.predicate === predicate)) continue;
      const shape = shapeMap.get(predicate);
      entries.push({
        predicate,
        label: fieldName(predicate, shape, nameOf),
        value: '',
        readonly: false,
        datatype: shape?.datatype,
        minCount: shape?.minCount,
        maxCount: shape?.maxCount,
      });
    }
  }

  const rank = (entry: PropertyEntry): number =>
    entry.custom ? LEADING_FIELDS.length : LEADING_FIELDS.indexOf(entry.predicate);
  entries.sort((a, b) => rank(a) - rank(b) || a.label.localeCompare(b.label) || a.value.localeCompare(b.value));

  return entries;
}

/** The language la-gram reads names in (`labelOf`): a value in it is not marked. */
const NAMES_LANGUAGE = 'en';

/** The dates la-gram keeps as a concept is edited (Req 9.16): one of each, never another added. */
const KEPT_DATES = new Set([NAMESPACES.dcterms + 'created', NAMESPACES.dcterms + 'modified']);

/** Text in a language, as a shape asks for it (`sh:datatype rdf:langString`). */
const RDF_LANG_STRING = NAMESPACES.rdf + 'langString';

/** A language tag as the language field takes it (BCP 47's shape: `en`, `de-CH`, `zh-Hant-TW`). */
const LANGUAGE_PATTERN = '[A-Za-z]{2,3}(-[A-Za-z0-9]{1,8})*';
const LANGUAGE_TAG = new RegExp(`^${LANGUAGE_PATTERN}$`);

/** The languages the language field lists first, with the browser's and those the concept's values have. */
const COMMON_LANGUAGES = ['en', 'de', 'fr', 'es', 'it', 'nl', 'pt'];

/** A language's name (`de` → `German`), else its tag. */
function languageName(tag: string): string {
  try {
    return new Intl.DisplayNames(['en'], { type: 'language' }).of(tag) ?? tag;
  } catch {
    return tag;
  }
}

/** Text typed as a link's value: an address (`https:`, `urn:`, `mailto:`) links, anything else is text. */
/** Text typed for a value that others' values are proposed for: a new value, listed after them. */
function typedText(text: string): TypedOption | undefined {
  const value = text.trim();
  return value ? { iri: value, label: value, text: true, prefix: 'New value: ' } : undefined;
}

/** A value proposed, as an entry of its picker: its text — or, in a language or of a datatype, with it. */
function proposalKey(p: ProposedValue): string {
  return p.isIri ? p.value : p.language ? `${p.value}@${p.language}` : p.datatype ? `${p.value}^^${p.datatype}` : p.value;
}

function typedValue(text: string): TypedOption | undefined {
  const value = text.trim();
  if (!value) return undefined;
  return /^(https?|urn|mailto):/i.test(value)
    ? { iri: value, label: value, prefix: 'Link to: ' }
    : { iri: value, label: value, text: true, prefix: 'Text: ' };
}

/** A row, for showing its IRIs: its property and its value — a custom property's pair, and which of its values where it has several. */
function rowKey(entry: PropertyEntry): string {
  const several = entry.pairIndex !== undefined ? ` ${entry.language ?? ''} ${entry.currency ?? ''} ${entry.value}` : '';
  return `${entry.predicate} ${entry.pair ? `${entry.pair}${several}` : entry.value}`;
}

/**
 * Returns a key for each row, for Lit's `repeat`. A row with the same key as before stays in the page, with the cursor
 * in it, however many rows come or go above it (Req 3.54). A row gets the key that the same value of the same property
 * has in `before`. If there is none, the value is new, and the row gets the key of a value of that property that is
 * gone: that is what an edit looks like. Any other row gets a key of its own. A custom property is known by its pair,
 * so a row also keeps its key when the property is renamed.
 */
export function rowKeys(entries: readonly PropertyEntry[], before: ReadonlyMap<PropertyEntry, symbol>): Map<PropertyEntry, symbol> {
  // Two rows that agree in all of this are values of one property, and only the value tells them apart.
  const propertyOf = (e: PropertyEntry) => [e.subject ?? '', e.pair ?? e.predicate, e.language ?? ''].join('\n');
  const free = new Map<string, Array<{ value: string; key: symbol }>>();
  for (const [entry, key] of before) {
    const rows = free.get(propertyOf(entry)) ?? [];
    rows.push({ value: entry.value, key });
    free.set(propertyOf(entry), rows);
  }
  const kept = new Map<PropertyEntry, symbol>();
  const keep = (entry: PropertyEntry, matches: (value: string) => boolean): void => {
    const rows = free.get(propertyOf(entry)) ?? [];
    const at = rows.findIndex(({ value }) => matches(value));
    if (at >= 0) kept.set(entry, rows.splice(at, 1)[0]!.key);
  };
  for (const entry of entries) keep(entry, (value) => value === entry.value);
  for (const entry of entries) if (!kept.has(entry)) keep(entry, () => true);
  return new Map(entries.map((entry) => [entry, kept.get(entry) ?? Symbol()]));
}

/** Names the look that the tabs *Appearance*, *Label*, *Figure* and *Image* edit: whose it is, and for which presentation or overlay. */
function lookEdited(selection: AppearanceSelection | undefined): string {
  return [selection?.scope, selection?.context, selection?.overlay?.iri, ...(selection?.targets ?? []).map((t) => t.iri)].join('\n');
}

/** Which of its pair's values a custom property's row shows. */
function pairValueOf(entry: PropertyEntry): PairValue {
  return { value: entry.value, ...(entry.language ? { language: entry.language } : {}), ...(entry.currency ? { currency: entry.currency } : {}) };
}

/** The ID row's key; no property row's, which all have a space. */
const ID_ROW = 'id';

/** The panel's vertical tabs, top to bottom. */
export type PanelSection = 'info' | 'properties' | 'analysis' | 'views' | 'appearance' | 'label' | 'figure' | 'image';

/**
 * A section folded away until opened: *Names by presentation*, *Pictures by presentation*, an element's own look (*‹name›’s look*),
 * *Suggested for ‹type›*, and drawing's look and picture by presentation.
 */
type PanelFold = 'names' | 'pictures' | 'looks' | 'suggested' | 'drawing-looks' | 'drawing-pictures';

/** A bin: what removes a value in the Properties tab's list. */
const BIN_GLYPH = html`<svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true" fill="none" stroke="currentColor"
  stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"><path d="M2.5 4.5h11M6 4.5V3h4v1.5M4 4.5l.7 9h6.6l.7-9M6.7 7v4.5M9.3 7v4.5"/></svg>`;

/** localStorage key of the open tab (kept across selections and reloads). */
const TAB_KEY = 'la-gram:property-panel-tab';

const PANEL_SECTIONS: PanelSection[] = ['info', 'properties', 'analysis', 'views', 'appearance', 'label', 'figure', 'image'];

/** How long writes to the store must pause before the panel reads the concept again ({@link PropertyPanel.storeChanged}). */
const STORE_CHANGE_SETTLE_MS = 250;

/** A finding's mark, by severity: as the Validation tab marks them. */
const SEVERITY_MARK: Record<string, string> = { Violation: '✖', Warning: '⚠', Info: 'ℹ' };

/**
 * The property a finding is about, or `undefined`: none, or a path written inline in the shapes (a blank node, or a
 * path that is no IRI), which no row is.
 */
function findingPath(result: ValidationResult): string | undefined {
  const path = result.resultPath as { termType?: string; value: string } | undefined;
  return path && path.termType !== 'BlankNode' && /^[a-z][a-z0-9+.-]*:/i.test(path.value) ? path.value : undefined;
}

/** localStorage key: `false` when *Suggested for ‹type›* leaves out what other types use from outside (Req 3.24). */
const OUTSIDE_KEY = 'la-gram:suggest-outside';

/** Whether *Suggested for ‹type›* lists properties from vocabularies not loaded that other types use: **on** unless turned off. */
function storedOutside(): boolean {
  try {
    return globalThis.localStorage?.getItem(OUTSIDE_KEY) !== 'false';
  } catch {
    return true;
  }
}

/** localStorage key: `true` while the Properties tab shows each property's prefixed name under its name (Req 3.30). */
const LIST_IRIS_KEY = 'la-gram:property-list-iris';

/** Whether the Properties tab shows prefixed names: **off** unless switched on. */
function storedListIris(): boolean {
  try {
    return globalThis.localStorage?.getItem(LIST_IRIS_KEY) === 'true';
  } catch {
    return false;
  }
}

/** The tab the user last opened, per browser; the information tab otherwise. */
function storedTab(): PanelSection {
  try {
    const value = globalThis.localStorage?.getItem(TAB_KEY);
    return PANEL_SECTIONS.find((t) => t === value) ?? 'info';
  } catch {
    return 'info';
  }
}

@customElement('property-panel')
export class PropertyPanel extends LitElement {
  static override styles = [
    lookFieldStyles,
    css`
    :host {
      display: block;
      font-family: sans-serif;
      font-size: 13px;
    }

    .panel-header {
      padding: 8px 12px;
      font-weight: 600;
      font-size: 14px;
      border-bottom: 1px solid #ddd;
    }

    .no-selection {
      padding: 16px 12px;
      color: #888;
      font-style: italic;
    }

    .property-list {
      list-style: none;
      margin: 0;
      padding: 0;
    }

    .property-row {
      display: flex;
      flex-direction: column;
      padding: 6px 12px;
      border-bottom: 1px solid #f0f0f0;
    }

    /* Vertical tabs on the left, the open tab's pane on the right. */
    .layout {
      display: flex;
      height: 100%;
      min-height: 0;
    }

    .side {
      flex: 0 0 190px;
      display: flex;
      flex-direction: column;
      min-height: 0;
      overflow: auto;
      background: #f8f9fa;
      border-right: 1px solid #e8eaed;
    }

    .side .panel-header {
      flex-wrap: wrap;
      border-bottom: 1px solid #e8eaed;
    }

    .vtabs {
      display: flex;
      flex-direction: column;
      padding: 4px 0;
    }

    .vtab {
      display: flex;
      align-items: center;
      gap: 6px;
      padding: 7px 12px 7px 9px;
      border: 0;
      border-left: 3px solid transparent;
      background: none;
      font: inherit;
      font-size: 13px;
      color: #3c4043;
      text-align: left;
      cursor: pointer;
    }

    .vtab:hover {
      background: #f1f3f4;
    }

    .vtab[aria-selected='true'] {
      border-left-color: #1a73e8;
      background: #e8f0fe;
      color: #1a73e8;
      font-weight: 500;
    }

    .count {
      margin-left: auto;
      font-size: 11px;
      font-weight: 500;
      color: #5f6368;
      background: #e8eaed;
      border-radius: 8px;
      padding: 0 6px;
    }

    .vtab[aria-selected='true'] .count {
      background: #d2e3fc;
      color: #1a73e8;
    }

    .pane {
      flex: 1 1 auto;
      min-width: 0;
      overflow: auto;
    }

    /* Fields side by side where there is room; text areas take the whole row. */
    .pane .property-list {
      display: grid;
      grid-template-columns: repeat(auto-fill, minmax(260px, 1fr));
    }

    .pane .property-list .property-row.wide {
      grid-column: 1 / -1;
    }

    .property-label {
      font-weight: 500;
      font-size: 11px;
      color: #555;
      margin-bottom: 2px;
    }

    .property-label .required {
      color: #d32f2f;
      margin-left: 2px;
    }

    .property-value.provenance {
      color: #5f6368;
      white-space: normal;
    }
    .property-value {
      width: 100%;
      box-sizing: border-box;
      padding: 4px 6px;
      border: 1px solid #ccc;
      border-radius: 3px;
      font-size: 13px;
      font-family: inherit;
    }

    .property-value:focus {
      outline: none;
      border-color: #1a73e8;
      box-shadow: 0 0 0 1px #1a73e8;
    }

    /* A boolean's checkbox starts its cell, as a value's text does: as wide as a field, it is drawn in its middle. */
    input.property-value[type='checkbox'] {
      display: block;
      width: auto;
      margin: 0;
      padding: 0;
    }

    .property-value[readonly] {
      background: #f5f5f5;
      color: #666;
      border-color: #e0e0e0;
      cursor: default;
    }

    select.type-select {
      background: #fff;
      cursor: pointer;
    }

    .type-field {
      display: flex;
      gap: 4px;
    }

    .type-field named-picker {
      flex: 1;
      min-width: 0;
    }

    .type-iri {
      border: 1px solid #dadce0;
      border-radius: 3px;
      padding: 0 6px;
      background: #fff;
      color: #5f6368;
      font: inherit;
      font-size: 11px;
      cursor: pointer;
    }

    .type-iri:hover,
    .type-iri[aria-expanded='true'] {
      border-color: #aecbfa;
      color: #1a73e8;
      background: #e8f0fe;
    }

    textarea.property-value {
      resize: vertical;
      min-height: 48px;
    }

    .panel-header {
      display: flex;
      align-items: center;
      gap: 8px;
      min-width: 0;
    }

    /* An annotation's heading: *Note · annotation* (AL-1). */
    .panel-header .annotation {
      font-weight: 400;
      color: #5f6368;
    }

    .type-chip {
      font-size: 11px;
      font-weight: 500;
      background: #e8f0fe;
      color: #1a73e8;
      border-radius: 10px;
      padding: 1px 8px;
    }

    .property-label {
      display: flex;
      align-items: center;
      gap: 4px;
    }

    /* A field's name: clicked, it shows the IRIs behind the row. */
    .field-name {
      border: 0;
      padding: 0;
      background: none;
      font: inherit;
      color: inherit;
      text-align: left;
      cursor: pointer;
    }

    .field-name:hover,
    .field-name[aria-expanded='true'] {
      color: #1a73e8;
    }

    /* A link to another resource, by its name; clicked, it shows the IRI. */
    .property-value.named {
      display: block;
      line-height: normal;
      text-align: left;
      background: #f5f5f5;
      border-color: #e0e0e0;
      color: #3c4043;
      cursor: pointer;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }

    .property-value.named:hover,
    .property-value.named[aria-expanded='true'] {
      border-color: #aecbfa;
    }

    /* The IRIs behind a row; a click selects one whole, to copy. */
    .iris {
      display: grid;
      grid-template-columns: auto 1fr;
      gap: 2px 8px;
      margin: 4px 0 0;
      font-size: 11px;
    }

    .iris dt {
      color: #80868b;
    }

    /* An IRI is a link: it opens what it names, in a new window. */
    .iris a {
      color: #1a73e8;
      text-decoration: none;
    }
    .iris a:hover,
    .iris a:focus-visible {
      text-decoration: underline;
    }

    .iris dd {
      margin: 0;
      min-width: 0;
      font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
      color: #3c4043;
      overflow-wrap: anywhere;
      user-select: all;
    }

    /* A custom property's name, edited where its IRIs are shown. */
    .iris dd.custom-name {
      font-family: inherit;
      user-select: auto;
    }
    .rename-custom {
      box-sizing: border-box;
      width: 100%;
      padding: 2px 6px;
      border: 1px solid #dadce0;
      border-radius: 4px;
      font: inherit;
      font-size: 12px;
      color: #202124;
      background: #fff;
    }
    .rename-custom:focus {
      outline: none;
      border-color: #1a73e8;
    }
    .rename-scope {
      display: flex;
      flex-wrap: wrap;
      gap: 2px 12px;
      margin-top: 4px;
      color: #3c4043;
    }
    .rename-scope label {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      cursor: pointer;
    }
    .rename-scope input {
      margin: 0;
    }
    /* A custom property's name, what to convert it to and where, as one group of the details' rows (Req 3.35). */
    .custom-property {
      display: contents;
    }
    .iris dd.convert-custom,
    .iris dd.make-custom {
      font-family: inherit;
      user-select: auto;
    }
    .convert-row {
      display: flex;
      gap: 6px;
      align-items: flex-start;
      min-width: 0;
    }
    .convert-row > property-picker {
      flex: 1;
      min-width: 0;
    }
    button.convert,
    button.make-custom-property {
      padding: 2px 8px;
      border: 1px solid #dadce0;
      border-radius: 4px;
      background: #fff;
      color: #1a73e8;
      font: inherit;
      font-size: 12px;
      cursor: pointer;
    }
    button.convert:disabled {
      color: #9aa0a6;
      cursor: default;
    }
    button.convert:not(:disabled):hover,
    button.make-custom-property:hover {
      background: #f1f3f4;
    }

    .lang {
      color: #80868b;
      font-weight: 400;
    }

    .remove {
      margin-left: auto;
      border: 0;
      background: none;
      color: #80868b;
      cursor: pointer;
      font-size: 14px;
      line-height: 1;
    }

    .remove:hover {
      color: #c5221f;
    }

    /*
     * The Properties tab: a list, a row a value — the property's name, its value, and a bin at the end of the row,
     * shown when the row is pointed at or in use. The row that adds one keeps the same columns.
     */
    .pane .property-list.compact {
      display: block;
    }

    /* As wide as a name and a value need to be read together, not the whole pane. */
    .pane .property-list.compact,
    .add-row,
    .add-bar,
    .no-properties {
      max-width: 820px;
    }

    .property-list.compact .compact-row,
    .add-row {
      display: grid;
      grid-template-columns: minmax(120px, 200px) minmax(0, 1fr) auto;
      column-gap: 12px;
      align-items: center;
      padding: 3px 12px;
    }

    .compact-row[data-kind='textarea'] {
      align-items: start;
    }

    .compact-row .property-label {
      margin: 0;
      min-width: 0;
      font-size: 12px;
    }

    .compact-row .property-label .field-name {
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }

    .compact-row .compact-value {
      min-width: 0;
    }

    .compact-row .compact-value > .property-value:not([type='checkbox']) {
      width: 100%;
      box-sizing: border-box;
    }

    /* A row's actions, each in its own place: + (another value) before the bin, which is last. */
    .compact-row .compact-actions {
      display: grid;
      grid-template-columns: 24px 24px;
      justify-items: center;
    }

    .compact-actions .add-another {
      grid-column: 1;
    }

    .compact-actions .remove {
      grid-column: 2;
    }

    .compact-row .iris {
      grid-column: 2 / -1;
    }

    .compact-row .remove,
    .compact-row .add-another {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      width: 22px;
      height: 22px;
      margin: 0;
      padding: 0;
      border-radius: 3px;
      opacity: 0;
    }

    .compact-row .add-another {
      border: 0;
      background: none;
      color: #1a73e8;
      font: inherit;
      font-size: 16px;
      line-height: 1;
      cursor: pointer;
    }

    /* A suggestion's *Add*: shown as the bin is. */
    .suggested-row .add-suggested {
      opacity: 0;
    }

    .compact-row:hover .remove,
    .compact-row:focus-within .remove,
    .compact-row:hover .add-another,
    .compact-row:focus-within .add-another,
    .suggested-row:hover .add-suggested,
    .suggested-row:focus-within .add-suggested {
      opacity: 1;
    }

    .compact-row .remove:hover {
      background: #fce8e6;
    }

    .compact-row .add-another:hover {
      background: #e8f0fe;
    }

    /* Where nothing points — a touch screen — the bin, + and a suggestion's *Add* are always there. */
    @media (hover: none) {
      .compact-row .remove,
      .compact-row .add-another,
      .suggested-row .add-suggested {
        opacity: 1;
      }
    }

    .compact-row:hover {
      background: #f8f9fa;
    }

    /*
     * A property's several values: its name once, with how many; the values joined by a rule down the value column,
     * from the first to *+ Add a value* under the last.
     */
    .value-count {
      flex: none;
      min-width: 14px;
      padding: 0 4px;
      border-radius: 8px;
      background: #f1f3f4;
      color: #5f6368;
      font-size: 10px;
      line-height: 14px;
      text-align: center;
    }

    .property-list.compact .compact-row[data-group] {
      padding-top: 0;
      padding-bottom: 0;
    }

    .property-list.compact .compact-row[data-group='first'] {
      padding-top: 3px;
    }

    .property-list.compact .compact-row[data-group='last'] {
      padding-bottom: 3px;
    }

    .compact-row[data-group] .compact-value {
      padding: 2px 0 2px 8px;
      border-left: 2px solid #dadce0;
    }

    /* One divider under the whole group, not between its values. */
    .property-list.compact .compact-row[data-group='first'],
    .property-list.compact .compact-row[data-group='middle'] {
      border-bottom: 0;
    }

    .add-value-row {
      border-bottom: 1px solid #f0f0f0;
    }

    .add-value {
      border: 0;
      padding: 1px 0;
      background: none;
      color: #1a73e8;
      font: inherit;
      font-size: 12px;
      cursor: pointer;
    }

    .add-value:hover,
    .add-value:focus-visible {
      text-decoration: underline;
    }


    .no-properties {
      padding: 8px 12px 0;
    }

    /* Suggested for ‹type›: under the list, on its columns; the names greyed, as values not filled in yet. */
    .suggested {
      max-width: 820px;
      padding-top: 6px;
    }

    .suggested > .presentation-fold > summary {
      padding: 2px 12px;
    }

    .suggested-row .suggested-name {
      min-width: 0;
      color: #80868b;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }

    .suggested-row .suggested-name:hover,
    .suggested-row .suggested-name[aria-expanded='true'] {
      color: #1a73e8;
    }

    /* Findings: under a property's row, and at the top of the Properties tab those no row shows (Req 3.32). */
    .findings {
      grid-column: 2 / -1;
      display: flex;
      flex-direction: column;
      gap: 2px;
      margin: 3px 0 0;
      font-size: 11px;
      line-height: 1.35;
    }
    .findings-elsewhere {
      max-width: 820px;
      box-sizing: border-box;
      margin: 0 0 6px;
      padding: 6px 12px;
      border-bottom: 1px solid #f0f0f0;
    }
    .finding {
      display: flex;
      align-items: baseline;
      gap: 6px;
    }
    .finding-mark {
      flex: none;
    }
    .finding-property {
      flex: none;
      font-weight: 500;
    }
    .finding.violation {
      color: #c5221f;
    }
    .finding.warning {
      color: #b06000;
    }
    .finding.info {
      color: #1967d2;
    }

    /* A text value added, with its language beside it (Req 3.33). */
    .value-language {
      display: flex;
      gap: 6px;
      min-width: 0;
    }
    .value-language > .new-value,
    .value-language > .suggested-value {
      flex: 1;
      min-width: 0;
    }
    .new-language,
    .suggested-language {
      flex: 0 0 6.5em;
      min-width: 0;
      box-sizing: border-box;
      padding: 4px 6px;
      border: 1px solid #ccc;
      border-radius: 3px;
      font: inherit;
      font-size: 13px;
    }
    .new-language:focus,
    .suggested-language:focus {
      outline: none;
      border-color: #1a73e8;
    }
    .new-language:invalid,
    .suggested-language:invalid {
      border-color: #c5221f;
    }

    /* Several selected (Req 3.34): what a change applies to, and a property that differs among them. */
    .shared-note {
      max-width: 820px;
      box-sizing: border-box;
      padding: 6px 12px 2px;
      font-size: 12px;
      color: #5f6368;
    }
    .differing-value::placeholder {
      font-style: italic;
    }

    /* Above the list: the filter, how many it leaves, and *Show IRIs*. */
    .list-bar {
      display: flex;
      align-items: center;
      gap: 12px;
      max-width: 820px;
      box-sizing: border-box;
      padding: 4px 12px 6px;
      font-size: 12px;
      color: #5f6368;
    }
    .filter-properties {
      flex: 0 1 260px;
      min-width: 0;
      box-sizing: border-box;
      padding: 3px 6px;
      border: 1px solid #dadce0;
      border-radius: 4px;
      font: inherit;
      font-size: 12px;
    }
    .filter-properties:focus {
      outline: none;
      border-color: #1a73e8;
    }
    .list-iris {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      margin-left: auto;
      cursor: pointer;
    }
    .list-iris input {
      margin: 0;
    }

    /* A property's prefixed name, under its name, while *Show IRIs* is on. */
    .label-cell {
      min-width: 0;
    }
    .label-cell .curie {
      min-width: 0;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
      font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
      font-size: 10.5px;
      font-weight: normal;
      color: #80868b;
    }

    /* The switch for what other types use from vocabularies not loaded, above the rows. */
    .suggest-outside {
      display: flex;
      align-items: center;
      gap: 6px;
      max-width: 820px;
      box-sizing: border-box;
      padding: 4px 12px;
      font-size: 12px;
      color: #5f6368;
      cursor: pointer;
    }
    .suggest-outside input {
      margin: 0;
    }

    /* How many of the type have it: when the row is pointed at or in use, or its name was clicked. */
    .suggested-row .usage {
      display: none;
      flex: none;
      color: #80868b;
      font-weight: normal;
      font-size: 11px;
    }

    .suggested-row:hover .usage,
    .suggested-row:focus-within .usage,
    .suggested-row.shown .usage {
      display: inline;
    }

    .suggested-row .property-value::placeholder {
      color: #bdc1c6;
    }

    .add-bar {
      padding: 6px 12px;
    }

    .add-property {
      border: 0;
      padding: 2px 0;
      background: none;
      color: #1a73e8;
      font: inherit;
      cursor: pointer;
    }

    .add-property:hover {
      text-decoration: underline;
    }

    .add-row {
      align-items: start;
      padding: 6px 12px;
      background: #f8f9fa;
      border-top: 1px solid #f0f0f0;
      border-bottom: 1px solid #f0f0f0;
    }

    .add-row .new-value {
      min-width: 0;
      width: 100%;
      box-sizing: border-box;
    }

    .add-actions {
      display: flex;
      align-items: center;
      gap: 4px;
    }

    .add {
      border: 1px solid #dadce0;
      background: #fff;
      border-radius: 3px;
      cursor: pointer;
      font: inherit;
      padding: 3px 10px;
    }

    .cancel-add {
      border: 0;
      background: none;
      color: #80868b;
      cursor: pointer;
      font-size: 16px;
      line-height: 1;
      padding: 2px 4px;
    }

    .cancel-add:hover {
      color: #202124;
    }

    .analysis-list {
      list-style: none;
      margin: 0;
      padding: 2px 12px 6px;
    }

    .analysis-list li,
    .analysis-row {
      display: flex;
      gap: 6px;
      padding: 2px 0;
    }

    .analysis-row {
      padding: 2px 12px;
    }

    .analysis-list a,
    .analysis-row a {
      color: #1a73e8;
      text-decoration: none;
    }

    .dir {
      color: #80868b;
      width: 12px;
    }

    .derivation {
      display: flex;
      flex-direction: column;
      gap: 4px;
      font-size: 12px;
    }
    .derivation .confirm-derivation {
      align-self: flex-start;
      margin-top: 2px;
    }
    .line-note {
      margin: 8px 0;
      font-size: 12px;
      color: var(--la-text-muted, #5f6368);
    }

    /* A view reference's *Opens*: the view's name, then Open and Change…; the list of views under them. */
    .opens {
      display: flex;
      align-items: center;
      gap: 6px;
      min-width: 0;
    }
    .opens-view {
      flex: 1 1 auto;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .opens-view.muted {
      padding: 0;
    }
    .opens-row named-picker {
      margin-top: 4px;
    }
    /* What it shows without a value of its own — a view reference's view's name — greyed until one is typed. */
    .property-value.inherited {
      color: #80868b;
    }
    .referenced-from .analysis-list {
      padding: 0;
    }

    /* The Appearance tab's fields: lookFieldStyles (look-fields.ts), which the panel's styles begin with. */

    .figure-choices {
      display: flex;
      flex-wrap: wrap;
      gap: 12px;
      padding: 10px 12px;
    }

    .figure-choice {
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 4px;
      width: 112px;
      padding: 8px 6px 6px;
      border: 1px solid #dadce0;
      border-radius: 4px;
      background: #fff;
      font: inherit;
      font-size: 12px;
      cursor: pointer;
    }

    .figure-choice[aria-checked='true'] {
      border-color: #1a73e8;
      background: #e8f0fe;
    }

    .figure-choice svg {
      width: 80px;
      height: 48px;
    }

    .figure-choice .muted-note {
      color: #80868b;
    }

    .figure-footer {
      padding: 0 12px;
    }

    /* Where an icon's name goes, under the figures: the Appearance tab's row (Req 2.14). */
    .figure-text {
      padding-top: 0;
    }

    .figure-own-picture {
      margin: 10px 12px 0;
      color: #5f6368;
      font-size: 12px;
    }

    /* Names by presentation: one field a context. */
    .context-name-list {
      list-style: none;
      margin: 0;
      padding: 0;
      display: grid;
      gap: 4px;
    }

    .context-name {
      display: grid;
      grid-template-columns: minmax(120px, 200px) minmax(0, 1fr);
      gap: 8px;
      align-items: center;
    }

    .context-name[data-active='true'] .context-label,
    .context-picture[data-active='true'] .context-label,
    .concept-look[data-active='true'] .context-label {
      font-weight: 600;
    }

    .context-picture {
      display: grid;
      grid-template-columns: minmax(120px, 200px) minmax(0, 1fr);
      gap: 8px;
      align-items: center;
    }

    .context-picture-controls {
      display: flex;
      align-items: center;
      gap: 6px;
      min-width: 0;
    }

    .context-picture-controls .property-value {
      flex: 1;
      min-width: 0;
    }

    .context-picture-thumb {
      width: 24px;
      height: 24px;
      object-fit: contain;
    }

    .context-label .muted {
      color: #80868b;
      font-weight: normal;
    }

    /* Names and Pictures by presentation: folded, their title and how many are set on one line. */
    .presentation-fold > summary {
      cursor: pointer;
      font-weight: 500;
      font-size: 11px;
      color: #555;
      padding: 2px 0;
    }

    .presentation-fold > summary:hover .fold-title {
      color: #1a73e8;
    }

    .presentation-fold[open] > summary {
      margin-bottom: 4px;
    }

    .presentation-fold .fold-count {
      font-weight: normal;
      color: #80868b;
    }

    /* At the foot of the Image tab: the element's own pictures, apart from its placement's; of the Appearance tab, its own looks. */
    .context-pictures,
    .concept-looks {
      padding: 6px 12px 10px;
      max-width: 736px;
      border-top: 1px solid #f0f0f0;
    }

    /* The Label tab: the expression, what it shows, and what it can say. */
    .label-tab {
      display: flex;
      flex-direction: column;
      gap: 6px;
      padding: 10px 12px;
      max-width: 736px;
    }

    .label-scope {
      margin: 0;
      font-size: 12px;
      color: #3c4043;
    }

    .label-every {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      font-size: 12px;
    }

    .label-expression {
      width: 100%;
      box-sizing: border-box;
      font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
      font-size: 12px;
    }

    .label-inherited {
      margin: 0;
      font-size: 12px;
      color: #80868b;
    }

    .label-errors {
      margin: 0;
      padding-left: 18px;
      color: #c5221f;
      font-size: 12px;
    }

    .label-preview {
      display: flex;
      gap: 8px;
      align-items: baseline;
    }

    .label-shown {
      margin: 0;
      font: inherit;
      white-space: pre-wrap;
    }

    .label-actions {
      display: flex;
      gap: 12px;
      align-items: center;
    }

    .label-help {
      font-size: 12px;
      color: #3c4043;
    }

    .label-help ul {
      margin: 4px 0 0;
      padding-left: 18px;
    }

    /* The Image tab: the picture beside its address and position, then the model's pictures. */
    .image-tab {
      display: grid;
      grid-template-columns: 128px minmax(0, 1fr);
      gap: 8px 16px;
      padding: 10px 12px;
      max-width: 736px;
    }

    .image-preview {
      display: flex;
      align-items: center;
      justify-content: center;
      width: 128px;
      height: 96px;
      border: 1px solid #dadce0;
      border-radius: 4px;
      background: #fff;
      color: #80868b;
      font-size: 12px;
      overflow: hidden;
    }

    .image-preview img {
      max-width: 100%;
      max-height: 100%;
    }

    .image-fields {
      display: flex;
      flex-direction: column;
      gap: 6px;
      min-width: 0;
    }

    .image-address {
      width: 100%;
      min-width: 0;
      box-sizing: border-box;
    }

    .image-error {
      color: #c5221f;
      font-size: 12px;
    }

    .remove-image {
      align-self: flex-start;
    }

    /* The scope bar of the Appearance, Figure and Image tabs: for the presentation chosen, or every one. */
    .look-scope-bar {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 4px 16px;
      padding: 10px 12px 0;
      max-width: 736px;
      font-size: 12px;
    }

    .look-scope {
      margin: 0;
      color: #3c4043;
    }

    .look-every,
    .look-highlight {
      display: inline-flex;
      align-items: center;
      gap: 6px;
    }

    /* Keeps the list on the same line as its box when the scope bar wraps. */
    .look-highlight-in {
      display: inline-flex;
      align-items: center;
      gap: 6px;
    }

    .look-overlay {
      max-width: 200px;
      font: inherit;
    }

    .look-edit {
      border: 0;
      padding: 1px 0;
      background: none;
      color: #1a73e8;
      font: inherit;
      cursor: pointer;
    }

    .look-edit:hover,
    .look-edit:focus-visible {
      text-decoration: underline;
    }

    .not-in-highlight {
      padding: 4px 12px 0;
      max-width: 736px;
      font-size: 12px;
    }

    .image-element-picture {
      display: flex;
      align-items: center;
      gap: 8px;
      font-size: 12px;
    }

    .image-element-picture img {
      width: 32px;
      height: 32px;
      object-fit: contain;
      border: 1px solid #dadce0;
      border-radius: 4px;
    }

    .image-draw-as .controls {
      display: flex;
      flex-wrap: wrap;
      gap: 4px 12px;
    }

    .image-draw-as label {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      font-size: 12px;
    }

    .image-file-row {
      display: flex;
      align-items: center;
      gap: 8px;
      flex-wrap: wrap;
    }

    .image-file-row .muted,
    .image-used-empty .muted {
      color: #80868b;
      font-size: 12px;
    }

    .image-used-empty p {
      margin: 4px 0 0;
    }

    .image-used {
      grid-column: 1 / -1;
    }

    .image-grid {
      display: flex;
      flex-wrap: wrap;
      gap: 6px;
      margin-top: 4px;
    }

    .image-choice {
      display: flex;
      align-items: center;
      justify-content: center;
      width: 48px;
      height: 48px;
      padding: 2px;
      border: 1px solid #dadce0;
      border-radius: 4px;
      background: #fff;
      cursor: pointer;
    }

    .image-choice[aria-pressed='true'] {
      border-color: #1a73e8;
      background: #e8f0fe;
    }

    .image-choice img {
      max-width: 100%;
      max-height: 100%;
    }

    @media (max-width: 480px) {
      .image-tab {
        grid-template-columns: minmax(0, 1fr);
      }
    }

    .appearance-notice {
      display: flex;
      align-items: center;
      gap: 12px;
      margin: 8px 12px 0;
      padding: 6px 10px;
      max-width: 736px;
      border-radius: 4px;
      background: #fef7e0;
      color: #3c4043;
      font-size: 12px;
    }

    .appearance-notice button {
      flex: none;
      font: inherit;
      border: 1px solid #dadce0;
      background: #fff;
      border-radius: 3px;
      cursor: pointer;
      padding: 2px 8px;
    }

    .appearance-footer {
      grid-column: 1 / -1;
      display: flex;
      align-items: center;
      gap: 12px;
      padding-top: 6px;
      font-size: 12px;
      color: #5f6368;
    }

    /* The Style row: the named style the selected are based on, across both columns, and what can be done with it. */
    .appearance-style {
      grid-column: 1 / -1;
      display: grid;
      grid-template-columns: 90px minmax(0, auto) 1fr;
      align-items: center;
      gap: 4px 8px;
      min-height: 28px;
      padding-bottom: 6px;
      margin-bottom: 2px;
      border-bottom: 1px solid #f1f3f4;
      font-size: 12px;
    }

    .appearance-style .controls {
      display: inline-flex;
      align-items: center;
      gap: 4px;
    }

    .appearance-style .style-choice {
      font: inherit;
      max-width: 220px;
    }

    .style-actions {
      display: inline-flex;
      flex-wrap: wrap;
      gap: 4px;
    }

    .style-actions button {
      font: inherit;
      border: 1px solid #dadce0;
      background: #fff;
      border-radius: 3px;
      cursor: pointer;
      padding: 2px 8px;
    }

    .style-actions button:hover {
      background: #f1f3f4;
    }

    @media (max-width: 480px) {
      .appearance-style {
        grid-template-columns: 90px minmax(0, 1fr);
      }

      .style-actions {
        grid-column: 1 / -1;
      }
    }

    /* An element's own look: a preview a presentation, the one open edited under them. */
    .concept-look-cells {
      display: grid;
      grid-template-columns: repeat(auto-fill, minmax(112px, 1fr));
      gap: 8px;
      padding: 6px 0 8px;
    }

    .concept-look {
      display: flex;
      flex-direction: column;
      gap: 4px;
      padding: 4px;
      border: 1px solid transparent;
      border-radius: 4px;
      background: none;
      cursor: pointer;
      font: inherit;
      font-size: 11px;
      text-align: left;
      color: #3c4043;
    }

    .concept-look:hover {
      background: #f8f9fa;
    }

    .concept-look[aria-pressed='true'] {
      border-color: #1a73e8;
      background: #e8f0fe;
    }

    .concept-look .context-label {
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }

    .concept-look-editor {
      border: 1px solid #dadce0;
      border-radius: 4px;
      background: #fafafa;
      margin-bottom: 8px;
    }

    .concept-look-editor-head {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      padding: 8px 12px 0;
      font-size: 12px;
    }

    .concept-look-same,
    .concept-look-delete {
      font: inherit;
      font-size: 12px;
      border: 1px solid #dadce0;
      background: #fff;
      border-radius: 3px;
      cursor: pointer;
      padding: 2px 8px;
    }

    .style-manage {
      align-self: center;
      color: #1a73e8;
      font-size: 12px;
    }

    .appearance-footer button {
      font: inherit;
      border: 1px solid #dadce0;
      background: #fff;
      border-radius: 3px;
      cursor: pointer;
      padding: 2px 8px;
    }

    .muted {
      padding: 2px 12px 6px;
      color: #80868b;
      font-style: italic;
    }

  `,
  ];

  /** IRI of the currently selected element or relationship. */
  @property({ type: String })
  selectedIri = '';

  /**
   * Every concept selected, the first being {@link selectedIri}, when several are (Req 3.34): the Properties tab
   * lists their properties, and a change to one is made to each of them.
   */
  @property({ attribute: false })
  selectedIris: readonly string[] = [];

  /** The other concepts selected, with their added properties ({@link selectedIris}). */
  private _others: Array<{ iri: string; entries: PropertyEntry[] }> = [];

  /** Reference to the ElementManager for propagating edits. */
  @property({ attribute: false })
  elementManager?: ElementManager;

  /** Reference to the RDF store for querying element properties. */
  @property({ attribute: false })
  rdfStore?: RdfStore;

  /** Optional SHACL shapes quads for form field generation. */
  @property({ attribute: false })
  shapesGraph?: Quad[];

  /** Kind and type shown above the properties. */
  @property({ attribute: false })
  heading?: PropertyHeading;

  /** Relationships and views of the selected concept. */
  @property({ attribute: false })
  analysis?: PropertyAnalysis;

  /**
   * The properties offered when adding one, and what typed text means as a
   * property — `model-manager/property-catalog.ts`, supplied by the host.
   */
  @property({ attribute: false })
  catalog?: {
    suggest(subjectIri: string): PropertySuggestion[];
    resolve(text: string): ResolvedProperty | undefined;
    /** Whether a property's values are resources: its value is then picked from {@link concepts}. */
    takesLinks?(iri: string): boolean;
    /** The datatype a property's vocabulary declares as its range, for a value no shape gives one (kernel KD-11). */
    datatypeOf?(iri: string): string | undefined;
    /** A property's IRI as shown, prefixed when a prefix covers it: what the list is sorted by (kernel KD-10). */
    curie?(iri: string): string;
    /** What typed text means as a property to convert a custom property to: a plain name, one in the model (kernel KD-15). */
    resolveProperty?(text: string): ResolvedProperty | undefined;
  };

  /**
   * The model's validation findings, as the Validation tab has them (Req 3.32): the selected concept's show on the
   * rows of the properties they are about, and the rest of its own at the top of the Properties tab.
   */
  @property({ attribute: false })
  findings?: readonly ValidationResult[];

  /**
   * Whether *Suggested for ‹type›* is shown (Req 3.24): a module that may be switched off (*Suggested properties*,
   * Req 3.36). Off, nothing is suggested when a concept is selected; *Add a property…* and a value's proposals still
   * ask the catalog, when they open.
   */
  @property({ type: Boolean })
  suggestions = true;

  /** The model's concepts, by name, for the value of a link added; supplied by the host. */
  @property({ attribute: false })
  concepts?: () => NamedOption[];

  /**
   * The types the selected concept can be changed to: an element's, the loaded
   * metamodels' element types grouped as in the palette; a relationship's, the
   * types its ends permit (Req 4.23). Set, the type field is a choice rather
   * than read-only.
   */
  @property({ attribute: false })
  typeChoices?: readonly TypeChoiceGroup[];

  /** Names values in the loaded data, for labelling choices; absent, choices are labelled by their IRIs. */
  @property({ attribute: false })
  nameOf?: NameOf;

  /**
   * What is selected on the canvas, for the Appearance tab: set by the host
   * for a selection made there — a placement, a line, a figure — and not for a
   * concept picked in the tree, which is the model's, not a diagram's.
   */
  @property({ attribute: false })
  appearance?: AppearanceSelection;

  /** The loaded metamodels' presentation contexts — the audiences — and the one chosen: for *Names by presentation*. */
  @property({ attribute: false })
  presentationContexts: Array<{ iri: string; label: string }> = [];

  @property({ attribute: false })
  activeContextIri = '';

  /** Whether the canvas draws the notation alone (its toolbar's *Notation only*): the Appearance tab then says so. */
  @property({ type: Boolean, attribute: false })
  notationOnly = false;

  /**
   * How a type is drawn by its notation, element or relationship — what a concept's own look shows where it sets
   * nothing; given by the host, which draws the canvas. la-gram's own defaults without it.
   */
  @property({ attribute: false })
  notationLookOf?: (typeIri: string | undefined, kind: 'element' | 'relationship') => Appearance;

  @state() private _newValue = '';

  /** The open vertical tab; remembered per browser. */
  @state() private _tab: PanelSection = storedTab();

  /** The property chosen in the add row, so its value field can follow its shape. */
  @state() private _pickedPredicate = '';

  /** Whether the row that adds a property is open (*+ Add property*); closed for another selection. */
  @state() private _adding = false;

  /** The property whose values' group has its *+ Add a value* open; none, for another selection. */
  @state() private _addingValueTo = '';

  /**
   * The row whose property is renamed or converted *Across the model*, as chosen in its details (Req 3.29, 3.35); none,
   * *Only here*.
   */
  @state() private _acrossModel = '';

  /** The property a custom property's row is to be converted to, picked in its details (Req 3.35); none, none picked. */
  @state() private _convertTo?: { key: string; iri: string; label: string };

  /** *Suggested for ‹type›* lists what other types use from vocabularies not loaded (Req 3.24); remembered per browser. */
  @state() private _suggestOutside = storedOutside();

  /** *Show IRIs*: each property's prefixed name under its name, in the list and the fold (Req 3.30); per browser. */
  @state() private _listIris = storedListIris();

  /** The Properties tab's filter, as typed (Req 3.31); emptied for another selection. */
  @state() private _filter = '';

  /** The language of a text value added (Req 3.33): a tag, or empty for none; set when the property is chosen. */
  @state() private _newLanguage = '';

  /** Each property's IRI as shown, prefixed when a prefix covers it (the catalog's `curie`): read once a listing. */
  private _curies = new Map<string, string>();

  /** How many in the model have a custom property, by its name: read once a listing, for *Across the model (n)*. */
  private _owners = new Map<string, number>();

  /** How many in the model have a value of a property, by its IRI: read once a listing, likewise (Req 3.35). */
  private _propertyOwners = new Map<string, number>();


  /** The rows whose IRIs are showing ({@link rowKey}); none, for another selection. */
  @state() private _shownIris: ReadonlySet<string> = new Set();

  /** Whether a view reference's *Change…* lists the views it can open; closed for another selection. */
  @state() private _changingReference = false;

  /** The selected concept's SHACL property shapes, by path. */
  private _shapes = new Map<string, ShaclPropertyShape>();

  // The add row's, not the picker a custom property's details convert it with.
  @query('.add-row property-picker') private _picker?: PropertyPicker;
  // The add row's value, or *+ Add a value*'s — one of them open at a time.
  @query('.add-row .new-value, .add-value-row .new-value') private _valueInput?: HTMLInputElement;
  @query('.add-row named-picker.new-value, .add-value-row named-picker.new-value') private _linkPicker?: NamedPicker;

  /** Computed property entries for the selected element. */
  @state()
  private _entries: PropertyEntry[] = [];

  /** The key of each row of {@link _entries} ({@link rowKeys}). */
  private _rowKeys: ReadonlyMap<PropertyEntry, symbol> = new Map();

  /** Whether the concept is to be read again, which waits while somebody types in a field ({@link _loadProperties}). */
  private _readLater = false;

  /**
   * Tells which field of the panel somebody is typing in (Req 3.54). Three groups of fields are saved together: a custom
   * property's new name with the choices under it, a suggested value with its language, and a further value with its
   * language.
   */
  private readonly _typing = new Typing(this, '.custom-property, .suggested-row, .add-value-row');

  /** Its provenance, shown read-only on the information tab (Req 9.16). */
  @state()
  private _provenance: ConceptProvenance = { other: [] };

  override willUpdate(changedProperties: Map<string, unknown>): void {
    const typedIn = this._typing?.field;
    if (typedIn && this._standsForAnother(typedIn, changedProperties)) this._typing.discard();
    if (changedProperties.has('selectedIri')) {
      this._shownIris = new Set();
      this._acrossModel = '';
      this._convertTo = undefined;
      this._filter = '';
      this._changingReference = false;
      this._adding = false;
      this._addingValueTo = '';
      this._pickedPredicate = '';
      this._newValue = '';
      // Another concept: none of its own looks open.
      this._conceptLookOpen = undefined;
    }
    // Another selection, or another presentation: the Label and Image tabs edit what is in force for it, not the last
    // one's choice.
    if (changedProperties.has('appearance')) {
      const previous = changedProperties.get('appearance') as AppearanceSelection | undefined;
      const before = `${previous?.targets.map((t) => t.iri).join(' ')}|${previous?.context ?? ''}`;
      if (before !== `${this.appearance?.targets.map((t) => t.iri).join(' ')}|${this.appearance?.context ?? ''}`) {
        this._labelEveryContext = undefined;
      }
      // Other drawing selected: none of its looks by presentation open.
      if (previous?.targets.map((t) => t.iri).join(' ') !== this.appearance?.targets.map((t) => t.iri).join(' ')) {
        this._drawingLookOpen = undefined;
      }
    }
    if (
      this._readLater ||
      changedProperties.has('selectedIri') ||
      changedProperties.has('selectedIris') ||
      changedProperties.has('rdfStore') ||
      changedProperties.has('shapesGraph')
    ) {
      this._loadProperties();
    }
  }

  /**
   * Whether a field stands for something else after an update: for another concept or, in the tabs that edit how a thing
   * is drawn, for another look. Text that is being typed in the field was not meant for that.
   */
  private _standsForAnother(field: HTMLElement, changed: Map<string, unknown>): boolean {
    const before = <T>(name: string, now: T): T => (changed.has(name) ? (changed.get(name) as T) : now);
    if (before('selectedIri', this.selectedIri) !== this.selectedIri) return true;
    const selected = new Set([this.selectedIri, ...(before('selectedIris', this.selectedIris) ?? [])]);
    if (this.selectedIris.some((iri) => !selected.has(iri))) return true;
    const tab = field.closest<HTMLElement>('.pane')?.dataset.tab;
    return tab !== 'info' && tab !== 'properties' && lookEdited(before('appearance', this.appearance)) !== lookEdited(this.appearance);
  }

  /**
   * Draws the panel. A browser takes the cursor out of a field that is moved in the page, as when a property's values
   * change their order. The field gets the cursor back (Req 3.54).
   */
  protected override update(changedProperties: Map<string, unknown>): void {
    const focused = this.shadowRoot?.activeElement;
    super.update(changedProperties);
    const wasMoved = focused?.isConnected && this.shadowRoot?.activeElement !== focused;
    if (wasMoved) (focused as HTMLElement).focus({ preventScroll: true });
  }

  /** Re-read the selected concept after the model changed elsewhere. */
  reload(): void {
    this._loadProperties();
    this.requestUpdate();
  }

  /** Writes to the store seen ({@link storeChanged}), and how many there had been when the concept was last read. */
  private _writes = 0;
  private _readAt = 0;
  private _staleTimer?: ReturnType<typeof setTimeout>;

  /**
   * The store was written to (Req 3.24): a value given to another concept counts, and is proposed, once read. Read
   * again once writes pause — unless a reload since, as an edit's own, has read them already.
   */
  storeChanged(): void {
    this._writes++;
    // What others of its type have may have changed: asked again at the next read.
    this._suggestionsByType = undefined;
    clearTimeout(this._staleTimer);
    this._staleTimer = setTimeout(() => {
      if (this._writes !== this._readAt && this.selectedIri) this.reload();
    }, STORE_CHANGE_SETTLE_MS);
  }

  /** The catalog's suggestions for the selected concept: asked once each time it is read ({@link _suggested}). */
  private _suggestions?: PropertySuggestion[];

  /**
   * The catalog's suggestions by the concept's types, kept until the model is written to or the catalog, the store or
   * the shapes are replaced: they are the same for every concept of those types (the kernel's KD-22), so selecting
   * another concept asks again only for types not asked about since (Req 3.24). Read at every selection, they held each
   * click on a large model for tens of milliseconds, only to count *Suggested for ‹type›*.
   */
  private _suggestionsByType?: { catalog: unknown; store: unknown; shapes: unknown; byType: Map<string, PropertySuggestion[]> };

  /**
   * The findings by focus node, indexed once from each report the Validation tab has (Req 3.32), with each one's place
   * in the report: a row's findings are its concept's few, not all of the model's searched again for every row.
   */
  private _findingsIndex?: { from: readonly ValidationResult[] | undefined; byFocus: Map<string, ValidationResult[]>; order: Map<ValidationResult, number> };

  /** Each type's property shapes, read from the shapes graph once while it stays the same. */
  private _shapesByType?: { from: Quad[]; byType: Map<string, ShaclPropertyShape[]> };
  /** The shapes that hold for whatever has a property (`sh:targetSubjectsOf`), for one shapes graph. */
  private _subjectShapes?: { from: Quad[]; shapes: ShaclPropertyShape[] };
  /** The individuals of a value class ({@link _withChoices}), read once each time the concept is. */
  private _members = new Map<string, Array<{ value: string; isIri: boolean }>>();

  /** The statements of the shapes the model holds of its own ({@link _modelShapes}), read once each time the concept is. */
  private _ownShapes?: Quad[];

  /**
   * Query the RDF store for the selected element's properties. While somebody types in one of the panel's fields, the
   * rows stay as they are: the row with the cursor would be gone, for example, if somebody else deleted its property.
   * The concept is read once the typing has ended (Req 3.54).
   */
  private _loadProperties(): void {
    this._readLater = this._typing?.field !== undefined;
    if (this._readLater) return;
    this._readAt = this._writes;
    this._suggestions = undefined;
    this._ownShapes = undefined;
    this._members = new Map();
    this._owners = new Map();
    this._propertyOwners = new Map();
    this._curies = new Map();
    if (!this.selectedIri || !this.rdfStore) {
      this._entries = [];
      this._provenance = { other: [] };
      return;
    }

    this._entries = this._readEntries(this.selectedIri, true);
    this._rowKeys = rowKeys(this._entries, this._rowKeys ?? new Map());
    // Several selected (Req 3.34): the others' added properties too, for the Properties tab.
    this._others = this._multiple()
      ? this.selectedIris
          .filter((iri) => iri !== this.selectedIri)
          .map((iri) => ({ iri, entries: this._readEntries(iri, false).filter((e) => e.custom && !e.drawn) }))
      : [];
  }

  /**
   * A concept's rows: its type, model, name and definition, then its added properties, as the add-property list
   * orders them. `main`, the concept selected first: its provenance and its type's shapes are the panel's.
   */
  private _readEntries(subject: string, main: boolean): PropertyEntry[] {
    // Query all triples where the selected IRI is the subject — but the way in
    // to each relationship it is the source of (`am4:qualifiedServing`, core's
    // `arch:hasQualifiedRelationship`): la-gram keeps it in step with the
    // relationship, as it does `rdf:reifies`, and Analysis lists the relationships.
    // Known by what it links — a relationship whose `arch:source` the concept is —
    // as well as by name, so a converter's or a mapping's own name for it is
    // left out too.
    const store = this.rdfStore!;
    const subjectNode = { value: subject, termType: 'NamedNode' } as NamedNode;
    const qualified = new Map<string, boolean>();
    const sourceOf = { value: NAMESPACES.arch + 'source', termType: 'NamedNode' } as NamedNode;
    const isPointer = (q: Quad): boolean => {
      if (q.object.termType !== 'NamedNode') return false;
      const predicate = q.predicate.value;
      if (!qualified.has(predicate)) qualified.set(predicate, isQualifiedPredicate(store, predicate));
      return qualified.get(predicate)! || store.getQuads(q.object as NamedNode, sourceOf, subjectNode).length > 0;
    };
    // Its custom properties (Req 3.28): each pair a row, by its name, not a link to it.
    const pairs = customPropertiesOf(store, subject);
    const paired = new Set(pairs.map((p) => p.iri));
    const isPair = (q: Quad) => q.predicate.value === CUSTOM_PROPERTY && paired.has(q.object.value);
    // Provenance is recorded, not edited: shown apart, read-only (Req 9.16).
    const quads = store
      .getQuads(subjectNode)
      .filter((q) => !isPointer(q) && !isPair(q) && !q.predicate.value.startsWith(NAMESPACES.prov));
    if (main) this._provenance = provenanceOf(store, subject);

    // The shapes for each of its types: the loaded metamodels', and those the model holds of its own — a profile kept
    // with the model, whose class the concept is typed with beside its type or in its place (the kernel's KReq 6.8).
    const types = quads.filter((q) => q.predicate.value === RDF_TYPE).map((q) => q.object.value);
    const loaded = this.shapesGraph;
    const own = types.length > 0 ? this._modelShapes() : [];
    // A property's own shape, which holds for whatever has it (core's `arch:approvalState`): for a value the concept
    // has and for one added. The types' come after, and win where both say something of one property.
    const shaclShapes = [
      ...(loaded ? this._heldShapes(loaded) : []),
      ...types.flatMap((type) => [
        ...(loaded ? this._shapesFor(loaded, type) : []),
        ...(own.length > 0 ? extractShaclShapes(own, type) : []),
      ]),
    ].map((shape) => this._withChoices(shape));
    if (main) this._shapes = new Map(shaclShapes.map((s) => [s.path, s]));

    // A relationship's direct statement: its predicate is a relationship type's unqualified form.
    const unqualified = { value: NAMESPACES.arch + 'unqualifiedForm', termType: 'NamedNode' } as NamedNode;
    const relationshipPredicates = new Map<string, boolean>();
    const isRelationship = (predicate: string): boolean => {
      if (!relationshipPredicates.has(predicate)) {
        const term = { value: predicate, termType: 'NamedNode' } as NamedNode;
        relationshipPredicates.set(predicate, store.getQuads(null, unqualified, term).length > 0);
      }
      return relationshipPredicates.get(predicate)!;
    };
    const read = buildPropertyEntries(quads, shaclShapes, this.nameOf).map((entry) => {
      if (entry.custom && entry.isIri && isRelationship(entry.predicate)) return { ...entry, drawn: true };
      // A property no shape constrains is edited as its range says: core's isAbstract, a boolean (kernel KD-11).
      const range = entry.custom && !entry.datatype && !entry.isIri ? this.catalog?.datatypeOf?.(entry.predicate) : undefined;
      return range ? { ...entry, datatype: range } : entry;
    });
    // A profile the concept has beside its type (Req 2.27) is a class the model declares for itself that is under no
    // class of a loaded document, as an export reads one: its row says *Profile*, after the type's. A class of the
    // model's own under a type is a kind of that type, and a class a loaded document declares is a type: *Type*.
    const isProfile = (cls: string): boolean => isOwnClass(store, cls) && typesAbove(store, cls).length === 0;
    const classes = read.filter((entry) => entry.predicate === RDF_TYPE && entry.isIri);
    const profiles = new Set(classes.filter((entry) => isProfile(entry.value)));
    // Beside its type: a concept that is of nothing else has it as its type.
    const beside = profiles.size < classes.length ? profiles : new Set<PropertyEntry>();
    const entries = [
      ...read.filter((entry) => entry.predicate === RDF_TYPE && !beside.has(entry)),
      ...[...beside].map((entry) => ({ ...entry, label: PROFILE_FIELD })),
      ...read.filter((entry) => entry.predicate !== RDF_TYPE),
    ];
    // A row for each value a pair has (the kernel's KD-42); one with no value, one row that says nothing.
    const custom: PropertyEntry[] = pairs.flatMap((p) =>
      (p.values.length > 0 ? p.values : [{ value: '' }]).map((said: CustomPropertyValue, index) => ({
        predicate: CUSTOM_PROPERTY,
        label: p.name || 'Unnamed property',
        value: said.value,
        readonly: false,
        custom: true,
        pair: p.iri,
        customName: p.name,
        ...(said.language ? { language: said.language } : {}),
        ...(said.datatype ? { valueDatatype: said.datatype } : {}),
        ...(said.currency ? { currency: said.currency } : {}),
        ...(p.values.length > 1 ? { pairIndex: index } : {}),
      })),
    );
    // The added properties as the add-property list orders them (Req 3.6, the kernel's KD-10): by prefixed name, those
    // no prefix covers after them, then by name — a custom property, all `schema:additionalProperty`, by its own — each
    // property's values together, then by value.
    // Into the listing's cache, which `_curieOf` reads too.
    const curies = this._curies;
    const shown = (e: PropertyEntry) => {
      let curie = curies.get(e.predicate);
      if (curie === undefined) curies.set(e.predicate, (curie = this.catalog?.curie?.(e.predicate) ?? e.predicate));
      return { iri: e.predicate, curie, label: e.label };
    };
    const added = [...entries.filter((e) => e.custom), ...custom].sort(
      (a, b) => compareProperties(shown(a), shown(b)) || entryKey(a).localeCompare(entryKey(b)) || a.value.localeCompare(b.value),
    );
    return [...entries.filter((e) => !e.custom), ...added];
  }

  /** Handle input change and propagate to ElementManager. */
  private _onPropertyChange(entry: PropertyEntry, newValue: string): void {
    if (entry.readonly || !this.selectedIri) return;
    // A value of another than the concept selected — a view reference's own text (VC-1).
    const subject = entry.subject ?? this.selectedIri;

    // What it shows without a value of its own — a view reference's view's name — unchanged: no edit.
    if (entry.inherited && newValue === entry.value) return;
    const emptied = newValue.trim() === '';
    if (emptied && DEFAULT_FIELDS.includes(entry.predicate) && entry.emptied !== 'blank') {
      // Emptying the definition removes it, and a figure's text, which then draws nothing; a name cannot be emptied,
      // and the field shows the name again when it is drawn ({@link keepTyped}).
      if ((entry.predicate === SKOS_DEFINITION || entry.emptied === 'removed') && entry.value !== '') this._remove(entry);
      else this.requestUpdate();
      return;
    }
    // A view reference's text emptied is written empty: drawn as nothing.
    if (emptied && entry.emptied === 'blank') newValue = '';
    // What is replaced: its own value — an empty one too, as a reference's is — not what it shows without one.
    const own = !entry.inherited && (entry.value !== '' || entry.language !== undefined);

    // Keep the value's language; text without one gets `en`, which is what the
    // Linked.Archi shapes expect of labels and definitions.
    const language = entry.language ?? (TEXT_PREDICATES.has(entry.predicate) ? 'en' : undefined);

    // A custom property's value: its pair's, replaced as plain text (Req 3.28).
    if (entry.pair) {
      this._emit<PropertyEditDetail>('property-edit', {
        elementIri: subject,
        predicate: entry.predicate,
        value: newValue,
        pair: entry.pair,
        pairValue: pairValueOf(entry),
        previous: entry.value,
        ...(entry.customName !== undefined ? { customName: entry.customName } : {}),
      });
      this._loadProperties();
      return;
    }

    const chosen = entry.choices?.find((c) => c.value === newValue);
    // Of the shape's or the range's datatype, else of the value's own: an integer edited stays one.
    const datatype = entry.datatype ?? entry.valueDatatype;
    // Propagate through ElementManager if available — the one concept's, not several selected's (Req 3.34).
    if (this.elementManager && !this._multiple()) {
      const valueTerm = (
        chosen?.isIri
          ? DataFactory.namedNode(newValue)
          : language
            ? DataFactory.literal(newValue, language)
            : datatype
              ? DataFactory.literal(newValue, DataFactory.namedNode(datatype))
              : DataFactory.literal(newValue)
      ) as unknown as Term;
      this.elementManager.updateProperty(subject, entry.predicate, valueTerm);
    }

    // Dispatch a custom event for external listeners — for each selected, when several are (Req 3.34).
    this._emit<PropertyEditDetail>('property-edit', {
      elementIri: subject,
      predicate: entry.predicate,
      value: newValue,
      ...(language ? { language } : {}),
      ...(chosen?.isIri ? { isIri: true } : !language && datatype ? { datatype } : {}),
      ...(own ? { previous: entry.value } : {}),
      ...(own && entry.language ? { previousLanguage: entry.language } : {}),
    });

    // Reload properties to reflect the change
    this._loadProperties();
  }

  /** Determine if a field should use a textarea (definition fields, long text). */
  private _isTextArea(entry: PropertyEntry): boolean {
    return entry.predicate === SKOS_DEFINITION;
  }

  /** Determine the HTML input type from SHACL datatype. */
  private _inputType(entry: { datatype?: string }): string {
    if (!entry.datatype) return 'text';
    const dt = entry.datatype;
    if (dt.endsWith('integer') || dt.endsWith('int') || dt.endsWith('double') || dt.endsWith('decimal') || dt.endsWith('float')) {
      return 'number';
    }
    if (dt.endsWith('boolean')) return 'checkbox';
    if (dt.endsWith('date')) return 'date';
    if (dt.endsWith('dateTime')) return 'datetime-local';
    return 'text';
  }

  private _emit<T>(name: string, detail: T): void {
    // The event saves what was typed. The cursor may still be in the field, as after Enter.
    this._typing?.end();
    // Several selected (Req 3.34): a property changed on the first is changed on each.
    const own = (detail as { elementIri?: string }).elementIri === this.selectedIri;
    const each = this._multiple() && own && ['property-add', 'property-edit', 'property-remove', 'property-set'].includes(name);
    const sent = each ? { ...detail, elementIris: [...this.selectedIris] } : detail;
    this.dispatchEvent(new CustomEvent<T>(name, { detail: sent, bubbles: true, composed: true }));
  }

  /** Whether several concepts are selected, the first of them {@link selectedIri} (Req 3.34). */
  private _multiple(): boolean {
    return (this.selectedIris?.length ?? 0) > 1 && this.selectedIris.includes(this.selectedIri);
  }

  private _remove(entry: PropertyEntry): void {
    if (!this.selectedIri) return;
    this._emit<PropertyChangeDetail>('property-remove', {
      elementIri: entry.subject ?? this.selectedIri,
      predicate: entry.predicate,
      value: entry.value,
      ...(entry.pair ? { pair: entry.pair, pairValue: pairValueOf(entry) } : {}),
      // Several selected: each has its own pair, found by the name and the value.
      ...(this._multiple() && entry.customName !== undefined ? { customName: entry.customName } : {}),
    });
  }

  /**
   * *Add*, or Enter in the value: the add row's property — or, *+ Add a value*'s open, that property — with the value
   * given; the row closes.
   */
  private _add(): void {
    const another = this._addingValueTo;
    const predicate = another || this._picker?.value?.iri;
    if (!this.selectedIri) return;
    if (!predicate) {
      this._picker?.focus();
      return;
    }
    // A link's value: the concept picked, or what was typed — an address, or text. A value others have: as they have it.
    const link = this._linkPicker?.choice;
    const proposal = link ? this._proposalFor(predicate, link.iri) : undefined;
    const value = this._linkPicker ? (proposal?.value ?? link?.iri ?? '') : this._newValue;
    if (value === '') {
      this._valueInput?.focus();
      return;
    }
    // Text typed takes the language field's (Req 3.33) — shown for this property — a value proposed its own.
    const typed = !proposal && !(link && !link.text);
    const shownFor = another || this._pickedPredicate;
    const language = typed && shownFor === predicate && this._languageApplies(predicate) ? this._newLanguage.trim() : undefined;
    if (language && !LANGUAGE_TAG.test(language)) {
      this.renderRoot.querySelector<HTMLInputElement>('.add-row .new-language, .add-value-row .new-language')?.focus();
      return;
    }
    this._emitAdd(predicate, value, link, proposal, language);
    this._linkPicker?.clear();
    if (another) {
      this._stopAddingValue(another);
      return;
    }
    this._picker?.clear();
    this._stopAdding();
  }

  /**
   * `property-add`: the value takes the property's shape — a chosen IRI, or a literal of its datatype, else of its
   * range's; a link's, the concept picked (`link`), or the address or text typed. A value proposed (`proposal`) is
   * added as the others have it, in its language or of its datatype, where neither the shape nor the range says.
   */
  private _emitAdd(predicate: string, value: string, link?: NamedOption, proposal?: ProposedValue, language?: string): void {
    if (!this.selectedIri) return;
    // A custom property's key (Req 3.28): its pair, the value plain text whatever was proposed.
    const customName = customNameOf(predicate);
    if (customName !== undefined) {
      this._emit<PropertyChangeDetail>('property-add', { elementIri: this.selectedIri, predicate: CUSTOM_PROPERTY, value, customName });
      return;
    }
    const shape = this._shapes.get(predicate);
    const chosen = choicesOf(shape, this.nameOf)?.find((c) => c.value === value);
    const isIri = chosen?.isIri || proposal?.isIri || (link !== undefined && !link.text);
    const datatype = this._datatypeOf(predicate);
    this._emit<PropertyChangeDetail>('property-add', {
      elementIri: this.selectedIri,
      predicate,
      value,
      ...(isIri
        ? { isIri: true }
        : language !== undefined && (!datatype || datatype === RDF_LANG_STRING)
          ? // The language field's: a tag, or `''`, none (Req 3.33).
            { language }
          : datatype
          ? { datatype }
          : proposal?.language
            ? { language: proposal.language }
            : proposal?.datatype
              ? { datatype: proposal.datatype }
              : {}),
    });
  }

  /** A property's datatype: its shape's (`sh:datatype`), else the range its vocabulary declares (Req 3.27; kernel KD-11). */
  private _datatypeOf(predicate: string): string | undefined {
    // A custom property's value is plain text (Req 3.28).
    if (!predicate || customNameOf(predicate) !== undefined) return undefined;
    return this._shapes.get(predicate)?.datatype ?? this.catalog?.datatypeOf?.(predicate);
  }

  /** Whether a property's values are resources: its shape or its vocabulary says so. */
  private _takesLinks(predicate: string): boolean {
    if (!predicate || customNameOf(predicate) !== undefined) return false;
    const shape = this._shapes.get(predicate);
    if (this._datatypeOf(predicate)) return false;
    return Boolean(shape?.links || this.catalog?.takesLinks?.(predicate));
  }

  /** A row's remove button: ×, or — in the Properties tab's list (`bin`) — a bin, named for the value it removes. */
  private _renderRemove(entry: PropertyEntry, bin = false) {
    const mark = bin ? BIN_GLYPH : '×';
    const named = `Remove ${entry.label}: ${entry.valueLabel ?? entry.value}`;
    // A value that falls back to another when taken away says to what: a view reference's text, to its view's name.
    if (entry.reset && !entry.readonly) {
      return html`<button class="remove reset" title=${entry.reset} aria-label=${named} @click=${() => this._remove(entry)}>${mark}</button>`;
    }
    // The type and the name are what make the concept what it is; the rest can
    // go — the definition by emptying it, as it stays listed anyway — and a link, shown by its name, too.
    if ((entry.readonly && !removableLink(entry)) || DEFAULT_FIELDS.includes(entry.predicate)) return nothing;
    return html`<button class="remove" title="Remove this value" aria-label=${named} @click=${() => this._remove(entry)}>${mark}</button>`;
  }

  private _renderHeading() {
    const h = this.heading;
    return html`
      <div class="panel-header">
        <span
          >${h?.kind ?? 'Properties'}${h?.annotation
            ? html`<span class="annotation" title=${`Drawn over the diagram to present it, not part of it: in ${h.annotation}`}> · annotation${h.annotationNamed ? ` in ${h.annotation}` : ''}</span>`
            : nothing}</span
        >
        ${h?.typeLabel ? html`<span class="type-chip" title=${h.typeIri ?? ''}>${h.typeLabel}</span>` : nothing}
      </div>
    `;
  }

  /**
   * Adding a property: *+ Add property*, which opens a row at the foot of the list — the property picked in the
   * name's column, its value beside it, *Add* (or Enter in the value) adding it and closing the row, × or Esc
   * leaving it — and focus back on *+ Add property*, to add the next.
   */
  private _renderAdd() {
    if (!this._adding) {
      return html`<div class="add-bar">
        <button type="button" class="add-property" @click=${() => this._startAdding()}>+ Add property</button>
      </div>`;
    }
    return html`
      <div
        class="add-row"
        @keydown=${(e: KeyboardEvent) => {
          // A picker's open list takes Esc first: closing it does not leave the row.
          if (e.key === 'Escape') this._stopAdding();
        }}
      >
        <property-picker
          .suggest=${() => this._allSuggestions()}
          .resolve=${(text: string) => this.catalog?.resolve(text)}
          .typeLabel=${this.heading?.typeLabel ?? ''}
          @property-picked=${(e: CustomEvent<{ iri: string }>) => {
            this._pickedPredicate = e.detail?.iri ?? '';
            this._newValue = '';
            this._newLanguage = this._defaultLanguage(this._pickedPredicate);
            void this.updateComplete.then(() => this._valueInput?.focus());
          }}
        ></property-picker>
        ${this._renderNewValue()}
        <span class="add-actions">
          <button type="button" class="add" @click=${() => this._add()}>Add</button>
          <button type="button" class="cancel-add" title="Cancel (Esc)" aria-label="Cancel adding a property" @click=${() => this._stopAdding()}>
            ×
          </button>
        </span>
      </div>
    `;
  }

  /** Open the row that adds a property, the picker in focus. */
  private _startAdding(): void {
    this._addingValueTo = '';
    this._newValue = '';
    this._newLanguage = '';
    this._adding = true;
    void this.updateComplete.then(() => this._picker?.focus());
  }

  /**
   * Close it — added, or left — focus back on *+ Add property*: once the key that closed it is done, or that key,
   * reaching the button, would press it and open the row again.
   */
  private _stopAdding(): void {
    this._typing?.end();
    this._adding = false;
    this._pickedPredicate = '';
    this._newValue = '';
    this._newLanguage = '';
    setTimeout(() => this.renderRoot.querySelector<HTMLButtonElement>('.add-property')?.focus(), 0);
  }

  /**
   * The add row's value field — or *+ Add a value*'s, for `predicate` — following the property's shape: a
   * choice of its `sh:in` values, true/false for a boolean; for a link, the
   * model's concepts by name (or an address or text typed); for text others
   * of the type have values of, those (Req 3.25); else text. `label` names it.
   */
  private _renderNewValue(predicate = this._pickedPredicate, label = 'Value') {
    const choices = this._addChoices(predicate);
    if (choices) {
      return html`<select
        class="property-value new-value"
        aria-label=${label}
        .value=${live(this._newValue)}
        @change=${(e: Event) => (this._newValue = (e.target as HTMLSelectElement).value)}
      >
        <option value="" ?selected=${this._newValue === ''}>Choose…</option>
        ${choices.map((c) => html`<option value=${c.value} ?selected=${c.value === this._newValue}>${c.label}</option>`)}
      </select>`;
    }
    if (this._takesLinks(predicate)) {
      return html`<named-picker
        class="new-value link-value"
        label=${label}
        group-filter
        placeholder="Search the model, or type an address or text"
        iris="toggle"
        limit="100"
        .options=${() => this._linkOptions(predicate)}
        .typed=${typedValue}
        @named-submit=${() => this._add()}
      ></named-picker>`;
    }
    const type = this._inputType({ datatype: this._datatypeOf(predicate) });
    const proposed = type === 'text' ? this._proposedOptions(predicate) : [];
    const withLanguage = (control: TemplateResult) =>
      this._languageApplies(predicate) ? html`<div class="value-language">${control}${this._renderLanguageField(label)}</div>` : control;
    if (proposed.length > 0) {
      return withLanguage(html`<named-picker
        class="new-value proposed-value"
        label=${label}
        placeholder="Type a value, or pick one others have"
        limit="100"
        .options=${() => proposed}
        .typed=${typedText}
        @named-submit=${() => this._add()}
      ></named-picker>`);
    }
    return withLanguage(html`<input
      class="property-value new-value"
      aria-label=${label}
      placeholder="Value"
      type=${type}
      .value=${this._newValue}
      @input=${(e: Event) => (this._newValue = (e.target as HTMLInputElement).value)}
      @keydown=${(e: KeyboardEvent) => {
        if (e.key !== 'Enter') return;
        e.preventDefault();
        this._add();
      }}
    />`);
  }

  /**
   * Whether a value of `predicate` added as text may be in a language (Req 3.33): text — no choice, no link, no number
   * or date, no datatype but text in a language — and no custom property's, whose value is plain text.
   */
  private _languageApplies(predicate: string): boolean {
    if (customNameOf(predicate) !== undefined || KEPT_DATES.has(predicate)) return false;
    if (this._addChoices(predicate) || this._takesLinks(predicate)) return false;
    const datatype = this._datatypeOf(predicate);
    return !datatype || datatype === RDF_LANG_STRING;
  }

  /**
   * The language field's first value for `predicate`: the language the concept's values of it have; else English for
   * documentation text (SKOS, Dublin Core) and text a shape asks a language of, as la-gram writes them; else none.
   */
  private _defaultLanguage(predicate: string): string {
    const own = this._entries.find((e) => e.predicate === predicate && !e.subject && e.language)?.language;
    if (own) return own;
    const documentation = predicate.startsWith(NAMESPACES.skos) || predicate.startsWith(NAMESPACES.dcterms);
    return documentation || this._datatypeOf(predicate) === RDF_LANG_STRING ? NAMES_LANGUAGE : '';
  }

  /** The language tags the field lists: English and the common ones, the browser's, and those of the concept's values. */
  private _languageOptions(): string[] {
    const browser = (globalThis.navigator?.languages ?? []).flatMap((tag) => [tag, tag.split('-')[0]!]);
    const own = this._entries.flatMap((e) => (e.language ? [e.language] : []));
    return [...new Set([...COMMON_LANGUAGES, ...browser, ...own].map((tag) => tag.trim()).filter((tag) => LANGUAGE_TAG.test(tag)))];
  }

  /** Beside a text value added: its language, typed or picked from the list; Enter adds, as in the value. */
  private _renderLanguageField(label: string) {
    return html`<input
        class="new-language"
        list="value-languages"
        pattern=${LANGUAGE_PATTERN}
        placeholder="Language"
        title="The value's language, as a tag: en, de, de-CH. Empty: none."
        aria-label=${`Language of ${label}`}
        autocomplete="off"
        spellcheck="false"
        .value=${live(this._newLanguage)}
        @input=${(e: Event) => (this._newLanguage = (e.target as HTMLInputElement).value)}
        @keydown=${(e: KeyboardEvent) => {
          if (e.key !== 'Enter') return;
          e.preventDefault();
          this._add();
        }}
      />`;
  }

  /** The languages the add row's and the suggestions' language fields list ({@link _languageOptions}): once a tab. */
  private _renderLanguageList() {
    return html`<datalist id="value-languages">
      ${this._languageOptions().map((tag) => html`<option value=${tag} label=${languageName(tag)}></option>`)}
    </datalist>`;
  }

  /**
   * What a property added takes when it is a choice: its shape's `sh:in` values, or true and false for a boolean — by
   * its shape or its range.
   */
  private _addChoices(predicate: string): PropertyChoice[] | undefined {
    const shape = this._shapes.get(predicate);
    return (
      choicesOf(shape, this.nameOf) ??
      (this._datatypeOf(predicate) === XSD_BOOLEAN
        ? [
            { value: 'true', label: 'true', isIri: false },
            { value: 'false', label: 'false', isIri: false },
          ]
        : undefined)
    );
  }

  /** The open vertical tab. */
  get activeTab(): PanelSection {
    return this._tab ?? 'info';
  }

  /** Open a vertical tab; the choice is kept for other selections and reloads. */
  selectTab(id: PanelSection): void {
    this._tab = id;
    try {
      globalThis.localStorage?.setItem(TAB_KEY, id);
    } catch {
      /* not remembered: fine */
    }
  }

  /** Up/Down move between the vertical tabs, as in any tab list. */
  private _onTabKey(e: KeyboardEvent, tabs: PanelSection[]): void {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    e.preventDefault();
    const at = tabs.indexOf(this.activeTab);
    const next = tabs[(at + (e.key === 'ArrowDown' ? 1 : tabs.length - 1)) % tabs.length];
    this.selectTab(next);
    this.updateComplete.then(() =>
      (this.renderRoot.querySelector(`.vtab[data-tab="${next}"]`) as HTMLElement | null)?.focus(),
    );
  }

  /** The relationships (or, for a relationship, its ends). */
  private _renderRelationships() {
    const a = this.analysis;
    if (!a) return nothing;
    const go = (iri: string) => this._emit('panel-navigate', { iri });
    return html`
      ${a.ends
        ? html`<div class="analysis-row">
            <a href="#" @click=${(e: Event) => { e.preventDefault(); go(a.ends!.sourceIri); }}>${a.ends.sourceLabel}</a>
            →
            <a href="#" @click=${(e: Event) => { e.preventDefault(); go(a.ends!.targetIri); }}>${a.ends.targetLabel}</a>
          </div>`
        : nothing}
      ${a.relationships.length > 0
        ? html`<ul class="analysis-list">
            ${a.relationships.map(
              (r) => html`<li>
                <span class="dir">${r.direction === 'out' ? '→' : '←'}</span>
                <a href="#" title=${r.iri} @click=${(e: Event) => { e.preventDefault(); go(r.iri); }}>${r.typeLabel}</a>
                <a href="#" title=${r.otherIri} @click=${(e: Event) => { e.preventDefault(); go(r.otherIri); }}>${r.otherLabel}</a>
              </li>`,
            )}
          </ul>`
        : a.ends
          ? nothing
          : html`<div class="muted">No relationships.</div>`}
    `;
  }

  /**
   * A view's link middle-clicked — *Appears in views*, *Referenced from* (Req 24.15, VT-DD-20): the view opened in a new
   * tab behind the tab in use, and not la-gram in another browser tab, as the link's `#` would.
   */
  private _openBehind(e: MouseEvent, viewIri: string): void {
    if (e.button !== 1) return;
    e.preventDefault();
    this._emit('panel-open-view', { viewIri, behind: true });
  }

  /** The views the concept is drawn in. */
  private _renderViews() {
    const a = this.analysis;
    if (!a) return nothing;
    return html`
      ${a.views.length > 0
        ? html`<ul class="analysis-list">
            ${a.views.map(
              (v) => html`<li>
                <a
                  href="#"
                  @click=${(e: Event) => { e.preventDefault(); this._emit('panel-open-view', { viewIri: v.iri, iri: this.selectedIri }); }}
                  @auxclick=${(e: MouseEvent) => this._openBehind(e, v.iri)}
                  >${v.label || v.iri}</a
                >
              </li>`,
            )}
          </ul>`
        : html`<div class="muted">In no view.</div>`}
    `;
  }

  /**
   * The element's type as a choice of the loaded types, searched by name and
   * grouped as in the palette; types that share a name show their IRIs, and
   * the list's "Show IRIs" shows every one. Picking one asks the host
   * (`property-retype`); the host answers whether the type changed, and the
   * choice goes back to the current type when it did not (a cancelled warning,
   * say).
   */
  private _renderTypeChoice(entry: PropertyEntry, groups: readonly TypeChoiceGroup[]) {
    const options: NamedOption[] = groups.flatMap((group) =>
      group.elements.map((type) => ({ iri: type.iri, label: type.label, groupLabel: group.category || 'Other' })),
    );
    const current = options.find((o) => o.iri === entry.value) ?? {
      iri: entry.value,
      label: this.heading?.typeLabel ?? entry.valueLabel ?? entry.value,
    };
    const onPicked = (e: CustomEvent<NamedOption>) => {
      const picker = e.target as NamedPicker;
      const typeIri = e.detail.iri;
      if (typeIri === entry.value) return;
      this._emit('property-retype', {
        elementIri: this.selectedIri,
        typeIri,
        reply: (changed: boolean) => {
          if (!changed) picker.revert();
        },
      });
    };
    return html`
      <li class="property-row">
        ${this._renderLabel(entry)}
        <div class="type-field">
          <named-picker
            class="type-picker"
            label="Type"
            iris="toggle"
            .options=${() => options}
            .selected=${current}
            @named-picked=${onPicked}
          ></named-picker>
          <button
            type="button"
            class="type-iri"
            title="Show the type IRI"
            aria-label="Show the type IRI"
            aria-expanded=${this._irisShown(rowKey(entry)) ? 'true' : 'false'}
            @click=${() => this._toggleIris(rowKey(entry))}
          >IRI</button>
        </div>
        ${this._irisShown(rowKey(entry)) ? html`<dl class="iris"><dt>IRI</dt><dd>${iriLink(entry.value)}</dd></dl>` : nothing}
      </li>
    `;
  }

  private _irisShown(key: string): boolean {
    return this._shownIris?.has(key) ?? false;
  }

  /** Show a row's IRIs, or hide them again. */
  private _toggleIris(key: string): void {
    const shown = new Set(this._shownIris ?? []);
    if (!shown.delete(key)) shown.add(key);
    this._shownIris = shown;
  }

  /**
   * A row's name — clicked, it shows the IRIs behind the row — then whether it
   * is required, the value's language when asked for, and ×.
   */
  /**
   * A row's name — clicked, its IRIs — marked when required, with its language, and its remove button unless
   * `withRemove` is false; the first of several values, how many (`count`).
   */
  private _renderLabel(entry: PropertyEntry, withLanguage = false, withRemove = true, count = 1, curie?: string): TemplateResult {
    const isRequired = entry.minCount !== undefined && entry.minCount > 0;
    const key = rowKey(entry);
    // With *Show IRIs*, the prefixed name goes under the name, in a cell of its own (Req 3.30).
    if (curie) {
      return html`<div class="label-cell">
        ${this._renderLabel(entry, withLanguage, withRemove, count)}
        <div class="curie" title=${entry.predicate}>${curie}</div>
      </div>`;
    }
    return html`
      <div class="property-label">
        <button
          class="field-name"
          title=${entry.customName !== undefined ? 'Show the name, to rename it, and the IRIs' : 'Show the IRIs'}
          aria-expanded=${this._irisShown(key) ? 'true' : 'false'}
          @click=${() => this._toggleIris(key)}
        >${entry.label}</button>${isRequired ? html`<span class="required">*</span>` : nothing}
        ${count > 1 ? html`<span class="value-count" title=${`${count} values`}>${count}</span>` : nothing}
        ${withLanguage && entry.currency
          ? html`<span class="lang" title="Currency">${entry.currency}</span>`
          : withLanguage && entry.language && entry.language !== NAMES_LANGUAGE
            ? html`<span class="lang" title=${entry.language}>${languageName(entry.language)}</span>`
            : nothing}
        ${withRemove ? this._renderRemove(entry) : nothing}
      </div>
    `;
  }

  /**
   * A row's IRIs, once shown: the property's, and the value's when it is a link; a custom property's name and what to
   * convert it to first, a property's conversion to a custom property last (Req 3.29, 3.35).
   */
  private _renderIris(entry: PropertyEntry) {
    if (!this._irisShown(rowKey(entry))) return nothing;
    const single = !this._multiple();
    return html`<dl class="iris">
      ${entry.customName !== undefined && single ? this._renderRename(entry) : nothing}
      <dt>Property IRI</dt>
      <dd>${iriLink(entry.predicate)}</dd>
      ${entry.isIri ? html`<dt>Value IRI</dt><dd>${iriLink(entry.value)}</dd>` : nothing}
      ${entry.pair ? html`<dt>Property value IRI</dt><dd>${iriLink(entry.pair)}</dd>` : nothing}
      ${single && this._canMakeCustom(entry) ? this._renderMakeCustom(entry) : nothing}
    </dl>`;
  }

  /**
   * A custom property's name, as a field (Req 3.29); a property to make it (Req 3.35); and — when others in the model
   * have it too — where to rename or convert it: *Only here*, at first, or *Across the model (n)*. Enter, or focus
   * leaving the three, renames it; Esc puts the name back. The field takes the name only when that changes, so a choice
   * made after typing keeps what was typed.
   */
  private _renderRename(entry: PropertyEntry) {
    const name = entry.customName ?? '';
    const owners = this._ownersOf(name);
    return html`<div
      class="custom-property"
      @focusout=${(e: FocusEvent) => {
        const group = e.currentTarget as HTMLElement;
        if (e.relatedTarget instanceof Node && group.contains(e.relatedTarget)) return;
        const input = group.querySelector<HTMLInputElement>('input.rename-custom');
        if (input) this._renameCustom(entry, input);
      }}
    >
      <dt>Name</dt>
      <dd class="custom-name">
        <input
          type="text"
          class="rename-custom"
          aria-label=${`Name of the custom property ${entry.label}`}
          title=${owners > 1 ? 'Renames this property here, or across the model' : 'Renames this property: each of its values here'}
          .value=${name}
          @keydown=${(e: KeyboardEvent) => {
            const input = e.target as HTMLInputElement;
            if (e.key === 'Enter') {
              e.preventDefault();
              this._renameCustom(entry, input);
            } else if (e.key === 'Escape') {
              e.stopPropagation();
              input.value = name;
              this._typing?.end();
            }
          }}
        />
      </dd>
      <dt>Convert to</dt>
      <dd class="convert-custom">${this._renderConvert(entry)}</dd>
      ${owners > 1 ? html`<dt></dt><dd>${this._renderScope(entry, owners, `Where to rename or convert ${entry.label}`)}</dd>` : nothing}
    </div>`;
  }

  /**
   * Where a change made in a row's details applies (Req 3.29, 3.35): *Only here*, at first, or *Across the model (n)*,
   * with how many in the model have the property.
   */
  private _renderScope(entry: PropertyEntry, owners: number, label: string) {
    const key = rowKey(entry);
    const everywhere = this._acrossModel === key;
    return html`<div class="rename-scope" role="radiogroup" aria-label=${label}>
      <label
        ><input
          type="radio"
          name=${`scope ${key}`}
          value="here"
          .checked=${!everywhere}
          @change=${() => (this._acrossModel = '')}
        />Only here</label
      >
      <label title=${`Everything in the model with ${entry.label}: ${owners}`}
        ><input
          type="radio"
          name=${`scope ${key}`}
          value="everywhere"
          .checked=${everywhere}
          @change=${() => (this._acrossModel = key)}
        />Across the model (${owners})</label
      >
    </div>`;
  }

  /**
   * What a custom property is converted to (Req 3.35): a property picked — one the vocabularies declare, or one typed: a
   * prefixed name, an IRI, or a name for a new one in the model — and *Convert*, which makes each of its values that
   * property's, here or across the model as chosen.
   */
  private _renderConvert(entry: PropertyEntry) {
    const key = rowKey(entry);
    const target = this._convertTo?.key === key ? this._convertTo : undefined;
    return html`<div class="convert-row">
      <property-picker
        class="convert-picker"
        .placeholder=${'A property…'}
        .label=${`Property to convert ${entry.label} to`}
        .hint=${'Type a prefixed name such as dcterms:creator, an IRI, or a name for a new property in this model.'}
        .suggest=${() => this._allSuggestions().filter((s) => s.customName === undefined)}
        .resolve=${(text: string) => this.catalog?.resolveProperty?.(text)}
        .typeLabel=${this.heading?.typeLabel ?? ''}
        @property-picked=${(e: CustomEvent<PropertyPickedDetail>) => {
          e.stopPropagation();
          if (customNameOf(e.detail.iri) !== undefined) return;
          this._convertTo = { key, iri: e.detail.iri, label: e.detail.label };
          void this.updateComplete.then(() => (e.target as HTMLElement).closest('.convert-row')?.querySelector<HTMLButtonElement>('button.convert')?.focus());
        }}
      ></property-picker>
      <button
        type="button"
        class="convert"
        ?disabled=${!target}
        title=${target ? `Makes each value of ${entry.label} a value of ${target.label}, as it takes one` : 'Pick a property first'}
        @click=${() => this._convertCustom(entry)}
      >
        Convert
      </button>
    </div>`;
  }

  /**
   * `property-convert` (Req 3.35): the custom property `entry` is a value of made the property picked, here or across the
   * model, each value written as the add row would write one of it.
   */
  private _convertCustom(entry: PropertyEntry): void {
    const key = rowKey(entry);
    const target = this._convertTo?.key === key ? this._convertTo : undefined;
    const listed = this._entries.some((e) => e.pair === entry.pair && e.customName === entry.customName);
    if (!this.selectedIri || !target || entry.customName === undefined || !listed) return;
    const everywhere = this._acrossModel === key;
    this._convertTo = undefined;
    this._acrossModel = '';
    if (this._addingValueTo === customKey(entry.customName)) this._addingValueTo = '';
    this._emit<PropertyConvertDetail>('property-convert', {
      elementIri: this.selectedIri,
      name: entry.customName,
      predicate: target.iri,
      label: target.label,
      target: this._conversionTarget(target.iri),
      ...(everywhere ? { everywhere: true } : {}),
    });
    this._loadProperties();
  }

  /**
   * What `predicate` takes, as the add row would write a value of it (Req 3.27, 3.33): one of its shape's values, of its
   * datatype, a link, or text in the language the field would start with — what a conversion writes (the kernel's KD-15).
   */
  private _conversionTarget(predicate: string): ConversionTarget {
    const choices = choicesOf(this._shapes.get(predicate), this.nameOf);
    const datatype = this._datatypeOf(predicate);
    const language = this._languageApplies(predicate) ? this._defaultLanguage(predicate) : '';
    return {
      ...(choices ? { choices: choices.map((c) => ({ value: c.value, label: c.label, isIri: c.isIri })) } : {}),
      ...(datatype ? { datatype } : {}),
      ...(this._takesLinks(predicate) ? { links: true } : {}),
      ...(language ? { language } : {}),
    };
  }

  /**
   * Whether a row's property can be made a custom property (Req 3.35): one added — not the type, the name or the
   * definition, a date la-gram keeps, a drawn relationship's or another resource's — and no custom property already.
   */
  private _canMakeCustom(entry: PropertyEntry): boolean {
    return (
      Boolean(entry.custom) &&
      !entry.readonly &&
      !entry.drawn &&
      !entry.subject &&
      entry.customName === undefined &&
      entry.predicate !== RDF_TYPE &&
      !DEFAULT_FIELDS.includes(entry.predicate) &&
      !KEPT_DATES.has(entry.predicate)
    );
  }

  /** A property's conversion to a custom property of its name (Req 3.35), here or — others have it — across the model. */
  private _renderMakeCustom(entry: PropertyEntry) {
    const owners = this._propertyOwnersOf(entry.predicate);
    return html`<dt>Convert to</dt>
      <dd class="make-custom">
        <button
          type="button"
          class="make-custom-property"
          title=${`Makes each value of ${entry.label} a custom property named ${entry.label}: a name and a value no vocabulary declares`}
          @click=${() => this._makeCustom(entry)}
        >
          Custom property
        </button>
        ${owners > 1 ? this._renderScope(entry, owners, `Where to make ${entry.label} a custom property`) : nothing}
      </dd>`;
  }

  /** `property-make-custom` (Req 3.35): the row's property, each of its values, made a custom property of its name. */
  private _makeCustom(entry: PropertyEntry): void {
    if (!this.selectedIri || !this._canMakeCustom(entry)) return;
    const everywhere = this._acrossModel === rowKey(entry);
    this._acrossModel = '';
    if (this._addingValueTo === entry.predicate) this._addingValueTo = '';
    this._emit<PropertyMakeCustomDetail>('property-make-custom', {
      elementIri: this.selectedIri,
      predicate: entry.predicate,
      name: entry.label,
      ...(everywhere ? { everywhere: true } : {}),
    });
    this._loadProperties();
  }

  /** How many in the model have a value of `predicate` ({@link _propertyOwners}). */
  private _propertyOwnersOf(predicate: string): number {
    if (!this.rdfStore) return 0;
    let count = this._propertyOwners.get(predicate);
    if (count === undefined) this._propertyOwners.set(predicate, (count = propertyOwners(this.rdfStore, predicate).length));
    return count;
  }

  /** How many in the model have a custom property `name` ({@link _owners}). */
  private _ownersOf(name: string): number {
    if (!this.rdfStore) return 0;
    let count = this._owners.get(name);
    if (count === undefined) this._owners.set(name, (count = customPropertyOwners(this.rdfStore, name).length));
    return count;
  }

  /**
   * Rename the custom property `entry` is a value of, as its field says: each of its values on the concept selected, or
   * across the model when that is chosen (Req 3.29). Emptied, or the same, it keeps its name, and the field shows it
   * again; a row no longer listed — renamed already — renames nothing.
   */
  private _renameCustom(entry: PropertyEntry, input: HTMLInputElement): void {
    const name = entry.customName ?? '';
    const named = input.value.trim();
    const listed = this._entries.some((e) => e.pair === entry.pair && e.customName === entry.customName);
    if (!this.selectedIri || !listed) return;
    if (named === '' || named === name) {
      input.value = name;
      this._typing?.end();
      return;
    }
    const everywhere = this._acrossModel === rowKey(entry);
    if (this._addingValueTo === customKey(name)) this._addingValueTo = '';
    this._acrossModel = '';
    this._emit<PropertyRenameDetail>('property-rename', {
      elementIri: this.selectedIri,
      name,
      to: named,
      ...(everywhere ? { everywhere: true } : {}),
      ...(entry.pair ? { pair: entry.pair } : {}),
    });
    this._loadProperties();
  }

  /** The findings by focus node ({@link _findingsIndex}), indexed again when the Validation tab has another report. */
  private _findingsByFocus(): NonNullable<PropertyPanel['_findingsIndex']> {
    const findings = this.findings;
    if (!this._findingsIndex || this._findingsIndex.from !== findings) {
      const byFocus = new Map<string, ValidationResult[]>();
      const order = new Map<ValidationResult, number>();
      (findings ?? []).forEach((r, i) => {
        order.set(r, i);
        const list = byFocus.get(r.focusNode.value);
        if (list) list.push(r);
        else byFocus.set(r.focusNode.value, [r]);
      });
      this._findingsIndex = { from: findings, byFocus, order };
    }
    return this._findingsIndex;
  }

  /** The selected concept's findings ({@link findings}). */
  private _ownFindings(): ValidationResult[] {
    // Several selected: each one's findings are its own, shown when it is selected alone (Req 3.34).
    if (this._multiple()) return [];
    const iri = this.selectedIri;
    return iri ? (this._findingsByFocus().byFocus.get(iri) ?? []) : [];
  }

  /** The selected concept's findings about `predicate`. */
  private _findingsOf(predicate: string): ValidationResult[] {
    return this._ownFindings().filter((r) => findingPath(r) === predicate);
  }

  /**
   * The findings about a custom property's pair, under its row (Req 3.32): the pair's own — a shape for
   * `schema:PropertyValue` — and the concept's about `schema:additionalProperty` that name the pair as their value (the
   * kernel's KD-17).
   */
  private _pairFindings(pair: string): ValidationResult[] {
    if (this._multiple() || !this.selectedIri) return [];
    const { byFocus, order } = this._findingsByFocus();
    const own = (byFocus.get(this.selectedIri) ?? []).filter((r) => findingPath(r) === CUSTOM_PROPERTY && r.value?.value === pair);
    const its = byFocus.get(pair) ?? [];
    // In the report's order, as they come.
    return own.length === 0 ? its : its.length === 0 ? own : [...its, ...own].sort((a, b) => order.get(a)! - order.get(b)!);
  }

  /**
   * Its findings no row shows (Req 3.32): about a property it has no value of — a required one missing — or about the
   * concept as a whole; about its custom properties but none of them (a count of `schema:additionalProperty`); or about a
   * property only another resource's text stands for.
   */
  private _findingsElsewhere(): ValidationResult[] {
    const rows = new Set(this._entries.filter((e) => !e.subject && e.customName === undefined).map((e) => e.predicate));
    const pairs = new Set(this._entries.flatMap((e) => (e.pair && !e.subject ? [e.pair] : [])));
    return this._ownFindings().filter((r) => {
      const path = findingPath(r) ?? '';
      return !rows.has(path) && !(path === CUSTOM_PROPERTY && pairs.has(r.value?.value ?? ''));
    });
  }

  /** Findings under a row: each with its severity's mark and colour, and its message. */
  private _renderFindings(found: readonly ValidationResult[]) {
    if (found.length === 0) return nothing;
    return html`<div class="findings">
      ${found.map(
        (r) => html`<div class="finding ${r.severity.toLowerCase()}" title=${r.severity}>
          <span class="finding-mark" aria-label=${r.severity}>${SEVERITY_MARK[r.severity]}</span><span class="finding-message"
            >${r.message}</span
          >
        </div>`,
      )}
    </div>`;
  }

  /** At the top of the Properties tab: the findings no row shows, each by the property it is about. */
  private _renderFindingsElsewhere() {
    const found = this._findingsElsewhere();
    if (found.length === 0) return nothing;
    return html`<div class="findings findings-elsewhere">
      ${found.map((r) => {
        const path = findingPath(r);
        const name = path ? fieldName(path, this._shapes.get(path), this.nameOf) : '';
        return html`<div class="finding ${r.severity.toLowerCase()}" title=${r.severity}>
          <span class="finding-mark" aria-label=${r.severity}>${SEVERITY_MARK[r.severity]}</span
          >${name ? html`<span class="finding-property">${name}</span>` : nothing}<span class="finding-message">${r.message}</span>
        </div>`;
      })}
    </div>`;
  }

  /** A property's IRI as the list shows it: prefixed when a prefix covers it ({@link _curies}). */
  private _curieOf(predicate: string): string {
    let curie = this._curies.get(predicate);
    if (curie === undefined) this._curies.set(predicate, (curie = this.catalog?.curie?.(predicate) ?? predicate));
    return curie;
  }

  /** The filter's words, lower-cased: every one is to be found. */
  private _filterWords(): string[] {
    return this._filter.trim().toLowerCase().split(/\s+/).filter(Boolean);
  }

  /**
   * The added properties the filter leaves (Req 3.31): a property, all its values together, when its name, its IRI,
   * its prefixed name or one of its values has each word typed.
   */
  private _filtered(added: PropertyEntry[]): PropertyEntry[] {
    const words = this._filterWords();
    if (words.length === 0) return added;
    const texts = new Map<string, string[]>();
    for (const e of added) {
      const key = entryKey(e);
      texts.set(key, [...(texts.get(key) ?? [e.label, e.predicate, this._curieOf(e.predicate), e.customName ?? '']), e.value, e.valueLabel ?? '']);
    }
    const kept = new Set(
      [...texts].filter(([, t]) => {
        const text = t.join('\n').toLowerCase();
        return words.every((w) => text.includes(w));
      }).map(([key]) => key),
    );
    return added.filter((e) => kept.has(entryKey(e)));
  }

  /** Whether a suggestion has each word of the filter in its name, its IRI or its prefixed name. */
  private _suggestionMatches(s: PropertySuggestion): boolean {
    const words = this._filterWords();
    const text = [s.label, s.iri, s.curie, s.customName ?? ''].join('\n').toLowerCase();
    return words.every((w) => text.includes(w));
  }

  /**
   * Above the Properties tab's list: the filter (Req 3.31) — Esc empties it — with how many properties it leaves, and
   * *Show IRIs* (Req 3.30), remembered per browser.
   */
  private _renderListBar(total: number, shown: number) {
    return html`<div class="list-bar">
      <input
        type="search"
        class="filter-properties"
        placeholder="Filter properties"
        aria-label="Filter properties by name, IRI or value"
        .value=${live(this._filter)}
        @input=${(e: Event) => (this._filter = (e.target as HTMLInputElement).value)}
        @keydown=${(e: KeyboardEvent) => {
          if (e.key !== 'Escape' || !this._filter) return;
          e.stopPropagation();
          this._filter = '';
        }}
      />
      ${this._filterWords().length > 0 ? html`<span class="muted filter-count">${shown} of ${total}</span>` : nothing}
      <label class="list-iris" title="Each property's prefixed name — its IRI when no prefix covers it — under its name"
        ><input type="checkbox" .checked=${this._listIris} @change=${(e: Event) => this._setListIris((e.target as HTMLInputElement).checked)} />Show
        IRIs</label
      >
    </div>`;
  }

  /** *Show IRIs*: on or off, remembered per browser. */
  private _setListIris(on: boolean): void {
    this._listIris = on;
    try {
      globalThis.localStorage?.setItem(LIST_IRIS_KEY, String(on));
    } catch {
      /* not remembered: fine */
    }
  }

  /** The Properties tab: the bar, the list as the filter leaves it, *Suggested for ‹type›* and *+ Add property*. */
  private _renderPropertiesTab(added: PropertyEntry[]) {
    if (this._multiple()) return this._renderSharedTab();
    const listed = this._filtered(added);
    const filtering = this._filterWords().length > 0;
    const bar = added.length > 0 || this._suggested().length > 0 ? this._renderListBar(new Set(added.map(entryKey)).size, new Set(listed.map(entryKey)).size) : nothing;
    const list =
      listed.length > 0
        ? this._renderPropertyList(listed)
        : filtering && added.length > 0
          ? html`<div class="muted no-properties">No property matches “${this._filter.trim()}”.</div>`
          : html`<div class="muted no-properties">No properties yet.</div>`;
    return html`${this._renderFindingsElsewhere()}${bar}${list}${this._renderSuggested()}${this._renderAdd()}${this._renderLanguageList()}`;
  }

  /** A resource by its name, read-only; clicked, it shows the IRIs of its row (`key`). */
  private _renderNamed(key: string, name: string) {
    return html`<button
      class="property-value named"
      title="Show the IRI"
      aria-expanded=${this._irisShown(key) ? 'true' : 'false'}
      @click=${() => this._toggleIris(key)}
    >${name}</button>`;
  }

  /** The ID row: the concept's short identifier; clicked, its IRI. */
  /** What derived the relationship, from what — and, for a potential one not confirmed, the way to confirm it. */
  private _renderDerivation() {
    const d = this.heading?.derivation;
    if (!d) return nothing;
    const what =
      d.certainty === 'valid'
        ? 'Derived, valid: it holds, though the model does not state it'
        : d.confirmed
          ? 'Confirmed: proposed as a potential derivation, now stated in the model'
          : 'Potential: may hold, for the modeller to confirm';
    return html`
      <li class="property-row derivation-row" data-derivation=${d.certainty}>
        <div class="property-label"><span class="field-name">Derivation</span></div>
        <div class="derivation">
          <div>${what}${d.rule ? html` — <strong>${d.rule}</strong>` : nothing}</div>
          ${d.premises.length > 0
            ? html`<div class="muted">
                From
                ${d.premises.map(
                  (p, i) => html`${i > 0 ? ', ' : ''}<a
                      href="#"
                      class="premise"
                      title=${p.iri}
                      @click=${(e: Event) => {
                        e.preventDefault();
                        this._emit('panel-navigate', { iri: p.iri });
                      }}
                      >${p.label}</a
                    >`,
                )}
              </div>`
            : nothing}
          ${d.certainty === 'potential' && !d.confirmed
            ? html`<button class="confirm-derivation" @click=${() => this._emit('confirm-derivation', { iri: this.selectedIri })}>
                Confirm — state it in the model
              </button>`
            : nothing}
        </div>
      </li>
    `;
  }

  /**
   * A figure's information, or a line's from one: its text — its name, labelled
   * so. No type, definition, properties or analysis: it is drawing, not a model
   * element.
   */
  private _renderFigureText() {
    const reference = this.heading?.reference;
    if (reference) return html`<ul class="property-list">${this._renderReference(reference)}</ul>`;
    // Its own text: one read from the store — an empty one too — not the empty field every concept is given.
    const own = this._entries.find((e) => e.predicate === SKOS_PREF_LABEL && (e.value !== '' || e.language !== undefined));
    // Emptied, a figure's text goes: drawn as nothing.
    const text: PropertyEntry = {
      ...(own ?? { predicate: SKOS_PREF_LABEL, value: '', readonly: false }),
      label: 'Text',
      emptied: 'removed' as const,
    } as PropertyEntry;
    return html`<ul class="property-list">${this._renderEntry(text)}</ul>`;
  }

  /**
   * A view reference's own rows: its *Text* — written on the reference, not the view, an empty one drawing nothing;
   * with none of its own, its view's name greyed, and × takes its own away to show that name again — and *Opens*
   * (Req 3.23). Under its view's information when it is selected on the canvas (VC-1).
   */
  private _renderReference(reference: NonNullable<PropertyHeading['reference']>) {
    const own = reference.text !== undefined;
    const text: PropertyEntry = {
      predicate: SKOS_PREF_LABEL,
      label: 'Text',
      readonly: false,
      subject: reference.nodeIri,
      emptied: 'blank',
      ...(own
        ? { value: reference.text!, language: reference.textLanguage ?? '', placeholder: 'No text', reset: "Show the view's name" }
        : { value: reference.viewLabel ?? '', inherited: true }),
    };
    return html`${this._renderEntry(text)}${this._renderOpens(reference)}`;
  }

  /**
   * A view reference's *Opens* (Req 3.23): the view's name, *Open* — which says
   * so when the view is not in the model — and *Change…*, a filterable list of
   * the model's other views; the one picked is the view it opens.
   */
  private _renderOpens(reference: NonNullable<PropertyHeading['reference']>) {
    const groups: Record<ViewKind, string> = { Diagram: 'Diagrams', Catalog: 'Catalogs', Matrix: 'Matrices' };
    const options: NamedOption[] = reference.views.map((view) => ({ iri: view.iri, label: view.label, groupLabel: groups[view.kind] }));
    const onPicked = (e: CustomEvent<NamedOption>) => {
      this._changingReference = false;
      const viewIri = e.detail.iri;
      if (viewIri === reference.viewIri) return;
      this._emit<ReferenceViewChangeDetail>('reference-view-change', { nodeIri: reference.nodeIri, viewIri });
    };
    return html`
      <li class="property-row opens-row">
        <div class="property-label"><span class="field-name">Opens</span></div>
        <div class="opens">
          <span class="opens-view ${reference.viewLabel === undefined ? 'muted' : ''}" title=${reference.viewIri ?? ''}
            >${reference.viewLabel ?? 'A view not in the model'}</span
          >
          <button type="button" class="open-view" @click=${() => this._emit('reference-open', { viewIri: reference.viewIri })}>Open</button>
          <button
            type="button"
            class="change-view"
            aria-expanded=${this._changingReference ? 'true' : 'false'}
            @click=${() => {
              this._changingReference = !this._changingReference;
              if (this._changingReference) void this.updateComplete.then(() => this.renderRoot.querySelector<NamedPicker>('named-picker.reference-view')?.focus());
            }}
          >Change…</button>
        </div>
        ${this._changingReference
          ? html`<named-picker
              class="reference-view"
              label="The view it opens"
              placeholder="Search the model's views…"
              group-filter
              .options=${() => options}
              @named-picked=${onPicked}
            ></named-picker>`
          : nothing}
      </li>
    `;
  }

  /** A view's *Referenced from* (Req 3.23): the views holding a reference to it, each opening that view; none, nothing. */
  private _renderReferencedFrom() {
    const holders = this.heading?.referencedFrom;
    if (!holders || holders.length === 0) return nothing;
    return html`
      <li class="property-row wide referenced-from">
        <div class="property-label"><span class="field-name">Referenced from</span></div>
        <ul class="analysis-list">
          ${holders.map(
            (view) => html`<li>
              <a
                href="#"
                title=${view.iri}
                @click=${(e: Event) => {
                  e.preventDefault();
                  this._emit('panel-open-view', { viewIri: view.iri });
                }}
                @auxclick=${(e: MouseEvent) => this._openBehind(e, view.iri)}
                >${view.label}</a
              >
            </li>`,
          )}
        </ul>
      </li>
    `;
  }

  /**
   * The Appearance tab, row by row: fill colour and
   * gradient, fill opacity, line colour and width, line opacity and style,
   * icon colour, text alignment and position, font and font colour — the
   * fields every one selected has, each showing the first one's own value, or
   * what it is drawn with where it sets none; a value of its own can be taken
   * back to the default. With the canvas drawing the notation alone, it says
   * so, and offers to draw the look set here.
   */
  private _renderAppearance(selection: AppearanceSelection) {
    const { own, fields } = selection;
    const count = selection.targets.length;
    const ownSet = fields.filter((key) => own[key] !== undefined);
    // A highlight is drawn over the notation too: Notation only leaves out the look set on the diagram alone (AL-5).
    const notationOnly =
      this.notationOnly && selection.scope !== 'overlay' && selection.targets.some((t) => t.kind === 'element' || t.kind === 'relationship');
    return html`
      ${this._renderLookScope()} ${this._renderContextLookNotice(selection)}
      ${notationOnly
        ? html`<div class="appearance-notice" role="status">
            <span
              ><strong>Notation only</strong> is on: elements and relationships are drawn as their notation has them, without the
              look set here.</span
            >
            <button class="show-own" @click=${() => this._notationOnly(false)}>Draw the look set here</button>
          </div>`
        : nothing}
      <div class="appearance">
        ${this._renderStyleRow(selection)}
        ${renderLookFields({
          own,
          defaults: selection.defaults,
          fields,
          ...(selection.mixed ? { mixed: selection.mixed } : {}),
          ...(selection.underIcon ? { underIcon: true } : {}),
          change: (changes) => this._appearanceChange(changes),
        })}
        <div class="appearance-footer">
          ${count > 1 ? html`<span>Changes apply to the ${count} selected.</span>` : nothing}
          ${ownSet.length > 0
            ? html`<button
                class="reset-appearance"
                title="Take every value back to the default"
                @click=${() => this._appearanceChange(Object.fromEntries(ownSet.map((key) => [key, null])) as AppearanceChanges)}
              >
                Reset all
              </button>`
            : nothing}
        </div>
      </div>
    `;
  }

  /**
   * The Style row, at the top of the Appearance tab (core-vis 0.11): the named style the selected are based on, in
   * the scope edited — one of the model's style sets', or the element's own look — picked from a list, or *None*.
   * Picked, its values show — in a presentation's scope, its look for that presentation too: the selected's own values
   * for what it sets are taken away. Then what can be done: *Save as style…* the look shown; *Detach*, keeping the
   * look; for what draws one element or relationship, in the scope of every presentation and not based on it, *Save as
   * ‹name›'s look* — its own, which its other diagram elements may take; and *Manage styles…*, where the model's
   * styles are changed, renamed and deleted (*File › Settings… › Styles*). Each a `style-action`, for the host.
   */
  private _renderStyleRow(selection: AppearanceSelection) {
    const style = selection.style;
    if (!style) return nothing;
    const context = selection.scope === 'context' ? selection.context : undefined;
    const overlay = selection.scope === 'overlay' ? selection.overlay?.iri : undefined;
    const act = (action: StyleActionDetail['action'], extra: Partial<StyleActionDetail> = {}) =>
      this.dispatchEvent(
        new CustomEvent<StyleActionDetail>('style-action', {
          detail: { action, look: style.look, ...(context ? { context } : {}), ...(overlay ? { overlay } : {}), ...extra },
          bubbles: true,
          composed: true,
        }),
      );
    const sets = style.sets ?? [];
    const named = sets.flatMap((set) => set.styles);
    const saved = style.own?.saved;
    const basedOn = style.basedOn;
    const namedBase = named.find((option) => option.iri === basedOn);
    const onSaved = !!saved && basedOn === saved.iri;
    // Picked: based on it, and its values shown — the selected's own for what it sets taken away.
    const pick = (iri: string) => {
      if (!iri) {
        this._appearanceChange({ basedOn: null });
        return;
      }
      const option = [...named, ...(saved ? [saved] : [])].find((o) => o.iri === iri);
      // What it gives in the scope: for a presentation, its look there over its look for every one.
      const gives = { ...option?.look, ...(context ? option?.contextLooks?.[context] : undefined) };
      const given = selection.fields.filter((key) => gives[key] !== undefined);
      this._appearanceChange({ ...(Object.fromEntries(given.map((key) => [key, null])) as AppearanceChanges), basedOn: iri });
    };
    const ownName = style.own?.name;
    return html`<div class="appearance-style" data-field="style" data-mixed=${style.mixed ? 'true' : nothing}>
      <span class="field-label"
        >Style${style.mixed ? html`<span class="mixed" title="The selected differ here: this is the first one's">mixed</span>` : nothing}</span
      >
      <span class="controls">
        <select class="style-choice" aria-label="Style" @change=${(e: Event) => pick((e.target as HTMLSelectElement).value)}>
          <option value="" ?selected=${!basedOn}>None</option>
          ${saved && ownName
            ? html`<optgroup label="Its own"><option value=${saved.iri} ?selected=${onSaved}>${ownName}’s look</option></optgroup>`
            : nothing}
          ${sets.map(
            (set) =>
              html`<optgroup label=${set.name}>
                ${set.styles.map(
                  (option) => html`<option value=${option.iri} title=${option.definition ?? nothing} ?selected=${option.iri === basedOn}>${option.name}</option>`,
                )}
              </optgroup>`,
          )}
          ${basedOn && !namedBase && !onSaved
            ? html`<option value=${basedOn} selected>${style.basedOnName ?? 'A style this model does not have'}</option>`
            : nothing}
        </select>
        ${basedOn ? html`<button class="remove" title="Based on no style" @click=${() => this._appearanceChange({ basedOn: null })}>×</button>` : nothing}
      </span>
      <span class="style-actions">
        <button type="button" class="style-save" title="Make this look a named style the model's diagrams can use" @click=${() => act('save')}>
          Save as style…
        </button>
        ${basedOn
          ? html`<button type="button" class="style-detach" title="Keep this look, no longer following the style" @click=${() => act('detach')}>Detach</button>`
          : nothing}
        ${style.concept && ownName && !context && !onSaved
          ? html`<button
              type="button"
              class="style-save-own"
              title=${`${ownName}'s own look, in every view: its other diagram elements can take it. Its look for each presentation is at the foot of this tab`}
              @click=${() => act('save-own', { concept: style.concept! })}
            >
              Save as ${ownName}’s look
            </button>`
          : nothing}
        <a
          href="#"
          class="style-manage"
          title="The model's styles, for every presentation and for each: File › Settings… › Styles"
          @click=${(e: Event) => {
            e.preventDefault();
            act('manage', namedBase ? { style: namedBase.iri } : {});
          }}
          >Manage styles…</a
        >
      </span>
    </div>`;
  }

  /**
   * The Figure tab: what an element is drawn as — its notation's
   * own figure, the notation's other figures (a banded box, a 3D box, …), its
   * glyph over its whole box with its name under it, its shape alone — each a
   * preview to pick. The notation's is marked, and picked takes the placement's
   * own figure away. Drawn as its icon, where its name goes is under them: the
   * Appearance tab's text alignment and position, *Under the icon* among them
   * where that is where it goes when nothing says (Req 2.14).
   */
  private _renderFigureChoices(choices: FigureChoices, count: number) {
    const selection = this.appearance;
    if (selection?.scope === 'overlay') return this._renderNotInHighlight('figure');
    const iconText = selection?.icons ? (['textAlignment', 'textPosition'] as const).filter((key) => selection.fields.includes(key)) : [];
    // Inside an <svg>, fragments in SVG's namespace.
    const preview = (option: FigureChoices['options'][number]) => {
      const drawn = option.preview;
      if ('icon' in drawn) {
        // Filled in as the canvas draws it (Req 2.14): its insides under it, once the glyph has been read.
        const insides = (href: string | undefined) =>
          href ? svg`<image class="figure-icon-insides" href=${href} x="24" y="2" width="32" height="34"></image>` : nothing;
        const { iconInsides } = choices;
        return html`<svg viewBox="0 0 80 48" aria-hidden="true">
          ${iconInsides instanceof Promise ? until(iconInsides.then(insides), nothing) : insides(iconInsides)}
          <image href=${choices.iconHref} x="24" y="2" width="32" height="34"></image>
          <rect x="22" y="40" width="36" height="4" rx="1" fill="#9aa0a6"></rect>
        </svg>`;
      }
      return html`<svg viewBox="0 0 80 48" aria-hidden="true">
        <g transform="translate(4,4)">
          <path d=${drawn.outline} fill=${choices.fillColor} stroke=${choices.lineColor} stroke-dasharray=${drawn.dashed ? '4 2' : nothing}></path>
          ${drawn.details ? svg`<path d=${drawn.details} fill="none" stroke=${choices.lineColor}></path>` : nothing}
        </g>
        ${drawn.badge ? svg`<image href=${choices.iconHref} x="58" y="7" width="14" height="14"></image>` : nothing}
        <rect x="20" y="24" width="40" height="4" rx="1" fill="#9aa0a6"></rect>
      </svg>`;
    };
    return html`
      ${this._renderLookScope()}
      ${choices.selected < 0
        ? html`<p class="figure-own-picture muted">
            Drawn with its own picture or its element's in place of the notation's glyph (the Image tab). A figure
            picked here puts the glyph back.
          </p>`
        : nothing}
      <div class="figure-choices" role="radiogroup" aria-label="Figure">
        ${choices.options.map(
          (option, index) => html`<button
            type="button"
            class="figure-choice"
            role="radio"
            data-mode=${option.shapeIri ? 'alternative' : option.mode}
            data-shape=${option.shapeIri ? option.shapeIri.split(/[#/]/).pop()! : nothing}
            aria-checked=${index === choices.selected ? 'true' : 'false'}
            title=${option.label}
            @click=${() =>
              this.appearance?.scope === 'context'
                ? // For the presentation chosen: its own figure.
                  this._appearanceChange(option.changes)
                : // For every presentation — and the one chosen, its own figure and icon taken away.
                  this._appearanceChange(
                    option.changes,
                    this.appearance?.context
                      ? { clearContext: { context: this.appearance.context, keys: ['renderingMode', 'shapeType', 'iconSymbol', 'useElementPicture'] } }
                      : {},
                  )}
          >
            ${preview(option)}
            <span>${option.label}${option.notation ? html`<span class="muted-note"> (notation)</span>` : nothing}</span>
          </button>`,
        )}
      </div>
      ${selection && iconText.length > 0
        ? html`<div class="appearance figure-text" role="group" aria-label="Where its name goes">
            ${renderLookFields({
              own: selection.own,
              defaults: selection.defaults,
              fields: iconText,
              ...(selection.mixed ? { mixed: selection.mixed } : {}),
              ...(selection.underIcon ? { underIcon: true } : {}),
              change: (changes) => this._appearanceChange(changes),
            })}
          </div>`
        : nothing}
      ${count > 1 ? html`<div class="appearance-footer figure-footer"><span>Changes apply to the ${count} selected.</span></div>` : nothing}
    `;
  }

  /** Whether the Label tab edits the expression for every presentation (else the one chosen); `undefined` until toggled. */
  @state() private _labelEveryContext: boolean | undefined;

  /**
   * The Label tab: what the selected elements' labels say — text with
   * placeholders — in the presentation in use, or the same in every one; the
   * notation's shown where they say nothing of their own; what the first shows
   * now, and what cannot be read.
   */
  private _renderLabelTab(choices: LabelChoices, count: number) {
    // With no presentation chosen, the one for every presentation is all there is to edit.
    const chosen = choices.context !== undefined;
    // Editing the one for every context when it is the one in force here, or when asked to.
    const everyContext = !chosen || (this._labelEveryContext ?? (choices.forContext === undefined && choices.forEvery !== undefined));
    const text = everyContext ? choices.forEvery : choices.forContext;
    const own = choices.forContext !== undefined || choices.forEvery !== undefined;
    const change = (detail: LabelExpressionChangeDetail) =>
      this.dispatchEvent(new CustomEvent<LabelExpressionChangeDetail>('label-expression-change', { detail, bubbles: true, composed: true }));
    const contextName = choices.contextLabel ?? 'the presentation chosen';
    return html`
      <div class="label-tab">
        <p class="label-scope">
          ${!chosen
            ? html`No presentation is chosen: what the label says in <strong>every presentation</strong>. Choose one above the
                canvas to say what it says there.`
            : everyContext
              ? html`What the label says in <strong>every presentation</strong>.`
              : html`What the label says for <strong>${contextName}</strong> — the presentation chosen now.`}
        </p>
        ${chosen
          ? html`<label class="label-every">
              <input
                type="checkbox"
                .checked=${live(everyContext)}
                @change=${(e: Event) => {
                  const every = (e.target as HTMLInputElement).checked;
                  this._labelEveryContext = every;
                  // What is written moves with it: for every context, or for this one.
                  const current = (every ? choices.forContext : choices.forEvery) ?? text;
                  if (current !== undefined) change({ expression: current, everyContext: every });
                }}
              />
              The same in every presentation
            </label>`
          : nothing}
        <textarea
          class="label-expression"
          rows="4"
          aria-label="Label expression"
          placeholder=${choices.inherited ?? '{name}'}
          .value=${keepTyped(text ?? '')}
          @change=${(e: Event) => change({ expression: (e.target as HTMLTextAreaElement).value || null, everyContext })}
        ></textarea>
        ${choices.inherited !== undefined && !own
          ? html`<p class="muted label-inherited">Its notation's or the presentation's, shown above until it says its own.</p>`
          : nothing}
        ${choices.errors.length > 0
          ? html`<ul class="label-errors" role="alert">${choices.errors.map((error) => html`<li>${error}</li>`)}</ul>`
          : nothing}
        <div class="label-preview">
          <span class="field-label">Shows</span>
          <pre class="label-shown">${choices.shown}</pre>
        </div>
        <div class="label-actions">
          ${own
            ? html`<button class="label-reset" @click=${() => change({ expression: null, everyContext: true, all: true })}>
                Back to the notation's
              </button>`
            : nothing}
          ${count > 1 ? html`<span class="muted">Changes apply to the ${count} selected.</span>` : nothing}
        </div>
        <details class="label-help">
          <summary>What it can say</summary>
          <ul>
            <li><code>{name}</code> — its name for the presentation chosen; <code>{type}</code> — its type;
              <code>{skos:prefLabel}</code> — its own name, whatever the presentation</li>
            <li><code>{dcterms:creator}</code>, <code>{&lt;https://…&gt;}</code> — a property's values; a resource by its name, several joined by commas</li>
            <li><code>{am4:assignedTo/skos:prefLabel}</code> — a path; <code>{^arch:target}</code> — a property followed backwards</li>
            <li><code>{{</code> and <code>}}</code> — a brace</li>
            <li>A line whose placeholders all come to nothing is left out.</li>
          </ul>
        </details>
      </div>
    `;
  }

  /**
   * The folds that are open — *Names by presentation*, *Pictures by presentation*,
   * an element's own look, *Suggested for ‹type›*: closed at first, each kept as it is left while the app
   * is open — so it stays open from one element to the next — and closed again
   * after a reload.
   */
  @state() private _openFolds: ReadonlySet<PanelFold> = new Set();

  /**
   * A fold: its title, a note of what it holds — how many of its rows are set,
   * how many it suggests — so what is folded away is not missed, and, opened,
   * its rows.
   */
  private _renderFold(fold: PanelFold, title: string, hint: string, note: string, body: unknown) {
    return html`<details
      class="presentation-fold"
      data-fold=${fold}
      ?open=${this._openFolds.has(fold)}
      @toggle=${(e: Event) => {
        const open = (e.target as HTMLDetailsElement).open;
        if (open === this._openFolds.has(fold)) return;
        const next = new Set(this._openFolds);
        if (open) next.add(fold);
        else next.delete(fold);
        this._openFolds = next;
      }}
    >
      <summary title=${hint}><span class="fold-title">${title}</span> <span class="muted fold-count">${note}</span></summary>
      ${body}
    </details>`;
  }

  /**
   * *Names by presentation*: what an element or a relationship is called for
   * each presentation context (core 0.5.0's SKOS-XL names), each typed in its
   * own field — empty, it is called by its own name there; the context chosen
   * now marked. Folded, closed at first ({@link _renderFold}). A change is
   * `context-name-change`, for the host to write.
   */
  private _renderContextNames() {
    const kind = this.heading?.kind;
    const contexts = this.presentationContexts ?? [];
    if ((kind !== 'Element' && kind !== 'Relationship') || contexts.length === 0 || !this.rdfStore || !this.selectedIri) {
      return nothing;
    }
    const iri = this.selectedIri;
    const names = contextNamesOf(this.rdfStore, iri);
    const nameFor = (context: string) => (names.find((n) => n.context === context && n.language === 'en') ?? names.find((n) => n.context === context))?.name ?? '';
    const named = contexts.filter((context) => nameFor(context.iri) !== '').length;
    return html`<li class="property-row wide context-names">
      ${this._renderFold('names', 'Names by presentation', 'What it is called for each audience', `${named} of ${contexts.length} set`, html`<ul class="context-name-list">
        ${contexts.map(
          (context) => html`<li class="context-name" data-context=${context.iri} data-active=${context.iri === this.activeContextIri ? 'true' : nothing}>
            <span class="context-label">${context.label}${context.iri === this.activeContextIri ? html` <span class="muted">(chosen)</span>` : nothing}</span>
            <input
              class="property-value"
              aria-label=${`Name for ${context.label}`}
              placeholder="Its own name"
              .value=${keepTyped(nameFor(context.iri))}
              @change=${(e: Event) =>
                this.dispatchEvent(
                  new CustomEvent<ContextNameChangeDetail>('context-name-change', {
                    detail: { elementIri: iri, context: context.iri, name: (e.target as HTMLInputElement).value.trim() || null },
                    bubbles: true,
                    composed: true,
                  }),
                )}
            />
          </li>`,
        )}
      </ul>`)}
    </li>`;
  }

  /** Whether the element shown has *Pictures by presentation*: an element, with presentations loaded. */
  private _hasContextPictures(): boolean {
    return this.heading?.kind === 'Element' && !this.heading.figure && (this.presentationContexts ?? []).length > 0 && !!this.rdfStore && !!this.selectedIri;
  }

  /**
   * *Pictures by presentation*, at the foot of the Image tab: an element's own
   * picture for every presentation (`arch:prefVisNotation`) and one for each
   * (`arch:altVisNotation`, core 0.5.0), each an address typed or a picture
   * file kept in the model — empty, none. It is the element's, in every view;
   * the Image tab's other fields are its placement's. Drawn where a placement
   * of it is drawn as its icon. Folded, closed at first ({@link _renderFold}).
   * A change is `context-picture-change`, for the host to write.
   */
  private _renderContextPictures() {
    if (!this._hasContextPictures()) return nothing;
    const contexts = this.presentationContexts ?? [];
    const iri = this.selectedIri;
    const pictures = picturesOf(this.rdfStore!, iri);
    const send = (context: string | null, url: string | null) =>
      this.dispatchEvent(
        new CustomEvent<ContextPictureChangeDetail>('context-picture-change', { detail: { elementIri: iri, context, url }, bubbles: true, composed: true }),
      );
    const row = (context: string | null, label: string) => {
      const current = pictures.find((p) => (p.context ?? null) === context)?.url;
      const key = context ?? 'every';
      return html`<li class="context-picture" data-context=${key} data-active=${context && context === this.activeContextIri ? 'true' : nothing}>
        <span class="context-label">${label}${context && context === this.activeContextIri ? html` <span class="muted">(chosen)</span>` : nothing}</span>
        <span class="context-picture-controls">
          ${current ? html`<img class="context-picture-thumb" src=${current} alt="" />` : nothing}
          <input
            class="property-value"
            type="url"
            aria-label=${`Picture for ${label}`}
            placeholder=${context ? 'Its picture for every presentation' : 'https://… or data:image/…'}
            .value=${keepTyped(current ?? '')}
            @change=${(e: Event) => {
              const typed = (e.target as HTMLInputElement).value.trim();
              if (typed && !imageUri(typed)) {
                this._pictureError = 'An https:// address, or a data:image/… URI.';
                return;
              }
              this._pictureError = '';
              send(context, typed || null);
            }}
          />
          <button type="button" class="choose-picture" title="Keep a picture file in the model, up to ${KEPT_PICTURE_LIMIT / 1024} KB"
            @click=${(e: Event) => (e.target as HTMLElement).parentElement?.querySelector<HTMLInputElement>('.context-picture-file')?.click()}>
            Choose file…
          </button>
          <input class="context-picture-file" type="file" accept="image/*" hidden
            @change=${(e: Event) => this._keepPictureFile(e.target as HTMLInputElement, current, (uri) => send(context, uri), 'pictures')} />
        </span>
      </li>`;
    };
    const given = [null, ...contexts.map((context) => context.iri)].filter((context) => pictures.some((p) => (p.context ?? null) === context)).length;
    return html`<div class="context-pictures">
      ${this._renderFold(
        'pictures',
        'Pictures by presentation',
        "Its element's own picture for each audience, in every view",
        `${given} of ${contexts.length + 1} set`,
        html`<ul class="context-name-list">
            ${row(null, 'Every presentation')} ${contexts.map((context) => row(context.iri, context.label))}
          </ul>
          ${this._pictureError ? html`<div class="image-error" role="alert">${this._pictureError}</div>` : nothing}`,
      )}
    </div>`;
  }

  /** Whether the concept shown has a look of its own to give: an element or a relationship, read from the store. */
  private _hasConceptLooks(): boolean {
    const kind = this.heading?.kind;
    return (kind === 'Element' || kind === 'Relationship') && !this.heading?.figure && !this.heading?.line && !!this.rdfStore && !!this.selectedIri;
  }

  /** Which of the concept's own looks is open to edit: a presentation's IRI, `''` for every presentation; none, `undefined`. */
  @state() private _conceptLookOpen: string | undefined;

  /**
   * The concept's own look, at the foot of the Appearance tab — under its diagram element's look, or alone for one
   * picked in the tree (core-vis 0.11's `arch-vis:conceptStyle`): *‹name›’s look*, a style of its own, for every
   * presentation and for each, which its diagram elements take where their style is based on it (the Style row above)
   * — never drawn by itself. A preview a presentation, *Every presentation* first, one not given faded; clicked, its
   * look opens under them, with the Appearance tab's fields ({@link renderLookFields}); for a presentation, *Same as
   * every presentation* takes its look away. *Delete ‹name›’s look…* deletes it whole. Folded, closed at first
   * ({@link _renderFold}). A change is `concept-look-change`, for the host to write.
   */
  private _renderConceptLooks() {
    if (!this._hasConceptLooks()) return nothing;
    const contexts = this.presentationContexts ?? [];
    const iri = this.selectedIri;
    const store = this.rdfStore!;
    const looks = conceptLooksOf(store, iri);
    const lookFor = (context: string | null) => looks.find((l) => (l.context ?? null) === context)?.look;
    const every = lookFor(null) ?? {};
    const relationship = this.heading?.kind === 'Relationship';
    const name = modelNameOf(store, iri);
    const title = name ? `${name}’s look` : 'Its own look';
    const send = (context: string | null, detail: Pick<ConceptLookChangeDetail, 'changes' | 'remove'>) =>
      this.dispatchEvent(
        new CustomEvent<ConceptLookChangeDetail>('concept-look-change', {
          detail: { conceptIri: iri, context, ...detail },
          bubbles: true,
          composed: true,
        }),
      );
    // What a look is drawn with where it sets nothing: its notation's; for a presentation, its look for every one first.
    const notation = this.notationLookOf?.(this.heading?.typeIri, relationship ? 'relationship' : 'element') ?? {};
    const given = (look: Appearance | undefined) => !!look && Object.keys(look).length > 0;
    const open = this._conceptLookOpen;
    const openContext = open === undefined ? undefined : open || null;
    const labelOf = (context: string | null) =>
      context ? (contexts.find((c) => c.iri === context)?.label ?? context) : contexts.length > 0 ? 'Every presentation' : 'Its look';
    const cell = (context: string | null) => {
      const key = context ?? '';
      const look = lookFor(context);
      const chosen = !!context && context === this.activeContextIri;
      return html`<button
        type="button"
        class="concept-look"
        data-context=${context ?? 'every'}
        data-active=${chosen ? 'true' : nothing}
        aria-pressed=${open === key ? 'true' : 'false'}
        title=${given(look) ? `${title}, ${context ? `for ${labelOf(context)}` : 'for every presentation'}` : context ? 'As for every presentation' : 'Not given'}
        @click=${() => (this._conceptLookOpen = open === key ? undefined : key)}
      >
        <span class="context-label">${labelOf(context)}${chosen ? html` <span class="muted">(chosen)</span>` : nothing}</span>
        ${renderLookPreview(look ?? {}, context ? { ...notation, ...every } : notation, !given(look))}
      </button>`;
    };
    const editor =
      openContext === undefined
        ? nothing
        : html`<div class="concept-look-editor" data-context=${openContext ?? 'every'}>
            <div class="concept-look-editor-head">
              <strong>${title}, ${openContext ? `for ${labelOf(openContext)}` : 'for every presentation'}</strong>
              ${openContext && given(lookFor(openContext))
                ? html`<button type="button" class="concept-look-same" title="Its look for this presentation taken away" @click=${() => send(openContext, { remove: true })}>
                    Same as every presentation
                  </button>`
                : nothing}
            </div>
            <div class="appearance">
              ${renderLookFields({
                own: lookFor(openContext) ?? {},
                defaults: openContext ? { ...notation, ...every } : notation,
                fields: relationship ? APPEARANCE_FIELDS.relationship : APPEARANCE_FIELDS.element,
                change: (changes) => send(openContext, { changes }),
              })}
            </div>
          </div>`;
    const count = [null, ...contexts.map((context) => context.iri)].filter((context) => given(lookFor(context))).length;
    return html`<div class="concept-looks">
      ${this._renderFold(
        'looks',
        title,
        'Its own style, for every presentation and for each: its diagram elements take it in Style, above',
        `${count} of ${contexts.length + 1} set`,
        html`<div class="concept-look-cells">${cell(null)} ${contexts.map((context) => cell(context.iri))}</div>
          ${editor}
          ${looks.length > 0
            ? html`<button type="button" class="concept-look-delete" title="What is based on it keeps the look it has" @click=${() => send(null, { remove: true })}>
                Delete ${title}…
              </button>`
            : nothing}`,
      )}
    </div>`;
  }

  /** What was typed as a picture's address and is not one: said under the field, nothing written. */
  @state() private _imageError = '';
  /** The same, for *Pictures by presentation*, under its own fields. */
  @state() private _pictureError = '';

  /**
   * The scope the Appearance, Figure and Image tabs share — they write the same
   * style (core-vis 0.7: one for every presentation, one for each): with a
   * presentation chosen, which one a change is for, and *The same in every
   * presentation* to switch — a `look-scope-change`, for the host to read the
   * selection's look again in the other scope.
   */
  private _renderLookScope() {
    const selection = this.appearance;
    if (!selection) return nothing;
    const chosen = selection.context !== undefined;
    // The annotations' scope (AL-5): the selected's highlight, the same in every presentation.
    const highlight = selection.scope === 'overlay' && selection.overlay !== undefined;
    const every = !chosen || selection.scope !== 'context';
    const name = selection.contextLabel ?? 'the presentation chosen';
    // Drawing — a figure, a line from a note: its look for every presentation here, for each at the tab's foot (Req 3.21).
    const drawing = selection.targets.every((target) => isDrawing(target.kind));
    const scopeChange = (detail: LookScopeChangeDetail) =>
      this.dispatchEvent(new CustomEvent<LookScopeChangeDetail>('look-scope-change', { detail, bubbles: true, composed: true }));
    return html`<div class="look-scope-bar">
      <p class="look-scope">
        ${highlight
          ? html`A <strong>highlight</strong> in <strong>${selection.overlay!.name}</strong>: drawn over the look while the
              annotations are shown, the same in every presentation.`
          : drawing
            ? (this.presentationContexts ?? []).length > 0
              ? html`For <strong>every presentation</strong>. For one alone, at the foot of this tab.`
              : html`For <strong>every presentation</strong>.`
            : !chosen
              ? html`For <strong>every presentation</strong>. Choose a presentation above the canvas to set a look for it alone.`
              : every
                ? html`For <strong>every presentation</strong>.`
                : html`For <strong>${name}</strong> — the presentation chosen now.`}
      </p>
      ${chosen && !highlight && !drawing
        ? html`<label class="look-every">
            <input
              type="checkbox"
              .checked=${live(every)}
              @change=${(e: Event) => scopeChange({ everyContext: (e.target as HTMLInputElement).checked })}
            />
            The same in every presentation
          </label>`
        : nothing}
      ${selection.overlay
        ? html`<span class="look-highlight-in"><label class="look-highlight" title="A look drawn over this one only while the annotations are shown">
              <input
                type="checkbox"
                aria-label=${`Highlight in ${selection.overlay.name}`}
                .checked=${live(!!selection.overlay.highlighted)}
                @change=${(e: Event) =>
                  this.dispatchEvent(
                    new CustomEvent<HighlightToggleDetail>('highlight-toggle', {
                      detail: { on: (e.target as HTMLInputElement).checked, overlay: selection.overlay!.iri },
                      bubbles: true,
                      composed: true,
                    }),
                  )}
              />
              ${selection.overlays ? 'Highlight in' : `Highlight in ${selection.overlay.name}`}
            </label>
            ${selection.overlays
              ? html`<select
                  class="look-overlay"
                  aria-label="Highlight in"
                  title="The annotations whose highlight this is"
                  @change=${(e: Event) =>
                    this.dispatchEvent(
                      new CustomEvent<HighlightOverlayDetail>('highlight-overlay', {
                        detail: { overlay: (e.target as HTMLSelectElement).value },
                        bubbles: true,
                        composed: true,
                      }),
                    )}
                >
                  ${selection.overlays.map(
                    ({ iri, name }) => html`<option value=${iri} .selected=${live(iri === selection.overlay!.iri)}>${name}</option>`,
                  )}
                </select>`
              : nothing}</span>
            ${selection.overlay.highlighted
              ? html`<button
                  type="button"
                  class="look-edit"
                  @click=${() =>
                    scopeChange(
                      highlight
                        ? // Back to the presentation chosen, as a selection's look begins there.
                          { everyContext: !chosen }
                        : { everyContext: true, overlay: true },
                    )}
                >
                  ${highlight ? 'Edit its own look' : 'Edit the highlight'}
                </button>`
              : nothing}`
        : nothing}
    </div>`;
  }

  /**
   * The fields set the look for every presentation, and the presentation chosen has a look of its own for the first
   * one (`contextLook`): what that sets is drawn there in place of theirs — said, with a way to it: for drawing, its
   * look for that presentation opened at the tab's foot; for an element's placement or a relationship's line, the
   * scope bar's (Req 3.21).
   */
  private _renderContextLookNotice(selection: AppearanceSelection) {
    if (!selection.contextLook || selection.scope !== 'every' || !selection.context) return nothing;
    const name = selection.contextLabel ?? 'the presentation chosen';
    const whose = selection.targets.length > 1 ? 'the first one selected has' : 'it has';
    return html`<div class="appearance-notice context-look" role="status">
      <span>For <strong>${name}</strong>, the presentation chosen, ${whose} a look of its own: what that sets is drawn there in place of these.</span>
      <button type="button" class="edit-context-look" @click=${() => this._editContextLook(selection, 'drawing-looks')}>Edit it</button>
    </div>`;
  }

  /**
   * Its look, or its picture, for the presentation chosen, opened: drawing's at the tab's foot, the fold opened and
   * scrolled to; else the scope bar's scope for that presentation (`look-scope-change`).
   */
  private _editContextLook(selection: AppearanceSelection, fold: 'drawing-looks' | 'drawing-pictures'): void {
    if (!selection.byPresentation) {
      this.dispatchEvent(new CustomEvent<LookScopeChangeDetail>('look-scope-change', { detail: { everyContext: false }, bubbles: true, composed: true }));
      return;
    }
    this._openFolds = new Set([...this._openFolds, fold]);
    if (fold === 'drawing-looks') this._drawingLookOpen = selection.context;
    void this.updateComplete.then(() => {
      const target =
        fold === 'drawing-looks'
          ? this.renderRoot.querySelector<HTMLElement>('.drawing-look-editor')
          : [...this.renderRoot.querySelectorAll<HTMLElement>('.drawing-picture')]
              .find((row) => row.dataset.context === selection.context)
              ?.querySelector<HTMLElement>('input.property-value');
      target?.scrollIntoView?.({ block: 'nearest' });
      if (fold === 'drawing-pictures') target?.focus();
    });
  }

  /** Which of drawing's looks by presentation is open to edit: a presentation's IRI, `''` for every presentation; none, `undefined`. */
  @state() private _drawingLookOpen: string | undefined;

  /**
   * Drawing's look by presentation (Req 3.21), at the foot of the Appearance tab — a figure's, a line from a note's —
   * as an element's own look is (*‹name›’s look*): a preview for every presentation and for each, the chosen one
   * marked, one not given faded; clicked, its look opens under them, with the tab's fields; for a presentation, *Same
   * as every presentation* takes away what its look there sets of them. Folded, closed at first ({@link _renderFold}).
   * A change is an `appearance-change` for that presentation, or for every one, for every one selected.
   */
  private _renderDrawingLooks() {
    const selection = this.appearance;
    const by = selection?.byPresentation;
    const contexts = this.presentationContexts ?? [];
    if (!selection || !by || selection.scope === 'overlay' || contexts.length === 0) return nothing;
    const fields = selection.fields;
    // What a look sets of the tab's fields, and the style it is based on: its picture is the Image tab's.
    const setIn = (look: Appearance | undefined): AppearanceKey[] => [
      ...fields.filter((key) => look?.[key] !== undefined),
      ...(look?.basedOn ? ['basedOn' as AppearanceKey] : []),
    ];
    const lookIn = (context: string | null) => (context ? by.looks[context] : selection.own);
    const underIn = (context: string | null) => (context ? (by.under[context] ?? by.every) : selection.defaults);
    const given = (context: string | null) => setIn(lookIn(context)).length > 0;
    const open = this._drawingLookOpen;
    const openContext = open === undefined ? undefined : open || null;
    const labelOf = (context: string | null) => (context ? (contexts.find((c) => c.iri === context)?.label ?? context) : 'Every presentation');
    const send = (context: string | null, changes: AppearanceChanges) => this._appearanceChange(changes, context ? { context } : {});
    const cell = (context: string | null) => {
      const key = context ?? '';
      const chosen = !!context && context === this.activeContextIri;
      return html`<button
        type="button"
        class="concept-look drawing-look"
        data-context=${context ?? 'every'}
        data-active=${chosen ? 'true' : nothing}
        aria-pressed=${open === key ? 'true' : 'false'}
        title=${given(context) ? `Its look ${context ? `for ${labelOf(context)}` : 'for every presentation'}` : context ? 'As for every presentation' : 'Not given'}
        @click=${() => (this._drawingLookOpen = open === key ? undefined : key)}
      >
        <span class="context-label">${labelOf(context)}${chosen ? html` <span class="muted">(chosen)</span>` : nothing}</span>
        ${renderLookPreview(lookValues(lookIn(context)), underIn(context), !given(context))}
      </button>`;
    };
    const editor =
      openContext === undefined
        ? nothing
        : html`<div class="concept-look-editor drawing-look-editor" data-context=${openContext ?? 'every'}>
            <div class="concept-look-editor-head">
              <strong>Its look, ${openContext ? `for ${labelOf(openContext)}` : 'for every presentation'}</strong>
              ${openContext && given(openContext)
                ? html`<button
                    type="button"
                    class="concept-look-same drawing-look-same"
                    title="Its look for this presentation taken away: drawn as for every presentation"
                    @click=${() => send(openContext, Object.fromEntries(setIn(by.looks[openContext]).map((k) => [k, null])) as AppearanceChanges)}
                  >
                    Same as every presentation
                  </button>`
                : nothing}
            </div>
            <div class="appearance">
              ${renderLookFields({ own: lookIn(openContext) ?? {}, defaults: underIn(openContext), fields, change: (changes) => send(openContext, changes) })}
            </div>
          </div>`;
    const count = [null, ...contexts.map((context) => context.iri)].filter((context) => given(context)).length;
    const several = selection.targets.length;
    return html`<div class="concept-looks drawing-looks">
      ${this._renderFold(
        'drawing-looks',
        'Its look by presentation',
        'Its look for every presentation, and for one alone: drawn there in place of it',
        `${count} of ${contexts.length + 1} set`,
        html`<div class="concept-look-cells">${cell(null)} ${contexts.map((context) => cell(context.iri))}</div>
          ${editor}
          ${several > 1 ? html`<p class="muted">The first one's; changes apply to the ${several} selected.</p>` : nothing}`,
      )}
    </div>`;
  }

  /**
   * Drawing's picture by presentation (Req 3.21), at the foot of the Image tab — a figure's — as an element's own
   * pictures are (*Pictures by presentation*): for each presentation, an address typed or a picture file kept in the
   * model — empty, its picture for every presentation, the tab's own, above. Folded, closed at first. A change is an
   * `appearance-change` for that presentation, for every one selected.
   */
  private _renderDrawingPictures() {
    const selection = this.appearance;
    const by = selection?.byPresentation;
    const contexts = this.presentationContexts ?? [];
    if (!selection?.image || !by || selection.scope === 'overlay' || contexts.length === 0) return nothing;
    const send = (context: string, url: string | null) => this._appearanceChange({ image: url }, { context });
    const row = (context: { iri: string; label: string }) => {
      const current = by.looks[context.iri]?.image;
      const chosen = context.iri === this.activeContextIri;
      return html`<li class="context-picture drawing-picture" data-context=${context.iri} data-active=${chosen ? 'true' : nothing}>
        <span class="context-label">${context.label}${chosen ? html` <span class="muted">(chosen)</span>` : nothing}</span>
        <span class="context-picture-controls">
          ${current ? html`<img class="context-picture-thumb" src=${current} alt="" />` : nothing}
          <input
            class="property-value"
            type="url"
            aria-label=${`Picture for ${context.label}`}
            placeholder="Its picture for every presentation"
            .value=${keepTyped(current ?? '')}
            @change=${(e: Event) => {
              const typed = (e.target as HTMLInputElement).value.trim();
              if (typed && !imageUri(typed)) {
                this._pictureError = 'An https:// address, or a data:image/… URI.';
                return;
              }
              this._pictureError = '';
              if ((typed || undefined) !== current) send(context.iri, typed ? imageUri(typed)! : null);
            }}
          />
          <button type="button" class="choose-picture" title="Keep a picture file in the model, up to ${KEPT_PICTURE_LIMIT / 1024} KB"
            @click=${(e: Event) => (e.target as HTMLElement).parentElement?.querySelector<HTMLInputElement>('.context-picture-file')?.click()}>
            Choose file…
          </button>
          <input class="context-picture-file" type="file" accept="image/*" hidden
            @change=${(e: Event) => this._keepPictureFile(e.target as HTMLInputElement, current, (uri) => send(context.iri, uri), 'pictures')} />
        </span>
      </li>`;
    };
    const given = contexts.filter((context) => by.looks[context.iri]?.image).length;
    return html`<div class="context-pictures drawing-pictures">
      ${this._renderFold(
        'drawing-pictures',
        'Its picture by presentation',
        'Its picture for one audience alone, in place of the one above',
        `${given} of ${contexts.length} set`,
        html`<ul class="context-name-list">
            ${contexts.map(row)}
          </ul>
          ${this._pictureError ? html`<div class="image-error" role="alert">${this._pictureError}</div>` : nothing}`,
      )}
    </div>`;
  }

  /**
   * The Figure or the Image tab while the scope is the annotations' (AL-5): a highlight is a look laid over, its
   * colours, lines and text — the figure and the picture are the diagram's.
   */
  private _renderNotInHighlight(what: 'figure' | 'picture') {
    return html`${this._renderLookScope()}
      <p class="muted not-in-highlight">
        A highlight sets colours, lines and text, in the Appearance tab. The ${what} is the diagram's:
        <em>Edit its own look</em> to change it.
      </p>`;
  }

  /**
   * A picture file chosen with "Choose file…": kept in the model as a
   * `data:` URI — an image, no larger than {@link KEPT_PICTURE_LIMIT} — or
   * refused, said under the fields it was chosen from: the Image tab's own, or
   * *Pictures by presentation*'s (`where`).
   */
  private _keepPictureFile(
    input: HTMLInputElement,
    current: string | undefined,
    give: (uri: string) => void,
    where: 'image' | 'pictures' = 'image',
  ): void {
    const say = (message: string) => {
      if (where === 'pictures') this._pictureError = message;
      else this._imageError = message;
    };
    const file = input.files?.[0];
    // Cleared, so choosing the same file again is a change.
    input.value = '';
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      say(`${file.name} is not a picture.`);
      return;
    }
    if (file.size > KEPT_PICTURE_LIMIT) {
      say(`${file.name} is over ${KEPT_PICTURE_LIMIT / 1024} KB, too large to keep in the model: put it where it can be linked, and type its address.`);
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const uri = imageUri(typeof reader.result === 'string' ? reader.result : undefined);
      if (!uri) {
        say(`${file.name} could not be read as a picture.`);
        return;
      }
      say('');
      if (uri !== current) give(uri);
    };
    reader.onerror = () => {
      say(`${file.name} could not be read.`);
    };
    reader.readAsDataURL(file);
  }

  /**
   * The Image tab: the picture drawn in the selected — its address typed, a
   * file kept in the model, or one of the pictures the model already uses —
   * and where: inside the figure, at a position, or — an element — as the
   * figure itself, its name under it (its own `arch-vis:iconSymbol`, drawn
   * `IconCentric`); removed, none. An address that is not an http(s) URL or a
   * `data:image/…` URI is refused where it is typed.
   */
  private _renderImage(choices: ImageChoices, count: number) {
    if (this.appearance?.scope === 'overlay') return this._renderNotInHighlight('picture');
    // For the presentation chosen, or for every one — with none chosen, or for figures, for every one only.
    const chosen = choices.context !== undefined;
    // The scope the Appearance, Figure and Image tabs share (the scope bar above them).
    const everyContext = !chosen || this.appearance?.scope !== 'context';
    const scope: ImageScope = everyContext ? choices : (choices.forContext ?? { position: 'TopLeft' });
    // Drawing's picture for every presentation, its own for one at the foot (Req 3.21): the one for every presentation
    // takes nothing away there — said where that one has its own.
    const drawing = !!this.appearance?.byPresentation;
    const change = (changes: AppearanceChanges) =>
      this._appearanceChange(
        changes,
        !chosen || drawing
          ? {}
          : everyContext
            ? // So that it shows in the presentation chosen too.
              { clearContext: { context: choices.context!, keys: IMAGE_SCOPE_KEYS } }
            : { context: choices.context! },
      );
    const current = scope.image;
    // The picture *Draw it* is about: the placement's own, else its element's own (Pictures by presentation),
    // which core-vis 0.8 draws inside a box, as the figure in icon mode, or as the badge where asked.
    const elementPicture = choices.canBeFigure && !current ? choices.elementPicture : undefined;
    // Where it is drawn: inside the figure, as the figure, or as its badge.
    const drawnAs: 'inside' | 'figure' | 'badge' = current
      ? scope.asFigure
        ? 'figure'
        : scope.asBadge
          ? 'badge'
          : 'inside'
      : scope.elementAsFigure && elementPicture
        ? 'figure'
        : scope.elementAsBadge
          ? 'badge'
          : 'inside';
    // A picture given: in the figure, as it, or as its badge — its own, in place of its element's.
    const give = (uri: string) => change(drawnAs === 'inside' ? { image: uri } : { iconSymbol: uri, useElementPicture: null });
    const remove: AppearanceChanges = drawnAs === 'inside' ? { image: null, imagePosition: null } : { iconSymbol: null, renderingMode: null };
    const drawAs = (as: 'inside' | 'figure' | 'badge') => {
      if (as === drawnAs) return;
      if (current) {
        change(
          as === 'figure'
            ? { iconSymbol: current, renderingMode: 'IconCentric', shapeType: null, image: null, imagePosition: null, useElementPicture: null }
            : as === 'badge'
              ? // Its figure kept; the picture in place of its type's glyph.
                { iconSymbol: current, renderingMode: 'ShapeWithBadge', image: null, imagePosition: null, useElementPicture: null }
              : { image: current, iconSymbol: null, renderingMode: null, useElementPicture: null },
        );
        return;
      }
      if (!elementPicture) return;
      // Its element's picture: as its icon (core-vis 0.7), as its badge (0.8, followed as it changes), or inside the box.
      change(
        as === 'figure'
          ? { renderingMode: 'IconCentric', useElementPicture: null, iconSymbol: null, image: null, imagePosition: null, shapeType: null }
          : as === 'badge'
            ? { renderingMode: 'ShapeWithBadge', useElementPicture: true, iconSymbol: null }
            : { renderingMode: null, useElementPicture: null },
      );
    };
    // A picture of its own given up for its element's, drawn where its own was.
    const useElementPicture = () =>
      change(drawnAs === 'inside' ? { image: null } : drawnAs === 'badge' ? { iconSymbol: null, useElementPicture: true } : { iconSymbol: null });
    const setAddress = (input: HTMLInputElement) => {
      const typed = input.value.trim();
      if (!typed) {
        this._imageError = '';
        if (current) change(remove);
        return;
      }
      const uri = imageUri(typed);
      if (!uri) {
        this._imageError = 'An https:// address, or a data:image/… URI.';
        return;
      }
      this._imageError = '';
      if (uri !== current) give(uri);
    };
    const shown = current ?? elementPicture;
    const ownThere = drawing && chosen && !!choices.forContext?.image;
    return html`
      ${this._renderLookScope()}
      ${ownThere
        ? html`<div class="appearance-notice context-picture-notice" role="status">
            <span>For <strong>${choices.contextLabel ?? 'the presentation chosen'}</strong>, the presentation chosen, it has a picture of its own, drawn there in place of this one.</span>
            <button type="button" class="edit-context-picture" @click=${() => this._editContextLook(this.appearance!, 'drawing-pictures')}>Edit it</button>
          </div>`
        : nothing}
      <div class="image-tab">
        <div class="image-preview" data-empty=${shown ? nothing : 'true'} data-element-picture=${!current && shown ? 'true' : nothing}>
          ${shown ? html`<img src=${shown} alt="The picture drawn" />` : html`<span>No image</span>`}
          ${!current && shown ? html`<span class="muted image-whose">Its element's own picture</span>` : nothing}
        </div>
        <div class="image-fields">
          <label class="appearance-field" data-field="image">
            <span class="field-label">Address</span>
            <span class="controls">
              <input
                class="image-address"
                type="url"
                placeholder="https://… or data:image/…"
                aria-label="Picture address"
                .value=${keepTyped(current ?? '')}
                @change=${(e: Event) => setAddress(e.target as HTMLInputElement)}
              />
            </span>
          </label>
          <div class="image-file-row">
            <button
              type="button"
              class="choose-image"
              title="Keep a picture file in the model, up to ${KEPT_PICTURE_LIMIT / 1024} KB"
              @click=${() => this.renderRoot.querySelector<HTMLInputElement>('.image-file')?.click()}
            >
              Choose file…
            </button>
            <span class="muted">kept in the model, up to ${KEPT_PICTURE_LIMIT / 1024} KB</span>
            <input
              class="image-file"
              type="file"
              accept="image/*"
              hidden
              @change=${(e: Event) => this._keepPictureFile(e.target as HTMLInputElement, current, give)}
            />
          </div>
          ${this._imageError ? html`<div class="image-error" role="alert">${this._imageError}</div>` : nothing}
          ${choices.canBeFigure && choices.elementPicture && current
            ? html`<div class="image-element-picture">
                <img src=${choices.elementPicture} alt="" />
                <button type="button" class="use-element-picture" @click=${useElementPicture}>Use its element's own picture</button>
              </div>`
            : nothing}
          ${choices.canBeFigure
            ? html`<div class="appearance-field image-draw-as" data-field="drawAs" role="radiogroup" aria-label="Draw the picture">
                <span class="field-label">Draw it</span>
                <span class="controls">
                  <label
                    ><input type="radio" name="image-draw-as" value="inside" ?disabled=${!shown} .checked=${live(drawnAs === 'inside')} @change=${() => drawAs('inside')} />
                    inside the figure</label
                  >
                  <label
                    ><input type="radio" name="image-draw-as" value="figure" ?disabled=${!shown} .checked=${live(drawnAs === 'figure')} @change=${() => drawAs('figure')} />
                    as the figure, its name under it</label
                  >
                  <label
                    ><input type="radio" name="image-draw-as" value="badge" ?disabled=${!shown} .checked=${live(drawnAs === 'badge')} @change=${() => drawAs('badge')} />
                    in the badge, in place of its type's glyph</label
                  >
                </span>
              </div>`
            : nothing}
          <label class="appearance-field" data-field="imagePosition">
            <span class="field-label">Position</span>
            <span class="controls">
              <select
                aria-label="Picture position"
                ?disabled=${!shown || drawnAs !== 'inside'}
                @change=${(e: Event) => change({ imagePosition: (e.target as HTMLSelectElement).value as ImagePosition })}
              >
                ${IMAGE_POSITIONS.map(([value, name]) => html`<option value=${value} ?selected=${scope.position === value}>${name}</option>`)}
              </select>
            </span>
          </label>
          ${current ? html`<button class="remove-image" @click=${() => change(remove)}>Remove image</button>` : nothing}
        </div>
        ${choices.used.length === 0
          ? html`<div class="image-used image-used-empty">
              <span class="field-label">Pictures in this model</span>
              <p class="muted">None yet. Once an element or a figure has a picture, it is listed here, to give to others with a click.</p>
            </div>`
          : html`<div class="image-used">
              <span class="field-label">Pictures in this model</span>
              <div class="image-grid">
                ${choices.used.map(
                  (uri) => html`<button
                    type="button"
                    class="image-choice"
                    title=${uri.startsWith('data:') ? 'A picture kept in the model' : uri}
                    aria-pressed=${uri === current ? 'true' : 'false'}
                    @click=${() => {
                      this._imageError = '';
                      if (uri !== current) give(uri);
                    }}
                  >
                    <img src=${uri} alt="" />
                  </button>`,
                )}
              </div>
            </div>`}
        ${count > 1 ? html`<div class="appearance-footer"><span>Changes apply to the ${count} selected.</span></div>` : nothing}
      </div>
    `;
  }

  /** Draw the notation alone, or the look set in the view: `notation-only`, as the canvas toolbar's switch. */
  private _notationOnly(on: boolean): void {
    this.dispatchEvent(new CustomEvent<{ on: boolean }>('notation-only', { detail: { on }, bubbles: true, composed: true }));
  }

  /**
   * A value changed in the Appearance, Figure or Image tab: `appearance-change`,
   * for the host to write undoably — for the presentation chosen when the tabs
   * show its look (the scope bar), unless `scope` says otherwise.
   */
  private _appearanceChange(changes: AppearanceChanges, scope?: Omit<AppearanceChangeDetail, 'changes'>): void {
    const selection = this.appearance;
    const inScope =
      scope ??
      (selection?.scope === 'overlay' && selection.overlay
        ? { overlay: selection.overlay.iri }
        : selection?.scope === 'context' && selection.context
          ? { context: selection.context }
          : {});
    this.dispatchEvent(
      new CustomEvent<AppearanceChangeDetail>('appearance-change', { detail: { changes, ...inScope }, bubbles: true, composed: true }),
    );
  }

  private _renderId() {
    const shown = this._irisShown(ID_ROW);
    return html`
      <li class="property-row id-row">
        <div class="property-label">
          <button class="field-name" title="Show the IRI" aria-expanded=${shown ? 'true' : 'false'} @click=${() => this._toggleIris(ID_ROW)}>ID</button>
        </div>
        ${this._renderNamed(ID_ROW, localName(this.selectedIri))}
        ${shown ? html`<dl class="iris"><dt>IRI</dt><dd>${iriLink(this.selectedIri)}</dd></dl>` : nothing}
      </li>
    `;
  }

  /**
   * The provenance, read-only: when the concept was last changed, by whom and with which tool; and its other
   * PROV statements, as a converter's source. Recorded by la-gram and the converters, never edited here.
   */
  private _renderProvenance() {
    const { changed, other } = this._provenance ?? { other: [] };
    if (!changed && other.length === 0) return nothing;
    const when = (at: string) => {
      const date = new Date(at);
      return Number.isNaN(date.getTime()) ? at : date.toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' });
    };
    return html`${changed
      ? html`<li class="property-row provenance-row">
          <div class="property-label"><span class="field-name" title="Recorded by la-gram as it is edited">Last changed</span></div>
          <span class="property-value provenance" data-provenance="changed"
            >${[when(changed.at), changed.by ? `by ${changed.by}` : '', changed.tool ? `with ${changed.tool}` : '']
              .filter(Boolean)
              .join(' · ')}</span
          >
        </li>`
      : nothing}
    ${other.map(
      (o) => html`<li class="property-row provenance-row">
        <div class="property-label"><span class="field-name">${fieldName(o.predicate)}</span></div>
        <span class="property-value provenance" data-provenance=${o.predicate}>${this.nameOf?.(o.value) ?? o.value}</span>
      </li>`,
    )}`;
  }

  private _renderEntry(entry: PropertyEntry) {
    // A view reference's own text, among its view's rows, says whose it is.
    const rowClass = entry.subject ? 'property-row reference-text' : 'property-row';

    // An element's own type: a choice of the loaded types.
    if (entry.predicate === RDF_TYPE && this.typeChoices && this.typeChoices.length > 0 && entry.value === this.heading?.typeIri) {
      return this._renderTypeChoice(entry, this.typeChoices);
    }
    const kind = this._valueKind(entry);
    return html`
      <li class="${rowClass}${kind === 'textarea' ? ' wide' : ''}">
        ${this._renderLabel(entry, kind === 'field')} ${this._renderValue(entry)} ${this._renderIris(entry)}
        ${entry.subject ? nothing : this._renderFindings(this._findingsOf(entry.predicate))}
      </li>
    `;
  }

  /** How a row's value is edited: a choice of its listed values, a link by its name, a tick, a text area, or a field. */
  private _valueKind(entry: PropertyEntry): 'choice' | 'named' | 'boolean' | 'textarea' | 'field' {
    // A value from the shape's list (`sh:in`).
    if (entry.choices && !entry.readonly) return 'choice';
    // A link to another resource, read-only: its name.
    if (entry.isIri && entry.readonly) return 'named';
    // A boolean: ticked or not, saved as true/false.
    if (entry.datatype === XSD_BOOLEAN && !entry.readonly) return 'boolean';
    if (this._isTextArea(entry)) return 'textarea';
    return 'field';
  }

  /** A row's value, edited as its kind says ({@link _valueKind}); a change is `property-change`. */
  private _renderValue(entry: PropertyEntry) {
    switch (this._valueKind(entry)) {
      case 'choice': {
        const listed = entry.choices!.some((c) => c.value === entry.value);
        return html`<select
          class="property-value choice"
          @change=${(e: Event) => this._onPropertyChange(entry, (e.target as HTMLSelectElement).value)}
        >
          ${listed ? nothing : html`<option value=${entry.value} selected>${entry.valueLabel ?? entry.value}</option>`}
          ${entry.choices!.map((c) => html`<option value=${c.value} ?selected=${c.value === entry.value}>${c.label}</option>`)}
        </select>`;
      }
      case 'named':
        return this._renderNamed(rowKey(entry), entry.valueLabel ?? entry.value);
      case 'boolean':
        return html`<input
          class="property-value"
          type="checkbox"
          .checked=${live(entry.value === 'true' || entry.value === '1')}
          @change=${(e: Event) => this._onPropertyChange(entry, String((e.target as HTMLInputElement).checked))}
        />`;
      case 'textarea':
        return html`<textarea
          class="property-value"
          .value=${keepTyped(entry.value)}
          placeholder=${entry.value ? '' : (entry.placeholder ?? DEFAULT_FIELD_PLACEHOLDER[entry.predicate] ?? '')}
          ?readonly=${entry.readonly}
          @change=${(e: Event) => this._onPropertyChange(entry, (e.target as HTMLTextAreaElement).value)}
        ></textarea>`;
      case 'field':
        return html`<input
          class="property-value ${entry.inherited ? 'inherited' : ''}"
          type=${this._inputType(entry)}
          .value=${keepTyped(entry.value)}
          placeholder=${entry.value ? '' : (entry.placeholder ?? DEFAULT_FIELD_PLACEHOLDER[entry.predicate] ?? '')}
          ?readonly=${entry.readonly}
          @change=${(e: Event) => this._onPropertyChange(entry, (e.target as HTMLInputElement).value)}
        />`;
    }
  }

  /**
   * The Properties tab's list: a row a value — the property's name, its value, edited as its kind says, and at the
   * end of the row a button that removes it, shown when the row is pointed at or in use — and, for a single value
   * that may have another, + before it. A property's several values are a group (Req 3.26, DD-52): the name once,
   * with how many; the values joined by a rule; and *+ Add a value* under them. A single value whose + was clicked is
   * a group of one, its empty value under it. Each value stays a row of its own (`data-group` places it).
   */
  private _renderPropertyList(entries: PropertyEntry[]) {
    const groups: PropertyEntry[][] = [];
    for (const entry of entries) {
      const last = groups.at(-1);
      if (last && entryKey(last[0]!) === entryKey(entry)) last.push(entry);
      else groups.push([entry]);
    }
    return html`<ul class="property-list compact">
      ${this._renderRows(groups.flatMap((values) => this._rowsOf(values)))}
    </ul>`;
  }

  /** The key of a value's row ({@link rowKeys}). */
  private _keyOf(entry: PropertyEntry): unknown {
    return this._rowKeys?.get(entry) ?? rowKey(entry);
  }

  /** Draws the rows of a list. A row that was in the list before stays in the page, with the cursor in it (Req 3.54). */
  private _renderRows(rows: readonly ListRow[]) {
    return repeat(rows, (row) => row.key, (row) => row.draw());
  }

  /** One property's values: a row, or a group with *+ Add a value* ({@link _renderPropertyList}). */
  private _rowsOf(values: PropertyEntry[]): ListRow[] {
    const first = values[0]!;
    const alone = values.length === 1 && this._addingValueTo !== entryKey(first);
    const more = !alone && this._takesAnotherValue(first, values.length);
    const rows = values.map((entry, i): ListRow => {
      const place = i === 0 ? 'first' : i === values.length - 1 && !more ? 'last' : 'middle';
      return {
        key: this._keyOf(entry),
        draw: () => this._renderPropertyRow(entry, i === 0, alone ? undefined : { count: values.length, place }),
      };
    });
    return more ? [...rows, { key: `add ${entryKey(first)}`, draw: () => this._renderAddValueRow(first) }] : rows;
  }

  /**
   * Several selected (Req 3.34): their added properties, each once, in the add-property list's order. One every selected
   * concept has with the same values is `same`, listed as one concept's would be.
   */
  private _sharedProperties(): SharedProperty[] {
    const signature = (values: PropertyEntry[]) =>
      values.map((e) => `${e.isIri ? '<' : '"'}${e.language ?? ''}|${e.value}`).sort().join('\n');
    const found = new Map<string, { first: PropertyEntry; values: PropertyEntry[]; signatures: string[]; each: Set<string> }>();
    const main = this._entries.filter((e) => e.custom && !e.drawn);
    for (const entries of [main, ...this._others.map((o) => o.entries)]) {
      const groups = new Map<string, PropertyEntry[]>();
      // The dates la-gram keeps are each one's own: not made the same.
      for (const e of entries) if (!KEPT_DATES.has(e.predicate)) groups.set(entryKey(e), [...(groups.get(entryKey(e)) ?? []), e]);
      for (const [key, values] of groups) {
        const known = found.get(key) ?? { first: values[0]!, values, signatures: [], each: new Set<string>() };
        found.set(key, known);
        known.signatures.push(signature(values));
        for (const v of values) known.each.add(signature([v]));
      }
    }
    const n = this.selectedIris.length;
    const shown = (e: PropertyEntry) => ({ iri: e.predicate, curie: this._curieOf(e.predicate), label: e.label });
    return [...found]
      .map(([key, k]) => ({
        key,
        first: k.first,
        values: k.values,
        holders: k.signatures.length,
        distinct: k.each.size,
        same: k.signatures.length === n && k.signatures.every((sig) => sig === k.signatures[0]),
      }))
      .sort((a, b) => compareProperties(shown(a.first), shown(b.first)) || a.key.localeCompare(b.key));
  }

  /**
   * Several selected (Req 3.34): what is said of them, a change applying to each; the properties — one they all have
   * alike, as one concept's; one that differs, or that only some have, as a row whose value replaces it on all — the
   * filter, *Show IRIs* and *+ Add property*.
   */
  private _renderSharedTab() {
    const n = this.selectedIris.length;
    const all = this._sharedProperties();
    const entries = [...this._entries.filter((e) => e.custom && !e.drawn), ...this._others.flatMap((o) => o.entries)];
    const kept = new Set(this._filtered(entries).map(entryKey));
    const listed = all.filter((p) => kept.has(p.key));
    const filtering = this._filterWords().length > 0;
    return html`<div class="shared-note">Properties of the ${n} selected: a change applies to every one of them.</div>
      ${all.length > 0 ? this._renderListBar(all.length, listed.length) : nothing}
      ${listed.length > 0
        ? html`<ul class="property-list compact">
            ${this._renderRows(
              listed.flatMap((p) => (p.same ? this._rowsOf(p.values) : [{ key: p.key, draw: () => this._renderDifferingRow(p, n) }])),
            )}
          </ul>`
        : html`<div class="muted no-properties">
            ${filtering && all.length > 0 ? `No property matches “${this._filter.trim()}”.` : 'None of them has a property yet.'}
          </div>`}
      ${this._renderAdd()}${this._renderLanguageList()}`;
  }

  /**
   * A property whose values differ among those selected, or that only some have (Req 3.34): its name, how many have
   * it, and an empty value — a choice of its values when it has them — whose value replaces it on every one; its bin
   * takes it from every one.
   */
  private _renderDifferingRow(p: SharedProperty, n: number) {
    const entry = p.first;
    const note = p.holders < n ? `on ${p.holders} of ${n}` : `${p.distinct} different values`;
    const choices = entry.customName === undefined ? this._addChoices(entry.predicate) : undefined;
    const set = (value: string) => {
      if (value.trim() === '') return;
      const chosen = choices?.find((c) => c.value === value);
      this._setOnEach(entry, value, chosen?.isIri);
    };
    const title = `A value here replaces ${entry.label} on every one of the ${n} selected`;
    const control = choices
      ? html`<select class="property-value differing-value" aria-label=${`${entry.label}, on every one`} title=${title}
          @change=${(e: Event) => set((e.target as HTMLSelectElement).value)}>
          <option value="" selected>Differs: ${note}</option>
          ${choices.map((c) => html`<option value=${c.value}>${c.label}</option>`)}
        </select>`
      : html`<input
          class="property-value differing-value"
          type=${this._inputType({ datatype: this._datatypeOf(entry.predicate) })}
          placeholder=${`Differs: ${note}`}
          aria-label=${`${entry.label}, on every one`}
          title=${title}
          .value=${keepTyped('')}
          @change=${(e: Event) => set((e.target as HTMLInputElement).value)}
        />`;
    return html`<li class="property-row compact-row differing-row" data-kind="field" data-predicate=${entry.predicate} data-key=${p.key}>
      ${this._renderLabel(entry, false, false, 1, this._listIris ? this._curieOf(entry.predicate) : undefined)}
      <div class="compact-value">${control}</div>
      <div class="compact-actions">
        <button
          class="remove"
          title=${`Remove ${entry.label} from every one`}
          aria-label=${`Remove ${entry.label} from the ${n} selected`}
          @click=${() => this._removeFromEach(entry)}
        >
          ${BIN_GLYPH}
        </button>
      </div>
      ${this._renderIris(entry)}
    </li>`;
  }

  /** `property-set` (Req 3.34): the property's values on each selected replaced by `value`, as the add row writes it. */
  private _setOnEach(entry: PropertyEntry, value: string, isIri?: boolean): void {
    const datatype = this._datatypeOf(entry.predicate);
    const language = !isIri && this._languageApplies(entry.predicate) ? this._defaultLanguage(entry.predicate) : '';
    this._emit<PropertySetDetail>('property-set', {
      elementIri: this.selectedIri,
      elementIris: [...this.selectedIris],
      predicate: entry.predicate,
      value,
      ...(entry.customName !== undefined
        ? { customName: entry.customName }
        : isIri
          ? { isIri: true }
          : datatype && datatype !== RDF_LANG_STRING
            ? { datatype }
            : language
              ? { language }
              : {}),
    });
  }

  /** `property-remove` with `all` (Req 3.34): every value of the property taken from each selected. */
  private _removeFromEach(entry: PropertyEntry): void {
    this._emit<PropertyChangeDetail>('property-remove', {
      elementIri: this.selectedIri,
      predicate: entry.predicate,
      value: '',
      all: true,
      ...(entry.customName !== undefined ? { customName: entry.customName } : {}),
    });
  }

  /**
   * One value of the Properties tab's list; `first`, the first of its property's values, which names it; `group`, of
   * several values: how many, and where this one is among them.
   */
  private _renderPropertyRow(entry: PropertyEntry, first: boolean, group?: { count: number; place: 'first' | 'middle' | 'last' }) {
    const kind = this._valueKind(entry);
    // A text's language, where it is not the names', and an amount's currency (the kernel's KD-43).
    const language =
      kind === 'field' && entry.currency
        ? html`<span class="lang" title="Currency">${entry.currency}</span>`
        : kind === 'field' && entry.language && entry.language !== NAMES_LANGUAGE
          ? html`<span class="lang" title=${entry.language}>${languageName(entry.language)}</span>`
          : nothing;
    return html`<li
      class="property-row compact-row"
      data-kind=${kind}
      data-predicate=${entry.predicate}
      data-key=${entryKey(entry)}
      data-group=${group?.place ?? nothing}
    >
      ${first
        ? this._renderLabel(entry, kind === 'field', false, group?.count, this._listIris ? this._curieOf(entry.predicate) : undefined)
        : html`<div class="property-label-continued" title=${`Another value of ${entry.label}`}>${language}</div>`}
      <div class="compact-value">${this._renderValue(entry)}</div>
      <div class="compact-actions">
        ${!group && this._takesAnotherValue(entry, 1)
          ? html`<button
              type="button"
              class="add-another"
              title="Add a value"
              aria-label=${`Add a value of ${entry.label}`}
              @click=${() => this._startAddingValue(entryKey(entry))}
            >
              +
            </button>`
          : nothing}
        ${this._renderRemove(entry, true)}
      </div>
      ${this._renderIris(entry)}
      ${entry.pair
        ? // A pair's findings once: beside the first of its values.
          (entry.pairIndex ?? 0) === 0
          ? this._renderFindings(this._pairFindings(entry.pair))
          : nothing
        : first && entry.customName === undefined
          ? this._renderFindings(this._findingsOf(entry.predicate))
          : nothing}
    </li>`;
  }

  /**
   * Whether a property with `count` values may be given another: not when its shape allows no more (`sh:maxCount`),
   * not a boolean — true or false, one or the other — and not the dates la-gram keeps.
   */
  private _takesAnotherValue(entry: PropertyEntry, count: number): boolean {
    if (entry.maxCount !== undefined && count >= entry.maxCount) return false;
    return this._valueKind(entry) !== 'boolean' && !KEPT_DATES.has(entry.predicate);
  }

  /**
   * Under a property's values, *+ Add a value*: clicked, the add row for the property in its place — its value, as the
   * add row's is (what others of the type have proposed among it), *Add* and ×. *Add*, or Enter in the value, adds
   * it; Esc or × leaves it.
   */
  private _renderAddValueRow(first: PropertyEntry) {
    // Its property's key: a custom property's name, too.
    const predicate = entryKey(first);
    const adding = this._addingValueTo === predicate;
    return html`<li
      class="compact-row add-value-row"
      data-group="last"
      data-predicate=${first.predicate}
      data-key=${predicate}
      @keydown=${(e: KeyboardEvent) => {
        // A picker's open list takes Esc first.
        if (adding && e.key === 'Escape') this._stopAddingValue(predicate);
      }}
    >
      <div class="property-label-continued"></div>
      <div class="compact-value">
        ${adding
          ? this._renderNewValue(predicate, `Another value of ${first.label}`)
          : html`<button type="button" class="add-value" @click=${() => this._startAddingValue(predicate)}>+ Add a value</button>`}
      </div>
      ${adding
        ? html`<span class="add-actions">
            <button type="button" class="add" @click=${() => this._add()}>Add</button>
            <button
              type="button"
              class="cancel-add"
              title="Cancel (Esc)"
              aria-label=${`Cancel adding a value of ${first.label}`}
              @click=${() => this._stopAddingValue(predicate)}
            >
              ×
            </button>
          </span>`
        : html`<div class="compact-actions"></div>`}
    </li>`;
  }

  /** Open the row that adds another value of a property, its value in focus — a picker of what others have lists it at once. */
  private _startAddingValue(predicate: string): void {
    // One row that adds at a time: they share the value.
    this._adding = false;
    this._pickedPredicate = '';
    this._newValue = '';
    this._newLanguage = this._defaultLanguage(predicate);
    this._addingValueTo = predicate;
    void this.updateComplete.then(() => this._addValueRow(predicate)?.querySelector<HTMLElement>('.new-value')?.focus());
  }

  /**
   * Close it, focus back on its *+ Add a value* — or, a single value again, on its + — once the key that closed it is
   * done, as {@link _stopAdding} says.
   */
  private _stopAddingValue(predicate: string): void {
    this._typing?.end();
    this._addingValueTo = '';
    this._newValue = '';
    setTimeout(() => {
      void this.updateComplete.then(() => {
        const row = [...this.renderRoot.querySelectorAll<HTMLElement>('.property-row')].find((r) => r.dataset.key === predicate);
        (this._addValueRow(predicate)?.querySelector<HTMLElement>('.add-value') ?? row?.querySelector<HTMLElement>('.add-another'))?.focus();
      });
    }, 0);
  }

  private _addValueRow(predicate: string): HTMLElement | undefined {
    return [...this.renderRoot.querySelectorAll<HTMLElement>('.add-value-row')].find((row) => row.dataset.key === predicate);
  }

  /**
   * The catalog's suggestions for the selected concept, all of them: those kept for its types, else asked for and kept
   * ({@link _suggestionsByType}).
   */
  private _allSuggestions(): PropertySuggestion[] {
    if (!this.selectedIri || !this.catalog) return [];
    if (this._suggestions) return this._suggestions;
    const kept = this._suggestionsByType;
    const byType =
      kept && kept.catalog === this.catalog && kept.store === this.rdfStore && kept.shapes === this.shapesGraph
        ? kept.byType
        : (this._suggestionsByType = { catalog: this.catalog, store: this.rdfStore, shapes: this.shapesGraph, byType: new Map() }).byType;
    // By its types as read: all of them say what is offered, and the catalog names the group (*For ‹type›*) by the
    // concept's type among them (Req 2.28; the kernel's KReq 4.20). Without one, by the concept.
    const types = (this._entries ?? []).filter((e) => e.predicate === RDF_TYPE && !e.subject).map((e) => e.value);
    const key = types.length > 0 ? types.join(' ') : `\u0000${this.selectedIri}`;
    let found = byType.get(key);
    if (!found) {
      found = this.catalog.suggest(this.selectedIri);
      byType.set(key, found);
    }
    return (this._suggestions = found);
  }

  /**
   * The shapes the model holds of its own: a profile kept with it says what its attributes take in a shape in the
   * model's graph, as a metamodel says it in a shapes document. As the kernel finds them (its KReq 6.8, KD-36): never
   * what the model says of a shape a loaded document describes.
   */
  private _modelShapes(): Quad[] {
    if (this._ownShapes) return this._ownShapes;
    const store = this.rdfStore!;
    const model = DataFactory.defaultGraph() as unknown as NamedNode;
    const own = shapesOfModel(
      (s, p, o) => store.getQuads(s as NamedNode | null, p as NamedNode | null, o as NamedNode | null, model),
      (node) => store.getQuads(node as NamedNode).some((q) => q.graph.termType !== 'DefaultGraph'),
    );
    return (this._ownShapes = own.quads);
  }

  /**
   * The shapes that hold for whatever has a property (`sh:targetSubjectsOf`), each for that property alone: read once
   * for a shapes graph ({@link extractSubjectShapes}).
   */
  private _heldShapes(shapesGraph: Quad[]): ShaclPropertyShape[] {
    if (this._subjectShapes?.from !== shapesGraph) {
      const targets = shapesGraph.filter((q) => q.predicate.value === SH_TARGET_SUBJECTS_OF);
      const bySubject = targets.length > 0 ? bySubjectOf(shapesGraph) : new Map<string, Quad[]>();
      const shapes = targets.flatMap((q) => propertyShapesOf(bySubject, q.subject.value).filter((shape) => shape.path === q.object.value));
      this._subjectShapes = { from: shapesGraph, shapes };
    }
    return this._subjectShapes.shapes;
  }

  /**
   * A shape whose values are of a class with individuals of its own — core's approval states, a lifecycle's stages —
   * with those individuals as its choices, as a list (`sh:in`) gives them: those the loaded documents and the model
   * declare, by name. Not for a class of what a model holds (under `arch:ModelConcept`), whose values are picked from
   * the model, nor for a link made elsewhere ({@link MADE_ELSEWHERE}). The class is open (core's DD-23): a value
   * outside the list is kept, and shown as it is.
   */
  private _withChoices(shape: ShaclPropertyShape): ShaclPropertyShape {
    if (shape.in || !shape.valueClass || MADE_ELSEWHERE.has(shape.path) || HIDDEN_FIELDS.has(shape.path) || !this.rdfStore) return shape;
    let members = this._members.get(shape.valueClass);
    if (!members) {
      const store = this.rdfStore;
      members = isConceptClass(store, shape.valueClass) ? [] : individualsOf(store, shape.valueClass, this.nameOf).map((value) => ({ value, isIri: true }));
      this._members.set(shape.valueClass, members);
    }
    return members.length > 0 ? { ...shape, in: members } : shape;
  }

  /** A type's property shapes ({@link _shapesByType}). */
  private _shapesFor(shapesGraph: Quad[], typeIri: string): ShaclPropertyShape[] {
    if (!this._shapesByType || this._shapesByType.from !== shapesGraph) this._shapesByType = { from: shapesGraph, byType: new Map() };
    let shapes = this._shapesByType.byType.get(typeIri);
    if (!shapes) {
      shapes = extractShaclShapes(shapesGraph, typeIri);
      this._shapesByType.byType.set(typeIri, shapes);
    }
    return shapes;
  }

  /**
   * The values the model's other concepts of the type have for a property (the kernel's KD-9), less those the
   * concept has: proposed for its value.
   */
  private _proposals(predicate: string): ProposedValue[] {
    const values = this._allSuggestions().find((s) => suggestionKey(s) === predicate)?.values ?? [];
    const own = this._entries.filter((e) => entryKey(e) === predicate);
    return values.filter(
      (p) => !own.some((e) => e.value === p.value && (p.isIri ? e.isIri : !e.isIri && (e.language ?? '') === (p.language ?? ''))),
    );
  }

  /** The value proposed that a picker's entry stands for ({@link proposalKey}). */
  private _proposalFor(predicate: string, key: string): ProposedValue | undefined {
    return this._proposals(predicate).find((p) => proposalKey(p) === key);
  }

  /** How many of the type have a value, as a picker's entry says it (`on 3 of 4`); over the model, how many (`on 1`). */
  private _proposalNote(predicate: string, p: ProposedValue): string {
    const of = this._allSuggestions().find((s) => suggestionKey(s) === predicate)?.usage?.of;
    return of ? `on ${p.count} of ${of}` : `on ${p.count}`;
  }

  /**
   * The heading values proposed are under: *Used for ‹type›*, or — a property from outside no concept of the type has,
   * its values the model's (the kernel's KD-13) — *Used in this model*.
   */
  private _proposalGroup(predicate: string): string {
    const suggestion = this._allSuggestions().find((s) => suggestionKey(s) === predicate);
    if (suggestion?.valuesInModel) return 'Used in this model';
    // Counted over its parent type, when broader (a Microservice's, over the Application Components: the kernel's KD-14).
    return `Used for ${suggestion?.usage?.over ?? (this.heading?.typeLabel || 'this type')}`;
  }

  /** Text values proposed, as a picker's entries: the most used first, each with how many have it, its language named. */
  private _proposedOptions(predicate: string): NamedOption[] {
    const groupLabel = this._proposalGroup(predicate);
    return this._proposals(predicate)
      .filter((p) => !p.isIri)
      .map((p) => ({
        iri: proposalKey(p),
        label: p.value,
        text: true,
        groupLabel,
        note: this._proposalNote(predicate, p),
        ...(p.language && p.language !== NAMES_LANGUAGE ? { detail: languageName(p.language) } : {}),
      }));
  }

  /** A link's value, picked from the model's concepts: those others of the type link to first, the most used first. */
  private _linkOptions(predicate: string): NamedOption[] {
    const concepts = (this.concepts?.() ?? []).filter((c) => c.iri !== this.selectedIri);
    const proposed = this._proposals(predicate).filter((p) => p.isIri && p.value !== this.selectedIri);
    if (proposed.length === 0) return concepts;
    const groupLabel = this._proposalGroup(predicate);
    const byIri = new Map(concepts.map((c) => [c.iri, c]));
    const listed = new Set(proposed.map((p) => p.value));
    return [
      ...proposed.map((p) => ({
        ...(byIri.get(p.value) ?? { iri: p.value, label: choiceLabel(p.value, true, this.nameOf) }),
        groupLabel,
        note: this._proposalNote(predicate, p),
      })),
      ...concepts.filter((c) => !listed.has(c.iri)),
    ];
  }

  /**
   * An empty value of `predicate`, as the property takes one, adding what is chosen or typed (`add`): a choice of its
   * shape's values, or true and false; a link, searched for in the model, what others of the type link to first; text
   * — with what others of the type have, to pick from (Req 3.25, DD-51) — a number or a date, by its datatype
   * (Req 3.27). `label` names it; `cls`, where it is.
   */
  private _renderValueControl(
    predicate: string,
    label: string,
    cls: string,
    add: (value: string, link?: NamedOption, proposal?: ProposedValue) => void,
    // With a language beside it: leaving the value for the language adds nothing yet — its group adds on leaving.
    grouped = false,
  ) {
    const choices = this._addChoices(predicate);
    if (choices) {
      return html`<select class="property-value ${cls}" aria-label=${label} @change=${(e: Event) => add((e.target as HTMLSelectElement).value)}>
        <option value="" selected>Choose…</option>
        ${choices.map((c) => html`<option value=${c.value}>${c.label}</option>`)}
      </select>`;
    }
    if (this._takesLinks(predicate)) {
      return html`<named-picker
        class="${cls} link-value"
        label=${label}
        group-filter
        placeholder="Search the model, or type an address or text"
        iris="toggle"
        limit="100"
        .options=${() => this._linkOptions(predicate)}
        .typed=${typedValue}
        @named-picked=${(e: CustomEvent<NamedOption>) => {
          e.stopPropagation();
          add(e.detail.iri, e.detail, this._proposalFor(predicate, e.detail.iri));
        }}
      ></named-picker>`;
    }
    const type = this._inputType({ datatype: this._datatypeOf(predicate) });
    const proposed = type === 'text' ? this._proposedOptions(predicate) : [];
    if (proposed.length > 0) {
      // A value picked, or the text typed — picked as a new value, Enter on the closed list, or the field left.
      const take = (picker: NamedPicker, option: NamedOption | undefined) => this._takeProposed(predicate, picker, option, add);
      return html`<named-picker
        class="${cls} proposed-value"
        label=${label}
        placeholder="Type a value, or pick one others have"
        limit="100"
        .options=${() => proposed}
        .typed=${typedText}
        @named-picked=${(e: CustomEvent<NamedOption>) => {
          e.stopPropagation();
          take(e.currentTarget as NamedPicker, e.detail);
        }}
        @named-submit=${(e: Event) => take(e.currentTarget as NamedPicker, (e.currentTarget as NamedPicker).choice)}
        @focusout=${(e: Event) => {
          if (!grouped) take(e.currentTarget as NamedPicker, (e.currentTarget as NamedPicker).choice);
        }}
      ></named-picker>`;
    }
    const commit = (input: HTMLInputElement) => {
      const value = input.value;
      if (value.trim() === '') return;
      input.value = '';
      add(value);
    };
    return html`<input
      class="property-value ${cls}"
      aria-label=${label}
      placeholder="Value"
      type=${type}
      @keydown=${(e: KeyboardEvent) => {
        if (e.key !== 'Enter') return;
        e.preventDefault();
        commit(e.target as HTMLInputElement);
      }}
      @change=${(e: Event) => {
        if (!grouped) commit(e.target as HTMLInputElement);
      }}
    />`;
  }

  /** A value taken from a picker of what others have: the proposal picked, or the text typed; the picker emptied. */
  private _takeProposed(
    predicate: string,
    picker: NamedPicker,
    option: NamedOption | undefined,
    add: (value: string, link?: NamedOption, proposal?: ProposedValue) => void,
  ): void {
    if (!option || !picker.isConnected) return;
    const proposal = this._proposalFor(predicate, option.iri);
    picker.clear();
    add(proposal?.value ?? option.label, undefined, proposal);
  }

  /**
   * *Suggested for ‹type›*: the properties the concept has no value of yet, of those its metamodel declares for its
   * type and those the model's other concepts of its type have (the kernel's KD-9). The required come first, then the
   * type's, then the most used.
   */
  private _suggested(): PropertySuggestion[] {
    // Switched off (Req 3.36): nothing to count, so nothing is asked of the catalog at a selection.
    if (this.suggestions === false) return [];
    const rank = (s: PropertySuggestion) => (s.required ? 0 : s.group === 'type' ? 1 : 2);
    return this._notPresent()
      .filter((s) => s.group === 'type' || s.usage !== undefined || (this._suggestOutside && s.outside))
      .sort((a, b) => rank(a) - rank(b) || (b.usage?.count ?? 0) - (a.usage?.count ?? 0) || a.label.localeCompare(b.label));
  }

  /** The catalog's suggestions the concept has no value of. */
  private _notPresent(): PropertySuggestion[] {
    const present = new Set(this._entries.map(entryKey));
    return this._allSuggestions().filter((s) => !present.has(suggestionKey(s)));
  }

  /**
   * What the model uses from vocabularies not loaded and no other concept of the type has (the kernel's KD-13): in the
   * fold for every type unless the switch above the rows leaves it out.
   */
  private _outsideElsewhere(): PropertySuggestion[] {
    return this._notPresent().filter((s) => s.outside && s.usage === undefined && s.group !== 'type');
  }

  /** The switch: list them, or not; remembered per browser. */
  private _setSuggestOutside(on: boolean): void {
    this._suggestOutside = on;
    try {
      globalThis.localStorage?.setItem(OUTSIDE_KEY, String(on));
    } catch {
      /* not remembered: fine */
    }
  }

  /**
   * The fold under the list: a row a suggestion, on the list's columns — the name greyed; how many of the type have
   * it, shown when the row is pointed at or in use, or its name clicked, which shows its IRI too; an empty value; and
   * *Add*, shown as a row's bin is. A value typed (Enter, *Add*, or leaving the field) or chosen adds it, and it moves
   * up into the list.
   */
  private _renderSuggested() {
    // Several selected: what to suggest is each one's (Req 3.34). Switched off (Req 3.36): nothing.
    if (this._multiple() || this.suggestions === false) return nothing;
    const suggested = this._suggested().filter((s) => this._suggestionMatches(s));
    const elsewhere = this._outsideElsewhere().length;
    // Shown while the switch has something to list, so that it can be turned on again here.
    if (suggested.length === 0 && elsewhere === 0) return nothing;
    const type = this.heading?.typeLabel || 'this type';
    return html`<div class="suggested">
      ${this._renderFold(
        'suggested',
        `Suggested for ${type}`,
        `What the metamodel declares for ${type}, what others of its type in this model have, and what the model uses from vocabularies that are not loaded`,
        `${suggested.length} ${suggested.length === 1 ? 'property' : 'properties'}`,
        html`${elsewhere > 0
            ? html`<label
                class="suggest-outside"
                title=${`Properties from vocabularies that are not loaded, which concepts of other types in this model have. Off: what the metamodel declares for ${type}, and what others of its type have.`}
                ><input
                  type="checkbox"
                  .checked=${this._suggestOutside}
                  @change=${(e: Event) => this._setSuggestOutside((e.target as HTMLInputElement).checked)}
                />From vocabularies not loaded, used on other types (${elsewhere})</label
              >`
            : nothing}
          ${suggested.length > 0
            ? // Keyed: a row's value field is its property's, not reused for the next one once a value moves up — and its
              // concept's, so that text typed for one is not there for another (Req 3.54).
              html`<ul class="property-list compact suggested-list">
                ${repeat(suggested, (s) => `${this.selectedIri} ${suggestionKey(s)}`, (s) => this._renderSuggestedRow(s, type))}
              </ul>`
            : nothing}`,
      )}
    </div>`;
  }

  private _renderSuggestedRow(s: PropertySuggestion, type: string) {
    const title = [`${s.label} — ${s.curie}`, suggestionSentence(s, type), s.description].filter(Boolean).join('\n\n');
    const key = `suggested ${suggestionKey(s)}`;
    const shown = this._irisShown(key);
    // Not a `property-row`: a value not filled in yet, which nothing reading the list's rows should count.
    const label = html`<div class="property-label" title=${title}>
      <button class="field-name suggested-name" aria-expanded=${shown ? 'true' : 'false'} @click=${() => this._toggleIris(key)}>${s.label}</button>${s.required
        ? html`<span class="required">*</span>`
        : nothing}
      ${s.usage
        ? html`<span class="usage">on ${s.usage.count} of ${s.usage.of}</span>`
        : s.outside
          ? html`<span class="usage">on other types</span>`
          : nothing}
    </div>`;
    return html`<li class="compact-row suggested-row ${shown ? 'shown' : ''}" data-predicate=${s.iri} data-key=${suggestionKey(s)}>
      ${this._listIris ? html`<div class="label-cell">${label}<div class="curie" title=${s.iri}>${s.curie}</div></div>` : label}
      <div class="compact-value">${this._renderSuggestedValue(s)}</div>
      <span class="add-actions">
        <button
          type="button"
          class="add add-suggested"
          aria-label=${`Add ${s.label}`}
          @click=${(e: Event) => this._addSuggestedFrom(e.currentTarget as HTMLElement, suggestionKey(s))}
        >
          Add
        </button>
      </span>
      ${shown
        ? html`<dl class="iris">
            <dt>Property IRI</dt>
            <dd>${iriLink(s.iri)}</dd>
            ${s.customName !== undefined ? html`<dt>Custom property</dt><dd>${s.customName}</dd>` : nothing}
          </dl>`
        : nothing}
    </li>`;
  }

  /**
   * A suggestion's empty value, as the add row's would be for the property ({@link _renderValueControl}); text, with its
   * language beside it, as the add row's (Req 3.33). Focus leaving the two adds what is typed, as leaving the value would
   * alone.
   */
  private _renderSuggestedValue(s: PropertySuggestion) {
    const key = suggestionKey(s);
    const withLanguage = this._languageApplies(key);
    const control = this._renderValueControl(
      key,
      `Value of ${s.label}`,
      'suggested-value',
      (value, link, proposal) => this._addSuggested(key, value, link, proposal),
      withLanguage,
    );
    if (!withLanguage) return control;
    return html`<div
      class="value-language"
      @focusout=${(e: FocusEvent) => {
        const group = e.currentTarget as HTMLElement;
        if (e.relatedTarget instanceof Node && group.contains(e.relatedTarget)) return;
        this._addSuggestedOnLeave(group, key);
      }}
    >
      ${control}<input
        class="suggested-language"
        list="value-languages"
        pattern=${LANGUAGE_PATTERN}
        placeholder="Language"
        title="The value's language, as a tag: en, de, de-CH. Empty: none."
        aria-label=${`Language of ${s.label}`}
        autocomplete="off"
        spellcheck="false"
        value=${this._defaultLanguage(key)}
        @keydown=${(e: KeyboardEvent) => {
          if (e.key !== 'Enter') return;
          e.preventDefault();
          this._addSuggestedFrom(e.target as HTMLElement, key);
        }}
      />
    </div>`;
  }

  /** Focus left a suggestion's value and language: what is typed or picked there is added; nothing, nothing happens. */
  private _addSuggestedOnLeave(group: HTMLElement, predicate: string): void {
    const control = group.querySelector<HTMLElement>('.suggested-value');
    const typed = control instanceof NamedPicker ? control.choice !== undefined : ((control as HTMLInputElement | null)?.value.trim() ?? '') !== '';
    if (typed && group.isConnected) this._addSuggestedFrom(group, predicate);
  }

  /**
   * The language a suggestion's text is added in (Req 3.33): its row's field — a tag, or `''`, none — when the property
   * takes one; `undefined` when it takes none; `null` when what is typed is no tag, and the field has the focus.
   */
  private _suggestedLanguage(predicate: string): string | undefined | null {
    if (!this._languageApplies(predicate)) return undefined;
    const row = [...this.renderRoot.querySelectorAll<HTMLElement>('.suggested-row')].find((r) => r.dataset.key === predicate);
    const field = row?.querySelector<HTMLInputElement>('.suggested-language');
    if (!field) return undefined;
    const tag = field.value.trim();
    if (tag && !LANGUAGE_TAG.test(tag)) {
      field.focus();
      return null;
    }
    return tag;
  }

  /**
   * *Add* on a suggestion's row: what its value holds, added as Enter adds it — the text typed, a value picked, or the
   * typed text of a picker; nothing in it, the focus goes there.
   */
  private _addSuggestedFrom(button: HTMLElement, predicate: string): void {
    const control = button.closest('li')?.querySelector<HTMLElement>('.suggested-value');
    if (!control) return;
    const add = (value: string, link?: NamedOption, proposal?: ProposedValue) => this._addSuggested(predicate, value, link, proposal);
    if (control instanceof NamedPicker) {
      const option = control.choice;
      if (!option) control.focus();
      else if (control.classList.contains('link-value')) add(option.iri, option, this._proposalFor(predicate, option.iri));
      else this._takeProposed(predicate, control, option, add);
      return;
    }
    const field = control as HTMLInputElement | HTMLSelectElement;
    const value = field.value;
    if (value.trim() === '') {
      field.focus();
      return;
    }
    field.value = '';
    add(value);
  }

  /**
   * Add a suggestion's value; focus goes on to the suggestion that takes its place, once the property has moved up
   * into the list — or, none left, to *+ Add property*. It stays where it is if somebody has left the row by a click
   * into another field: what they type next is meant for that one (Req 3.54).
   */
  private _addSuggested(predicate: string, value: string, link?: NamedOption, proposal?: ProposedValue): void {
    if (value === '') return;
    // Text typed takes its row's language (Req 3.33); a value proposed, its own.
    const language = proposal || link ? undefined : this._suggestedLanguage(predicate);
    if (language === null) return;
    const rows = [...this.renderRoot.querySelectorAll<HTMLElement>('.suggested-row')];
    const index = Math.max(0, rows.findIndex((row) => row.dataset.key === predicate));
    this._emitAdd(predicate, value, link, proposal, language);
    setTimeout(() => {
      void this.updateComplete.then(() => {
        // The row that had the cursor is gone, so the cursor is nowhere, unless somebody has put it somewhere else.
        const { activeElement } = this.getRootNode() as Document | ShadowRoot;
        if (activeElement && activeElement !== document.body) return;
        const next =
          this.renderRoot.querySelectorAll<HTMLElement>('.suggested-row .suggested-value')[index] ??
          this.renderRoot.querySelector<HTMLElement>('.add-property');
        // A link's value is searched for: its list opens when asked for, not because the last value was added.
        if (next instanceof NamedPicker) next.focusQuietly();
        else next?.focus();
      });
    }, 0);
  }

  override render() {
    if (!this.selectedIri) {
      return html`<div class="no-selection">No element selected — select an element, a relationship or a view.</div>`;
    }
    const entries = this._entries ?? [];
    const leading = entries.filter((e) => !e.custom);
    const added = entries.filter((e) => e.custom && !e.drawn);
    const a = this.analysis;
    const kind = this.heading?.kind ?? 'Element';
    // A figure, or a line from one, is drawing: its information and its look — nothing of the model's.
    const drawing = this.heading?.figure ? 'figure' : this.heading?.line ? 'line' : undefined;
    const appearance = this.appearance;
    const tabs: Array<{ id: PanelSection; title: string; count?: number }> = [
      { id: 'info', title: `${kind} information` },
      ...(drawing
        ? []
        : [
            { id: 'properties' as const, title: 'Properties', count: added.length },
            ...(a
              ? [
                  { id: 'analysis' as const, title: 'Analysis', count: a.relationships.length },
                  { id: 'views' as const, title: 'Appears in views', count: a.views.length },
                ]
              : []),
          ]),
      // Its placement's look; and, for an element or a relationship — picked in the tree too — its own, by presentation.
      ...(appearance || this._hasConceptLooks() ? [{ id: 'appearance' as const, title: 'Appearance' }] : []),
      ...(appearance?.label ? [{ id: 'label' as const, title: 'Label' }] : []),
      ...(appearance?.figure ? [{ id: 'figure' as const, title: 'Figure' }] : []),
      // Its placement's picture; and, for an element — picked in the tree too — its own, by presentation.
      ...(appearance?.image || this._hasContextPictures() ? [{ id: 'image' as const, title: 'Image' }] : []),
    ];
    // A remembered tab this concept does not have (a model has no analysis) falls back.
    const remembered = this._tab ?? 'info';
    const active = tabs.some((t) => t.id === remembered) ? remembered : 'info';
    const ids = tabs.map((t) => t.id);
    return html`
      <div class="layout">
        <nav class="side">
          ${this._renderHeading()}
          <div class="vtabs" role="tablist" aria-orientation="vertical">
            ${tabs.map(
              (t) => html`<button
                class="vtab"
                role="tab"
                data-tab=${t.id}
                aria-selected=${t.id === active ? 'true' : 'false'}
                tabindex=${t.id === active ? '0' : '-1'}
                @click=${() => this.selectTab(t.id)}
                @keydown=${(e: KeyboardEvent) => this._onTabKey(e, ids)}
              >
                <span class="vtab-name">${t.title}</span>
                ${t.count !== undefined ? html`<span class="count">${t.count}</span>` : nothing}
              </button>`,
            )}
          </div>
        </nav>
        <div class="pane" role="tabpanel" data-tab=${active}>
          ${active === 'appearance'
            ? html`${appearance ? this._renderAppearance(appearance) : nothing} ${this._renderDrawingLooks()} ${this._renderConceptLooks()}`
            : active === 'figure' && appearance?.figure
              ? this._renderFigureChoices(appearance.figure, appearance.targets.length)
            : active === 'image'
              ? html`${appearance?.image ? this._renderImage(appearance.image, appearance.targets.length) : nothing}
                  ${this._renderDrawingPictures()} ${this._renderContextPictures()}`
            : active === 'label' && appearance?.label
              ? this._renderLabelTab(appearance.label, appearance.targets.length)
            : active === 'info' && drawing === 'figure'
              ? this._renderFigureText()
              : active === 'info' && drawing === 'line' && this.heading?.line
                ? html`<p class="line-note">
                      From <strong>${this.heading.line.from}</strong> to <strong>${this.heading.line.to}</strong> — drawn
                      in this view only; no relationship in the model.
                    </p>
                    ${this._renderFigureText()}`
                : active === 'info'
            ? html`<ul class="property-list">
                ${this._renderDerivation()} ${this._renderId()}
                ${this._renderRows(leading.map((entry) => ({ key: this._keyOf(entry), draw: () => this._renderEntry(entry) })))}
                ${this._renderReferencedFrom()} ${this.heading?.reference ? this._renderReference(this.heading.reference) : nothing}
                ${this._renderContextNames()} ${this._renderProvenance()}
              </ul>`
            : active === 'properties'
              ? this._renderPropertiesTab(added)
              : active === 'analysis'
                ? this._renderRelationships()
                : this._renderViews()}
        </div>
      </div>
    `;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'property-panel': PropertyPanel;
  }
}
