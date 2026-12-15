/**
 * ArchiMate Model Exchange File Format (Open Group, 3.x) → Linked.Archi RDF.
 *
 * The exchange format is what every ArchiMate tool — Archi, BiZZdesign,
 * Sparx — can write, so it is the practical way into this tool for an existing
 * model. It is an ArchiMate **3.x** format, so it maps onto the ArchiMate 3.2
 * ontology (`https://meta.linked.archi/archimate3/onto#`), which ships with the
 * application for exactly this reason.
 *
 * A file in the ArchiMate 4 draft's namespace maps onto the ArchiMate 4 ontology
 * instead, with what the draft adds (`exchange-versions.ts`, AX4-1–AX4-12): the
 * same code, the version's types, viewpoints and multiplicities.
 *
 * What a file holds is kept, so that the model exported at once holds it again
 * (AX-23, `archimate-exporter.ts`), or it is counted and said after the import
 * ({@link ImportNotKept}, AX-25): what is read and not kept; each element and
 * attribute that nothing reads ({@link READS}); and each that the model does
 * not come to hold — one of no type, one of or between what was not imported,
 * one naming what the file or the metamodel does not have. A text that says
 * nothing, as a file writes what has no name (`<name xml:lang="en"/>`), is
 * none. Counted too is what an export says another way than the file does —
 * a viewpoint or a relationship type the format lists under another spelling,
 * a definition of no name, which is given one, a specialization
 * that names no type, which names those of its concepts, a line's end given
 * off what the line joins, kept as a bend, a view with a place below zero,
 * moved whole, a number that is not whole, rounded — and said with the counts
 * is what the model holds that the file does not: a view made for a file that
 * has none, a layout for one that places nothing ({@link importedMessage}).
 *
 * ## Two steps
 *
 * 1. {@link parseArchiMateExchange} reads the XML into a plain structure:
 *    elements, relationships, property values, and every diagram with its
 *    (absolutely positioned, possibly nested) nodes and its connections'
 *    bendpoints. Pure; no RDF.
 * 2. {@link applyExchangeModel} writes that structure through the *same*
 *    element, relationship and view managers the editor uses. An imported model
 *    is therefore indistinguishable from a hand-drawn one: qualified
 *    relationships with their unqualified triples, `arch:inModel` on every
 *    concept, `arch-vis:ArchNode`s and `arch-vis:Link`s in `arch:Diagram`s.
 *
 * ## What maps to what
 *
 * | Exchange                              | RDF                                            |
 * |---------------------------------------|------------------------------------------------|
 * | `<element xsi:type="BusinessActor">`  | `am3:BusinessActor` (`AndJunction` → `am3:Junction_And`; ArchiMate 2.1's names as the converter reads them, `InfrastructureService` → `am3:TechnologyService`, `Junction` → `am3:Junction_And`: AX-36) |
 * | `<relationship xsi:type="Serving">`   | `am3:Serving` + `source am3:serves target` (`ServingRelationship` too: the suffix dropped, as the converter drops it; ArchiMate 2.1's `UsedBy`, `Realisation`, `Specialisation` as 3.x's: AX-36) |
 * | `<relationship xsi:type="Access" accessType="Read">` | `am3:ReadAccess` (`Write`, the default → `am3:WriteAccess`; `ReadWrite` → `am3:ReadWriteAccess`; `Access` → `am3:Access`) |
 * | `<relationship xsi:type="Association" isDirected="true">` | `am3:DirectedAssociation` |
 * | the model's `identifier`, and an element's, a relationship's, a view's, a folder's, a node's and a connection's | its `dcterms:identifier`, and nothing else (AX-29): what an export identifies it by, where the last part of its IRI was all that held it |
 * | each `<name>` / `<documentation>` of the model, a concept or a view | a `skos:prefLabel` / `skos:definition` in its own language (`xml:lang`; else the model's name's, else English): the first in each language; a concept's `<label>`s where it has no `<name>`, as ArchiMate 2.1's files name one; an element with neither has no name (AX-23) |
 * | `<property propertyDefinitionRef>` on the model, an element, a relationship or a view | a custom property: a `schema:PropertyValue`, its `schema:propertyID` the definition's id, `schema:name` its name, `schema:value` the value, named `{concept}/property/{digest}` as the ArchiMate converter names it (Req 13.7) |
 * | `<view xsi:type="Diagram" viewpoint="Layered">` | `arch:Diagram`, conforming to ArchiMate 3.2's viewpoint of that name, as the converter resolves it ({@link exchangeViewpointIri}); for a name the format lists and the metamodel has no viewpoint of (*Principles*), to a viewpoint of the model's own, `{ns}viewpoint/PrinciplesViewpoint`, with that name alone (AX-34) |
 * | `<viewpoint identifier>` of `<viewpoints>`, and `<view viewpointRef>` | a viewpoint of the model's own, `{ns}viewpoint/{id}`: an `arch:Viewpoint` with its identifier, its names and documentation, what it is for (`arch:viewpointHasPurpose`, the catalogue's *Designing*, *Deciding*, *Informing*) and the types it allows (`arch:includesConcept`); the view conforms to it (AX-34). Its concerns, its content and its modelling notes are not read |
 * | `<node elementRef x y w h>`           | `arch-vis:ArchNode` with bounds                 |
 * | `<node xsi:type="Container">`         | a group: `arch-vis:ContainerNode`, its first `<label>` its text, in its language (AX-23) |
 * | `<node xsi:type="Label">`             | a note: `arch-vis:LabelNode`, its first `<label>` its text, in its language |
 * | `<node xsi:type="Label">` with a `<viewRef>` naming a view of the file | a reference to that view: `arch-vis:ViewReferenceNode`, `arch-vis:referencesView` the view, which is `arch:inView` this one |
 * | a `<node>` inside another             | `arch-vis:inNode` to it                         |
 * | `<connection relationshipRef>`        | `arch-vis:Link`; its route the bendpoints, with the ends placed where its neighbouring points put them (`line-ends.ts`) |
 * | `<connection>` with no `relationshipRef` | a line standing for no relationship (an `arch-vis:Link` with no `archRelationship`) — a note's to what it is about —, its first `<label>` its text, in its language |
 * | a node's or a connection's `<style>`  | its own `arch-vis:style`: fill and line colours (the alpha a percentage, written `#rrggbbaa`), `lineWidth`, the font's name, size, style and colour — its look in the Appearance tab |
 * | `<organizations>`: an `<item>` with a `<label>`, and the items in it naming elements, relationships and views | an `arch:Folder` in its folder, each concept and view in it, written as the ArchiMate converter writes them (AX-9, AX-10) |
 * | a relationship's `modifier` (an influence's strength) | `am:influenceStrength`, plain text, as the converter writes it (AX-21) |
 * | a connection's `<sourceAttachment>`, `<targetAttachment>` | its route's ends, in place of those worked out (AX-22) |
 * | `<profileDefinitions>`, `<typeDefinitions>`, a property definition's profile and default values, a concept's `<profiles>` | classes, properties, shapes and concept schemes of the model's own, each concept of its profiles' classes, a property of a profile's attribute a value of it (`exchange-profiles.ts`, AX4-12, AX-24); a structure is not imported, a value of one kept as text |
 * | the model's `version`, and its `<metadata>`'s Dublin Core elements (`<dc:title>`) | `owl:versionInfo` on the model, and the element's property on it (`dc:title`), each text as written (AX-32) |
 * | an element node's `notation="icon"`   | its look's figure the icon (`renderingMode` `IconCentric`, AX4-7), in a 3.x file as in the draft's (AX-30) |
 * | a style's `<labelAlignment horizontal vertical>` | its look's text alignment and position (AX4-8, AX-30) |
 * | a connection's `<labelPosition>`      | where its name was moved to (`setLinkLabel`, AX4-9, AX-30) |
 * | a `<propertyDefinition>` of no profile | a property of the model's own that no class has, with its identifier, names, documentation and type, whether a property names it or not (`exchange-profiles.ts`, AX-23) |
 *
 * And from a file of the ArchiMate 4 draft:
 *
 * | Exchange                              | RDF                                            |
 * |---------------------------------------|------------------------------------------------|
 * | `<element xsi:type="Process">`        | `am4:Process` — each type the class of its name (AX4-3) |
 * | a relationship's `sourceMultiplicity`, `targetMultiplicity` | `am4:sourceMultiplicity`, `am4:targetMultiplicity` on the relationship (AX4-5) |
 * | an influence's `modifier`             | `am4:influenceStrength` (AX4-6, as AX-21)       |
 * | a connection's `<sourceAttachment>`, `<targetAttachment>` | its route's ends, as from a 3.x file (AX4-10, AX-22) |
 *
 * Types the loaded ontology does not define are reported, not invented. An
 * element placed more than once in a view is placed so in the editor too, each
 * connection drawn between the placements it joins — a relationship drawn twice,
 * twice.
 */

import { DataFactory } from 'n3';
import type { NamedNode, Quad, Term } from '@rdfjs/types';
import type { ElementManager, Point, RelationshipManager, ViewManager } from '@linked.archi/kernel/model-manager/interfaces.js';
import { NAMESPACES } from '@linked.archi/kernel/rdf-engine/namespaces.js';
import { ensureNamespace, pathSegment } from '@linked.archi/kernel/rdf-engine/iri.js';
import { appearanceOrNone, fontStyleOf, withAlpha, type Appearance } from '@linked.archi/kernel/model-manager/appearance.js';
import { derivedNamespace } from '@linked.archi/kernel/model-manager/model-namespace.js';
import { addCustomProperty, addCustomPropertyValues } from '@linked.archi/kernel/model-manager/custom-properties.js';
import { folderEntryIri } from '@linked.archi/kernel/model-manager/folders.js';
import { dedupe, nn, triple } from '@linked.archi/kernel/model-manager/vocabulary.js';
import type { RdfStore } from '@linked.archi/kernel/rdf-engine/interfaces.js';
import { endsOnBox, endsOnRoute, routeWithEnds, type Box } from './line-ends.js';
import { NO_PROFILES_WRITTEN, writeExchangeProfiles, type AssignedConcept, type ProfileImportReport } from './exchange-profiles.js';
import {
  ARCHIMATE3_EXCHANGE,
  ARCHIMATE3_METAMODEL,
  ARCHIMATE4_EXCHANGE,
  ARCHIMATE3_VIEWPOINTS_NS,
  ARCHIMATE_NS,
  exchangeVersionOfNamespace,
  listedElementType,
  listedRelationshipType,
  listedViewpointOf,
  viewpointIriOf,
  viewpointNameOf,
  VIEWPOINT_PURPOSES,
  type ExchangeVersion,
} from './exchange-versions.js';

export { ARCHIMATE_NS, ARCHIMATE3_METAMODEL, ARCHIMATE3_VIEWPOINTS_NS };

const XSI = 'http://www.w3.org/2001/XMLSchema-instance';
const XML_NS = 'http://www.w3.org/XML/1998/namespace';
const XMLNS_NS = 'http://www.w3.org/2000/xmlns/';

/**
 * The exchange format's `accessType` values, as the ontology's kinds of access
 * (subclasses of Access). `Access` is the unspecified kind.
 */
const ACCESS_KINDS: Record<string, string> = {
  Read: 'ReadAccess',
  Write: 'WriteAccess',
  ReadWrite: 'ReadWriteAccess',
  Access: 'Access',
};

// ── Parsed structure ──────────────────────────────────────────────────────

/**
 * A property on an element, a relationship or a view, as the ArchiMate converter reads it: the definition it names
 * (`propertyDefinitionRef`), its name — a `key` or `name` attribute, else the definition's — and its value, trimmed;
 * whichever the file lacks, absent. Of a property with several values, `value` and what goes with it are the last's:
 * the one its custom property's pair is named by, as the converter names it.
 */
export interface ExchangeProperty {
  propertyId?: string;
  name?: string;
  value?: string;
  /** Its value's language (`xml:lang`), where the file gives it one. */
  lang?: string;
  /** Its value's currency, where the file writes it as an amount with its unit ({@link ExchangeValue.currency}). */
  currency?: string;
  /** A structure's value, as the ArchiMate 4 draft writes one: each field's text, in the file's order. */
  fields?: ExchangeFieldValue[];
  /**
   * Each of its values, where it has several (AX-35): a text in each language, or texts that are no translations, in
   * the file's order, each once.
   */
  values?: ExchangeValue[];
}

/** One `<value>` of a property: its text, trimmed, and what the file says with it. */
export interface ExchangeValue {
  /** Its text; an amount's, the amount; a structure's, its fields' texts as one. */
  value: string;
  /** Its language (`xml:lang`), where the file gives it one. */
  lang?: string;
  /**
   * Its currency, where it is an amount written with its unit: the `unit` and `value` fields of a value of a
   * `currency` definition, as a 3.x file writes one (AX-35).
   */
  currency?: string;
  /** A structure's value: each field's text, in the file's order. */
  fields?: ExchangeFieldValue[];
}

/** One field of a structure's value: the field it is of (`fieldRef`, a type definition's field) and its text, trimmed. */
export interface ExchangeFieldValue {
  field: string;
  value: string;
}

/** A text and its language (`xml:lang`), as a `<name>` or a `<documentation>` holds it. */
export interface LangText {
  value: string;
  lang?: string;
}

/** An element or relationship from the exchange file. */
export interface ExchangeConcept {
  id: string;
  type: string;
  /** Its first name's text. */
  name?: string;
  /** Its first documentation's text. */
  documentation?: string;
  /** Its first name's language. */
  lang?: string;
  /** Each of its names, in its language: the first in each language, in the file's order (AX-13). */
  names?: LangText[];
  /** Each of its documentation's texts, likewise. */
  documentations?: LangText[];
  properties: ExchangeProperty[];
  /** The profiles it is assigned (the ArchiMate 4 draft's `<profiles>`): their definitions' identifiers, each once, in the file's order. */
  profiles?: string[];
}

/** A relationship: a concept with ends. */
export interface ExchangeRelationship extends ExchangeConcept {
  source: string;
  target: string;
  /** An access's `accessType` attribute, when the file gives one (the format's default is `Write`). */
  accessType?: string;
  /** An association's `isDirected="true"`. */
  isDirected?: boolean;
  /** How many may be at its source end, and at its target end, as written (the ArchiMate 4 draft, AX4-5). */
  sourceMultiplicity?: string;
  targetMultiplicity?: string;
  /** An influence's strength, its `modifier` (AX-21; the ArchiMate 4 draft's too, AX4-6). */
  modifier?: string;
}

