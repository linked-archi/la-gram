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
 * same code, the version's types, viewpoints and additions.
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
 * | `<element xsi:type="BusinessActor">`  | `am3:BusinessActor` (`AndJunction` → `am3:Junction_And`) |
 * | `<relationship xsi:type="Serving">`   | `am3:Serving` + `source am3:serves target` (`ServingRelationship` too: the suffix dropped, as the converter drops it) |
 * | `<relationship xsi:type="Access" accessType="Read">` | `am3:ReadAccess` (`Write`, the default → `am3:WriteAccess`; `ReadWrite` → `am3:ReadWriteAccess`; `Access` → `am3:Access`) |
 * | `<relationship xsi:type="Association" isDirected="true">` | `am3:DirectedAssociation` |
 * | each `<name>` / `<documentation>` of the model, a concept or a view | a `skos:prefLabel` / `skos:definition` in its own language (`xml:lang`; else the model's name's, else English): the first in each language |
 * | `<property propertyDefinitionRef>` on the model, an element, a relationship or a view | a custom property: a `schema:PropertyValue`, its `schema:propertyID` the definition's id, `schema:name` its name, `schema:value` the value, named `{concept}/property/{digest}` as the ArchiMate converter names it (Req 13.7) |
 * | `<view xsi:type="Diagram" viewpoint="Layered">` | `arch:Diagram`, conforming to ArchiMate 3.2's viewpoint of that name, as the converter resolves it ({@link exchangeViewpointIri}) |
 * | `<node elementRef x y w h>`           | `arch-vis:ArchNode` with bounds                 |
 * | `<node xsi:type="Container">`         | a group: `arch-vis:ContainerNode`, its `<label>` its text |
 * | `<node xsi:type="Label">`             | a note: `arch-vis:LabelNode`, its `<label>` its text |
 * | `<node xsi:type="Label">` with a `<viewRef>` naming a view of the file | a reference to that view: `arch-vis:ViewReferenceNode`, `arch-vis:referencesView` the view, which is `arch:inView` this one |
 * | a `<node>` inside another             | `arch-vis:inNode` to it                         |
 * | `<connection relationshipRef>`        | `arch-vis:Link`; its route the bendpoints, with the ends placed where its neighbouring points put them (`line-ends.ts`) |
 * | `<connection>` with no `relationshipRef` | a line standing for no relationship (an `arch-vis:Link` with no `archRelationship`) — a note's to what it is about —, its first `<label>` its text |
 * | a node's or a connection's `<style>`  | its own `arch-vis:style`: fill and line colours (the alpha a percentage, written `#rrggbbaa`), `lineWidth`, the font's name, size, style and colour — its look in the Appearance tab |
 * | `<organizations>`: an `<item>` with a `<label>`, and the items in it naming elements, relationships and views | an `arch:Folder` in its folder, each concept and view in it, written as the ArchiMate converter writes them (AX-9, AX-10) |
 * | a relationship's `modifier` (an influence's strength) | `am:influenceStrength`, plain text, as the converter writes it (AX-21) |
 * | a connection's `<sourceAttachment>`, `<targetAttachment>` | its route's ends, in place of those worked out (AX-22) |
 *
 * And from a file of the ArchiMate 4 draft ({@link ExchangeVersion.additions}):
 *
 * | Exchange                              | RDF                                            |
 * |---------------------------------------|------------------------------------------------|
 * | `<element xsi:type="Process">`        | `am4:Process` — each type the class of its name (AX4-3) |
 * | a relationship's `sourceMultiplicity`, `targetMultiplicity` | `am4:sourceMultiplicity`, `am4:targetMultiplicity` on the relationship (AX4-5) |
 * | an influence's `modifier`             | `am4:influenceStrength` (AX4-6, as AX-21)       |
 * | an element node's `notation="icon"`   | its look's figure the icon (`renderingMode` `IconCentric`, AX4-7) |
 * | a style's `<labelAlignment horizontal vertical>` | its look's text alignment and position (AX4-8) |
 * | a connection's `<labelPosition>`      | where its name was moved to (`setLinkLabel`, AX4-9) |
 * | a connection's `<sourceAttachment>`, `<targetAttachment>` | its route's ends, as from a 3.x file (AX4-10, AX-22) |
 * | `<profileDefinitions>`, `<typeDefinitions>`, a property definition's profile, a concept's `<profiles>` | classes, properties, shapes and concept schemes of the model's own, each concept of its profiles' classes, a property of a profile's attribute a value of it (`exchange-profiles.ts`, AX4-12); a structure is not imported, a value of one kept as text |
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
import { customPropertyQuads } from '@linked.archi/kernel/model-manager/custom-properties.js';
import { folderEntryIri } from '@linked.archi/kernel/model-manager/folders.js';
import { dedupe, nn, triple } from '@linked.archi/kernel/model-manager/vocabulary.js';
import type { RdfStore } from '@linked.archi/kernel/rdf-engine/interfaces.js';
import { routeWithEnds } from './line-ends.js';
import { NO_PROFILES_WRITTEN, writeExchangeProfiles, type AssignedConcept, type ProfileImportReport } from './exchange-profiles.js';
import {
  ARCHIMATE3_EXCHANGE,
  ARCHIMATE3_METAMODEL,
  ARCHIMATE4_EXCHANGE,
  ARCHIMATE3_VIEWPOINTS_NS,
  ARCHIMATE_NS,
  exchangeVersionOfNamespace,
  viewpointIriOf,
  viewpointNameOf,
  type ExchangeVersion,
} from './exchange-versions.js';

export { ARCHIMATE_NS, ARCHIMATE3_METAMODEL, ARCHIMATE3_VIEWPOINTS_NS };

const XSI = 'http://www.w3.org/2001/XMLSchema-instance';
const XML_NS = 'http://www.w3.org/XML/1998/namespace';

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
 * whichever the file lacks, absent.
 */
export interface ExchangeProperty {
  propertyId?: string;
  name?: string;
  value?: string;
  /** A structure's value, as the ArchiMate 4 draft writes one: each field's text, in the file's order. */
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
  /** A Container's or a Label's text (`<label>`). */
  label?: string;
  /** The view a node opens (its first `<viewRef ref>`): on a Label, a reference to another view. */
  viewRef?: string;
  /** Its `<style>`, as its look. */
  style?: Appearance;
  /** An element node's `notation`, `box` or `icon` (the ArchiMate 4 draft, AX4-7); absent, `box`. */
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
  /** Where its ends are, its `sourceAttachment` and `targetAttachment` (AX-22; the ArchiMate 4 draft's too, AX4-10). */
  sourceAttachment?: Point;
  targetAttachment?: Point;
  /** Where its name was moved to (the ArchiMate 4 draft's `labelPosition`, AX4-9). */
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
  properties?: ExchangeProperty[];
  nodes: ExchangeNode[];
  connections: ExchangeConnection[];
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
  /** The folders in it, in the file's order. */
  folders: ExchangeFolder[];
  /** The identifiers its items name — elements, relationships, views — in the file's order. */
  members: string[];
}

/** A `<propertyDefinition>`: what a property's `propertyDefinitionRef` names. */
export interface ExchangePropertyDefinition {
  id: string;
  /** Its name; none written empty. */
  name?: string;
  /** Each of its names and its documentation's texts, in their languages ({@link ExchangeConcept.names}): the ArchiMate 4 draft's. */
  names?: LangText[];
  documentations?: LangText[];
  /**
   * The format's data type: `string`, `boolean`, `currency`, `date`, `time`, `number`; in the ArchiMate 4 draft also
   * `integer`, `real`, `url`, or the identifier of a type definition ({@link ExchangeTypeDefinition}).
   */
  type: string;
  /** The profile it is an attribute of (the ArchiMate 4 draft's `profileDefinitionRef`): a profile definition's identifier. */
  profile?: string;
}