/** A box in a diagram's coordinates, as the format writes one. */
export interface ExchangeBox {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** A node on a diagram, absolute coordinates. */
export interface ExchangeNode {
  id: string;
  /** The `xsi:type` of the node — `Element`, `Container`, `Label`. */
  kind: string;
  elementRef?: string;
  /** The node it is drawn inside, when nested. */
  parentId?: string;
  /** A Container's or a Label's text: its first `<label>`. */
  label?: string;
  /** Each of its `<label>`s, in its language: the first in each language, in the file's order (AX-23). */
  labels?: LangText[];
  /** The view a node opens (its first `<viewRef ref>`): on a Label, a reference to another view. */
  viewRef?: string;
  /** Its `<style>`, as its look. */
  style?: Appearance;
  /** An element node's `notation`, `box` or `icon` (the ArchiMate 4 draft's, which 3.x files hold too: AX4-7, AX-30); absent, `box`. */
  notation?: string;
  x: number;
  y: number;
  w: number;
  h: number;
}

/** A connection on a diagram. */
export interface ExchangeConnection {
  id: string;
  relationshipRef?: string;
  /** Node ids. */
  source: string;
  target: string;
  bendpoints: Point[];
  /** Its `<style>`, as its look. */
  style?: Appearance;
  /** A line standing for no relationship: its first `<label>`, its text. */
  label?: string;
  /** Each of its `<label>`s, in its language ({@link ExchangeNode.labels}). */
  labels?: LangText[];
  /** Where its ends are, its `sourceAttachment` and `targetAttachment` (AX-22; the ArchiMate 4 draft's too, AX4-10). */
  sourceAttachment?: Point;
  targetAttachment?: Point;
  /** Where its name was moved to (the ArchiMate 4 draft's `labelPosition`, which 3.x files hold too: AX4-9, AX-30). */
  labelPosition?: ExchangeBox;
}

/** A diagram. */
export interface ExchangeView {
  id: string;
  name?: string;
  /** Each of its names and its documentation's texts, in their languages ({@link ExchangeConcept.names}). */
  names?: LangText[];
  documentations?: LangText[];
  viewpoint?: string;
  /** The viewpoint of the file's own it refers to, by its identifier (`viewpointRef`, AX-34). */
  viewpointRef?: string;
  properties?: ExchangeProperty[];
  nodes: ExchangeNode[];
  connections: ExchangeConnection[];
}

/**
 * A viewpoint a file defines (AX-34): a `<viewpoint>` of its `<viewpoints>`, with what of it has a place in a model —
 * its names and documentation, what it is for and the types it allows.
 */
export interface ExchangeViewpoint {
  id: string;
  /** Each of its names and its documentation's texts, in their languages ({@link ExchangeConcept.names}). */
  names?: LangText[];
  documentations?: LangText[];
  /** What it is for, as its `<viewpointPurpose>` lists it: `Designing`, `Deciding`, `Informing`. */
  purposes?: string[];
  /** The element types it allows, by the format's names (`<allowedElementType type>`). */
  elementTypes: string[];
  /** The relationship types it allows, likewise (`<allowedRelationshipType type>`). */
  relationshipTypes: string[];
}

/**
 * A folder of the file's `<organizations>` (AX-9): an `<item>` with a `<label>`, read as the ArchiMate converter reads
 * one (`ExchangeParser.parseFolders`).
 */
export interface ExchangeFolder {
  /** Its path as the converter names it: the labels from the top folder down, each {@link folderSlug}, joined with `--`. */
  id: string;
  /** Its first `<label>`, trimmed. */
  name: string;
  /** Each of its `<label>`s, in its language ({@link ExchangeNode.labels}). */
  labels?: LangText[];
  /** The folders in it, in the file's order. */
  folders: ExchangeFolder[];
  /** The identifiers its items name — elements, relationships, views — in the file's order. */
  members: string[];
  /** Its own identifier, where the file gives its `<item>` one (AX-29). */
  identifier?: string;
}

/** A `<propertyDefinition>`: what a property's `propertyDefinitionRef` names. */
export interface ExchangePropertyDefinition {
  id: string;
  /** Its name; none written empty. */
  name?: string;
  /** Each of its names and its documentation's texts, in their languages ({@link ExchangeConcept.names}). */
  names?: LangText[];
  documentations?: LangText[];
  /**
   * The format's data type: `string`, `boolean`, `currency`, `date`, `time`, `number`; in the ArchiMate 4 draft also
   * `integer`, `real`, `url`; or the identifier of a type definition ({@link ExchangeTypeDefinition}).
   */
  type: string;
  /** The profile it is an attribute of (`profileDefinitionRef`): a profile definition's identifier. */
  profile?: string;
  /** The values it starts with, its `<defaultValue>`s: each with text, in the file's order. */
  defaults?: LangText[];
}

/** A name in each of its languages, of something a file identifies: a type definition's literal, a structure's field. */
export interface ExchangeNamed {
  id: string;
  names: LangText[];
}

/**
 * A `<typeDefinition>`, a type a property definition may name: an enumeration, with its literals, or a structure, with
 * its fields — each field's type a basic type or another type definition's identifier. A field is identified as its
 * file identifies it: by `identifier` in the ArchiMate 4 draft, by `fieldRef` in a 3.x file.
 */
export interface ExchangeTypeDefinition extends ExchangeNamed {
  kind: 'enumeration' | 'structure';
  literals?: ExchangeNamed[];
  fields?: Array<ExchangeNamed & { type: string }>;
}

/**
 * A `<profileDefinition>`: a profile, or — `specialization` — a specialization. Its attributes are the property
 * definitions that name it ({@link ExchangePropertyDefinition.profile}).
 */
export interface ExchangeProfileDefinition extends ExchangeNamed {
  documentations?: LangText[];
  /** The element and relationship types it may be assigned to, as written, each once; none, any concept. */
  assignableTypes: string[];
  /** A specialization (`specialization="true"`); absent, a profile that is none. */
  specialization?: boolean;
}

/** Everything read from one exchange file. */
export interface ExchangeModel {
  /** Which version of the format it is (`exchange-versions.ts`): read from its namespace, and written so. */
  version?: ExchangeVersion['id'];
  /** The model's `identifier` (AX-23). */
  identifier?: string;
  /** The model's own `version`, as written (AX-32): not the format's ({@link ExchangeModel.version}). */
  modelVersion?: string;
  /** Its metadata: the Dublin Core elements its `<metadata>` holds, in the file's order (AX-32). */
  metadata?: ExchangeMetadata[];
  name?: string;
  documentation?: string;
  lang?: string;
  /** Each of its names and its documentation's texts, in their languages ({@link ExchangeConcept.names}). */
  names?: LangText[];
  documentations?: LangText[];
  /** Its own properties. */
  properties?: ExchangeProperty[];
  elements: ExchangeConcept[];
  relationships: ExchangeRelationship[];
  views: ExchangeView[];
  /** The viewpoints it defines, in the file's order (AX-34). */
  viewpoints?: ExchangeViewpoint[];
  /** The folders at the top of its `<organizations>`, when it has any. */
  folders?: ExchangeFolder[];
  /**
   * Its property definitions, every one in the file's order, whether a property names it or not (AX-23): a profile's
   * attributes are among them.
   */
  propertyDefinitions?: ExchangePropertyDefinition[];
  /** Its type definitions, in the file's order (AX-24). */
  typeDefinitions?: ExchangeTypeDefinition[];
  /** Its profile definitions, specializations among them, in the file's order (AX-24). */
  profileDefinitions?: ExchangeProfileDefinition[];
  /** What the file holds that was not read, counted: set by {@link parseArchiMateExchange} (AX-25). */
  notRead?: ExchangeNotRead;
}

/** One of a model's metadata (AX-32): a Dublin Core element by its name (`title`), with its text as written. */
export interface ExchangeMetadata {
  name: string;
  value: string;
  lang?: string;
}

/** What a file holds that {@link parseArchiMateExchange} does not read, counted for the import to say (AX-25). */
export interface ExchangeNotRead {
  /** The values a property says again: the same text in the same language, twice in one property. Each is kept once (AX-35). */
  values: number;
  /** References to a stereotype (`stereotypeRef`): the format declares the reference and no stereotype to refer to. */
  stereotypeRefs: number;
  /** The units of a value or a default (`unit`). */
  units: number;
  /** The places and sizes that are not in whole units, and the font sizes that are not whole: an export writes each rounded. */
  fractions: number;
  /**
   * What nothing reads ({@link unreadOf}): each element as `<metadata>` and each attribute with the element it is on,
   * as `<model version="…">`, with how many the file has. An element is counted once, with all it holds. The import
   * adds what the model does not come to hold ({@link applyExchangeModel}), under the same names.
   */
  unread: Record<string, number>;
}

// ── XML helpers ───────────────────────────────────────────────────────────

/** Children of `parent` with the given local name (any namespace), direct only. */
export function getChildElements(parent: Element, localName: string): Element[] {
  return Array.from(parent.children).filter((child) => child.localName === localName);
}

/** Text of the first direct child with the given local name, trimmed, or `null`. */
export function getChildText(parent: Element, localName: string): string | null {
  const child = getChildElements(parent, localName)[0];
  const text = child?.textContent?.trim();
  return text ? text : null;
}

/** A `<style>`'s line width as a look has one: a whole number of at least 1. None for any other — the format's 0 is no line. */
function lineWidthOf(style: Element): number | undefined {
  const lineWidth = Number(style.getAttribute('lineWidth'));
  return Number.isInteger(lineWidth) && lineWidth >= 1 ? lineWidth : undefined;
}

/**
 * A node's or a connection's `<style>` as its look: its fill and line colours
 * — the alpha the format's percentage — its line width, its font's name,
 * size, style and colour, and its `<labelAlignment>` as its text's alignment
 * and position: the ArchiMate 4 draft's, which 3.x files hold too (AX4-8,
 * AX-30). Nothing, without one.
 */
export function parseExchangeStyle(el: Element): Appearance | undefined {
  const style = getChildElements(el, 'style')[0];
  if (!style) return undefined;
  const colour = (parent: Element, name: string): string | undefined => {
    const c = getChildElements(parent, name)[0];
    const rgb = c ? ['r', 'g', 'b'].map((channel) => Number(c.getAttribute(channel))) : [];
    if (!c || rgb.length !== 3 || rgb.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return undefined;
    const alpha = c.getAttribute('a');
    const hex = `#${rgb.map((n) => n.toString(16).padStart(2, '0')).join('')}`;
    return withAlpha(hex, alpha === null || alpha === '' ? 1 : Number(alpha) / 100);
  };
  const appearance: Appearance = {};
  const fillColor = colour(style, 'fillColor');
  if (fillColor) appearance.fillColor = fillColor;
  const lineColor = colour(style, 'lineColor');
  if (lineColor) appearance.lineColor = lineColor;
  const lineWidth = lineWidthOf(style);
  if (lineWidth !== undefined) appearance.lineWidth = lineWidth;
  const font = getChildElements(style, 'font')[0];
  if (font) {
    const name = font.getAttribute('name')?.trim();
    if (name) appearance.fontName = name;
    const size = Math.round(Number(font.getAttribute('size')));
    if (size >= 1) appearance.fontSize = size;
    const fontStyle = fontStyleOf(font.getAttribute('style') ?? undefined);
    if (fontStyle) appearance.fontStyle = fontStyle;
    const fontColor = colour(font, 'color');
    if (fontColor) appearance.fontColor = fontColor;
  }
  const aligned = getChildElements(style, 'labelAlignment')[0];
  if (aligned) {
    const horizontal = aligned.getAttribute('horizontal')?.trim();
    if (horizontal === 'left' || horizontal === 'center' || horizontal === 'right') appearance.textAlignment = horizontal;
    const vertical = aligned.getAttribute('vertical')?.trim();
    if (vertical === 'top' || vertical === 'middle' || vertical === 'bottom') appearance.textPosition = vertical;
  }
  return appearanceOrNone(appearance);
}

function styleOf(el: Element): { style?: Appearance } {
  const style = parseExchangeStyle(el);
  return style ? { style } : {};
}

/** An `x` and a `y` attribute as a point; none where either is missing or not a number. */
function pointOf(el: Element | undefined): Point | undefined {
  if (!el) return undefined;
  const x = Number(el.getAttribute('x') ?? NaN);
  const y = Number(el.getAttribute('y') ?? NaN);
  return Number.isFinite(x) && Number.isFinite(y) ? { x, y } : undefined;
}

/** An `x`, `y`, `w` and `h` as a box; none where any is missing or not a number, or the box has no size. */
function boxOf(el: Element | undefined): ExchangeBox | undefined {
  const at = pointOf(el);
  const w = Number(el?.getAttribute('w') ?? NaN);
  const h = Number(el?.getAttribute('h') ?? NaN);
  return at && w > 0 && h > 0 ? { ...at, w, h } : undefined;
}

/** `xsi:type`, however the file spelled it. */
export function getXsiType(el: Element): string | null {
  return el.getAttributeNS(XSI, 'type') || el.getAttribute('xsi:type') || el.getAttribute('type') || null;
}

function langOf(el: Element | undefined): string | undefined {
  if (!el) return undefined;
  return el.getAttributeNS(XML_NS, 'lang') || el.getAttribute('xml:lang') || undefined;
}

/**
 * The texts of `parent`'s `localName` children, each trimmed with its language: the first with text in each language
 * (none being one), in the file's order (AX-13).
 */
export function langTexts(parent: Element, localName: string): LangText[] {
  const seen = new Set<string>();
  const texts: LangText[] = [];
  for (const child of getChildElements(parent, localName)) {
    const value = child.textContent?.trim();
    const lang = langOf(child);
    if (!value || seen.has(lang?.toLowerCase() ?? '')) continue;
    seen.add(lang?.toLowerCase() ?? '');
    texts.push({ value, ...(lang ? { lang } : {}) });
  }
  return texts;
}

/** The texts of `parent`'s `localName` children, each trimmed with its language: every one with text, in the file's order. */
function allTexts(parent: Element, localName: string): LangText[] {
  return getChildElements(parent, localName).flatMap((child) => {
    const value = child.textContent?.trim();
    const lang = langOf(child);
    return value ? [{ value, ...(lang ? { lang } : {}) }] : [];
  });
}

/** `{ [key]: texts }`, or nothing when there are none. */
function textsOf<K extends string>(key: K, texts: LangText[]): { [P in K]?: LangText[] } {
  return (texts.length > 0 ? { [key]: texts } : {}) as { [P in K]?: LangText[] };
}

function num(el: Element, attribute: string): number {
  const n = Number(el.getAttribute(attribute));
  return Number.isFinite(n) ? n : 0;
}

/**
 * A folder's label as the ArchiMate converter puts it in the folder's IRI: in lower case, each run of anything but
 * `a`–`z` and `0`–`9` a `-`, none at either end. *Technology & Physical* is `technology-physical`.
 */
export function folderSlug(label: string): string {
  return label
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

/**
 * The folders of `<organizations>` (`<organization>` in ArchiMate 2.1), read as the converter reads them (AX-9). An
 * item naming something (`identifierRef`, `identifierref` in 2.1) puts it in the folder the item is in — none, at the
 * top — and holds nothing itself. An item with a label is a folder named by its first label; one with neither is
 * none, and nor is anything in it: `unread` is told of each, and of each item at the top that names something
 * (AX-25). A folder keeps the identifier of its item (AX-29); that of an item naming something has no place, and
 * `unread` is told of it.
 */
function readFolders(root: Element, unread?: (name: string) => void): ExchangeFolder[] {
  const top: ExchangeFolder[] = [];
  const read = (parent: Element, path: string[], folder?: ExchangeFolder): void => {
    for (const item of getChildElements(parent, 'item')) {
      const ref = (item.getAttribute('identifierRef') ?? item.getAttribute('identifierref'))?.trim();
      const identifier = item.getAttribute('identifier')?.trim();
      if (ref) {
        if (folder) folder.members.push(ref);
        else unread?.('<item identifierRef="…">');
        if (identifier) unread?.('<item identifier="…">');
        continue;
      }
      const name = getChildText(item, 'label');
      if (!name) {
        unread?.('<item>');
        continue;
      }
      const inner: ExchangeFolder = {
        id: [...path, name].map(folderSlug).join('--'),
        name,
        ...textsOf('labels', langTexts(item, 'label')),
        folders: [],
        members: [],
        ...(identifier ? { identifier } : {}),
      };
      read(item, [...path, name], inner);
      (folder ? folder.folders : top).push(inner);
    }
  };
  for (const organizations of [...root.children].filter((child) => child.localName === 'organizations' || child.localName === 'organization')) {
    read(organizations, []);
  }
  return top;
}

// ── What is read ──────────────────────────────────────────────────────────

/** What {@link parseArchiMateExchange} reads of an element of one name: its attributes, and the elements in it. */
interface Reads {
  attributes?: readonly string[];
  children?: readonly string[];
  /** Read from a file of the ArchiMate 4 draft alone (`ExchangeVersion.multiplicities`). */
  draftAttributes?: readonly string[];
}

const TEXT: Reads = { attributes: ['xml:lang'] };
const POINT: Reads = { attributes: ['x', 'y'] };
const COLOUR: Reads = { attributes: ['r', 'g', 'b', 'a'] };
// A concept's `<label>` is its name where it has no `<name>`, as ArchiMate 2.1's files write one.
const CONCEPT = ['name', 'label', 'documentation', 'properties', 'property', 'profiles'];

/**
 * What the parser reads, by element name (AX-25): kept beside it, each line saying what its code reads. An element
 * or an attribute that is not here is read by nothing, and {@link unreadOf} counts it. Among them are a value's
 * `unit` and a view's and a line's `xsi:type`, which are accounted for: the first counted for itself, the others
 * given by what the element is.
 */
const READS: Readonly<Record<string, Reads>> = {
  model: {
    attributes: ['identifier', 'version'],
    // Its metadata is read by `metadataOf`, which says what of it nothing reads.
    children: ['name', 'documentation', 'properties', 'metadata', 'elements', 'relationships', 'organizations', 'organization', 'propertyDefinitions', 'typeDefinitions', 'profileDefinitions', 'views'],
  },
  name: TEXT,
  documentation: TEXT,
  label: TEXT,
  properties: { children: ['property'] },
  property: { attributes: ['propertyDefinitionRef', 'propertydefinitionref', 'propertyDefinition', 'propertyDefinitionId', 'key', 'name', 'value'], children: ['value'] },
  value: { attributes: ['xml:lang', 'unit'], children: ['field'] },
  defaultValue: { attributes: ['xml:lang', 'unit'] },
  elements: { children: ['element'] },
  element: { attributes: ['identifier', 'xsi:type', 'type'], children: CONCEPT },
  relationships: { children: ['relationship'] },
  relationship: {
    attributes: ['identifier', 'xsi:type', 'type', 'source', 'target', 'accessType', 'isDirected', 'modifier'],
    draftAttributes: ['sourceMultiplicity', 'targetMultiplicity'],
    children: CONCEPT,
  },
  profiles: { children: ['profile'] },
  profile: { attributes: ['profileDefinitionRef'] },
  organizations: { children: ['item'] },
  organization: { children: ['item'] },
  item: { attributes: ['identifier', 'identifierRef', 'identifierref'], children: ['label', 'item'] },
  propertyDefinitions: { children: ['propertyDefinition'] },
  propertyDefinition: { attributes: ['identifier', 'id', 'type', 'profileDefinitionRef'], children: ['name', 'documentation', 'defaultValue'] },
  typeDefinitions: { children: ['typeDefinition'] },
  typeDefinition: { attributes: ['identifier', 'kind'], children: ['name', 'literal', 'field'] },
  literal: { attributes: ['identifier'], children: ['name'] },
  // A structure's field, and a field of a value written as fields.
  field: { attributes: ['identifier', 'fieldRef', 'type'], children: ['name'] },
  profileDefinitions: { children: ['profileDefinition'] },
  profileDefinition: { attributes: ['identifier', 'specialization'], children: ['name', 'documentation', 'assignableType'] },
  assignableType: {},
  views: { children: ['viewpoints', 'diagrams'] },
  // A viewpoint the file defines (AX-34). Its concerns, its content, its modelling notes and its properties are not read.
  viewpoints: { children: ['viewpoint'] },
  viewpoint: { attributes: ['identifier'], children: ['name', 'documentation', 'viewpointPurpose', 'allowedElementType', 'allowedRelationshipType'] },
  viewpointPurpose: {},
  allowedElementType: { attributes: ['type'] },
  allowedRelationshipType: { attributes: ['type'] },
  diagrams: { children: ['view'] },
  view: { attributes: ['identifier', 'xsi:type', 'viewpoint', 'viewpointRef'], children: ['name', 'documentation', 'properties', 'property', 'node', 'connection'] },
  node: { attributes: ['identifier', 'xsi:type', 'type', 'elementRef', 'x', 'y', 'w', 'h', 'notation'], children: ['label', 'style', 'viewRef', 'node'] },
  viewRef: { attributes: ['ref'] },
  connection: {
    attributes: ['identifier', 'xsi:type', 'relationshipRef', 'source', 'target'],
    children: ['label', 'style', 'bendpoint', 'sourceAttachment', 'targetAttachment', 'labelPosition'],
  },
  bendpoint: POINT,
  sourceAttachment: POINT,
  targetAttachment: POINT,
  labelPosition: { attributes: ['x', 'y', 'w', 'h'] },
  style: { attributes: ['lineWidth'], children: ['fillColor', 'lineColor', 'font', 'labelAlignment'] },
  fillColor: COLOUR,
  lineColor: COLOUR,
  color: COLOUR,
  font: { attributes: ['name', 'size', 'style'], children: ['color'] },
  labelAlignment: { attributes: ['horizontal', 'vertical'] },
};

/**
 * An attribute's name as a file writes it, whatever prefix it chose (`xsi:type`, `xml:lang`). None for what says
 * nothing of the model: a namespace's declaration, and the place of a schema, a hint to whoever checks the file.
 */
function attributeName(attribute: Attr): string | undefined {
  if (attribute.namespaceURI === XMLNS_NS || attribute.name === 'xmlns' || attribute.name.startsWith('xmlns:')) return undefined;
  if (attribute.namespaceURI === XSI) return attribute.localName === 'type' ? 'xsi:type' : undefined;
  if (attribute.namespaceURI === XML_NS) return `xml:${attribute.localName}`;
  return attribute.localName;
}

/** The texts read one a language, the first (AX-13). */
const ONE_A_LANGUAGE = new Set(['name', 'documentation', 'label']);

/** The numbers an export writes whole, by their element: a place and a size in the format's units, and a font's size. */
const WHOLE: Record<string, readonly string[]> = {
  node: ['x', 'y', 'w', 'h'],
  bendpoint: ['x', 'y'],
  sourceAttachment: ['x', 'y'],
  targetAttachment: ['x', 'y'],
  labelPosition: ['x', 'y', 'w', 'h'],
  font: ['size'],
};

/** Dublin Core's elements (1.1), in its order: what a file's `<metadata>` is read for, and the order an export writes them in. */
export const DUBLIN_CORE_ELEMENTS: readonly string[] = [
  'title', 'creator', 'subject', 'description', 'publisher', 'contributor', 'date', 'type', 'format', 'identifier',
  'source', 'language', 'relation', 'coverage', 'rights',
];
/**
 * What an export names the schema of the metadata it writes, and its version, as the files that hold Dublin Core's
 * elements do; and where that schema is published, which a file names beside the format's: the format's schema asks
 * that an element in its metadata be declared.
 */
export const DUBLIN_CORE_SCHEMA = { name: 'Dublin Core', version: '1.1', location: 'http://dublincore.org/schemas/xmls/qdc/2008/02/11/dc.xsd' } as const;

/**
 * A model's `<metadata>` (AX-32): the Dublin Core elements it holds, straight in it or in a `<schemaInfo>`, each with
 * its text, trimmed, and its language — one that says nothing is none, as a name is. With them what nothing reads, by
 * name as {@link unreadOf} counts: a `<schemaInfo>`, which an export does not wrap them in; a `<schema>` or a
 * `<schemaversion>` an export would not write the same ({@link DUBLIN_CORE_SCHEMA}); an element of another
 * vocabulary; an element said twice. Metadata with no Dublin Core element is not read at all: `<metadata>`, once.
 */
function metadataOf(metadata: Element | undefined): { kept: ExchangeMetadata[]; unread: string[] } {
  const kept: ExchangeMetadata[] = [];
  const unread: string[] = [];
  if (!metadata) return { kept, unread };
  const said = new Set<string>();
  const dublinCore = (child: Element): boolean => {
    if (child.namespaceURI !== NAMESPACES.dc || !DUBLIN_CORE_ELEMENTS.includes(child.localName) || child.childElementCount > 0) return false;
    const value = child.textContent?.trim();
    if (!value) return true;
    const lang = langOf(child);
    const key = `${child.localName}\n${lang?.toLowerCase() ?? ''}\n${value}`;
    if (said.has(key)) unread.push(`<${child.localName}>`);
    else kept.push({ name: child.localName, value, ...(lang ? { lang } : {}) });
    said.add(key);
    return true;
  };
  let own = 0;
  for (let child = metadata.firstElementChild; child; child = child.nextElementSibling) {
    const name = child.localName;
    if (name === 'schemaInfo') {
      unread.push('<schemaInfo>');
      for (let inner = child.firstElementChild; inner; inner = inner.nextElementSibling) dublinCore(inner);
    } else if (name === 'schema' || name === 'schemaversion') {
      continue;
    } else {
      const before = kept.length;
      if (!dublinCore(child)) unread.push(`<${name}>`);
      own += kept.length - before;
    }
  }
  if (kept.length === 0) return { kept, unread: ['<metadata>'] };
  // The schema its own elements are of, named as an export names it, or not kept.
  const names: Array<[string, string]> = [['schema', DUBLIN_CORE_SCHEMA.name], ['schemaversion', DUBLIN_CORE_SCHEMA.version]];
  for (const [name, written] of names) {
    const given = getChildElements(metadata, name)[0]?.textContent?.trim();
    if (given !== undefined && (own === 0 || given !== written)) unread.push(`<${name}>`);
  }
  return { kept, unread };
}

/**
 * What a file holds that nothing reads (AX-25): each element and each attribute {@link READS} does not list, by name
 * with how many there are — an element once, with all it holds. So are a text beyond the first its parent has in one
 * language, and a concept's `<label>` beside its `<name>`; and a line width a look has no place for, the format's 0
 * among them. A reference to a stereotype is counted for itself. With them, `fractions`: how many numbers an export
 * writes whole are not.
 */
function unreadOf(root: Element, multiplicities: boolean): { unread: Record<string, number>; fractions: number } {
  /** The language a name or a documentation that says none is written in: the model's first name's, else English. */
  const modelLanguage = (langOf(getChildElements(root, 'name')[0]) ?? 'en').toLowerCase();
  const unread: Record<string, number> = {};
  let fractions = 0;
  const count = (name: string) => {
    unread[name] = (unread[name] ?? 0) + 1;
  };
  const known = new Map<string, { attributes: Set<string>; children: Set<string> }>();
  const knownOf = (name: string) => {
    let found = known.get(name);
    if (!found) {
      const reads = READS[name] ?? {};
      found = {
        attributes: new Set([...(reads.attributes ?? []), ...(multiplicities ? (reads.draftAttributes ?? []) : [])]),
        children: new Set(reads.children ?? []),
      };
      known.set(name, found);
    }
    return found;
  };
  const walk = (el: Element): void => {
    // The model's metadata says itself what of it nothing reads.
    if (el.localName === 'metadata' && el.parentElement === root) {
      for (const name of metadataOf(el).unread) count(name);
      return;
    }
    const { attributes, children } = knownOf(el.localName);
    for (let at = 0; at < el.attributes.length; at += 1) {
      const name = attributeName(el.attributes[at]!);
      if (name !== undefined && name !== 'stereotypeRef' && !attributes.has(name)) count(`<${el.localName} ${name}="…">`);
    }
    if (el.localName === 'style' && el.hasAttribute('lineWidth') && lineWidthOf(el) === undefined) count('<style lineWidth="…">');
    for (const attribute of WHOLE[el.localName] ?? []) {
      const n = Number(el.getAttribute(attribute) ?? NaN);
      if (Number.isFinite(n) && !Number.isInteger(n)) fractions += 1;
    }
    const concept = el.localName === 'element' || el.localName === 'relationship';
    const named = concept && getChildElements(el, 'name').length > 0;
    const languages = new Set<string>();
    /**
     * Whether `child` is a text in a language `el` has a text of that name in already. A name or a documentation that
     * says no language is in the model's, as it is written; a folder's, a figure's or a line's label in none.
     */
    const repeats = (child: Element): boolean => {
      const name = child.localName;
      if (!ONE_A_LANGUAGE.has(name) || !child.textContent?.trim()) return false;
      const text = `${name} ${langOf(child)?.toLowerCase() ?? (name !== 'label' || concept ? modelLanguage : '')}`;
      if (languages.has(text)) return true;
      languages.add(text);
      return false;
    };
    for (let child = el.firstElementChild; child; child = child.nextElementSibling) {
      const name = child.localName;
      if (name === 'stereotypeRef') continue;
      if (children.has(name) && !(named && name === 'label') && !repeats(child)) walk(child);
      else count(`<${name}>`);
    }
  };
  walk(root);
  return { unread, fractions };
}

// ── Parse ─────────────────────────────────────────────────────────────────

/**
 * Read an exchange file.
 *
 * @throws when the text is not well-formed XML or not an exchange model.
 */
export function parseArchiMateExchange(xml: string): ExchangeModel {
  const doc = new DOMParser().parseFromString(xml, 'application/xml');
  if (doc.getElementsByTagName('parsererror').length > 0) {
    throw new Error('Not well-formed XML');
  }
  const root = doc.documentElement;
  if (root.localName !== 'model') {
    throw new Error(`Not an ArchiMate exchange file (root element <${root.localName}>)`);
  }
  // Which version it is, by its namespace (AX4-4); what the ArchiMate 4 draft adds to a relationship is read from
  // its files alone, since ArchiMate 3.2 has no place for it. What it adds to a view is read from any, since 3.x
  // files hold it too (AX-30), as are a file's definitions and profiles (AX-24).
  const version = exchangeVersionOfNamespace(root.namespaceURI);
  const multiplicities = version.multiplicities;
  /** What is not read, counted (AX-25). */
  const notRead: ExchangeNotRead = { values: 0, stereotypeRefs: 0, units: 0, ...unreadOf(root, multiplicities) };
  /** One more of what nothing reads, found where the reading itself passes it by. */
  const unread = (name: string) => {
    notRead.unread[name] = (notRead.unread[name] ?? 0) + 1;
  };
  // A file of another namespace than the draft's is read as a 3.x file — ArchiMate 2.1's is — and an export is one.
  if ((root.namespaceURI ?? '').trim() !== version.xmlns) unread('<model xmlns="…">');
  // A reference to a stereotype, as an attribute or an element, and a value's unit, wherever a file has one: in one
  // walk from element to element, which a large file is read in as fast as it is long.
  const everyElement = (el: Element): void => {
    if (el.localName === 'stereotypeRef' || el.hasAttribute('stereotypeRef')) notRead.stereotypeRefs += 1;
    if ((el.localName === 'value' || el.localName === 'defaultValue') && el.hasAttribute('unit')) notRead.units += 1;
    for (let child = el.firstElementChild; child; child = child.nextElementSibling) everyElement(child);
  };
  everyElement(root);

  // Property definitions: id → name. Read as the ArchiMate converter reads them, so that a property's pair is named
  // as it names it: the last of a definition's names (one a language), trimmed.
  const trimmed = (text: string | null | undefined) => text?.trim() || undefined;
  const propertyNames = new Map<string, string>();
  /** Each definition's type: a value in a `unit` and a `value` field is an amount with its unit where it is a `currency` (AX-35). */
  const propertyTypes = new Map<string, string>();
  /** The definitions whole (AX-23): one may be a profile's attribute, of a type of its own, and one may be named by no property. */
  const propertyDefinitions: ExchangePropertyDefinition[] = [];
  for (const defs of getChildElements(root, 'propertyDefinitions')) {
    for (const def of getChildElements(defs, 'propertyDefinition')) {
      const id = def.getAttribute('identifier') ?? def.getAttribute('id');
      const name = trimmed(getChildElements(def, 'name').at(-1)?.textContent);
      if (id && name) propertyNames.set(id, name);
      if (!id) continue;
      propertyTypes.set(id, trimmed(def.getAttribute('type')) ?? 'string');
      const profile = trimmed(def.getAttribute('profileDefinitionRef'));
      propertyDefinitions.push({
        id,
        ...(name ? { name } : {}),
        ...textsOf('names', langTexts(def, 'name')),
        ...textsOf('documentations', langTexts(def, 'documentation')),
        type: trimmed(def.getAttribute('type')) ?? 'string',
        ...(profile ? { profile } : {}),
        ...textsOf('defaults', allTexts(def, 'defaultValue')),
      });
    }
  }
  const propertiesOf = (el: Element): ExchangeProperty[] => {
    const out: ExchangeProperty[] = [];
    // In a <properties> block, as the format has them, or — as some tools write them — straight in the element.
    const props = [...el.children].flatMap((child) =>
      child.localName === 'properties' ? getChildElements(child, 'property') : child.localName === 'property' ? [child] : [],
    );
    {
      for (const prop of props) {
        const ref =
          prop.getAttribute('propertyDefinitionRef') ??
          prop.getAttribute('propertydefinitionref') ??
          prop.getAttribute('propertyDefinition') ??
          prop.getAttribute('propertyDefinitionId') ??
          undefined;
        const name = prop.getAttribute('key') ?? prop.getAttribute('name') ?? (ref ? propertyNames.get(ref) : undefined);
        // Each <value> that says something (AX-35), once: a text in each language, or texts that are no translations.
        // One said twice is counted (AX-25).
        const said: ExchangeValue[] = [];
        const keys = new Set<string>();
        for (const el of getChildElements(prop, 'value')) {
          // A value written as fields: that value's fields, each by the field it is of. An amount with its unit, of a
          // definition that is a `currency`, is the amount in that currency. A structure's has no text of its own: as
          // one, its fields' texts in the file's order, whatever the file's layout puts between them.
          const fields = fieldValuesOf(el);
          const amount = ref !== undefined && propertyTypes.get(ref) === 'currency' ? amountOf(fields) : undefined;
          const text = trimmed(amount ? amount.value : fields.length > 0 ? fields.flatMap((f) => f.value || []).join(', ') : el.textContent);
          if (text === undefined) continue;
          // An amount is a number: it has no place for a language.
          const lang = amount ? undefined : langOf(el);
          const key = JSON.stringify([text, lang?.toLowerCase() ?? '', amount?.currency ?? '']);
          if (keys.has(key)) {
            notRead.values += 1;
            continue;
          }
          keys.add(key);
          said.push({
            value: text,
            ...(lang ? { lang } : {}),
            ...(amount ? { currency: amount.currency } : fields.length > 0 ? { fields } : {}),
          });
        }
        // With no <value>, its value attribute, else the text written in it.
        const own = [...prop.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent ?? '').find((t) => t.trim());
        const written = getChildElements(prop, 'value').length > 0 ? undefined : trimmed(prop.getAttribute('value') ?? own);
        // Its last value is the one the converter names its pair by.
        const last: ExchangeValue | undefined = said.at(-1) ?? (written !== undefined ? { value: written } : undefined);
        out.push({
          ...(ref ? { propertyId: ref } : {}),
          ...(name ? { name } : {}),
          ...(last ? { value: last.value } : {}),
          ...(last?.lang ? { lang: last.lang } : {}),
          ...(last?.currency ? { currency: last.currency } : {}),
          ...(last?.fields ? { fields: last.fields } : {}),
          ...(said.length > 1 ? { values: said } : {}),
        });
      }
    }
    return out;
  };
  const concept = (el: Element): ExchangeConcept => {
    // Its names: its <name>s, or, where it has none, its <label>s — as ArchiMate 2.1's files name a concept, and as
    // the converter reads one.
    const named = getChildElements(el, 'name').length > 0 ? 'name' : 'label';
    const nameEl = getChildElements(el, named)[0];
    const lang = langOf(nameEl);
    const profiles = profilesOf(el);
    return {
      id: el.getAttribute('identifier') ?? '',
      type: getXsiType(el) ?? '',
      ...(getChildText(el, named) ? { name: getChildText(el, named) as string } : {}),
      ...(getChildText(el, 'documentation') ? { documentation: getChildText(el, 'documentation') as string } : {}),
      ...(lang ? { lang } : {}),
      ...textsOf('names', langTexts(el, named)),
      ...textsOf('documentations', langTexts(el, 'documentation')),
      properties: propertiesOf(el),
      ...(profiles.length > 0 ? { profiles } : {}),
    };
  };

  const model: ExchangeModel = { version: version.id, elements: [], relationships: [], views: [] };
  const identifier = trimmed(root.getAttribute('identifier'));
  if (identifier) model.identifier = identifier;
  // Its own version, and what its metadata says in Dublin Core's elements (AX-32).
  const modelVersion = trimmed(root.getAttribute('version'));
  if (modelVersion) model.modelVersion = modelVersion;
  const metadata = metadataOf(getChildElements(root, 'metadata')[0]).kept;
  if (metadata.length > 0) model.metadata = metadata;
  const modelName = getChildText(root, 'name');
  if (modelName) model.name = modelName;
  const modelDoc = getChildText(root, 'documentation');
  if (modelDoc) model.documentation = modelDoc;
  const modelLang = langOf(getChildElements(root, 'name')[0]);
  if (modelLang) model.lang = modelLang;
  Object.assign(model, textsOf('names', langTexts(root, 'name')), textsOf('documentations', langTexts(root, 'documentation')));
  // Its own properties: in its <properties> block alone — a <property> straight in it would be no one's.
  const modelProperties = getChildElements(root, 'properties').length > 0 ? propertiesOf(root) : [];
  if (modelProperties.length > 0) model.properties = modelProperties;

  for (const block of getChildElements(root, 'elements')) {
    for (const el of getChildElements(block, 'element')) model.elements.push(concept(el));
  }
  for (const block of getChildElements(root, 'relationships')) {
    for (const el of getChildElements(block, 'relationship')) {
      const accessType = el.getAttribute('accessType');
      // The ArchiMate 4 draft's: how many at each end (AX4-5).
      const added = (name: string) => (multiplicities ? el.getAttribute(name)?.trim() || undefined : undefined);
      const sourceMultiplicity = added('sourceMultiplicity');
      const targetMultiplicity = added('targetMultiplicity');
      // An influence's strength, in 3.x as in the draft (AX-21, AX4-6), on whichever relationship has it, as the
      // converter reads it.
      const modifier = el.getAttribute('modifier')?.trim() || undefined;
      model.relationships.push({
        ...concept(el),
        source: el.getAttribute('source') ?? '',
        target: el.getAttribute('target') ?? '',
        ...(accessType ? { accessType } : {}),
        // True as XML Schema writes it: `true`, or `1`.
        ...(['true', '1'].includes(el.getAttribute('isDirected')?.trim() ?? '') ? { isDirected: true } : {}),
        ...(sourceMultiplicity ? { sourceMultiplicity } : {}),
        ...(targetMultiplicity ? { targetMultiplicity } : {}),
        ...(modifier ? { modifier } : {}),
      });
    }
  }

  for (const views of getChildElements(root, 'views')) {
    for (const defined of getChildElements(views, 'viewpoints').flatMap((viewpoints) => getChildElements(viewpoints, 'viewpoint'))) {
      const typesOf = (name: string) => getChildElements(defined, name).flatMap((allowed) => allowed.getAttribute('type')?.trim() || []);
      const purposes = getChildElements(defined, 'viewpointPurpose').flatMap((purpose) => purpose.textContent?.trim().split(/\s+/).filter(Boolean) ?? []);
      (model.viewpoints ??= []).push({
        id: defined.getAttribute('identifier') ?? '',
        ...textsOf('names', langTexts(defined, 'name')),
        ...textsOf('documentations', langTexts(defined, 'documentation')),
        ...(purposes.length > 0 ? { purposes } : {}),
        elementTypes: typesOf('allowedElementType'),
        relationshipTypes: typesOf('allowedRelationshipType'),
      });
    }
    for (const diagrams of getChildElements(views, 'diagrams')) {
      for (const viewEl of getChildElements(diagrams, 'view')) {
        const view: ExchangeView = {
          id: viewEl.getAttribute('identifier') ?? '',
          nodes: [],
          connections: [],
        };
        const name = getChildText(viewEl, 'name');
        if (name) view.name = name;
        Object.assign(view, textsOf('names', langTexts(viewEl, 'name')), textsOf('documentations', langTexts(viewEl, 'documentation')));
        const viewpoint = viewEl.getAttribute('viewpoint');
        if (viewpoint) view.viewpoint = viewpoint;
        const viewpointRef = viewEl.getAttribute('viewpointRef')?.trim();
        if (viewpointRef) view.viewpointRef = viewpointRef;
        const properties = propertiesOf(viewEl);
        if (properties.length > 0) view.properties = properties;

        const walk = (parent: Element, parentId?: string): void => {
          for (const nodeEl of getChildElements(parent, 'node')) {
            const id = nodeEl.getAttribute('identifier') ?? '';
            view.nodes.push({
              id,
              kind: getXsiType(nodeEl) ?? 'Element',
              ...(parentId ? { parentId } : {}),
              ...(nodeEl.getAttribute('elementRef') ? { elementRef: nodeEl.getAttribute('elementRef') as string } : {}),
              ...(getChildText(nodeEl, 'label') ? { label: getChildText(nodeEl, 'label') as string } : {}),
              ...textsOf('labels', langTexts(nodeEl, 'label')),
              ...(getChildElements(nodeEl, 'viewRef')[0]?.getAttribute('ref')
                ? { viewRef: getChildElements(nodeEl, 'viewRef')[0]!.getAttribute('ref') as string }
                : {}),
              ...styleOf(nodeEl),
              ...(nodeEl.getAttribute('notation')?.trim() ? { notation: nodeEl.getAttribute('notation')!.trim() } : {}),
              x: num(nodeEl, 'x'),
              y: num(nodeEl, 'y'),
              w: num(nodeEl, 'w'),
              h: num(nodeEl, 'h'),
            });
            walk(nodeEl, id);
          }
        };
        walk(viewEl);

        for (const connEl of getChildElements(viewEl, 'connection')) {
          view.connections.push({
            id: connEl.getAttribute('identifier') ?? '',
            ...(connEl.getAttribute('relationshipRef')
              ? { relationshipRef: connEl.getAttribute('relationshipRef') as string }
              : {}),
            source: connEl.getAttribute('source') ?? '',
            target: connEl.getAttribute('target') ?? '',
            bendpoints: getChildElements(connEl, 'bendpoint').map((bp) => ({ x: num(bp, 'x'), y: num(bp, 'y') })),
            ...styleOf(connEl),
            ...(getChildText(connEl, 'label') ? { label: getChildText(connEl, 'label') as string } : {}),
            ...textsOf('labels', langTexts(connEl, 'label')),
            ...lineEndsOf(connEl),
            ...namePlaceOf(connEl),
          });
        }
        model.views.push(view);
      }
    }
  }

  const folders = readFolders(root, unread);
  if (folders.length > 0) model.folders = folders;
  // Its definitions (AX-23, AX-24): its property definitions whole, its types and its profiles.
  if (propertyDefinitions.length > 0) model.propertyDefinitions = propertyDefinitions;
  const typeDefinitions = typeDefinitionsOf(root);
  if (typeDefinitions.length > 0) model.typeDefinitions = typeDefinitions;
  const profileDefinitions = profileDefinitionsOf(root);
  if (profileDefinitions.length > 0) model.profileDefinitions = profileDefinitions;
  if (notRead.values > 0 || notRead.stereotypeRefs > 0 || notRead.units > 0 || notRead.fractions > 0 || Object.keys(notRead.unread).length > 0) model.notRead = notRead;
  return model;
}

/** An attribute's text, trimmed; none when it is absent or empty. */
function attributeOf(el: Element, name: string): string | undefined {
  return el.getAttribute(name)?.trim() || undefined;
}

/** The fields of a value written as fields: each `<field fieldRef>` of a `<value>`, with its text. */
function fieldValuesOf(valueEl: Element): ExchangeFieldValue[] {
  return getChildElements(valueEl, 'field').flatMap((field) => {
    const ref = attributeOf(field, 'fieldRef');
    return ref ? [{ field: ref, value: field.textContent?.trim() ?? '' }] : [];
  });
}

/** The field an amount's currency is in, and the one its amount is in, as a 3.x file writes an amount with its unit. */
export const AMOUNT_UNIT_FIELD = 'unit';
export const AMOUNT_VALUE_FIELD = 'value';

/**
 * A value's fields as an amount in a currency (AX-35): a `unit` and a `value` field that each say something, and no
 * other. Any other fields are a structure's, or none.
 */
function amountOf(fields: readonly ExchangeFieldValue[]): { value: string; currency: string } | undefined {
  if (fields.length !== 2) return undefined;
  const currency = fields.find((f) => f.field === AMOUNT_UNIT_FIELD)?.value;
  const value = fields.find((f) => f.field === AMOUNT_VALUE_FIELD)?.value;
  return currency && value ? { value, currency } : undefined;
}

/** The profiles a concept is assigned: what its `<profiles>` name, each once, in the file's order. */
function profilesOf(el: Element): string[] {
  const refs = getChildElements(el, 'profiles')
    .flatMap((profiles) => getChildElements(profiles, 'profile'))
    .flatMap((profile) => attributeOf(profile, 'profileDefinitionRef') ?? []);
  return [...new Set(refs)];
}

/** What a file identifies and names: its identifier, and its names in their languages. */
function namedOf(el: Element): ExchangeNamed {
  return { id: attributeOf(el, 'identifier') ?? '', names: langTexts(el, 'name') };
}

/**
 * A file's type definitions: each an enumeration with its literals, or a structure with its fields — by its `kind`,
 * or, where it says neither, as a 3.x file does, by what it holds. A field is identified by its `identifier`, else by
 * its `fieldRef`.
 */
function typeDefinitionsOf(root: Element): ExchangeTypeDefinition[] {
  return getChildElements(root, 'typeDefinitions')
    .flatMap((block) => getChildElements(block, 'typeDefinition'))
    .map((el) => {
      const fields = getChildElements(el, 'field').map((field) => ({
        ...namedOf(field),
        id: attributeOf(field, 'identifier') ?? attributeOf(field, 'fieldRef') ?? '',
        type: attributeOf(field, 'type') ?? 'string',
      }));
      const said = attributeOf(el, 'kind');
      const structure = said === 'structure' || (said !== 'enumeration' && fields.length > 0);
      return structure
        ? { ...namedOf(el), kind: 'structure' as const, fields }
        : { ...namedOf(el), kind: 'enumeration' as const, literals: getChildElements(el, 'literal').map(namedOf) };
    });
}

/** A file's profile definitions, a specialization one that says so (`true`, or `1`, as XML Schema writes it). */
function profileDefinitionsOf(root: Element): ExchangeProfileDefinition[] {
  return getChildElements(root, 'profileDefinitions')
    .flatMap((block) => getChildElements(block, 'profileDefinition'))
    .map((el) => {
      const assignableTypes = getChildElements(el, 'assignableType').flatMap((type) => type.textContent?.trim() || []);
      const specialization = ['true', '1'].includes(attributeOf(el, 'specialization') ?? '');
      return {
        ...namedOf(el),
        ...textsOf('documentations', langTexts(el, 'documentation')),
        assignableTypes: [...new Set(assignableTypes)],
        ...(specialization ? { specialization: true } : {}),
      };
    });
}

/** A connection's ends, where its file gives them: 3.1's `sourceAttachment` and `targetAttachment`, the draft's too (AX-22). */
function lineEndsOf(connEl: Element): Pick<ExchangeConnection, 'sourceAttachment' | 'targetAttachment'> {
  const sourceAttachment = pointOf(getChildElements(connEl, 'sourceAttachment')[0]);
  const targetAttachment = pointOf(getChildElements(connEl, 'targetAttachment')[0]);
  return {
    ...(sourceAttachment ? { sourceAttachment } : {}),
    ...(targetAttachment ? { targetAttachment } : {}),
  };
}

/** Where a connection's name was moved to, as the ArchiMate 4 draft writes it, and 3.x files too (AX4-9, AX-30). */
function namePlaceOf(connEl: Element): Pick<ExchangeConnection, 'labelPosition'> {
  const labelPosition = boxOf(getChildElements(connEl, 'labelPosition')[0]);
  return labelPosition ? { labelPosition } : {};
}

// ── Map ───────────────────────────────────────────────────────────────────

/** The ontology class for an exchange type name: `version`'s class of that name, in `namespace`. */
export function exchangeTypeIri(xsiType: string, namespace = ARCHIMATE_NS, version: ExchangeVersion = ARCHIMATE3_EXCHANGE): string {
  return namespace + (version.classOfType[xsiType] ?? xsiType);
}

/**
 * A relationship's class: its `xsi:type`, made specific by the attributes the
 * ontology models as subclasses — an access's `accessType` (absent means
 * `Write`, the format's default) and an association's `isDirected`. When the
 * loaded ontology lacks the subclass, the type itself.
 */
export function exchangeRelationshipTypeIri(
  rel: ExchangeRelationship,
  namespace = ARCHIMATE_NS,
  known: (iri: string) => boolean = () => true,
  version: ExchangeVersion = ARCHIMATE3_EXCHANGE,
): string {
  // `ServingRelationship`, as ArchiMate 2.1's files and some tools spell it, is `Serving`, and 2.1's `UsedBy` is too:
  // the converter reads them so (AX-36).
  const type = listedRelationshipType(version, rel.type);
  const kind =
    type === 'Access'
      ? ACCESS_KINDS[rel.accessType ?? 'Write']
      : type === 'Association' && rel.isDirected
        ? 'DirectedAssociation'
        : undefined;
  const specific = kind ? namespace + kind : undefined;
  return specific && known(specific) ? specific : namespace + type;
}

/**
 * The ArchiMate 3.2 viewpoint an exchange file's `viewpoint` names, as the converter resolves it: by its letters and
 * digits, in any case, *Viewpoint* after them or not (`Application Cooperation` is
 * `archimate3/viewpoints#ApplicationCooperationViewpoint`); `undefined` for a name ArchiMate 3.2 has no viewpoint of
 * (ArchiMate 2.1's *Introductory*). The 3.x format's case of `viewpointIriOf` (`exchange-versions.ts`).
 */
export function exchangeViewpointIri(name: string): string | undefined {
  return viewpointIriOf(ARCHIMATE3_EXCHANGE, name);
}

/** The format's name of an ArchiMate 3.2 viewpoint ({@link exchangeViewpointIri} reversed); `undefined` for any other. */
export function exchangeViewpointName(viewpointIri: string): string | undefined {
  return viewpointNameOf(ARCHIMATE3_EXCHANGE, viewpointIri);
}

/** Dependencies of {@link applyExchangeModel}: the editor's own managers. */
export interface ApplyExchangeDeps {
  elements: ElementManager;
  relationships: RelationshipManager;
  views: ViewManager;
  /** The store the managers write to: a property's pair is written to it (Req 13.7). */
  store: RdfStore;
  modelIri: string;
  /** Whether the loaded ontology defines a class; unknown types are reported. */
  knownClass?: (iri: string) => boolean;
  /**
   * The version of the format the model is read as (`exchange-versions.ts`): its types, viewpoints and multiplicities. The
   * file's own when absent (`ExchangeModel.version`), else 3.x.
   */
  version?: ExchangeVersion;
  /** Resolve an exchange viewpoint name (`Layered`) to a viewpoint IRI; the version's (`viewpointIriOf`) when absent. */
  viewpointFor?: (name: string) => string | undefined;
  /** Namespace of the ArchiMate vocabulary the exchange types map into; the version's ontology when absent. */
  namespace?: string;
  /**
   * The model's namespace, where the imported concepts are named
   * (`m:element-{exchange id}`); derived from `modelIri` when omitted.
   */
  modelNamespace?: string;
}

/** What {@link applyExchangeModel} did. */
export interface ImportReport {
  elementCount: number;
  relationshipCount: number;
  viewCount: number;
  nodeCount: number;
  connectionCount: number;
  /** Exchange types no loaded ontology defines. */
  unrecognizedTypes: string[];
  /** Nodes standing for no element, or repeating one already placed. */
  skippedNodes: number;
  /** Visual groups and notes, drawn as figures. */
  figureCount: number;
  /** The folders written: one for two of the file's that the converter names alike. */
  folderCount: number;
  /** What was made of the file's profiles, and what was not (AX4-12). */
  profiles: ProfileImportReport;
  /** What the file holds that the model does not keep, counted (AX-25). */
  notKept: ImportNotKept;
}

/** What a file holds that the model imported from it does not keep, so that its export would not hold it (AX-25). */
export interface ImportNotKept extends ExchangeNotRead {
  /** The labels of a group, a note and a line beyond its first. */
  labels: number;
  /** The labels of an element's placement and of a relationship's line, each drawn with its concept's own name. */
  conceptLabels: number;
  /**
   * The values written as fields that are of no structure the file defines and are no amount with its unit — fields
   * of a definition that is no `currency`, or other than a unit and an amount: kept as one text.
   */
  fieldValues: number;
  /** The property definitions of a type that is neither the format's nor one the file defines: read as text. */
  undefinedTypes: number;
  /**
   * The values of a profile's text attribute that the file gives a language: a statement of the attribute is plain
   * text, as its shape asks. A custom property's value is kept in its language (AX-35).
   */
  valueLanguages: number;
  /**
   * The properties that say what another property of their concept says — the same definition, name and last value,
   * so the same pair, or the same value of a profile's attribute: the two are one, with the values of both (AX-35).
   */
  sameProperties: number;
  /** The views whose viewpoint an export names another way than the file does: as the format's list spells it. */
  viewpointNames: number;
  /**
   * The relationships, and the relationship types a profile is for, that the file names as ArchiMate 2.1's files do,
   * `ServingRelationship`, `UsedBy`: an export names each as 3.x lists it (AX-36).
   */
  typeNames: number;
  /** The elements, and the element types a profile is for, that the file names as ArchiMate 2.1 did, `InfrastructureService`: as {@link typeNames}. */
  elementTypeNames: number;
  /** The types a viewpoint allows that an export names another way than the file does: as the format lists them (AX-34). */
  allowedTypeNames: number;
  /** The definitions the file gives no name — a profile's, a type's, a property's: an export names each, as the format asks. */
  unnamedDefinitions: number;
  /** The specializations the file names no type for, on a concept: a class is under a type, so an export names the types of the concepts each is on. */
  specializationTypes: number;
  /** The ends of lines the file gives off what the line joins: kept, as a bend, since a line here ends on what it joins. */
  lineEnds: number;
  /** The views with a place left of or above their origin, which the format has none of: an export moves such a view, whole. */
  movedViews: number;
  /** The `Label` nodes that hold nodes, which only a `Container` or an `Element` does in the format: each is read as a group (AX-27). */
  notesHoldingNodes: number;
}

/** Nothing not kept. */
export const ALL_KEPT: Readonly<ImportNotKept> = {
  values: 0,
  stereotypeRefs: 0,
  units: 0,
  fractions: 0,
  unread: {},
  labels: 0,
  conceptLabels: 0,
  fieldValues: 0,
  undefinedTypes: 0,
  valueLanguages: 0,
  sameProperties: 0,
  viewpointNames: 0,
  typeNames: 0,
  elementTypeNames: 0,
  allowedTypeNames: 0,
  unnamedDefinitions: 0,
  specializationTypes: 0,
  lineEnds: 0,
  movedViews: 0,
  notesHoldingNodes: 0,
};

/**
 * What an import did not keep of a file, as it is said after the import (AX-25): *Not kept: 2 values that a property
 * says twice (each is kept once); 1 reference to a stereotype; what the import does not read: <metadata>, 3 × <view
 * viewpointRef="…">.* None when everything was kept.
 */
export function notKeptMessage(notKept: ImportNotKept): string | undefined {
  const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
  const listed = (items: string[]) => (items.length > 2 ? `${items.slice(0, -1).join(', ')} and ${items.at(-1)}` : items.join(' and '));
  const { values, labels, conceptLabels, stereotypeRefs, units, fieldValues, undefinedTypes, valueLanguages, sameProperties, unread } = notKept;
  const { viewpointNames, typeNames, elementTypeNames, allowedTypeNames, unnamedDefinitions, specializationTypes, lineEnds, movedViews, notesHoldingNodes, fractions } = notKept;
  const spellings = [
    ...(viewpointNames > 0 ? [count(viewpointNames, 'viewpoint name')] : []),
    ...(elementTypeNames > 0 ? [count(elementTypeNames, 'element type')] : []),
    ...(typeNames > 0 ? [count(typeNames, 'relationship type')] : []),
    ...(allowedTypeNames > 0 ? [count(allowedTypeNames, 'type a viewpoint allows', 'types a viewpoint allows')] : []),
  ];
  // What nothing reads, by name: the first few, each with how many where there are several.
  const names = Object.keys(unread).sort();
  const shown = names.slice(0, UNREAD_SHOWN).map((name) => (unread[name]! > 1 ? `${unread[name]} × ${name}` : name));
  const more = names.length - shown.length;
  const parts = [
    ...(values > 0 ? [`${count(values, 'value')} that a property says twice (${values === 1 ? 'it' : 'each'} is kept once)`] : []),
    ...(sameProperties > 0
      ? [
          `${count(sameProperties, 'property', 'properties')} that ${sameProperties === 1 ? 'says' : 'say'} what another of ` +
            `${sameProperties === 1 ? 'its' : 'their'} concept says (the two are kept as one)`,
        ]
      : []),
    ...(labels > 0 ? [`${count(labels, 'label')} where a group, a note or a line has several (its first is kept)`] : []),
    ...(conceptLabels > 0 ? [`${count(conceptLabels, 'label')} on an element’s placement or a relationship’s line (drawn with its own name)`] : []),
    ...(valueLanguages > 0 ? [`the language of ${count(valueLanguages, 'value')} of a profile’s text attribute (kept as text in no language)`] : []),
    ...(fieldValues > 0 ? [`the fields of ${count(fieldValues, 'value')} of no structure the file defines (kept as one text)`] : []),
    ...(units > 0 ? [`the unit of ${count(units, 'value')}`] : []),
    ...(undefinedTypes > 0 ? [`the type of ${count(undefinedTypes, 'property definition')}, which the file does not define (read as text)`] : []),
    ...(stereotypeRefs > 0 ? [`${count(stereotypeRefs, 'reference')} to a stereotype`] : []),
    ...(spellings.length > 0
      ? [`the spelling of ${listed(spellings)} (written as the format lists ${viewpointNames + elementTypeNames + typeNames + allowedTypeNames === 1 ? 'it' : 'them'})`]
      : []),
    ...(unnamedDefinitions > 0 ? [`${count(unnamedDefinitions, 'definition')} with no name (an export names ${unnamedDefinitions === 1 ? 'it' : 'each'})`] : []),
    ...(specializationTypes > 0
      ? [
          `${count(specializationTypes, 'specialization')} that ${specializationTypes === 1 ? 'names' : 'name'} no type ` +
            `(an export names the types of what ${specializationTypes === 1 ? 'it' : 'each'} is assigned to)`,
        ]
      : []),
    ...(lineEnds > 0 ? [`${count(lineEnds, 'line end')} given off what the line joins (kept as a bend)`] : []),
    ...(movedViews > 0 ? [`the place of ${count(movedViews, 'view')} that ${movedViews === 1 ? 'has' : 'have'} something left of or above the origin (an export moves ${movedViews === 1 ? 'it' : 'each'} whole)`] : []),
    ...(notesHoldingNodes > 0 ? [`${count(notesHoldingNodes, 'note')} that ${notesHoldingNodes === 1 ? 'holds' : 'hold'} other nodes (read as a group)`] : []),
    ...(fractions > 0 ? [`${count(fractions, 'number')} of a place or a size that ${fractions === 1 ? 'is' : 'are'} not whole (written rounded)`] : []),
    ...(names.length > 0 ? [`what the import does not read: ${shown.join(', ')}${more > 0 ? ` and ${count(more, 'other')}` : ''}`] : []),
  ];
  return parts.length > 0 ? `Not kept: ${parts.join('; ')}.` : undefined;
}

/** How many names of what nothing reads the message lists. */
const UNREAD_SHOWN = 8;

/**
 * What an import made of a file, as it is said after it: *Imported 45 elements, 19 relationships, 2 views, 2 folders,
 * 4 profiles.* A model opens on a view, and one that places nothing has its elements laid out, so that it is not an
 * empty canvas: `autoPlaced` is how many were. A view made for a file that has none, and a layout the file does not
 * give, are what an export of the model holds and the file does not, and are said (AX-25).
 */
export function importedMessage(result: ImportReport & { autoPlaced: number }): string {
  const folders = result.folderCount > 0 ? `, ${result.folderCount} folders` : '';
  const profiles = result.profiles.profiles > 0 ? `, ${result.profiles.profiles} profiles` : '';
  const placed = result.autoPlaced;
  const elements = placed === 1 ? 'its element is' : `its ${placed} elements are`;
  const made =
    result.viewCount === 0
      ? ` The file has no view: ${placed > 0 ? `${elements} laid out on one made for the model` : 'an empty one is made for the model'}, which an export holds.`
      : placed > 0
        ? ` The file places nothing on a view: ${elements} laid out on one of its views, which an export holds.`
        : '';
  return `Imported ${result.elementCount} elements, ${result.relationshipCount} relationships, ${result.viewCount} views${folders}${profiles}.${made}`;
}

/** An exchange identifier as one path segment, encoded as the converters encode it (`pathSegment`). */
function safeId(id: string): string {
  return pathSegment(id.trim() || 'unnamed');
}

/** A shape id that is another id followed by a shape part's name (`-style`, `-point-0`), and that other id. */
const SHAPE_PART = /^(.*)-(?:(?:style|label-expression)(?:-[0-9a-f]{8})?|label|points-\d+|point-\d+)$/;

/**
 * Write a parsed exchange model into the store as a Linked.Archi model.
 *
 * The caller owns the model resource (`deps.modelIri`) and clears whatever was
 * in the store before; this adds the concepts and views.
 */
export function applyExchangeModel(model: ExchangeModel, deps: ApplyExchangeDeps): ImportReport {
  const version = deps.version ?? (model.version === ARCHIMATE4_EXCHANGE.id ? ARCHIMATE4_EXCHANGE : ARCHIMATE3_EXCHANGE);
  const ns = deps.namespace ?? version.ontology;
  const known = deps.knownClass ?? (() => true);
  const report: ImportReport = {
    elementCount: 0,
    relationshipCount: 0,
    viewCount: 0,
    nodeCount: 0,
    connectionCount: 0,
    unrecognizedTypes: [],
    skippedNodes: 0,
    figureCount: 0,
    folderCount: 0,
    profiles: NO_PROFILES_WRITTEN.report,
    notKept: { ...ALL_KEPT, ...model.notRead, unread: { ...model.notRead?.unread } },
  };
  const unrecognized = new Set<string>();
  /**
   * One more of what the model does not come to hold, by its element's name, as what nothing reads is counted (AX-25):
   * what says no type, what is of or between something that is not imported, and what names something the file or
   * the metamodel does not have.
   */
  const passedBy = (name: string) => {
    report.notKept.unread[name] = (report.notKept.unread[name] ?? 0) + 1;
  };
  const iriOf = new Map<string, string>();
  // Exchange identifiers are kept — a re-import names the same concepts alike — and named as the ArchiMate
  // converter names them (DD-41): `element/{id}`, `relationship/{id}`, `view/{id}`, and a view's nodes and
  // lines in the view's IRI, `{view}#node-{id}` and `{view}#link-{id}`, so an import and a conversion of one
  // file give the same local names.
  //
  // A shape's parts are joined to it with `-` (`{node}-style`, `{link}-point-0`), so an id that is another
  // shape's id followed by a part's name — `n1-style` beside `n1` in one view — would name that shape's part.
  // Such a shape gets a UUID instead; the converter fails the conversion.
  const base = ensureNamespace(deps.modelNamespace ?? derivedNamespace(deps.modelIri));
  const shapeIri = (viewIri: string, kind: 'node' | 'link', id: string, ids: ReadonlySet<string>) => {
    const owner = SHAPE_PART.exec(id)?.[1];
    return viewIri.includes('#') || (owner !== undefined && ids.has(owner)) ? undefined : `${viewIri}#${kind}-${safeId(id)}`;
  };
  const literal = (value: string, lang?: string) =>
    DataFactory.literal(value, lang ?? model.lang ?? 'en') as unknown as Term;

  /** The structures the file defines, by identifier, and each property definition's type: a value in fields is of one, or kept as text. */
  const structures = new Set((model.typeDefinitions ?? []).filter((type) => type.kind === 'structure').map((type) => type.id));
  const typeOfDefinition = new Map((model.propertyDefinitions ?? []).map((definition) => [definition.id, definition.type]));
  // Each property a custom property, as the ArchiMate converter writes it: its pair named by what it says, so a
  // property imported and the same one converted are one resource; two of one name are two values (Req 13.7). A
  // property of a profile's attribute is a value of that attribute where it takes it (AX4-12).
  const writeProperties = (iri: string, properties: readonly ExchangeProperty[]) => {
    // What the concept has been given: a property that says it again is one with the first, and counted (AX-25).
    const given = new Set<string>();
    const again = (key: string) => {
      if (given.has(key)) report.notKept.sameProperties += 1;
      given.add(key);
    };
    for (const prop of properties) {
      // A value in fields that is of no structure and is no amount with its unit is kept as its fields' text (AX-25).
      const ofStructure = structures.has(typeOfDefinition.get(prop.propertyId ?? '') ?? '');
      if (!ofStructure) report.notKept.fieldValues += (prop.values ?? [prop]).filter((value) => value.fields?.length).length;
      const value = profiles.valueOf(prop);
      if (value) {
        // A statement of a text attribute is plain text: one of a number, a date or a list has no place for a language.
        if (prop.lang && isPlainText(value.object)) report.notKept.valueLanguages += 1;
        const said = value.object as { termType: string; value: string; language?: string; datatype?: { value: string } };
        again(JSON.stringify([value.predicate, said.termType, said.value, said.language ?? '', said.datatype?.value ?? '']));
        deps.store.addQuads([triple(nn(iri), nn(value.predicate), value.object)]);
        continue;
      }
      // A custom property says each value the file gives it (AX-35): a text in its language, an amount in its
      // currency. The pair is named by its last, as the converter names it, and has the others beside it.
      const pair = addCustomProperty(deps.store, iri, prop.name, prop.value, prop.propertyId, prop.lang, prop.currency);
      again(pair);
      if (prop.values) {
        const others = prop.values.map((said) => ({ value: said.value, ...(said.lang ? { language: said.lang } : {}), ...(said.currency ? { currency: said.currency } : {}) }));
        addCustomPropertyValues(deps.store, pair, others);
      }
    }
  };
  /**
   * `iri`'s values of `predicate` made the file's texts, each in its own language — the managers write a name in
   * English — one a language, the first (AX-13). None leaves what is there.
   */
  const writeTexts = (iri: string, predicate: string, texts: readonly LangText[] | undefined) => {
    if (!texts?.length) return;
    const subject = nn(iri);
    const p = nn(predicate);
    deps.store.removeQuads(deps.store.getQuads(subject, p, null, DataFactory.defaultGraph() as unknown as NamedNode));
    const languages = new Set<string>();
    const quads: Quad[] = [];
    for (const text of texts) {
      const value = literal(text.value, text.lang);
      const language = (value as unknown as { language: string }).language.toLowerCase();
      if (languages.has(language)) continue;
      languages.add(language);
      quads.push(triple(subject, p, value));
    }
    deps.store.addQuads(quads);
  };
  /** Its names and its documentation, each in its language: `concept.documentation` in its name's when no texts say. */
  const writeNamesAndDocumentation = (iri: string, concept: Pick<ExchangeConcept, 'names' | 'documentations' | 'documentation' | 'lang'>) => {
    writeTexts(iri, NAMESPACES.skos + 'prefLabel', concept.names);
    const documentation = concept.documentations ?? (concept.documentation ? [{ value: concept.documentation, ...(concept.lang ? { lang: concept.lang } : {}) }] : []);
    writeTexts(iri, NAMESPACES.skos + 'definition', documentation);
  };
  const writeExtras = (iri: string, concept: ExchangeConcept) => {
    writeNamesAndDocumentation(iri, concept);
    writeProperties(iri, concept.properties);
  };
  /**
   * What the file says of a relationship beyond its type, on it as the ontology's properties say it, each as written:
   * an influence's strength (`influenceStrength`: 3.x's `am:`, AX-21, as the converter writes it; the draft's `am4:`,
   * AX4-6) and, from the ArchiMate 4 draft, how many at each end (`am4:sourceMultiplicity`, `am4:targetMultiplicity`,
   * AX4-5).
   */
  const writeRelationshipAdditions = (iri: string, rel: ExchangeRelationship) => {
    const said: Array<[string, string | undefined]> = [
      ['sourceMultiplicity', rel.sourceMultiplicity],
      ['targetMultiplicity', rel.targetMultiplicity],
      ['influenceStrength', rel.modifier],
    ];
    deps.store.addQuads(
      said.flatMap(([local, value]) => (value ? [triple(nn(iri), nn(ns + local), DataFactory.literal(value) as unknown as Term)] : [])),
    );
  };

  // The file's profiles and definitions (AX4-12, AX-24), before the concepts: a concept is made of its
  // specialization's class. A type a profile names is an element type, else a relationship type, each spelled any way
  // a concept's is (AX-36).
  const classOfType = (type: string): string | undefined => {
    const element = listedElementType(version, type);
    const cls = version.elementTypes.includes(element) ? exchangeTypeIri(element, ns, version) : ns + listedRelationshipType(version, type);
    return known(cls) ? cls : undefined;
  };
  /** A type a profile is for, as {@link classOfType} reads it, counted where an export spells it as the format lists it. */
  const assignableClassOf = (type: string): string | undefined => {
    const cls = classOfType(type);
    if (cls && listedElementType(version, type) !== type) report.notKept.elementTypeNames += 1;
    else if (cls && listedRelationshipType(version, type) !== type) report.notKept.typeNames += 1;
    return cls;
  };
  const assigned: AssignedConcept[] = [];
  for (const el of model.elements) {
    const cls = classOfType(el.type);
    if (el.profiles?.length && cls) assigned.push({ concept: el, type: cls, cls });
  }
  for (const rel of model.relationships) {
    const type = classOfType(rel.type);
    if (rel.profiles?.length && type) assigned.push({ concept: rel, type, cls: exchangeRelationshipTypeIri(rel, ns, known, version) });
  }
  // A file that assigns profiles and defines none has each assignment counted.
  const defined = Boolean(model.propertyDefinitions?.length || model.profileDefinitions?.length || model.typeDefinitions?.length || assigned.length);
  const profiles = defined
    ? writeExchangeProfiles(model, assigned, { store: deps.store, modelIri: deps.modelIri, classOfType: assignableClassOf, language: model.lang ?? 'en', version })
    : NO_PROFILES_WRITTEN;
  report.profiles = profiles.report;
  report.notKept.undefinedTypes = profiles.undefinedTypes;
  report.notKept.unnamedDefinitions = profiles.unnamed;
  report.notKept.specializationTypes = profiles.typesNamed;
  for (const type of profiles.unknownTypes) unrecognized.add(type);
  /** A concept's classes besides the one it was made of: typed with each. */
  const alsoOf = (iri: string, classes: readonly string[]) => deps.store.addQuads(classes.map((cls) => triple(nn(iri), nn(RDF_TYPE), nn(cls))));

  // The identifier the file gives the model, each element, relationship and view, and each node and connection, kept
  // as it gives it (AX-29): a `dcterms:identifier`, and nothing else. An export identifies a thing by that, and by the
  // last part of its IRI only where it keeps none. Written at once, below.
  const identifiers: Quad[] = [];
  const identifiedBy = (iri: string, id: string): void => {
    if (id.trim()) identifiers.push(triple(nn(iri), nn(DCTERMS_IDENTIFIER), DataFactory.literal(id.trim()) as unknown as Term));
  };
  // The model's own identifier, names, documentation and properties (AX-13), on the model the caller made.
  if (model.identifier) identifiedBy(deps.modelIri, model.identifier);
  writeNamesAndDocumentation(deps.modelIri, model);
  writeProperties(deps.modelIri, model.properties ?? []);
  // Its version, and its metadata: each Dublin Core element the property of its name, said of the model (AX-32).
  deps.store.addQuads([
    ...(model.modelVersion ? [triple(nn(deps.modelIri), nn(NAMESPACES.owl + 'versionInfo'), DataFactory.literal(model.modelVersion) as unknown as Term)] : []),
    ...(model.metadata ?? []).map((m) => triple(nn(deps.modelIri), nn(NAMESPACES.dc + m.name), DataFactory.literal(m.value, m.lang?.toLowerCase()) as unknown as Term)),
  ]);

  for (const el of model.elements) {
    const type = listedElementType(version, el.type);
    const typeIri = exchangeTypeIri(type, ns, version);
    if (!el.type || !known(typeIri)) {
      if (el.type) unrecognized.add(el.type);
      else passedBy('<element>');
      continue;
    }
    // Of its specializations' classes in place of its type's, and of its other profiles' beside them (AX4-12).
    const own = profiles.specializationsOf(el);
    // An element the file gives no name has none (AX-23).
    const iri = deps.elements.createElement(own[0] ?? typeIri, deps.modelIri, {
      iri: `${base}element/${safeId(el.id)}`,
      ...(el.name ? { label: el.name } : {}),
      ...(el.lang ?? model.lang ? { language: el.lang ?? model.lang } : {}),
    }).value;
    alsoOf(iri, [...own.slice(1), ...profiles.othersOf(el)]);
    iriOf.set(el.id, iri);
    identifiedBy(iri, el.id);
    writeExtras(iri, el);
    // Named as ArchiMate 2.1 named it: an export names it as 3.x lists it (AX-36).
    if (type !== el.type) report.notKept.elementTypeNames += 1;
    report.elementCount += 1;
  }

  // Relationships may point at relationships, so resolve in passes until stable.
  const pending = [...model.relationships];
  let progressed = true;
  while (pending.length > 0 && progressed) {
    progressed = false;
    for (let i = 0; i < pending.length; ) {
      const rel = pending[i];
      const typeIri = exchangeRelationshipTypeIri(rel, ns, known, version);
      if (!rel.type || !known(typeIri)) {
        if (rel.type) unrecognized.add(rel.type);
        else passedBy('<relationship>');
        pending.splice(i, 1);
        continue;
      }
      const source = iriOf.get(rel.source);
      const target = iriOf.get(rel.target);
      if (!source || !target) {
        i += 1;
        continue;
      }
      const iri = `${base}relationship/${safeId(rel.id)}`;
      // Of its specializations' classes in place of its own — each names its type's plain predicate — and of its
      // other profiles' beside them, as an element is (AX4-12).
      const own = profiles.specializationsOf(rel);
      if (deps.relationships.createQualifiedRelationship) {
        deps.relationships.createQualifiedRelationship({
          typeIri: own[0] ?? typeIri,
          sourceIri: source,
          targetIri: target,
          modelIri: deps.modelIri,
          iri,
          ...(rel.name ? { label: rel.name } : {}),
        });
        alsoOf(iri, [...own.slice(1), ...profiles.othersOf(rel)]);
      }
      iriOf.set(rel.id, iri);
      identifiedBy(iri, rel.id);
      writeExtras(iri, rel);
      writeRelationshipAdditions(iri, rel);
      // Named as ArchiMate 2.1's files name it: an export names it as 3.x lists it (AX-25, AX-36).
      if (listedRelationshipType(version, rel.type) !== rel.type) report.notKept.typeNames += 1;
      report.relationshipCount += 1;
      pending.splice(i, 1);
      progressed = true;
    }
  }
  // Those left have an end the model does not hold.
  pending.forEach(() => passedBy('<relationship>'));

  /** The views a diagram model reference may open: those of the file. */
  const viewIds = new Set(model.views.map((view) => view.id));
  /** The views written, by IRI: what a folder may list. */
  const writtenViews: string[] = [];
  const viewpointFor = deps.viewpointFor ?? ((name: string) => viewpointIriOf(version, name));

  // The viewpoints the file defines (AX-34): each a viewpoint of the model's own, in the model's graph as its profiles
  // are, with its identifier, its names and documentation, what it is for and the types it allows. One that has no
  // identifier, or another's, is none: no view can refer to it.
  const definedViewpoints = new Map<string, string>();
  const typeKey = (type: string) => type.toLowerCase().replace(/[^a-z0-9]+/g, '');
  const elementTypeOfKey = new Map([
    ...version.elementTypes.map((type) => [typeKey(type), type] as const),
    // ArchiMate 2.1's names, as a concept's type is read (AX-36).
    ...Object.entries(version.olderTypes.elements).map(([older, type]) => [typeKey(older), type] as const),
  ]);
  for (const defined of model.viewpoints ?? []) {
    const id = defined.id.trim();
    const iri = `${base}viewpoint/${safeId(id)}`;
    if (!id || [...definedViewpoints.values()].includes(iri)) {
      passedBy('<viewpoint>');
      continue;
    }
    definedViewpoints.set(id, iri);
    const says = (predicate: string, object: string) => triple(nn(iri), nn(predicate), nn(object));
    const quads = [says(RDF_TYPE, ARCH_VIEWPOINT)];
    for (const type of defined.elementTypes) {
      // By its letters and digits, in any case, as a viewpoint's name is read: `BUSINESS_ACTOR` is `BusinessActor`.
      const listed = elementTypeOfKey.get(typeKey(type)) ?? type;
      const cls = exchangeTypeIri(listed, ns, version);
      if (!known(cls)) passedBy('<allowedElementType type="…">');
      else {
        quads.push(says(INCLUDES_CONCEPT, cls));
        if (listed !== type) report.notKept.allowedTypeNames += 1;
      }
    }
    for (const type of defined.relationshipTypes) {
      // As a relationship's own type is read: `ServingRelationship` and `UsedBy` are `Serving`.
      const listed = listedRelationshipType(version, type);
      const cls = ns + listed;
      if (!known(cls)) passedBy('<allowedRelationshipType type="…">');
      else {
        quads.push(says(INCLUDES_CONCEPT, cls));
        if (listed !== type) report.notKept.allowedTypeNames += 1;
      }
    }
    // What it is for, as the version's viewpoint catalogue names it.
    for (const purpose of defined.purposes ?? []) {
      if (VIEWPOINT_PURPOSES.includes(purpose)) quads.push(says(VIEWPOINT_HAS_PURPOSE, version.viewpointNamespace + purpose));
      else passedBy('<viewpointPurpose>');
    }
    deps.store.addQuads(quads);
    writeNamesAndDocumentation(iri, defined);
    identifiedBy(iri, id);
  }
  /**
   * The model's own viewpoint for a name the format lists and the metamodel has no viewpoint of (AX-34): named as the
   * format lists it, in English as the format's names are, and saying nothing else. Made once, when a view names it.
   */
  const listedViewpoints = new Map<string, string>();
  const listedViewpoint = (name: string): string | undefined => {
    const listed = listedViewpointOf(version, name);
    if (!listed) return undefined;
    let iri = listedViewpoints.get(listed);
    if (!iri) {
      iri = `${base}viewpoint/${listed.replace(/[^A-Za-z0-9]+/g, '')}Viewpoint`;
      listedViewpoints.set(listed, iri);
      // A viewpoint the file defines under that identifier is the one.
      if (![...definedViewpoints.values()].includes(iri)) {
        deps.store.addQuads([
          triple(nn(iri), nn(RDF_TYPE), nn(ARCH_VIEWPOINT)),
          triple(nn(iri), nn(NAMESPACES.skos + 'prefLabel'), DataFactory.literal(listed, 'en') as unknown as Term),
        ]);
      }
    }
    return iri;
  };
  for (const view of model.views) {
    // The viewpoint it names: the metamodel's of that name, else the model's own for a name the format lists. Any
    // other name is none.
    const ofMetamodel = view.viewpoint ? viewpointFor(view.viewpoint) : undefined;
    const named = ofMetamodel ?? (view.viewpoint ? listedViewpoint(view.viewpoint) : undefined);
    // The viewpoint of the file's own it refers to (AX-34). A view conforms to one viewpoint: the one it refers to,
    // where it names another too.
    const referred = view.viewpointRef ? definedViewpoints.get(view.viewpointRef) : undefined;
    if (view.viewpointRef && !referred) passedBy('<view viewpointRef="…">');
    const viewpoint = referred ?? named;
    if (view.viewpoint && (!named || referred)) passedBy('<view viewpoint="…">');
    // One an export names another way than the file does — *Application Co-operation*, which the format lists without
    // its hyphen — is counted (AX-25).
    else if (named && (ofMetamodel ? viewpointNameOf(version, named) : listedViewpointOf(version, view.viewpoint!)) !== view.viewpoint) report.notKept.viewpointNames += 1;
    // The format has no place below zero, and an export moves a view that has one, whole, until it has none: counted.
    const below = (at: Point | undefined) => at !== undefined && (at.x < 0 || at.y < 0);
    const lineBelow = (conn: ExchangeConnection) => conn.bendpoints.some(below) || below(conn.sourceAttachment) || below(conn.targetAttachment) || below(conn.labelPosition);
    if (view.nodes.some(below) || view.connections.some(lineBelow)) report.notKept.movedViews += 1;
    const viewIri = deps.views.createView('Diagram', viewpoint, {
      iri: `${base}view/${safeId(view.id)}`,
      // One the file gives no name has none, as an element has (AX-31).
      ...(view.name ? { label: view.name } : {}),
      modelIri: deps.modelIri,
    }).value;
    writtenViews.push(viewIri);
    identifiedBy(viewIri, view.id);
    report.viewCount += 1;
    writeNamesAndDocumentation(viewIri, view);
    writeProperties(viewIri, view.properties ?? []);

    const nodeRect = new Map<string, ExchangeNode>();
    /** Each node drawn, by its id: the view's node for it — a placement of its element, or a figure. */
    const nodeElement = new Map<string, string>();
    const nodeIds = new Set(view.nodes.map((node) => node.id));
    const linkIds = new Set(view.connections.map((conn) => conn.id));
    /**
     * A figure's or a line's text in the language its file gives it, the model's where it gives none (AX-23): the view
     * manager writes one in English. Its first label is its text — the view manager reads one — and the others are
     * counted (AX-25).
     */
    const writeLabel = (shape: string, labels: readonly LangText[] | undefined) => {
      if (labels?.[0]) writeTexts(shape, NAMESPACES.skos + 'prefLabel', [labels[0]]);
      report.notKept.labels += Math.max(0, (labels?.length ?? 0) - 1);
    };
    const byId = new Map(view.nodes.map((node) => [node.id, node]));
    /** Whether a node of the file is drawn: a figure, or a placement of an element imported. */
    const drawable = (node: ExchangeNode | undefined): boolean =>
      node !== undefined && (node.kind === 'Container' || node.kind === 'Label' ? Boolean(deps.views.addFigure) : Boolean(node.elementRef && iriOf.get(node.elementRef)));
    /** The nodes that hold a node drawn: for each node drawn, the nearest node drawn around it. */
    const holders = new Set<string>();
    for (const node of view.nodes) {
      if (!drawable(node)) continue;
      let around = node.parentId;
      while (around && !drawable(byId.get(around))) around = byId.get(around)?.parentId;
      if (around) holders.add(around);
    }
    for (const node of view.nodes) {
      const bounds = { x: node.x, y: node.y, width: node.w || 120, height: node.h || 55 };
      // A Label that holds nodes is a group (AX-27): only a `Container` or an `Element` holds nodes in the format, as
      // only a group or an element does on the canvas. An export writes it as a Container, so it is counted (AX-25).
      const holds = node.kind === 'Label' && holders.has(node.id);
      if (holds) report.notKept.notesHoldingNodes += 1;
      // A Label with a viewRef naming a view of the file is a reference to that view, named after its id as the
      // view is, so a view later in the file is opened as well. One naming
      // no view of the file is a note, as a Label without one is.
      const opens = !holds && node.kind === 'Label' && node.viewRef && viewIds.has(node.viewRef) ? `${base}view/${safeId(node.viewRef)}` : undefined;
      if (node.viewRef && !opens) passedBy('<viewRef>');
      // A visual group, a note, or a reference to another view: no element behind it.
      const figure = node.kind === 'Container' || holds ? 'group' : opens ? 'reference' : node.kind === 'Label' ? 'note' : undefined;
      if (figure && deps.views.addFigure) {
        const drawn = deps.views.addFigure(
          viewIri,
          { kind: figure, ...(opens ? { view: opens } : {}), bounds, ...(node.label ? { text: node.label } : {}), ...node.style },
          shapeIri(viewIri, 'node', node.id, nodeIds),
        );
        nodeElement.set(node.id, drawn);
        identifiedBy(drawn, node.id);
        writeLabel(drawn, node.labels);
        report.figureCount += 1;
        continue;
      }
      const elementIri = node.elementRef ? iriOf.get(node.elementRef) : undefined;
      if (!elementIri) {
        report.skippedNodes += 1;
        passedBy('<node>');
        continue;
      }
      // Placed again when the file places it again: each node a placement of its own.
      const nodeIri = shapeIri(viewIri, 'node', node.id, nodeIds);
      const placed = deps.views.addElementToView(viewIri, elementIri, bounds, { another: true, ...(nodeIri ? { iri: nodeIri } : {}) });
      nodeElement.set(node.id, placed);
      identifiedBy(placed, node.id);
      // Looking as it did in the tool that wrote the file: drawn as its icon where the ArchiMate 4 draft says so (AX4-7).
      const look = node.notation === 'icon' ? { ...node.style, renderingMode: 'IconCentric' as const } : node.style;
      if (look) deps.views.setAppearance?.(viewIri, placed, look);
      nodeRect.set(node.id, node);
      report.nodeCount += 1;
      // A placement is drawn with its element's name: a label of its own is counted (AX-25).
      report.notKept.conceptLabels += node.labels?.length ?? 0;
    }

    // Nested nodes: inside their nearest ancestor that is drawn — an element or a figure.
    const drawnAncestor = (nodeId: string) => {
      let ancestor = byId.get(nodeId)?.parentId;
      while (ancestor && !nodeElement.has(ancestor)) ancestor = byId.get(ancestor)?.parentId;
      return ancestor;
    };
    for (const [nodeId, drawn] of nodeElement) {
      const ancestor = drawnAncestor(nodeId);
      if (ancestor) deps.views.setNodeParent?.(viewIri, drawn, nodeElement.get(ancestor));
    }

    // Drawing order (core-vis 0.10; la-gram's DO-5): the file draws the nodes in one place in the order it lists
    // them, the later above. Where any of them overlap, that order is kept as their zOrder — the first none, 0;
    // where none overlap, nothing need be written.
    const places = new Map<string, string[]>();
    for (const node of view.nodes) {
      if (!nodeElement.has(node.id)) continue;
      const place = drawnAncestor(node.id) ?? '';
      if (!places.has(place)) places.set(place, []);
      places.get(place)!.push(node.id);
    }
    const box = (id: string) => {
      const n = byId.get(id)!;
      return { x: n.x, y: n.y, w: n.w || 120, h: n.h || 55 };
    };
    const overlap = (a: string, b: string) => {
      const [p, q] = [box(a), box(b)];
      return p.x < q.x + q.w && q.x < p.x + p.w && p.y < q.y + q.h && q.y < p.y + p.h;
    };
    for (const ids of places.values()) {
      if (!ids.some((a, i) => ids.slice(i + 1).some((b) => overlap(a, b)))) continue;
      ids.forEach((id, i) => {
        if (i > 0) deps.views.setNodeZOrder?.(viewIri, nodeElement.get(id)!, i);
      });
    }

    /** The ends a connection's file gives, its attachments (AX-22, AX4-10). */
    const givenEnds = (conn: ExchangeConnection) => ({
      ...(conn.sourceAttachment ? { start: conn.sourceAttachment } : {}),
      ...(conn.targetAttachment ? { end: conn.targetAttachment } : {}),
    });
    /** The route of each line drawn, by its connection's id: what a line that ends on it ends on. */
    const routes = new Map<string, readonly Point[]>();
    /**
     * A line drawn, with its route. An end its file gives off what the line joins — its node's bounds, or the route
     * of the line it ends on — is kept as the route's point it is, and counted (AX-25): the export tells an end from
     * a bend by where it lies, and writes this one as a bend.
     */
    const drew = (conn: ExchangeConnection, route: readonly Point[] | undefined, source: Box | undefined, target: Box | undefined) => {
      routes.set(conn.id, route ?? []);
      const off = (given: Point | undefined, box: Box | undefined, joined: string) =>
        given !== undefined && !(box ? endsOnBox(given, box) : endsOnRoute(given, routes.get(joined) ?? []));
      report.notKept.lineEnds += Number(off(conn.sourceAttachment, source, conn.source)) + Number(off(conn.targetAttachment, target, conn.target));
    };
    /** A line's name where the file moved it to (the ArchiMate 4 draft's `labelPosition`, AX4-9). */
    const placeName = (line: string, conn: ExchangeConnection) => {
      const at = conn.labelPosition;
      if (at) deps.views.setLinkLabel?.(viewIri, line, { x: at.x, y: at.y, width: at.w, height: at.h });
    };

    // A connection may end on another connection — a relationship whose source
    // or target is a relationship — and is drawn once that one is: in passes.
    // An end on a connection has no rectangle to clip to, so the route stops at
    // the last bend and the canvas docks it onto the line.
    const drawnConnections = new Set<string>();
    /** The relationships drawn in this view so far: one drawn again is another line of it. */
    const drawnRelationships = new Set<string>();
    let pending = view.connections;
    for (;;) {
      const waiting = pending.filter((conn) => {
        // A line standing for no relationship — a note's, to what it is about — between two nodes drawn.
        if (!conn.relationshipRef) {
          const sourceNodeIri = nodeElement.get(conn.source);
          const targetNodeIri = nodeElement.get(conn.target);
          const drawable = sourceNodeIri && targetNodeIri && byId.has(conn.source) && byId.has(conn.target) && deps.views.addConnector;
          const between = drawable ? routeWithEnds(box(conn.source), box(conn.target), conn.bendpoints, givenEnds(conn)) : undefined;
          const line = drawable
            ? deps.views.addConnector!(viewIri, { sourceNodeIri, targetNodeIri }, between, shapeIri(viewIri, 'link', conn.id, linkIds))
            : undefined;
          if (!line) passedBy('<connection>');
          if (line) {
            identifiedBy(line, conn.id);
            drew(conn, between, box(conn.source), box(conn.target));
            report.connectionCount += 1;
            if (conn.style) deps.views.setAppearance?.(viewIri, line, conn.style);
            // What it says (AX-13), in its language.
            if (conn.label) deps.views.setConnectorText?.(viewIri, line, conn.label);
            writeLabel(line, conn.labels);
            placeName(line, conn);
          }
          return false;
        }
        const relIri = conn.relationshipRef ? iriOf.get(conn.relationshipRef) : undefined;
        const src = nodeRect.get(conn.source);
        const tgt = nodeRect.get(conn.target);
        const srcReady = src || drawnConnections.has(conn.source);
        const tgtReady = tgt || drawnConnections.has(conn.target);
        if (!relIri || !srcReady || !tgtReady) return true;
        // Its ends where the tool that wrote the file drew them (AX-1–AX-5) — where the file says, there (AX4-10): an
        // end on a connection has no box, and is docked on that line when drawn.
        const route = routeWithEnds(src ? box(conn.source) : undefined, tgt ? box(conn.target) : undefined, conn.bendpoints, givenEnds(conn));
        // Between the placements the connection joins.
        const ends = {
          ...(nodeElement.get(conn.source) ? { sourceNodeIri: nodeElement.get(conn.source) } : {}),
          ...(nodeElement.get(conn.target) ? { targetNodeIri: nodeElement.get(conn.target) } : {}),
        };
        const linkIri = shapeIri(viewIri, 'link', conn.id, linkIds);
        const line = deps.views.addRelationshipToView(viewIri, relIri, route, ends, {
          another: drawnRelationships.has(relIri),
          ...(linkIri ? { iri: linkIri } : {}),
        });
        if (line) {
          identifiedBy(line, conn.id);
          drew(conn, route, src ? box(conn.source) : undefined, tgt ? box(conn.target) : undefined);
          if (conn.style) deps.views.setAppearance?.(viewIri, line, conn.style);
          placeName(line, conn);
          report.connectionCount += 1;
          // A relationship's line is drawn with its relationship's name: a label of its own is counted (AX-25).
          report.notKept.conceptLabels += conn.labels?.length ?? 0;
          drawnConnections.add(conn.id);
          drawnRelationships.add(relIri);
        } else {
          passedBy('<connection>');
        }
        return false;
      });
      if (waiting.length === pending.length) {
        // Those left are of a relationship, or between placements, the model does not hold.
        waiting.forEach(() => passedBy('<connection>'));
        break;
      }
      pending = waiting;
    }
  }

  deps.store.addQuads(identifiers);

  // The folders, now that every concept and view has its IRI. Each of a folder's labels is a name of it, in its
  // language, as the converter writes them (AX-33).
  report.folderCount = writeFolders(model, deps.store, deps.modelIri, base, new Set([...iriOf.values(), ...writtenViews]), passedBy);
  report.unrecognizedTypes = [...unrecognized].sort();
  return report;
}

/** Whether a term is text: a literal of no datatype but a string's, in no language. */
function isPlainText(term: Term): boolean {
  const literal = term as { termType: string; language?: string; datatype?: { value: string } };
  return literal.termType === 'Literal' && !literal.language && literal.datatype?.value === NAMESPACES.xsd + 'string';
}

const RDF_TYPE = NAMESPACES.rdf + 'type';
const ARCH_FOLDER = NAMESPACES.arch + 'Folder';
const ARCH_VIEWPOINT = NAMESPACES.arch + 'Viewpoint';
const INCLUDES_CONCEPT = NAMESPACES.arch + 'includesConcept';
const VIEWPOINT_HAS_PURPOSE = NAMESPACES.arch + 'viewpointHasPurpose';
const SCHEMA_NAME = NAMESPACES.schema + 'name';
const SCHEMA_ITEM_LIST_ELEMENT = NAMESPACES.schema + 'itemListElement';
const SCHEMA_LIST_ITEM = NAMESPACES.schema + 'ListItem';
const SCHEMA_POSITION = NAMESPACES.schema + 'position';
const SCHEMA_ITEM = NAMESPACES.schema + 'item';
const SKOS_NOTATION = NAMESPACES.skos + 'notation';
const IS_PART_OF = NAMESPACES.dcterms + 'isPartOf';
/** The identifier a file gives a thing, kept as the file gives it (AX-29). */
const DCTERMS_IDENTIFIER = NAMESPACES.dcterms + 'identifier';
const XSD_INTEGER = NAMESPACES.xsd + 'integer';

/**
 * Write the file's folders as the ArchiMate converter writes them (AX-10), so that a file imported and the same file
 * converted hold the same folders — the same IRIs, the same statements (key design decision 72):
 *
 * - each folder `{ns}folder/{id}`, an `arch:Folder` with its names, one for each of its labels (AX-33) — in the language
 *   the label is in, where the file says (AX-23), else plain text — and its id (`skos:notation`) as plain text, in the
 *   folder it is in or, at the top, in the model; with the identifier the file gives its item (`dcterms:identifier`,
 *   AX-29), its id being its path, which its first label names;
 * - one list entry for each thing it holds, named by the kernel's `folderEntryIri`, with its position from 1: the
 *   folders in it first, then what its items name, in the file's order, each once, at its first place;
 * - each concept and view in the folder whose item names it — the last, in the file's order, when several do.
 *
 * An item names its member as the converter resolves it: an element, a relationship or a view of the file, else an
 * element. What la-gram did not write — an element of a type the ontology lacks — is listed nowhere, its place kept,
 * so that the positions are the converter's. Two folders the converter names alike, side by side, are one, as there,
 * with the first identifier given.
 * `passedBy` is told of each item the model does not come to hold as the file has it (AX-25): one naming what was not
 * written or what its folder lists already, and a folder named as one beside it.
 *
 * @returns how many folders were written
 */
function writeFolders(
  model: ExchangeModel,
  store: RdfStore,
  modelIri: string,
  base: string,
  written: ReadonlySet<string>,
  passedBy?: (name: string) => void,
): number {
  if (!model.folders?.length) return 0;
  const inFile = new Map<string, string>();
  for (const el of model.elements) inFile.set(el.id.trim(), `${base}element/${safeId(el.id)}`);
  for (const rel of model.relationships) inFile.set(rel.id.trim(), `${base}relationship/${safeId(rel.id)}`);
  for (const view of model.views) inFile.set(view.id.trim(), `${base}view/${safeId(view.id)}`);
  const memberIri = (ref: string) => inFile.get(ref) ?? `${base}element/${safeId(ref)}`;
  const folderIri = (folder: ExchangeFolder) => `${base}folder/${folder.id}`;

  const quads: Quad[] = [];
  const add = (subject: string, predicate: string, object: Term) => quads.push(triple(nn(subject), nn(predicate), object));
  const folders = new Set<string>();
  const identified = new Set<string>();
  /** Each member's folder: the last, in the file's order, that names it. */
  const placed = new Map<string, string>();
  const place = (folder: ExchangeFolder): void => {
    for (const ref of folder.members) placed.set(memberIri(ref), folderIri(folder));
    folder.folders.forEach(place);
  };
  model.folders.forEach(place);

  const write = (folder: ExchangeFolder, parentIri: string): void => {
    const iri = folderIri(folder);
    if (folders.has(iri)) passedBy?.('<item>');
    folders.add(iri);
    add(iri, RDF_TYPE, nn(ARCH_FOLDER));
    add(iri, SCHEMA_NAME, DataFactory.literal(folder.name, folder.labels?.[0]?.lang) as unknown as Term);
    for (const other of folder.labels?.slice(1) ?? []) add(iri, SCHEMA_NAME, DataFactory.literal(other.value, other.lang) as unknown as Term);
    add(iri, SKOS_NOTATION, DataFactory.literal(folder.id) as unknown as Term);
    if (folder.identifier && !identified.has(iri)) {
      identified.add(iri);
      add(iri, DCTERMS_IDENTIFIER, DataFactory.literal(folder.identifier) as unknown as Term);
    }
    add(iri, IS_PART_OF, nn(parentIri));
    let position = 1;
    const listed = new Set<string>();
    /** The member listed at the next position, the first time it is named; written when la-gram has it. */
    const list = (member: string, has: boolean, item = false): void => {
      if (item && (listed.has(member) || !has)) passedBy?.('<item identifierRef="…">');
      if (listed.has(member)) return;
      listed.add(member);
      const at = position++;
      if (!has) return;
      const entry = folderEntryIri(iri, member);
      add(iri, SCHEMA_ITEM_LIST_ELEMENT, nn(entry));
      add(entry, RDF_TYPE, nn(SCHEMA_LIST_ITEM));
      add(entry, SCHEMA_POSITION, DataFactory.literal(String(at), nn(XSD_INTEGER)) as unknown as Term);
      add(entry, SCHEMA_ITEM, nn(member));
    };
    for (const inner of folder.folders) list(folderIri(inner), true);
    for (const ref of folder.members) list(memberIri(ref), written.has(memberIri(ref)), true);
    for (const inner of folder.folders) write(inner, iri);
  };
  for (const folder of model.folders) write(folder, modelIri);
  for (const [member, folder] of placed) if (written.has(member)) add(member, IS_PART_OF, nn(folder));
  store.addQuads(dedupe(quads));
  return folders.size;
}