/** A name in each of its languages, of something a file identifies: a type definition's literal, a structure's field. */
export interface ExchangeNamed {
  id: string;
  names: LangText[];
}

/**
 * A `<typeDefinition>` of the ArchiMate 4 draft, a type a property definition may name: an enumeration, with its
 * literals, or a structure, with its fields — each field's type a basic type or another type definition's identifier.
 */
export interface ExchangeTypeDefinition extends ExchangeNamed {
  kind: 'enumeration' | 'structure';
  literals?: ExchangeNamed[];
  fields?: Array<ExchangeNamed & { type: string }>;
}

/**
 * A `<profileDefinition>` of the ArchiMate 4 draft: a profile, or — `specialization` — a specialization. Its
 * attributes are the property definitions that name it ({@link ExchangePropertyDefinition.profile}).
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
  /** The model's `identifier`: written by the export, not read. */
  identifier?: string;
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
  /** The folders at the top of its `<organizations>`, when it has any. */
  folders?: ExchangeFolder[];
  /**
   * The property definitions its properties name, as the export writes them: by them, each property's `propertyId`.
   * Read from a file of the ArchiMate 4 draft, every one it has, in its order: a profile's attributes are among them.
   */
  propertyDefinitions?: ExchangePropertyDefinition[];
  /** The ArchiMate 4 draft's type definitions, in the file's order. */
  typeDefinitions?: ExchangeTypeDefinition[];
  /** The ArchiMate 4 draft's profile definitions, specializations among them, in the file's order. */
  profileDefinitions?: ExchangeProfileDefinition[];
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

/**
 * A node's or a connection's `<style>` as its look: its fill and line colours
 * — the alpha the format's percentage — its line width, and its font's name,
 * size, style and colour; with `alignment`, the ArchiMate 4 draft's
 * `<labelAlignment>` as its text's alignment and position (AX4-8). Nothing,
 * without one.
 */
export function parseExchangeStyle(el: Element, alignment = false): Appearance | undefined {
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
  const lineWidth = Number(style.getAttribute('lineWidth'));
  if (Number.isInteger(lineWidth) && lineWidth >= 1) appearance.lineWidth = lineWidth;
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
  const aligned = alignment ? getChildElements(style, 'labelAlignment')[0] : undefined;
  if (aligned) {
    const horizontal = aligned.getAttribute('horizontal')?.trim();
    if (horizontal === 'left' || horizontal === 'center' || horizontal === 'right') appearance.textAlignment = horizontal;
    const vertical = aligned.getAttribute('vertical')?.trim();
    if (vertical === 'top' || vertical === 'middle' || vertical === 'bottom') appearance.textPosition = vertical;
  }
  return appearanceOrNone(appearance);
}

function styleOf(el: Element, alignment = false): { style?: Appearance } {
  const style = parseExchangeStyle(el, alignment);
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
 * none, and nor is anything in it.
 */
function readFolders(root: Element): ExchangeFolder[] {
  const top: ExchangeFolder[] = [];
  const read = (parent: Element, path: string[], folder?: ExchangeFolder): void => {
    for (const item of getChildElements(parent, 'item')) {
      const ref = (item.getAttribute('identifierRef') ?? item.getAttribute('identifierref'))?.trim();
      if (ref) {
        folder?.members.push(ref);
        continue;
      }
      const name = getChildText(item, 'label');
      if (!name) continue;
      const inner: ExchangeFolder = { id: [...path, name].map(folderSlug).join('--'), name, folders: [], members: [] };
      read(item, [...path, name], inner);
      (folder ? folder.folders : top).push(inner);
    }
  };
  for (const organizations of [...root.children].filter((child) => child.localName === 'organizations' || child.localName === 'organization')) {
    read(organizations, []);
  }
  return top;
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
  // Which version it is, by its namespace (AX4-4); what the ArchiMate 4 draft adds is read from its files alone.
  const version = exchangeVersionOfNamespace(root.namespaceURI);
  const additions = version.additions;

  // Property definitions: id → name. Read as the ArchiMate converter reads them, so that a property's pair is named
  // as it names it: the last of a definition's names (one a language), trimmed.
  const trimmed = (text: string | null | undefined) => text?.trim() || undefined;
  const propertyNames = new Map<string, string>();
  /** The definitions whole, from a file of the ArchiMate 4 draft: one may be a profile's attribute, of a type of its own. */
  const propertyDefinitions: ExchangePropertyDefinition[] = [];
  for (const defs of getChildElements(root, 'propertyDefinitions')) {
    for (const def of getChildElements(defs, 'propertyDefinition')) {
      const id = def.getAttribute('identifier') ?? def.getAttribute('id');
      const name = trimmed(getChildElements(def, 'name').at(-1)?.textContent);
      if (id && name) propertyNames.set(id, name);
      if (!additions || !id) continue;
      const profile = trimmed(def.getAttribute('profileDefinitionRef'));
      propertyDefinitions.push({
        id,
        ...(name ? { name } : {}),
        ...textsOf('names', langTexts(def, 'name')),
        ...textsOf('documentations', langTexts(def, 'documentation')),
        type: trimmed(def.getAttribute('type')) ?? 'string',
        ...(profile ? { profile } : {}),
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
        // Its last <value> (one a language), else its value attribute, else the text written in it.
        const values = getChildElements(prop, 'value');
        const own = [...prop.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent ?? '').find((t) => t.trim());
        // A structure's value, in the ArchiMate 4 draft: that value's fields, each by the field it is of. It has no
        // text of its own: as one, its fields' texts in the file's order, whatever the file's layout puts between them.
        const fields = additions && values.length > 0 ? fieldValuesOf(values.at(-1)!) : [];
        const text = values.length > 0 ? values.at(-1)!.textContent : (prop.getAttribute('value') ?? own);
        const value = trimmed(fields.length > 0 ? fields.flatMap((f) => f.value || []).join(', ') : text);
        out.push({
          ...(ref ? { propertyId: ref } : {}),
          ...(name ? { name } : {}),
          ...(value !== undefined ? { value } : {}),
          ...(fields.length > 0 ? { fields } : {}),
        });
      }
    }
    return out;
  };
  const concept = (el: Element): ExchangeConcept => {
    const nameEl = getChildElements(el, 'name')[0];
    const lang = langOf(nameEl);
    const profiles = additions ? profilesOf(el) : [];
    return {
      id: el.getAttribute('identifier') ?? '',
      type: getXsiType(el) ?? '',
      ...(getChildText(el, 'name') ? { name: getChildText(el, 'name') as string } : {}),
      ...(getChildText(el, 'documentation') ? { documentation: getChildText(el, 'documentation') as string } : {}),
      ...(lang ? { lang } : {}),
      ...textsOf('names', langTexts(el, 'name')),
      ...textsOf('documentations', langTexts(el, 'documentation')),
      properties: propertiesOf(el),
      ...(profiles.length > 0 ? { profiles } : {}),
    };
  };

  const model: ExchangeModel = { version: version.id, elements: [], relationships: [], views: [] };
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
      const added = (name: string) => (additions ? el.getAttribute(name)?.trim() || undefined : undefined);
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
        ...(el.getAttribute('isDirected') === 'true' ? { isDirected: true } : {}),
        ...(sourceMultiplicity ? { sourceMultiplicity } : {}),
        ...(targetMultiplicity ? { targetMultiplicity } : {}),
        ...(modifier ? { modifier } : {}),
      });
    }
  }

  for (const views of getChildElements(root, 'views')) {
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
              ...(getChildElements(nodeEl, 'viewRef')[0]?.getAttribute('ref')
                ? { viewRef: getChildElements(nodeEl, 'viewRef')[0]!.getAttribute('ref') as string }
                : {}),
              ...styleOf(nodeEl, additions),
              ...(additions && nodeEl.getAttribute('notation')?.trim() ? { notation: nodeEl.getAttribute('notation')!.trim() } : {}),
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
            ...styleOf(connEl, additions),
            ...(getChildText(connEl, 'label') ? { label: getChildText(connEl, 'label') as string } : {}),
            ...lineEndsOf(connEl),
            ...(additions ? namePlaceOf(connEl) : {}),
          });
        }
        model.views.push(view);
      }
    }
  }

  const folders = readFolders(root);
  if (folders.length > 0) model.folders = folders;
  // The ArchiMate 4 draft's definitions: its property definitions whole, its types and its profiles.
  if (propertyDefinitions.length > 0) model.propertyDefinitions = propertyDefinitions;
  const typeDefinitions = additions ? typeDefinitionsOf(root) : [];
  if (typeDefinitions.length > 0) model.typeDefinitions = typeDefinitions;
  const profileDefinitions = additions ? profileDefinitionsOf(root) : [];
  if (profileDefinitions.length > 0) model.profileDefinitions = profileDefinitions;
  return model;
}

/** An attribute's text, trimmed; none when it is absent or empty. */
function attributeOf(el: Element, name: string): string | undefined {
  return el.getAttribute(name)?.trim() || undefined;
}

/** The fields of a structure's value (the ArchiMate 4 draft): each `<field fieldRef>` of a `<value>`, with its text. */
function fieldValuesOf(valueEl: Element): ExchangeFieldValue[] {
  return getChildElements(valueEl, 'field').flatMap((field) => {
    const ref = attributeOf(field, 'fieldRef');
    return ref ? [{ field: ref, value: field.textContent?.trim() ?? '' }] : [];
  });
}

/** The profiles a concept is assigned (the ArchiMate 4 draft): what its `<profiles>` name, each once, in the file's order. */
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
 * The ArchiMate 4 draft's type definitions: each an enumeration with its literals, or a structure with its fields —
 * by its `kind`, or, where it says neither, by what it holds.
 */
function typeDefinitionsOf(root: Element): ExchangeTypeDefinition[] {
  return getChildElements(root, 'typeDefinitions')
    .flatMap((block) => getChildElements(block, 'typeDefinition'))
    .map((el) => {
      const fields = getChildElements(el, 'field').map((field) => ({ ...namedOf(field), type: attributeOf(field, 'type') ?? 'string' }));
      const said = attributeOf(el, 'kind');
      const structure = said === 'structure' || (said !== 'enumeration' && fields.length > 0);
      return structure
        ? { ...namedOf(el), kind: 'structure' as const, fields }
        : { ...namedOf(el), kind: 'enumeration' as const, literals: getChildElements(el, 'literal').map(namedOf) };
    });
}

/** The ArchiMate 4 draft's profile definitions, a specialization one that says so (`true`, or `1`, as XML Schema writes it). */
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

/** Where a connection's name was moved to, as the ArchiMate 4 draft writes it (AX4-9). */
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
): string {
  // `ServingRelationship`, as ArchiMate 2.1's files and some tools spell it, is `Serving`: the converter drops the
  // suffix too.
  const type = rel.type.replace(/(.)Relationship$/, '$1');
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
   * The version of the format the model is read as (`exchange-versions.ts`): its types, viewpoints and additions. The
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
  /** What was made of the file's profiles (the ArchiMate 4 draft's), and what was not (AX4-12). */
  profiles: ProfileImportReport;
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
  };
  const unrecognized = new Set<string>();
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

  // Each property a custom property, as the ArchiMate converter writes it: its pair named by what it says, so a
  // property imported and the same one converted are one resource; two of one name are two values (Req 13.7). A
  // property of a profile's attribute, in the ArchiMate 4 draft, is a value of that attribute where it takes it (AX4-12).
  const writeProperties = (iri: string, properties: readonly ExchangeProperty[]) => {
    for (const prop of properties) {
      const value = profiles.valueOf(prop);
      deps.store.addQuads(
        value ? [triple(nn(iri), nn(value.predicate), value.object)] : customPropertyQuads(deps.store, iri, prop.name, prop.value, prop.propertyId),
      );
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

  // The ArchiMate 4 draft's profiles (AX4-12), before the concepts: a concept is made of its specialization's class.
  // A type a profile names is an element type, else a relationship type, spelled either way a relationship's is.
  const classOfType = (type: string): string | undefined => {
    const cls = version.elementTypes.includes(type) ? exchangeTypeIri(type, ns, version) : ns + type.replace(/(.)Relationship$/, '$1');
    return known(cls) ? cls : undefined;
  };
  const assigned: AssignedConcept[] = [];
  if (version.additions) {
    for (const el of model.elements) {
      const cls = classOfType(el.type);
      if (el.profiles?.length && cls) assigned.push({ concept: el, type: cls, cls });
    }
    for (const rel of model.relationships) {
      const type = classOfType(rel.type);
      if (rel.profiles?.length && type) assigned.push({ concept: rel, type, cls: exchangeRelationshipTypeIri(rel, ns, known) });
    }
  }
  // A file that assigns profiles and defines none has each assignment counted.
  const defined = version.additions && Boolean(model.profileDefinitions?.length || model.typeDefinitions?.length || assigned.length);
  const profiles = defined
    ? writeExchangeProfiles(model, assigned, { store: deps.store, modelIri: deps.modelIri, classOfType, language: model.lang ?? 'en' })
    : NO_PROFILES_WRITTEN;
  report.profiles = profiles.report;
  for (const type of profiles.unknownTypes) unrecognized.add(type);
  /** A concept's classes besides the one it was made of: typed with each. */
  const alsoOf = (iri: string, classes: readonly string[]) => deps.store.addQuads(classes.map((cls) => triple(nn(iri), nn(RDF_TYPE), nn(cls))));

  // The model's own names, documentation and properties (AX-13), on the model the caller made.
  writeNamesAndDocumentation(deps.modelIri, model);
  writeProperties(deps.modelIri, model.properties ?? []);

  for (const el of model.elements) {
    const typeIri = exchangeTypeIri(el.type, ns, version);
    if (!el.type || !known(typeIri)) {
      if (el.type) unrecognized.add(el.type);
      continue;
    }
    // Of its specializations' classes in place of its type's, and of its other profiles' beside them (AX4-12).
    const own = profiles.specializationsOf(el);
    const iri = deps.elements.createElement(own[0] ?? typeIri, deps.modelIri, {
      iri: `${base}element/${safeId(el.id)}`,
      label: el.name ?? el.type,
      ...(el.lang ?? model.lang ? { language: el.lang ?? model.lang } : {}),
    }).value;
    alsoOf(iri, [...own.slice(1), ...profiles.othersOf(el)]);
    iriOf.set(el.id, iri);
    writeExtras(iri, el);
    report.elementCount += 1;
  }

  // Relationships may point at relationships, so resolve in passes until stable.
  const pending = [...model.relationships];
  let progressed = true;
  while (pending.length > 0 && progressed) {
    progressed = false;
    for (let i = 0; i < pending.length; ) {
      const rel = pending[i];
      const typeIri = exchangeRelationshipTypeIri(rel, ns, known);
      if (!rel.type || !known(typeIri)) {
        if (rel.type) unrecognized.add(rel.type);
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
      writeExtras(iri, rel);
      writeRelationshipAdditions(iri, rel);
      report.relationshipCount += 1;
      pending.splice(i, 1);
      progressed = true;
    }
  }

  /** The views a diagram model reference may open: those of the file. */
  const viewIds = new Set(model.views.map((view) => view.id));
  /** The views written, by IRI: what a folder may list. */
  const writtenViews: string[] = [];
  const viewpointFor = deps.viewpointFor ?? ((name: string) => viewpointIriOf(version, name));
  for (const view of model.views) {
    const viewIri = deps.views.createView('Diagram', view.viewpoint ? viewpointFor(view.viewpoint) : undefined, {
      iri: `${base}view/${safeId(view.id)}`,
      label: view.name ?? 'View',
      modelIri: deps.modelIri,
    }).value;
    writtenViews.push(viewIri);
    report.viewCount += 1;
    writeNamesAndDocumentation(viewIri, view);
    writeProperties(viewIri, view.properties ?? []);

    const nodeRect = new Map<string, ExchangeNode>();
    /** Each node drawn, by its id: the view's node for it — a placement of its element, or a figure. */
    const nodeElement = new Map<string, string>();
    const nodeIds = new Set(view.nodes.map((node) => node.id));
    const linkIds = new Set(view.connections.map((conn) => conn.id));
    for (const node of view.nodes) {
      const bounds = { x: node.x, y: node.y, width: node.w || 120, height: node.h || 55 };
      // A Label with a viewRef naming a view of the file is a reference to that view, named after its id as the
      // view is, so a view later in the file is opened as well. One naming
      // no view of the file is a note, as a Label without one is.
      const opens = node.kind === 'Label' && node.viewRef && viewIds.has(node.viewRef) ? `${base}view/${safeId(node.viewRef)}` : undefined;
      // A visual group, a note, or a reference to another view: no element behind it.
      const figure = node.kind === 'Container' ? 'group' : opens ? 'reference' : node.kind === 'Label' ? 'note' : undefined;
      if (figure && deps.views.addFigure) {
        nodeElement.set(
          node.id,
          deps.views.addFigure(
            viewIri,
            { kind: figure, ...(opens ? { view: opens } : {}), bounds, ...(node.label ? { text: node.label } : {}), ...node.style },
            shapeIri(viewIri, 'node', node.id, nodeIds),
          ),
        );
        report.figureCount += 1;
        continue;
      }
      const elementIri = node.elementRef ? iriOf.get(node.elementRef) : undefined;
      if (!elementIri) {
        report.skippedNodes += 1;
        continue;
      }
      // Placed again when the file places it again: each node a placement of its own.
      const nodeIri = shapeIri(viewIri, 'node', node.id, nodeIds);
      const placed = deps.views.addElementToView(viewIri, elementIri, bounds, { another: true, ...(nodeIri ? { iri: nodeIri } : {}) });
      nodeElement.set(node.id, placed);
      // Looking as it did in the tool that wrote the file: drawn as its icon where the ArchiMate 4 draft says so (AX4-7).
      const look = node.notation === 'icon' ? { ...node.style, renderingMode: 'IconCentric' as const } : node.style;
      if (look) deps.views.setAppearance?.(viewIri, placed, look);
      nodeRect.set(node.id, node);
      report.nodeCount += 1;
    }

    // Nested nodes: inside their nearest ancestor that is drawn — an element or a figure.
    const byId = new Map(view.nodes.map((node) => [node.id, node]));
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
          if (!sourceNodeIri || !targetNodeIri || !byId.has(conn.source) || !byId.has(conn.target) || !deps.views.addConnector) return false;
          const route = routeWithEnds(box(conn.source), box(conn.target), conn.bendpoints, givenEnds(conn));
          const line = deps.views.addConnector(viewIri, { sourceNodeIri, targetNodeIri }, route, shapeIri(viewIri, 'link', conn.id, linkIds));
          if (line) {
            report.connectionCount += 1;
            if (conn.style) deps.views.setAppearance?.(viewIri, line, conn.style);
            // What it says (AX-13).
            if (conn.label) deps.views.setConnectorText?.(viewIri, line, conn.label);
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
          if (conn.style) deps.views.setAppearance?.(viewIri, line, conn.style);
          placeName(line, conn);
          report.connectionCount += 1;
          drawnConnections.add(conn.id);
          drawnRelationships.add(relIri);
        }
        return false;
      });
      if (waiting.length === pending.length) break;
      pending = waiting;
    }
  }

  // The folders, now that every concept and view has its IRI.
  report.folderCount = writeFolders(model, deps.store, deps.modelIri, base, new Set([...iriOf.values(), ...writtenViews]));
  report.unrecognizedTypes = [...unrecognized].sort();
  return report;
}

const RDF_TYPE = NAMESPACES.rdf + 'type';
const ARCH_FOLDER = NAMESPACES.arch + 'Folder';
const SCHEMA_NAME = NAMESPACES.schema + 'name';
const SCHEMA_ITEM_LIST_ELEMENT = NAMESPACES.schema + 'itemListElement';
const SCHEMA_LIST_ITEM = NAMESPACES.schema + 'ListItem';
const SCHEMA_POSITION = NAMESPACES.schema + 'position';
const SCHEMA_ITEM = NAMESPACES.schema + 'item';
const SKOS_NOTATION = NAMESPACES.skos + 'notation';
const IS_PART_OF = NAMESPACES.dcterms + 'isPartOf';
const XSD_INTEGER = NAMESPACES.xsd + 'integer';

/**
 * Write the file's folders as the ArchiMate converter writes them (AX-10), so that a file imported and the same file
 * converted hold the same folders — the same IRIs, the same statements (key design decision 72):
 *
 * - each folder `{ns}folder/{id}`, an `arch:Folder` with its name and its id (`skos:notation`) as plain text, in the
 *   folder it is in or, at the top, in the model;
 * - one list entry for each thing it holds, named by the kernel's `folderEntryIri`, with its position from 1: the
 *   folders in it first, then what its items name, in the file's order, each once, at its first place;
 * - each concept and view in the folder whose item names it — the last, in the file's order, when several do.
 *
 * An item names its member as the converter resolves it: an element, a relationship or a view of the file, else an
 * element. What la-gram did not write — an element of a type the ontology lacks — is listed nowhere, its place kept,
 * so that the positions are the converter's. Two folders the converter names alike, side by side, are one, as there.
 *
 * @returns how many folders were written
 */
function writeFolders(model: ExchangeModel, store: RdfStore, modelIri: string, base: string, written: ReadonlySet<string>): number {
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
  /** Each member's folder: the last, in the file's order, that names it. */
  const placed = new Map<string, string>();
  const place = (folder: ExchangeFolder): void => {
    for (const ref of folder.members) placed.set(memberIri(ref), folderIri(folder));
    folder.folders.forEach(place);
  };
  model.folders.forEach(place);

  const write = (folder: ExchangeFolder, parentIri: string): void => {
    const iri = folderIri(folder);
    folders.add(iri);
    add(iri, RDF_TYPE, nn(ARCH_FOLDER));
    add(iri, SCHEMA_NAME, DataFactory.literal(folder.name) as unknown as Term);
    add(iri, SKOS_NOTATION, DataFactory.literal(folder.id) as unknown as Term);
    add(iri, IS_PART_OF, nn(parentIri));
    let position = 1;
    const listed = new Set<string>();
    /** The member listed at the next position, the first time it is named; written when la-gram has it. */
    const list = (member: string, has: boolean): void => {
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
    for (const ref of folder.members) list(memberIri(ref), written.has(memberIri(ref)));
    for (const inner of folder.folders) write(inner, iri);
  };
  for (const folder of model.folders) write(folder, modelIri);
  for (const [member, folder] of placed) if (written.has(member)) add(member, IS_PART_OF, nn(folder));
  store.addQuads(dedupe(quads));
  return folders.size;
}
