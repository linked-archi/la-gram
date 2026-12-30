/**
 * Linked.Archi RDF → ArchiMate Model Exchange File Format (Open Group, 3.x): *File › Export ArchiMate exchange…*
 * (AX-12–AX-18).
 *
 * The import's mirror (`archimate-importer.ts`), in the same two steps and through the same structure (AX-DD-6):
 *
 * 1. {@link readExchangeModel} reads the model from the store into an {@link ExchangeModel}: its concepts, folders and
 *    diagrams, through the kernel's readers — the view manager's nodes and lines, `readFolders`,
 *    `customPropertiesOf`. What the format cannot hold is left out and counted (AX-16).
 * 2. {@link writeArchiMateExchange} writes that structure as XML text, in the order the format's schema gives. No DOM
 *    is needed, so it runs alike in the browser, in the desktop app and in Vitest.
 *
 * ## What maps to what
 *
 * | RDF | Exchange |
 * |---|---|
 * | an `am3:` element class (`am3:Junction_And`) | `<element xsi:type>` (`AndJunction`) |
 * | an `am3:` relationship class, with `arch:source` and `arch:target` | `<relationship xsi:type source target>`; a kind of access as `Access` with its `accessType` (`Write` too, which schemas default differently); `am3:DirectedAssociation` as `Association` with `isDirected="true"` |
 * | a class under one of those, a specialization (`ex:Microservice`, under `am3:ApplicationComponent`) | the most specific of those types above it, and a profile the concept is assigned (AX-24) |
 * | each `skos:prefLabel` / `skos:definition` | a `<name>` / `<documentation>` with its `xml:lang` |
 * | the model's `owl:versionInfo`, and what it says in Dublin Core's elements (`dc:title`) | its `version`, and its `<metadata>`: the schema's name and version, and a `<dc:title>` for each (AX-32) |
 * | the identifier the model, an element, a relationship, a view, a node or a line keeps (`dcterms:identifier`) | its `identifier`; the last part of its IRI where it keeps none (AX-29, AX-15). A model written before the import kept its identifier so is identified by its `skos:notation` |
 * | a custom property (`schema:additionalProperty`) | a `<property>` naming a `<propertyDefinition>`: the one the model keeps for its identifier and name (AX-23), else one for each property identifier, or for each name where a property has none |
 * | a property of the model's own that no class has | a `<propertyDefinition>`, whether a property names it or not (AX-23) |
 * | an `arch:Folder`, nested, and what it lists | an `<organizations>` `<item>` with a `<label>` for each of its names (AX-33) — and its `identifier`, where the folder keeps one (`dcterms:identifier`, AX-29) —, and an `<item identifierRef>` for each concept or view in it, by position |
 * | an `arch:Diagram`, conforming to an ArchiMate 3.2 viewpoint | `<view xsi:type="Diagram" viewpoint>` |
 * | an `arch:Viewpoint` of the model's own, and a diagram conforming to it | a `<viewpoint>` of `<viewpoints>` — its names, documentation, `<viewpointPurpose>` and allowed types — and `<view viewpointRef>`; one that has a name the format lists and says nothing else, `<view viewpoint>` with that name (AX-34) |
 * | a placement (`arch-vis:ArchNode`), nested as drawn, in drawing order | `<node xsi:type="Element" elementRef x y w h>`, inside the node it is drawn in |
 * | a group, a note, a reference to a diagram | `<node xsi:type="Container">`, `<node xsi:type="Label">`, a `Label` with a `<viewRef>`; its text a `<label>` with its `xml:lang` |
 * | a relationship's line, a line standing for no relationship | `<connection xsi:type="Relationship" relationshipRef>`, `<connection xsi:type="Line">`, its text a `<label>` with its `xml:lang` |
 * | a line's route | its bendpoints: the route without its ends (AX-14); an end its bends do not give, its `<sourceAttachment>` or `<targetAttachment>` (AX-22) |
 * | an influence's strength (`am:influenceStrength`) | its `modifier` (AX-21) |
 * | a node's or a line's own look | its `<style>`: line and fill colours (the alpha a percentage), line width, font |
 * | an element node drawn as its icon, a node's text alignment or position, where a line's name was moved to | `notation="icon"`, the style's `<labelAlignment>` (none for an icon with its name under it: Req 13.21), the connection's `<labelPosition>`: the ArchiMate 4 draft's, which 3.x files hold too (AX-30) |
 *
 * Each element, relationship, view, node and line is identified by the last part of its IRI, where the import kept
 * the file's identifier (AX-15, AX-DD-7), so a file imported and exported keeps its identifiers.
 *
 * The model's profiles (`exchange-profiles.ts`, AX4-12, AX-24): each class of a concept under its ArchiMate type a
 * specialization, each class of the model's own beside it a profile that is none, their properties its attributes —
 * as `<profileDefinitions>`, `<typeDefinitions>`, a property definition's profile and default values, and each
 * concept's `<profiles>`.
 *
 * An ArchiMate 4 model is written in the ArchiMate 4 draft's format (`exchange-versions.ts`, AX4-13): the same code,
 * ArchiMate 4's types and viewpoints, and each relationship's multiplicities, which 3.x has no place for.
 *
 * A 3.x file names the format's schema unless it holds what that schema does not declare (AX-26): profiles and what
 * comes with them, or one of the three the draft adds to a view ({@link beyondTheSchema}).
 */

import { DataFactory } from 'n3';
import type { NamedNode, Term } from '@rdfjs/types';
import type { RdfStore } from '@linked.archi/kernel/rdf-engine/interfaces.js';
import type { Bounds, LinkInfo, NodeInfo, Point, ViewManager } from '@linked.archi/kernel/model-manager/interfaces.js';
import { NAMESPACES } from '@linked.archi/kernel/rdf-engine/namespaces.js';
import { drawnLook, parseColour, type Appearance } from '@linked.archi/kernel/model-manager/appearance.js';
import { customPropertiesOf } from '@linked.archi/kernel/model-manager/custom-properties.js';
import { multiplicityOf, multiplicityProperties } from '@linked.archi/kernel/model-manager/multiplicity.js';
import { classify, labelOf, readFolders, statementsOf, typeClosure, type FolderSummary } from '@linked.archi/kernel/model-manager/model-queries.js';
import { sortByDrawingOrder } from '@linked.archi/kernel/model-manager/index.js';
import {
  ARCHIMATE3_EXCHANGE,
  ARCHIMATE4_EXCHANGE,
  EXCHANGE3_XMLNS,
  MULTIPLICITY,
  elementTypeOfClasses,
  exchangeClassOf,
  listedViewpointOf,
  viewpointNameOf,
  VIEWPOINT_PURPOSES,
  type ExchangeVersion,
  type SuperclassesOf,
} from './exchange-versions.js';
import { endsOnBox, endsOnRoute, lineEnds } from './line-ends.js';
import { readExchangeProfiles, type ReadProfiles } from './exchange-profiles.js';
import { folderNotationOf, untitledFolderPlace } from './untitled-folders.js';
import {
  earlierFolderSlug,
  folderSlug,
  untitledSegment,
  type ExchangeBox,
  AMOUNT_UNIT_FIELD,
  AMOUNT_VALUE_FIELD,
  DUBLIN_CORE_ELEMENTS,
  DUBLIN_CORE_SCHEMA,
  type ExchangeConcept,
  type ExchangeConnection,
  type ExchangeFieldValue,
  type ExchangeFolder,
  type ExchangeModel,
  type ExchangeNamed,
  type ExchangeNode,
  type ExchangeProperty,
  type ExchangePropertyDefinition,
  type ExchangeRelationship,
  type ExchangeValue,
  type ExchangeView,
  type ExchangeViewpoint,
  type LangText,
} from './archimate-importer.js';

/** The 3.x format's namespace, as Archi and every 3.x file write it. */
export const EXCHANGE_XMLNS = EXCHANGE3_XMLNS;
const XSI_NS = 'http://www.w3.org/2001/XMLSchema-instance';

/** A relationship's type in the format, from its class: the kinds of access and the directed association by attributes. */
interface RelationshipType {
  type: string;
  accessType?: string;
  isDirected?: boolean;
}

/** The ontology's relationship classes, as the format writes them; a kind before its general class. */
const RELATIONSHIP_TYPES: Readonly<Record<string, RelationshipType>> = {
  ReadAccess: { type: 'Access', accessType: 'Read' },
  WriteAccess: { type: 'Access', accessType: 'Write' },
  ReadWriteAccess: { type: 'Access', accessType: 'ReadWrite' },
  DirectedAssociation: { type: 'Association', isDirected: true },
  Composition: { type: 'Composition' },
  Aggregation: { type: 'Aggregation' },
  Assignment: { type: 'Assignment' },
  Realization: { type: 'Realization' },
  Serving: { type: 'Serving' },
  // An access of no stated kind: written as such, since the 3.0 and 3.1 schemas default an absent one differently.
  Access: { type: 'Access', accessType: 'Access' },
  Influence: { type: 'Influence' },
  Triggering: { type: 'Triggering' },
  Flow: { type: 'Flow' },
  Specialization: { type: 'Specialization' },
  Association: { type: 'Association' },
};
const RELATIONSHIP_CLASSES = Object.keys(RELATIONSHIP_TYPES);
const RELATIONSHIP_ORDER = ['Composition', 'Aggregation', 'Assignment', 'Realization', 'Serving', 'Access', 'Influence', 'Triggering', 'Flow', 'Specialization', 'Association'];

const MODEL_GRAPH = DataFactory.defaultGraph() as unknown as NamedNode;
const nn = (iri: string) => DataFactory.namedNode(iri) as unknown as NamedNode;
const RDF_TYPE = NAMESPACES.rdf + 'type';
const IN_MODEL = NAMESPACES.arch + 'inModel';
const SOURCE = NAMESPACES.arch + 'source';
const TARGET = NAMESPACES.arch + 'target';
const PREF_LABEL = NAMESPACES.skos + 'prefLabel';
const ARCH_VIEWPOINT = NAMESPACES.arch + 'Viewpoint';
const INCLUDES_CONCEPT = NAMESPACES.arch + 'includesConcept';
const VIEWPOINT_HAS_PURPOSE = NAMESPACES.arch + 'viewpointHasPurpose';
/** The identifier a file gave a concept, a view or a folder, which its import keeps (AX-29). */
const DCTERMS_IDENTIFIER = NAMESPACES.dcterms + 'identifier';
const DEFINITION = NAMESPACES.skos + 'definition';
const SCHEMA_NAMESPACES = [NAMESPACES.schema, 'http://schema.org/'];

// ── What is left out ────────────────────────────────────────────────────────

/** What {@link readExchangeModel} left out because the format cannot hold it (AX-16). */
export interface ExportLeftOut {
  /** Elements of types the format does not have. */
  elements: number;
  /** Relationships of types the format does not have. */
  relationships: number;
  /** Relationships with an end left out. */
  relationshipEnds: number;
  /** Placements of the elements left out. */
  placements: number;
  /** Lines of the relationships left out, or ending on what was left out. */
  lines: number;
  /** Shapes: figures the format has no node for. */
  shapes: number;
  /** Views that are not diagrams: catalogs and matrices. */
  views: number;
  /** Viewpoints the format does not name: the views are written without theirs. */
  viewpoints: number;
  /**
   * What the model's own viewpoints say that is not written (AX-34): a type the format does not have, a purpose it
   * does not list, and whatever else than its names, its documentation, what it is for and the types it allows.
   */
  viewpointStatements: number;
  /** Multiplicities the ArchiMate 4 draft cannot hold — more than one at an end, or not in its notation (AX4-13). */
  multiplicities: number;
  /** The currencies of amounts, which the ArchiMate 4 draft has no place for: each amount is written without its own (AX-35). */
  currencies: number;
  /**
   * Highlights: the styles an overlay (core-vis 0.13) lays over a placement or a line written. The format has one look
   * a node or a line, the diagram's own, which is written (AL-13).
   */
  highlights: number;
}

/** What {@link readExchangeModel} read. */
export interface ExportReport {
  elementCount: number;
  relationshipCount: number;
  viewCount: number;
  nodeCount: number;
  connectionCount: number;
  folderCount: number;
  /**
   * Annotations written: the groups, notes and lines of the model's overlays (core-vis 0.13), which the format has no
   * place for, written as part of the diagram they are drawn over (AL-13, decision 10).
   */
  annotationCount: number;
  leftOut: ExportLeftOut;
}

/** Whether anything was left out. */
export function leftOutAnything(leftOut: ExportLeftOut): boolean {
  return Object.values(leftOut).some((n) => n > 0);
}

// ── Identifiers ─────────────────────────────────────────────────────────────

/** An XML identifier (`xs:ID`, an NCName): a letter or `_`, then letters, digits, `.`, `-`, `_`. */
const NCNAME = /^[\p{L}_][\p{L}\p{N}\p{M}._\-·]*$/u;
const NOT_IN_NCNAME = /[^\p{L}\p{N}\p{M}._\-·]/gu;

/**
 * The identifier an IRI keeps (AX-15, AX-DD-7): its last part — after its `#`, else its last `/` — without the
 * `node-` or `link-` a shape's name starts with, decoded as the import encoded it (`pathSegment`).
 */
export function identifierOf(iri: string, shape?: 'node' | 'link'): string {
  const hash = iri.lastIndexOf('#');
  let part = hash >= 0 ? iri.slice(hash + 1) : iri.slice(iri.lastIndexOf('/') + 1);
  if (shape && part.startsWith(`${shape}-`)) part = part.slice(shape.length + 1);
  try {
    return decodeURIComponent(part);
  } catch {
    return part;
  }
}

/** `wanted` as an XML identifier: itself where it is one, else with `id-` before it and each character one cannot hold as `_`. */
function xmlIdentifier(wanted: string): string {
  return NCNAME.test(wanted) ? wanted : `id-${wanted}`.replace(NOT_IN_NCNAME, '_');
}


/** The file's identifiers, each once (AX-15). */
class Identifiers {
  private readonly used = new Set<string>();

  /** `wanted` as an identifier of the file ({@link xmlIdentifier}), with `-2`, `-3`… after it where it is taken. */
  take(wanted: string): string {
    const base = xmlIdentifier(wanted);
    let id = base;
    for (let n = 2; this.used.has(id); n += 1) id = `${base}-${n}`;
    this.used.add(id);
    return id;
  }
}

// ── Read ────────────────────────────────────────────────────────────────────

/** Dependencies of {@link readExchangeModel}: the editor's view manager, which reads the diagrams. */
export interface ExportDeps {
  views: ViewManager;
  /** The version of the format to write (`exchange-versions.ts`): 3.x when absent. */
  version?: ExchangeVersion;
}

/** A concept to write: its IRI, its type in the format, its name for ordering. */
interface Candidate {
  iri: string;
  order: number;
  name: string;
  /** Its classes: what its profiles are read from (AX4-12, AX-24). */
  types: readonly string[];
}

/**
 * Read the model `modelIri` from the store as an exchange model (AX-13): what the import reads, with the identifiers the
 * import kept, and the property definitions the properties name. What the format cannot hold is left out and counted
 * in the report (AX-16).
 */
export function readExchangeModel(store: RdfStore, modelIri: string, deps: ExportDeps): { model: ExchangeModel; report: ExportReport } {
  const version = deps.version ?? ARCHIMATE3_EXCHANGE;
  const leftOut: ExportLeftOut = {
    elements: 0,
    relationships: 0,
    relationshipEnds: 0,
    placements: 0,
    lines: 0,
    shapes: 0,
    views: 0,
    viewpoints: 0,
    viewpointStatements: 0,
    multiplicities: 0,
    currencies: 0,
    highlights: 0,
  };
  const objects = (iri: string, predicate: string): Term[] => store.getQuads(nn(iri), nn(predicate), null, MODEL_GRAPH).map((q) => q.object);
  /**
   * The identifier a thing keeps (AX-29) — the model, a concept, a view, a folder, a node, a line —: the one its file
   * gave it (`dcterms:identifier`), the first by code points where it has several. One made here keeps none, and nor
   * does a copy.
   */
  const given = new Map<string, string | undefined>();
  const givenIdentifier = (iri: string): string | undefined => {
    if (!given.has(iri)) {
      given.set(
        iri,
        objects(iri, DCTERMS_IDENTIFIER)
          .filter((o) => o.termType === 'Literal' && o.value.trim() !== '')
          .map((o) => o.value.trim())
          .sort(byCodePoints)[0],
      );
    }
    return given.get(iri);
  };
  /** What a concept or a view is identified by, before another taking it puts `-2` after it: the identifier it keeps, else the last part of its IRI (AX-15). */
  const wantedIdentifier = (iri: string) => givenIdentifier(iri) ?? identifierOf(iri);
  const writtenAs = (iri: string) => xmlIdentifier(wantedIdentifier(iri));
  /** The same of a node or a line, whose IRI names it after `node-` or `link-`. */
  const wantedShapeIdentifier = (iri: string, shape: 'node' | 'link') => givenIdentifier(iri) ?? identifierOf(iri, shape);
  const shapeWrittenAs = (shape: 'node' | 'link') => (iri: string) => xmlIdentifier(wantedShapeIdentifier(iri, shape));
  /** The texts among `terms`, each with its language: English first, then without one, then by language. */
  const langTexts = (terms: readonly Term[]): LangText[] =>
    terms
      .filter((o) => o.termType === 'Literal')
      .map((o) => {
        const lang = (o as { language?: string }).language;
        return { value: o.value, ...(lang ? { lang } : {}) };
      })
      .sort((a, b) => languageRank(a.lang) - languageRank(b.lang) || (a.lang ?? '').localeCompare(b.lang ?? '') || a.value.localeCompare(b.value));
  /** Its texts of `predicate`, as the model says them. */
  const texts = (iri: string, predicate: string): LangText[] => langTexts(objects(iri, predicate));
  const firstName = (iri: string) => texts(iri, PREF_LABEL)[0]?.value ?? '';
  /** The model's profiles and definitions, read once the concepts written are known (AX4-12, AX-24). */
  let profiles: ReadProfiles | undefined;
  /**
   * Its custom properties, then its values of the profiles' attributes. A custom property with each value its pair
   * says (AX-35): a text in its language, where the model says it in one (AX-23), and an amount with its currency,
   * where the version's files write one.
   */
  const propertiesOf = (iri: string): ExchangeProperty[] => [
    ...customPropertiesOf(store, iri).map((p) => {
      const said = p.values
        .filter((v) => v.value)
        .map((v): ExchangeValue => {
          if (v.currency && !version.amountUnits) leftOut.currencies += 1;
          return {
            value: v.value,
            ...(v.currency ? (version.amountUnits ? { currency: v.currency } : {}) : v.language ? { lang: v.language } : {}),
          };
        });
      const first = said[0];
      return {
        ...(p.propertyId !== undefined ? { propertyId: p.propertyId } : {}),
        ...(p.name ? { name: p.name } : {}),
        ...(first ? { value: first.value } : {}),
        ...(first?.lang ? { lang: first.lang } : {}),
        ...(first?.currency ? { currency: first.currency } : {}),
        ...(said.length > 1 ? { values: said } : {}),
      };
    }),
    ...(profiles?.propertiesOf(iri) ?? []),
  ];
  /** A concept's, a view's or the model's names, documentation and properties. */
  const described = (iri: string) => {
    const names = texts(iri, PREF_LABEL);
    const documentations = texts(iri, DEFINITION);
    return {
      ...(names[0] ? { name: names[0].value, ...(names[0].lang ? { lang: names[0].lang } : {}), names } : {}),
      ...(documentations[0] ? { documentation: documentations[0].value, documentations } : {}),
      properties: propertiesOf(iri),
    };
  };

  // 1. The concepts: what is in the model, by the format's type — a class under one of its types, as that type (gap
  // X1), its specialization written as a profile (AX4-12, AX-24) —; what it has no type for, left out.
  const closure = typeClosure(store);
  /** The properties a multiplicity is read under (`multiplicity.ts`), for the ArchiMate 4 draft. */
  const multiplicities = multiplicityProperties(store);
  /** What of a node's look the format holds: its text's alignment and position too (AX4-8, AX-30). */
  const nodeKeys = [...NODE_STYLE_KEYS, 'textAlignment', 'textPosition'] as const;
  const elements: Array<Candidate & { type: string }> = [];
  const relationships: Array<Candidate & RelationshipType & { source: string; target: string }> = [];
  const members = [...new Set(store.getQuads(null, nn(IN_MODEL), nn(modelIri), MODEL_GRAPH).filter((q) => q.subject.termType === 'NamedNode').map((q) => q.subject.value))].sort();
  for (const iri of members) {
    const types = objects(iri, RDF_TYPE).map((t) => t.value);
    const kind = classify(types, closure, true);
    if (kind === 'view' || kind === 'model' || kind === 'geometry') continue;
    // A viewpoint of the model's own is written with the views (AX-34): no concept, and none left out.
    if (types.includes(ARCH_VIEWPOINT)) continue;
    const relationship = relationshipTypeOf(version, types, closure);
    const source = objects(iri, SOURCE)[0]?.value;
    const target = objects(iri, TARGET)[0]?.value;
    if (relationship && source && target) {
      const { specializations: _specializations, ...type } = relationship;
      relationships.push({ iri, ...type, source, target, order: RELATIONSHIP_ORDER.indexOf(type.type), name: firstName(iri), types });
      continue;
    }
    const element = elementTypeOfClasses(version, types, closure);
    if (element && !relationship) {
      const { type } = element;
      elements.push({ iri, type, order: version.elementTypes.indexOf(type), name: firstName(iri), types });
      continue;
    }
    if (kind === 'relationship' || relationship) leftOut.relationships += 1;
    else leftOut.elements += 1;
  }
  // A relationship is written when both its ends are: an element written, or a relationship written.
  const elementIris = new Set(elements.map((e) => e.iri));
  const written = new Set(elementIris);
  let pending = relationships;
  for (let progressed = true; progressed; ) {
    progressed = false;
    pending = pending.filter((r) => {
      if (!written.has(r.source) || !written.has(r.target)) return true;
      written.add(r.iri);
      progressed = true;
      return false;
    });
  }
  leftOut.relationshipEnds += pending.length;
  const kept = relationships.filter((r) => written.has(r.iri));
  // By type, then name, then the identifier written: an order a model exported, imported and exported again keeps.
  const byOrder = (a: Candidate, b: Candidate) =>
    a.order - b.order || a.name.localeCompare(b.name) || byCodePoints(writtenAs(a.iri), writtenAs(b.iri)) || byCodePoints(a.iri, b.iri);
  elements.sort(byOrder);
  kept.sort(byOrder);

  // 2. The diagrams, by the name written first; catalogs and matrices left out.
  const views = deps.views
    .getViews(modelIri)
    .filter((v) => {
      if (v.type === 'Diagram') return true;
      leftOut.views += 1;
      return false;
    })
    .map((v) => ({ ...v, name: firstName(v.iri) || v.label }))
    .sort((a, b) => a.name.localeCompare(b.name) || byCodePoints(writtenAs(a.iri), writtenAs(b.iri)) || byCodePoints(a.iri, b.iri));

  // 3. The identifiers: the concepts' and views' first, then the profiles' definitions', then each diagram's nodes
  // and lines, then the folders', the property definitions' and the model's, so that a file imported keeps its own.
  // A concept's and a view's is the one it keeps, where its file gave it one (AX-29).
  const ids = new Identifiers();
  const idOf = new Map<string, string>();
  for (const e of elements) idOf.set(e.iri, ids.take(wantedIdentifier(e.iri)));
  for (const r of kept) idOf.set(r.iri, ids.take(wantedIdentifier(r.iri)));
  for (const v of views) idOf.set(v.iri, ids.take(wantedIdentifier(v.iri)));
  // The model's own viewpoints (AX-34): the `arch:Viewpoint`s its graph holds. One that has the name the format lists
  // a viewpoint under which the metamodel has none of, and says nothing else, is written as that name on its views;
  // any other as a definition its views refer to, under the identifier it keeps, else the last part of its IRI.
  const ownViewpoints = new Map<string, { name: string } | { ref: string }>();
  const definedViewpoints: ExchangeViewpoint[] = [];
  {
    const typeOf = (cls: string): string | undefined => {
      if (!cls.startsWith(version.ontology)) return undefined;
      const local = cls.slice(version.ontology.length);
      return Object.entries(version.classOfType).find(([, named]) => named === local)?.[0] ?? local;
    };
    const inOrder = (types: readonly string[], order: readonly string[]) => [...new Set(types)].filter((type) => order.includes(type)).sort((a, b) => order.indexOf(a) - order.indexOf(b));
    // What a definition holds of a viewpoint, and that it is in the model, which a file does not say.
    const WRITTEN = new Set([RDF_TYPE, PREF_LABEL, DEFINITION, DCTERMS_IDENTIFIER, INCLUDES_CONCEPT, VIEWPOINT_HAS_PURPOSE, IN_MODEL]);
    const NAMED = new Set([RDF_TYPE, PREF_LABEL, IN_MODEL]);
    const own = [...new Set(store.getQuads(null, nn(RDF_TYPE), nn(ARCH_VIEWPOINT), MODEL_GRAPH).filter((q) => q.subject.termType === 'NamedNode').map((q) => q.subject.value))];
    for (const iri of own.sort((a, b) => byCodePoints(wantedIdentifier(a), wantedIdentifier(b)) || byCodePoints(a, b))) {
      const said = store.getQuads(nn(iri), null, null, MODEL_GRAPH);
      const names = texts(iri, PREF_LABEL);
      const documentations = texts(iri, DEFINITION);
      const includes = objects(iri, INCLUDES_CONCEPT).map((o) => typeOf(o.value));
      const elementTypes = inOrder(includes.flatMap((type) => type ?? []), version.elementTypes);
      const relationshipTypes = inOrder(includes.flatMap((type) => type ?? []), RELATIONSHIP_ORDER);
      const purposes = inOrder(
        objects(iri, VIEWPOINT_HAS_PURPOSE).flatMap((o) => (o.value.startsWith(version.viewpointNamespace) ? o.value.slice(version.viewpointNamespace.length) : [])),
        VIEWPOINT_PURPOSES,
      );
      const listed = names.length === 1 ? listedViewpointOf(version, names[0]!.value) : undefined;
      if (listed && said.every((q) => NAMED.has(q.predicate.value))) {
        ownViewpoints.set(iri, { name: listed });
        continue;
      }
      leftOut.viewpointStatements +=
        said.filter((q) => !WRITTEN.has(q.predicate.value)).length +
        (objects(iri, INCLUDES_CONCEPT).length - elementTypes.length - relationshipTypes.length) +
        (objects(iri, VIEWPOINT_HAS_PURPOSE).length - purposes.length);
      const id = ids.take(wantedIdentifier(iri));
      ownViewpoints.set(iri, { ref: id });
      definedViewpoints.push({
        id,
        ...(names.length > 0 ? { names } : {}),
        ...(documentations.length > 0 ? { documentations } : {}),
        ...(purposes.length > 0 ? { purposes } : {}),
        elementTypes,
        relationshipTypes,
      });
    }
  }
  {
    const typeOf = new Map<string, string | undefined>();
    const order = (type: string) => (version.elementTypes.includes(type) ? version.elementTypes.indexOf(type) : version.elementTypes.length + RELATIONSHIP_ORDER.indexOf(type));
    profiles = readExchangeProfiles(store, [...elements, ...kept].map((c) => c.types), {
      superclasses: closure,
      typeOf: (cls) => {
        if (!typeOf.has(cls)) typeOf.set(cls, relationshipTypeOf(version, [cls], closure)?.type ?? elementTypeOfClasses(version, [cls], closure)?.type);
        return typeOf.get(cls);
      },
      ofVersion: (cls) => cls.startsWith(version.ontology),
      typeOrder: order,
      basicTypes: version.basicTypes,
      // A class's names are its metamodel's, where the model gives it none.
      texts: (iri, predicate) => langTexts(statementsOf(store, nn(iri), nn(predicate)).map((q) => q.object)),
      identifierOf,
      take: (wanted) => ids.take(wanted),
    });
  }
  /** The profiles a concept is assigned, by its classes: where it has any. */
  const assigned = (types: readonly string[]): { profiles?: string[] } => {
    const of = profiles?.profilesOf(types) ?? [];
    return of.length > 0 ? { profiles: of } : {};
  };

  const model: ExchangeModel = { version: version.id, elements: [], relationships: [], views: [] };
  if (definedViewpoints.length > 0) model.viewpoints = definedViewpoints;
  for (const e of elements) {
    // An element with no name is written with none (AX-23).
    model.elements.push({ id: idOf.get(e.iri)!, type: e.type, ...described(e.iri), ...assigned(e.types) });
  }
  for (const r of kept) {
    const relationship: ExchangeRelationship = {
      id: idOf.get(r.iri)!,
      type: r.type,
      ...described(r.iri),
      source: idOf.get(r.source)!,
      target: idOf.get(r.target)!,
      ...(r.accessType ? { accessType: r.accessType } : {}),
      ...(r.isDirected ? { isDirected: true } : {}),
      ...relationshipAdditions(r.iri),
      ...assigned(r.types),
    };
    model.relationships.push(relationship);
  }

  let nodeCount = 0;
  let connectionCount = 0;
  let annotationCount = 0;
  /** What written of a view is an annotation, and the highlights laid over it, counted (AL-13). */
  const annotated = (drawn: { overlay?: string; overlayAppearances?: Record<string, unknown> }): void => {
    if (drawn.overlay) annotationCount += 1;
    leftOut.highlights += Object.keys(drawn.overlayAppearances ?? {}).length;
  };
  const diagrams = new Set(views.map((v) => v.iri));
  for (const info of views) {
    const view: ExchangeView = { id: idOf.get(info.iri)!, nodes: [], connections: [] };
    const text = described(info.iri);
    // The format wants a name for each view: one that has none is written with an empty one, as an element is (AX-31).
    const name = text.name ?? info.label;
    if (name) Object.assign(view, { name, names: text.names ?? [{ value: name }] });
    if (text.documentations) view.documentations = text.documentations;
    if (text.properties.length > 0) view.properties = text.properties;
    if (info.viewpointIri) {
      // The metamodel's viewpoint by the format's name of it; the model's own by its name, or by reference (AX-34).
      const own = ownViewpoints.get(info.viewpointIri);
      const viewpoint = viewpointNameOf(version, info.viewpointIri) ?? (own && 'name' in own ? own.name : undefined);
      if (viewpoint) view.viewpoint = viewpoint;
      else if (own && 'ref' in own) view.viewpointRef = own.ref;
      else leftOut.viewpoints += 1;
    }

    // Its nodes: each placement of an element written, each group, note and reference; nested in the nearest node
    // written around it, siblings in drawing order (AX-13).
    const nodes = deps.views.getNodes(info.iri);
    const byIri = new Map(nodes.map((n) => [n.nodeIri, n]));
    const nodeOf = new Map<string, ExchangeNode>();
    for (const node of nodes) {
      const drawn = exchangeNode(node);
      if (drawn) nodeOf.set(node.nodeIri, drawn);
    }
    const writtenParent = (node: NodeInfo): string | undefined => {
      const seen = new Set<string>();
      let parent = node.parentNodeIri;
      while (parent && !nodeOf.has(parent) && !seen.has(parent)) {
        seen.add(parent);
        parent = byIri.get(parent)?.parentNodeIri;
      }
      return parent && nodeOf.has(parent) ? parent : undefined;
    };
    const children = new Map<string, NodeInfo[]>();
    for (const node of nodes) {
      if (!nodeOf.has(node.nodeIri)) continue;
      const parent = writtenParent(node) ?? '';
      if (!children.has(parent)) children.set(parent, []);
      children.get(parent)!.push(node);
    }
    const visit = (parent: string, parentId?: string, seen = new Set<string>()): void => {
      for (const node of inFileOrder(children.get(parent) ?? [], shapeWrittenAs('node'))) {
        if (seen.has(node.nodeIri)) continue;
        seen.add(node.nodeIri);
        const drawn = nodeOf.get(node.nodeIri)!;
        drawn.id = ids.take(wantedShapeIdentifier(node.nodeIri, 'node'));
        if (parentId) drawn.parentId = parentId;
        view.nodes.push(drawn);
        annotated(node);
        visit(node.nodeIri, drawn.id, seen);
      }
    };
    visit('');
    // What holds nodes is a `Container` (AX-27): the format lets no `Label` hold one. The canvas puts nothing in a
    // note or a reference; a model imported before the import read such a `Label` as a group may still have one.
    const holding = new Set(view.nodes.map((n) => n.parentId));
    for (const node of view.nodes) if (node.kind === 'Label' && holding.has(node.id)) node.kind = 'Container';
    const shapeId = new Map<string, string>();
    for (const [iri, drawn] of nodeOf) if (drawn.id) shapeId.set(iri, drawn.id);
    nodeCount += view.nodes.length;

    // Its lines, by the identifier written, each once what it ends on is decided: a relationship's between what is
    // written — nodes, or the lines of the relationships it ends on —, a line standing for no relationship between
    // nodes written.
    const links = deps.views
      .getLinks(info.iri)
      .sort((a, b) => byCodePoints(shapeWrittenAs('link')(a.linkIri), shapeWrittenAs('link')(b.linkIri)) || byCodePoints(a.linkIri, b.linkIri));
    const routes = new Map(links.map((l) => [l.linkIri, l.waypoints]));
    const decided = new Set<string>();
    for (let progressed = true; progressed; ) {
      progressed = false;
      for (const link of links) {
        if (decided.has(link.linkIri)) continue;
        if ([link.sourceNodeIri, link.targetNodeIri].some((end) => routes.has(end) && !decided.has(end))) continue;
        decided.add(link.linkIri);
        progressed = true;
        const source = shapeId.get(link.sourceNodeIri);
        const target = shapeId.get(link.targetNodeIri);
        const relationshipId = link.connector ? undefined : idOf.get(link.relationshipIri);
        const between = link.connector ? nodeOf.has(link.sourceNodeIri) && nodeOf.has(link.targetNodeIri) : relationshipId !== undefined;
        if (!source || !target || !between) {
          leftOut.lines += 1;
          continue;
        }
        const route = routeParts(link, byIri, routes);
        const connection: ExchangeConnection = {
          id: ids.take(wantedShapeIdentifier(link.linkIri, 'link')),
          ...(relationshipId ? { relationshipRef: relationshipId } : {}),
          source,
          target,
          bendpoints: route.bends,
          // The look it is drawn with, its own over the style it is based on (core-vis 0.11): the format has one per line.
          // A fill is its own alone, as a file gives a line one (AX-23): a style it is based on sets one for nodes.
          ...styleOf({ ...styleOf(drawnLook(link), LINE_STYLE_KEYS).style, ...(link.appearance?.fillColor ? { fillColor: link.appearance.fillColor } : {}) }),
          ...(link.connector ? labelled(link.linkIri, link.text) : {}),
          // Its ends, where its route has them (AX-22, AX4-10) — those its bends give left out once the view is placed
          // (`withoutWorkedOutEnds`). Where its name was moved to (AX4-9, AX-30).
          ...(route.start ? { sourceAttachment: route.start } : {}),
          ...(route.end ? { targetAttachment: route.end } : {}),
          ...(link.label ? { labelPosition: wholeBox(link.label) } : {}),
        };
        shapeId.set(link.linkIri, connection.id);
        view.connections.push(connection);
        annotated(link);
      }
    }
    // Lines that end on each other, round: what they end on is never written.
    leftOut.lines += links.length - decided.size;
    connectionCount += view.connections.length;
    withinTheSchema(view);
    withoutWorkedOutEnds(view);
    model.views.push(view);
  }

  /**
   * A figure's or a line's text, as the view manager reads it, and with it each of the shape's labels in its language
   * (AX-23); none where it has no text.
   */
  function labelled(shape: string, text: string | undefined): { label?: string; labels?: LangText[] } {
    if (!text?.trim()) return {};
    const labels = texts(shape, PREF_LABEL);
    return { label: text, ...(labels.length > 0 ? { labels } : {}) };
  }

  /** A node for what the format can draw: a placement of an element written, a group, a note, a reference. */
  function exchangeNode(node: NodeInfo): ExchangeNode | undefined {
    const bounds = wholeBounds(node.bounds);
    const figure = node.figure;
    if (figure?.kind === 'shape') {
      leftOut.shapes += 1;
      return undefined;
    }
    if (figure) {
      const opens = figure.kind === 'reference' && figure.view && diagrams.has(figure.view) ? idOf.get(figure.view) : undefined;
      const text = labelled(node.nodeIri, figure.text);
      return {
        id: '',
        kind: figure.kind === 'group' ? 'Container' : 'Label',
        ...(text.label ? text : figure.kind === 'reference' && !opens && figure.view ? { label: labelOf(store, figure.view) } : {}),
        ...(opens ? { viewRef: opens } : {}),
        ...styleOf(drawnLook({ ...node, appearance: figure }), nodeKeys),
        ...bounds,
      };
    }
    if (!elementIris.has(node.elementIri)) {
      leftOut.placements += 1;
      return undefined;
    }
    // The look it is drawn with for every presentation: its own over the style it is based on (core-vis 0.11); drawn
    // as its icon where it is (AX4-7, AX-30).
    const look = drawnLook(node);
    const icon = look?.renderingMode === 'IconCentric';
    // Drawn as its icon with its name under it — no text position (Req 2.14) — its alignment is not written: the
    // format says a text's place across and down at once (`<labelAlignment>`), and any place down it puts the name
    // over the icon, where it is read again (Req 13.21).
    const keys = icon && !look?.textPosition ? nodeKeys.filter((key) => key !== 'textAlignment') : nodeKeys;
    return { id: '', kind: 'Element', elementRef: idOf.get(node.elementIri)!, ...styleOf(look, keys), ...(icon ? { notation: 'icon' } : {}), ...bounds };
  }

  /**
   * What the file says of a relationship beyond its type: an influence's strength (AX-21, AX4-6) and, in the ArchiMate 4
   * draft (AX4-13), how many at each end — one value an end in the draft's notation, else left out and counted, as is
   * every multiplicity in 3.x, which has no place for one.
   */
  function relationshipAdditions(iri: string): Pick<ExchangeRelationship, 'sourceMultiplicity' | 'targetMultiplicity' | 'modifier'> {
    const said = multiplicityOf(store, iri, multiplicities);
    const held = (value: string | undefined) => {
      if (value === undefined) return undefined;
      if (version.multiplicities && MULTIPLICITY.test(value)) return value;
      leftOut.multiplicities += 1;
      return undefined;
    };
    const sourceMultiplicity = held(said.source);
    const targetMultiplicity = held(said.target);
    const modifier = objects(iri, version.ontology + 'influenceStrength').find((o) => o.termType === 'Literal')?.value.trim();
    return {
      ...(sourceMultiplicity ? { sourceMultiplicity } : {}),
      ...(targetMultiplicity ? { targetMultiplicity } : {}),
      ...(modifier ? { modifier } : {}),
    };
  }

  // 4. The folders, with what they list that is written.
  const folders = readFolders(store);
  model.folders = exchangeFolders(store, folders, idOf, (iri) => firstName(iri), (iri) => {
    const kept = givenIdentifier(iri);
    return kept === undefined ? undefined : ids.take(kept);
  });
  if (model.folders.length === 0) delete model.folders;

  // 5. The model, and the property definitions: those its properties name and those it keeps (AX-23), then those of
  // the profiles' attributes, and the type and profile definitions (AX4-12, AX-24).
  const { properties: modelProperties, ...modelText } = described(modelIri);
  Object.assign(model, modelText);
  if (!model.name) {
    const name = labelOf(store, modelIri);
    Object.assign(model, { name, names: [{ value: name }] });
  }
  if (modelProperties.length > 0) model.properties = modelProperties;
  const definitions = [...propertyDefinitions(model, ids, profiles), ...(profiles?.propertyDefinitions ?? [])];
  if (definitions.length > 0) model.propertyDefinitions = definitions;
  if (profiles?.typeDefinitions.length) model.typeDefinitions = profiles.typeDefinitions;
  if (profiles?.profileDefinitions.length) model.profileDefinitions = profiles.profileDefinitions;
  // Its version, the first by code points where it has several, and its metadata: what it says of itself in Dublin
  // Core's elements, in Dublin Core's order, each element's texts by code points (AX-32).
  const literals = (predicate: string) => objects(modelIri, predicate).filter((o) => o.termType === 'Literal');
  const modelVersion = literals(NAMESPACES.owl + 'versionInfo').map((o) => o.value.trim()).filter(Boolean).sort(byCodePoints)[0];
  if (modelVersion) model.modelVersion = modelVersion;
  const metadata = DUBLIN_CORE_ELEMENTS.flatMap((name) =>
    literals(NAMESPACES.dc + name)
      .map((o) => ({ name, value: o.value.trim(), ...((o as { language?: string }).language ? { lang: (o as { language?: string }).language! } : {}) }))
      .filter((m) => m.value)
      .sort((a, b) => byCodePoints(a.value, b.value) || byCodePoints(a.lang ?? '', b.lang ?? '')),
  );
  if (metadata.length > 0) model.metadata = metadata;
  // The identifier it keeps (AX-29), else the last part of its IRI. A model imported or converted before its file's
  // identifier was kept so has one as its notation: read where it keeps no identifier, never written.
  const noted = objects(modelIri, NAMESPACES.skos + 'notation').filter((o) => o.termType === 'Literal').map((o) => o.value).sort(byCodePoints)[0];
  model.identifier = ids.take(givenIdentifier(modelIri) ?? noted ?? identifierOf(modelIri));

  return {
    model,
    report: {
      elementCount: model.elements.length,
      relationshipCount: model.relationships.length,
      viewCount: model.views.length,
      nodeCount,
      connectionCount,
      folderCount: countFolders(model.folders ?? []),
      annotationCount,
      leftOut,
    },
  };
}

/** English first, then a text with no language, then the others. */
function languageRank(lang: string | undefined): number {
  return lang?.toLowerCase() === 'en' ? 0 : lang ? 2 : 1;
}

/** Code point order, as the kernel orders IRIs. */
const byCodePoints = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

/**
 * The nodes drawn in one place, as the file lists them (AX-13): where any of them overlap, in drawing order, the lowest
 * first (Req 22.11), which the import keeps as their zOrders; where none do, by the identifier written, the order a
 * file imported keeps — so that a model exported, imported and exported again is written alike. `written` gives the
 * identifier a node is written with, before another taking it puts `-2` after it.
 */
function inFileOrder(siblings: readonly NodeInfo[], written: (nodeIri: string) => string): NodeInfo[] {
  const boxes = siblings.map((n) => wholeBounds(n.bounds));
  const overlap = boxes.some((p, i) => boxes.slice(i + 1).some((q) => p.x < q.x + q.w && q.x < p.x + p.w && p.y < q.y + q.h && q.y < p.y + p.h));
  if (overlap) return sortByDrawingOrder(siblings);
  return [...siblings].sort((a, b) => byCodePoints(written(a.nodeIri), written(b.nodeIri)) || byCodePoints(a.nodeIri, b.nodeIri));
}

/**
 * The format's type of a relationship, from its classes and their superclasses: the most specific relationship class
 * of the version's ontology it is or is under ({@link exchangeClassOf}, gap X1), with its classes under that one.
 */
function relationshipTypeOf(
  version: ExchangeVersion,
  types: readonly string[],
  superclasses: SuperclassesOf,
): (RelationshipType & { specializations: string[] }) | undefined {
  const localOf = (cls: string) => (cls.startsWith(version.ontology) ? cls.slice(version.ontology.length) : '');
  const found = exchangeClassOf(types, superclasses, (cls) => RELATIONSHIP_CLASSES.indexOf(localOf(cls)));
  return found ? { ...RELATIONSHIP_TYPES[localOf(found.cls)]!, specializations: found.specializations } : undefined;
}

/** Bounds in whole units: a width and a height of at least 1 (the format's). */
function wholeBounds(b: Bounds): Pick<ExchangeNode, 'x' | 'y' | 'w' | 'h'> {
  return { x: Math.round(b.x), y: Math.round(b.y), w: Math.max(1, Math.round(b.width)), h: Math.max(1, Math.round(b.height)) };
}

/** A box in whole units, as {@link wholeBounds}. */
const wholeBox = (b: Bounds): ExchangeBox => wholeBounds(b);

/** What of a node's look the format holds: line and fill colours, line width, font. */
const NODE_STYLE_KEYS = ['fillColor', 'lineColor', 'lineWidth', 'fontName', 'fontSize', 'fontStyle', 'fontColor'] as const;
/** A line's, from the look it is drawn with: no fill — a style it is based on may set one for the nodes based on it (core-vis 0.11). */
const LINE_STYLE_KEYS = NODE_STYLE_KEYS.filter((key) => key !== 'fillColor');

/** What of a look the format holds. */
function styleOf(look: Appearance | undefined, keys: readonly (keyof Appearance)[] = NODE_STYLE_KEYS): { style?: Appearance } {
  if (!look) return {};
  const style: Appearance = {};
  for (const key of keys) {
    if (look[key] !== undefined) (style as Record<string, unknown>)[key] = look[key];
  }
  return Object.keys(style).length > 0 ? { style } : {};
}

/**
 * A line's route as the format has it, in whole units: its bendpoints (AX-14) — its route without its ends, a first or
 * last point on or inside its node's bounds ({@link endsOnBox}), as the canvas docks them, or, where the line ends on
 * another line, on that line's route ({@link endsOnRoute}) — and those ends, written as its attachments (AX-22, AX4-10).
 */
function routeParts(
  link: LinkInfo,
  nodes: ReadonlyMap<string, NodeInfo>,
  routes: ReadonlyMap<string, Point[]>,
): { bends: Point[]; start?: Point; end?: Point } {
  let points = link.waypoints;
  const isEnd = (point: Point, end: string): boolean => {
    const node = nodes.get(end);
    if (node) return endsOnBox(point, { x: node.bounds.x, y: node.bounds.y, w: node.bounds.width, h: node.bounds.height });
    const route = routes.get(end);
    return route ? endsOnRoute(point, route) : false;
  };
  const whole = (p: Point) => ({ x: Math.round(p.x), y: Math.round(p.y) });
  let start: Point | undefined;
  let end: Point | undefined;
  if (points.length > 0 && isEnd(points[0]!, link.sourceNodeIri)) {
    start = whole(points[0]!);
    points = points.slice(1);
  }
  if (points.length > 0 && isEnd(points[points.length - 1]!, link.targetNodeIri)) {
    end = whole(points[points.length - 1]!);
    points = points.slice(0, -1);
  }
  return { bends: points.map(whole), ...(start ? { start } : {}), ...(end ? { end } : {}) };
}

/**
 * A view moved, whole, so that nothing in it is left of or above its origin: the format's coordinates are not
 * negative. A view with none is as it was.
 */
function withinTheSchema(view: ExchangeView): void {
  /** Every point a connection places: its bendpoints, its ends and its name's box. */
  const placed = (c: ExchangeConnection): Point[] => [
    ...c.bendpoints,
    ...(c.sourceAttachment ? [c.sourceAttachment] : []),
    ...(c.targetAttachment ? [c.targetAttachment] : []),
    ...(c.labelPosition ? [c.labelPosition] : []),
  ];
  const xs = [...view.nodes.map((n) => n.x), ...view.connections.flatMap((c) => placed(c).map((p) => p.x))];
  const ys = [...view.nodes.map((n) => n.y), ...view.connections.flatMap((c) => placed(c).map((p) => p.y))];
  const dx = Math.max(0, -Math.min(0, ...xs));
  const dy = Math.max(0, -Math.min(0, ...ys));
  if (dx === 0 && dy === 0) return;
  const moved = <P extends Point>(p: P): P => ({ ...p, x: p.x + dx, y: p.y + dy });
  for (const node of view.nodes) Object.assign(node, { x: node.x + dx, y: node.y + dy });
  for (const connection of view.connections) {
    connection.bendpoints = connection.bendpoints.map(moved);
    if (connection.sourceAttachment) connection.sourceAttachment = moved(connection.sourceAttachment);
    if (connection.targetAttachment) connection.targetAttachment = moved(connection.targetAttachment);
    if (connection.labelPosition) connection.labelPosition = moved(connection.labelPosition);
  }
}

/**
 * A line's ends left out where its bends give them (AX-22): where the import works them out from the bends and the
 * nodes' bounds (Req 13.8), as a tool drawing an exchange file's lines with orthogonal anchors does. Read back, a line
 * has the same ends either way, and a file imported and exported says no more than it did. Done in the coordinates
 * written, after {@link withinTheSchema}, as the import works the ends out in the file's.
 */
function withoutWorkedOutEnds(view: ExchangeView): void {
  const boxes = new Map(view.nodes.map((n) => [n.id, n]));
  const same = (a: Point, b: Point | undefined) => b !== undefined && a.x === b.x && a.y === b.y;
  for (const connection of view.connections) {
    if (!connection.sourceAttachment && !connection.targetAttachment) continue;
    const worked = lineEnds(boxes.get(connection.source), boxes.get(connection.target), connection.bendpoints);
    if (connection.sourceAttachment && same(connection.sourceAttachment, worked.start)) delete connection.sourceAttachment;
    if (connection.targetAttachment && same(connection.targetAttachment, worked.end)) delete connection.targetAttachment;
  }
}

/**
 * The folders as `<organizations>` has them: the top ones by name, each holding its folders, then what it lists that
 * is written, each by its position in the folder — what has none after, by name (AX-13). `identifierFor` gives the
 * identifier a folder is written with, where it keeps one (AX-29).
 */
function exchangeFolders(
  store: RdfStore,
  folders: readonly FolderSummary[],
  idOf: ReadonlyMap<string, string>,
  nameOf: (iri: string) => string,
  identifierFor: (iri: string) => string | undefined,
): ExchangeFolder[] {
  const inside = new Map<string, FolderSummary[]>();
  for (const folder of folders) {
    const parent = folder.parentIri ?? '';
    if (!inside.has(parent)) inside.set(parent, []);
    inside.get(parent)!.push(folder);
  }
  const seen = new Set<string>();
  const build = (folder: FolderSummary, path: string[]): ExchangeFolder => {
    seen.add(folder.iri);
    const positions = positionsIn(store, folder.iri);
    const at = (iri: string) => positions.get(iri) ?? Number.POSITIVE_INFINITY;
    const order = (a: { iri: string; name: string }, b: { iri: string; name: string }) =>
      at(a.iri) - at(b.iri) || a.name.localeCompare(b.name) || (a.iri < b.iri ? -1 : a.iri > b.iri ? 1 : 0);
    const labels = folderLabels(store, folder);
    // A folder an import or a conversion keeps with no name is written with no label, as its file has it (AX-37), not
    // under the name the kernel shows it by, made of its IRI.
    const place = untitledFolderPlace(store, folder.iri);
    const name = place === undefined ? (labels[0]?.value ?? folder.label) : '';
    const named = [...path, place === undefined ? name : untitledSegment(place)];
    const subfolders = (inside.get(folder.iri) ?? []).filter((f) => !seen.has(f.iri)).map((f) => ({ iri: f.iri, name: f.label, folder: f }));
    const listed = [...new Set(folder.members)].filter((m) => idOf.has(m)).map((iri) => ({ iri, name: nameOf(iri) }));
    const identifier = identifierFor(folder.iri);
    return {
      id: named.map(folderSlug).join('--'),
      name,
      ...(labels.length > 1 || labels[0]?.lang ? { labels } : {}),
      ...(identifier ? { identifier } : {}),
      folders: subfolders.sort(order).filter((f) => !seen.has(f.iri)).map((f) => build(f.folder, named)),
      members: listed.sort(order).map((m) => idOf.get(m.iri)!),
    };
  };
  // At the top, where no folder has a place, those with a name by it, then those with none by their place among them
  // (AX-37): an import of the file names each as before, `untitled-10` after `untitled-2`.
  const top = inside.get('') ?? [];
  const placeAtTop = new Map(top.map((f) => [f.iri, untitledFolderPlace(store, f.iri)]));
  return top
    .slice()
    .sort((a, b) => {
      const [first, second] = [placeAtTop.get(a.iri), placeAtTop.get(b.iri)];
      if ((first === undefined) !== (second === undefined)) return first === undefined ? -1 : 1;
      return (first ?? 0) - (second ?? 0) || a.label.localeCompare(b.label) || (a.iri < b.iri ? -1 : 1);
    })
    .filter((f) => !seen.has(f.iri))
    .map((f) => build(f, []));
}

/**
 * A folder's names as its labels, each in its language where it is said in one (AX-23, AX-33): a folder made here is
 * named in one, and one imported has a name for each label of its file. One a language. The first is the one its
 * path is named by, so that an import of the file gives the folder its IRI again: the name its id (`skos:notation`)
 * ends in, as an import leaves it, else the one the kernel shows. The others follow by language, then by code points.
 * None for a folder that has no name of its own.
 */
function folderLabels(store: RdfStore, folder: FolderSummary): LangText[] {
  const names = SCHEMA_NAMESPACES.flatMap((ns) => store.getQuads(nn(folder.iri), nn(ns + 'name'), null, MODEL_GRAPH))
    .map((q) => q.object as { termType: string; value: string; language?: string })
    .filter((name) => name.termType === 'Literal' && name.value.trim() !== '')
    .map((name) => ({ value: name.value, lang: name.language ?? '' }))
    .sort((a, b) => byCodePoints(a.lang, b.lang) || byCodePoints(a.value, b.value));
  const slug = folderNotationOf(store, folder.iri)?.split('--').at(-1);
  const ofPath = slug ? names.filter((name) => folderSlug(name.value) === slug || earlierFolderSlug(name.value) === slug) : [];
  const first = ofPath.find((name) => name.value === folder.label) ?? ofPath[0] ?? names.find((name) => name.value === folder.label);
  const said = new Set<string>();
  const labels: LangText[] = [];
  for (const name of first ? [first, ...names.filter((n) => n !== first)] : names) {
    if (said.has(name.lang.toLowerCase())) continue;
    said.add(name.lang.toLowerCase());
    labels.push({ value: name.value, ...(name.lang ? { lang: name.lang } : {}) });
  }
  return labels;
}

/** Each thing a folder lists, by IRI, at its position (`schema:position`). */
function positionsIn(store: RdfStore, folderIri: string): Map<string, number> {
  const positions = new Map<string, number>();
  for (const ns of SCHEMA_NAMESPACES) {
    for (const listed of store.getQuads(nn(folderIri), nn(ns + 'itemListElement'), null, MODEL_GRAPH)) {
      const entry = listed.object as NamedNode;
      const item = SCHEMA_NAMESPACES.flatMap((s) => store.getQuads(entry, nn(s + 'item'), null, MODEL_GRAPH))[0]?.object;
      const position = Number(SCHEMA_NAMESPACES.flatMap((s) => store.getQuads(entry, nn(s + 'position'), null, MODEL_GRAPH))[0]?.object.value);
      if (item?.termType === 'NamedNode' && Number.isFinite(position) && !positions.has(item.value)) positions.set(item.value, position);
    }
  }
  return positions;
}

function countFolders(folders: readonly ExchangeFolder[]): number {
  return folders.reduce((n, f) => n + 1 + countFolders(f.folders), 0);
}

/** Whether a property is written as fields: a structure's value, or an amount with its unit. */
const saysFields = (property: ExchangeProperty): boolean =>
  Boolean(property.fields?.length) || saysAmount(property) || (property.values?.some((value) => value.fields?.length) ?? false);

/** Whether a value of a property is an amount with its unit (AX-35). */
const saysAmount = (property: ExchangeProperty): boolean =>
  property.currency !== undefined || (property.values?.some((value) => value.currency !== undefined) ?? false);

/**
 * The property definitions the model's properties name (AX-13): one for each property identifier and name, its
 * identifier the property's where it has one and that is free, else `propid-1`, `propid-2`… Each property is given its
 * definition's identifier. A value of a profile's attribute names its definition already, and a custom property that
 * names an attribute as a file did — a value the attribute did not take — is of that attribute's definition (AX4-12).
 * A property that names a definition the model keeps, by its identifier and one of its names, is of that one (AX-23):
 * it is listed where the first such property is, and the kept definitions no property names after the others. A
 * definition made here says its name in the model's language, else English — the language the import reads a name
 * that says none in —, so that the file imported and exported again is the same file.
 */
function propertyDefinitions(model: ExchangeModel, ids: Identifiers, profiles?: ReadProfiles): ExchangePropertyDefinition[] {
  const all: ExchangeProperty[] = [
    ...(model.properties ?? []),
    ...model.elements.flatMap((e) => e.properties),
    ...model.relationships.flatMap((r) => r.properties),
    ...model.views.flatMap((v) => v.properties ?? []),
  ].filter((property) => {
    if (profiles?.isValue(property)) return false;
    const attribute = property.propertyId !== undefined ? profiles?.attributeOf(property.propertyId) : undefined;
    if (attribute) property.propertyId = attribute.id;
    return !attribute;
  });
  const definitions: ExchangePropertyDefinition[] = [];
  const byKey = new Map<string, ExchangePropertyDefinition>();
  // Each identifier a property has is its definition's, for the first name it comes with: claimed before any is made up.
  const claimed = new Set(all.flatMap((p) => (p.propertyId !== undefined ? [p.propertyId] : [])));
  const given = new Set<string>();
  /** The definitions made here: one is a `currency` where a property of it is an amount with its unit (AX-35), else text. */
  const made = new Set<ExchangePropertyDefinition>();
  let next = 1;
  const define = (property: ExchangeProperty): void => {
    const key = `${property.propertyId ?? ''}\u0000${property.name ?? ''}`;
    let definition = byKey.get(key);
    const kept = !definition && property.propertyId !== undefined ? profiles?.keptDefinitionOf(property.propertyId, property.name) : undefined;
    if (kept) {
      definition = kept;
      byKey.set(key, kept);
      if (!definitions.includes(kept)) definitions.push(kept);
    }
    if (!definition) {
      let id: string;
      if (property.propertyId !== undefined && !given.has(property.propertyId)) {
        id = property.propertyId;
      } else {
        do id = `propid-${next++}`;
        while (claimed.has(id));
        claimed.add(id);
      }
      given.add(id);
      const names = property.name ? { name: property.name, names: [{ value: property.name, lang: model.lang ?? 'en' }] } : {};
      definition = { id: ids.take(id), ...names, type: 'string' };
      made.add(definition);
      byKey.set(key, definition);
      definitions.push(definition);
    }
    if (made.has(definition) && saysAmount(property)) definition.type = 'currency';
    property.propertyId = definition.id;
  };
  all.filter((p) => p.propertyId !== undefined).forEach(define);
  all.filter((p) => p.propertyId === undefined).forEach(define);
  for (const kept of profiles?.keptDefinitions ?? []) if (!definitions.includes(kept)) definitions.push(kept);
  return definitions;
}

// ── Write ───────────────────────────────────────────────────────────────────

/** What XML 1.0 cannot hold: control characters but tab, line feed and carriage return, and a lone surrogate. */
const NOT_XML = /[\u0000-\u0008\u000B\u000C\u000E-\u001F￾￿]|[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g;

function escapeText(text: string): string {
  return text.replace(NOT_XML, '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/\r/g, '&#13;');
}

function escapeAttribute(text: string): string {
  return escapeText(text).replace(/"/g, '&quot;').replace(/\t/g, '&#9;').replace(/\n/g, '&#10;');
}

type Attributes = Record<string, string | number | boolean | undefined>;

/** An indented XML document, written element by element. */
class XmlWriter {
  private readonly lines: string[] = ['<?xml version="1.0" encoding="UTF-8"?>'];
  private depth = 0;

  private tag(name: string, attributes: Attributes): string {
    const written = Object.entries(attributes)
      .filter(([, value]) => value !== undefined)
      .map(([key, value]) => ` ${key}="${escapeAttribute(String(value))}"`)
      .join('');
    return `${name}${written}`;
  }

  private line(text: string): void {
    this.lines.push(`${'  '.repeat(this.depth)}${text}`);
  }

  /** `<name …>`, its contents written by `body`, then `</name>`; `<name …/>` when `body` writes nothing. */
  element(name: string, attributes: Attributes, body?: () => void): void {
    const at = this.lines.length;
    this.line(`<${this.tag(name, attributes)}>`);
    this.depth += 1;
    body?.();
    this.depth -= 1;
    if (this.lines.length === at + 1) this.lines[at] = `${'  '.repeat(this.depth)}<${this.tag(name, attributes)}/>`;
    else this.line(`</${name}>`);
  }

  /** `<name …>text</name>`. */
  text(name: string, attributes: Attributes, text: string): void {
    this.line(`<${this.tag(name, attributes)}>${escapeText(text)}</${name}>`);
  }

  toString(): string {
    return `${this.lines.join('\n')}\n`;
  }
}

/** A colour as the format writes it: `r`, `g`, `b`, and its alpha as a percentage, `a`, when it is not opaque. */
function colourAttributes(colour: string | undefined): Attributes | undefined {
  const parts = parseColour(colour);
  if (!parts) return undefined;
  return { r: parts.r, g: parts.g, b: parts.b, ...(parts.a < 1 ? { a: Math.round(parts.a * 100) } : {}) };
}

/** The junctions, which the format's schemas ask no name of. */
const JUNCTIONS: ReadonlySet<string> = new Set(['AndJunction', 'OrJunction']);

/** The types of a property definition the published 3.1 schema declares. */
const SCHEMA_TYPES: ReadonlySet<string> = new Set(['string', 'boolean', 'currency', 'date', 'time', 'number']);

/**
 * Whether a model holds what the format's published schemas do not declare (AX-26). Profiles and what comes with them
 * (AX-24): a concept's profiles, profile and type definitions, a property definition's profile, the values it starts
 * with or a type that is not one of the schema's six, a value written as fields — a structure's, or an amount with
 * its unit (AX-35). And what the ArchiMate 4 draft adds
 * to a view (AX-30): a node drawn as its icon, a text's alignment or position, where a line's name was moved to. Its
 * file names no schema then, rather than one it does not validate against.
 */
export function beyondTheSchema(model: ExchangeModel): boolean {
  const fields = (list: readonly ExchangeProperty[] | undefined) => list?.some(saysFields) ?? false;
  const concept = (c: { profiles?: readonly string[]; properties?: readonly ExchangeProperty[] }) => Boolean(c.profiles?.length) || fields(c.properties);
  const aligned = (shape: { style?: Appearance }) => Boolean(shape.style?.textAlignment || shape.style?.textPosition);
  const drawn = (view: ExchangeView) =>
    view.nodes.some((n) => n.notation !== undefined || aligned(n)) || view.connections.some((c) => c.labelPosition !== undefined || aligned(c));
  return (
    model.views.some(drawn) ||
    Boolean(model.profileDefinitions?.length) ||
    Boolean(model.typeDefinitions?.length) ||
    (model.propertyDefinitions ?? []).some((d) => d.profile !== undefined || Boolean(d.defaults?.length) || !SCHEMA_TYPES.has(d.type)) ||
    fields(model.properties) ||
    model.elements.some(concept) ||
    model.relationships.some(concept) ||
    model.views.some((v) => fields(v.properties))
  );
}

/**
 * An exchange model as the text of an ArchiMate Model Exchange File (3.x), in the order the format's schema gives
 * (AX-13): the model's names, documentation and properties, its elements, relationships, folders, property definitions
 * and views. Where the model has them (AX-24): each concept's profiles after its properties, a structure's value as
 * its fields, a property definition's profile and the values it starts with, and the profile and type definitions
 * between the property definitions and the views, as the version's files write them (`ExchangeVersion.typeKinds`). A
 * model of the ArchiMate 4 draft (`ExchangeModel.version`) in its namespace, with what it adds (AX4-13).
 */
export function writeArchiMateExchange(model: ExchangeModel): string {
  const version = model.version === ARCHIMATE4_EXCHANGE.id ? ARCHIMATE4_EXCHANGE : ARCHIMATE3_EXCHANGE;
  const xml = new XmlWriter();
  const texts = (name: string, all: readonly LangText[] | undefined, first?: string, lang?: string, always = false) => {
    const list = all?.length ? all : first ? [{ value: first, ...(lang ? { lang } : {}) }] : always ? [{ value: '' }] : [];
    for (const t of list) xml.text(name, { 'xml:lang': t.lang }, t.value);
  };
  /** A folder's, a figure's or a line's labels, each in its language (AX-23); with none, its text. */
  const labels = (all: readonly LangText[] | undefined, text: string | undefined) => texts('label', all, text);
  /**
   * One value of a property. A structure's is its fields, each naming the field it is of; an amount with its unit is
   * the two fields a 3.x file writes one in (AX-35); any other is its text, in its language.
   */
  const value = (v: { value?: string; lang?: string; currency?: string; fields?: readonly ExchangeFieldValue[] }) => {
    const fields =
      v.currency !== undefined
        ? [
            { field: AMOUNT_UNIT_FIELD, value: v.currency },
            { field: AMOUNT_VALUE_FIELD, value: v.value ?? '' },
          ]
        : v.fields;
    if (fields?.length) xml.element('value', {}, () => fields.forEach((f) => xml.text('field', { fieldRef: f.field }, f.value)));
    else xml.text('value', { 'xml:lang': v.lang }, v.value ?? '');
  };
  const properties = (list: readonly ExchangeProperty[] | undefined) => {
    if (!list?.length) return;
    xml.element('properties', {}, () => {
      for (const p of list) {
        // Each value it has (AX-35), in the order given; with none, one that says nothing.
        xml.element('property', { propertyDefinitionRef: p.propertyId }, () => (p.values?.length ? p.values : [p]).forEach(value));
      }
    });
  };
  /** The profiles a concept is assigned (AX4-12, AX-24): after its properties, as the format orders a concept's children. */
  const profiles = (list: readonly string[] | undefined) => {
    if (!list?.length) return;
    xml.element('profiles', {}, () => list.forEach((id) => xml.element('profile', { profileDefinitionRef: id })));
  };
  /**
   * A node's or a line's `<style>`. Its text's alignment and position, when its look sets either, as the ArchiMate 4
   * draft's `<labelAlignment>` (AX4-8), in a 3.x file too (AX-30), which wants both: the one not set as la-gram draws
   * it — an element's name `center` and `middle`, a group's and a note's text `left` and `top`.
   */
  const style = (look: Appearance | undefined, kind?: string) => {
    if (!look) return;
    const line = colourAttributes(look.lineColor);
    const fill = colourAttributes(look.fillColor);
    const font = look.fontName || look.fontSize || look.fontStyle || look.fontColor;
    const aligned = look.textAlignment || look.textPosition;
    if (!line && !fill && !font && !look.lineWidth && !aligned) return;
    xml.element('style', { lineWidth: look.lineWidth ? Math.max(1, Math.round(look.lineWidth)) : undefined }, () => {
      if (line) xml.element('lineColor', line);
      if (fill) xml.element('fillColor', fill);
      if (font) {
        const colour = colourAttributes(look.fontColor);
        xml.element(
          'font',
          { name: look.fontName, size: look.fontSize ? Math.max(1, Math.round(look.fontSize)) : undefined, style: look.fontStyle },
          () => {
            if (colour) xml.element('color', colour);
          },
        );
      }
      if (aligned) {
        const figure = kind === 'Container' || kind === 'Label';
        xml.element('labelAlignment', {
          horizontal: look.textAlignment ?? (figure ? 'left' : 'center'),
          vertical: look.textPosition ?? (figure ? 'top' : 'middle'),
        });
      }
    });
  };

  xml.element(
    'model',
    {
      xmlns: version.xmlns,
      'xmlns:xsi': XSI_NS,
      // Dublin Core's namespace, where the model's metadata is written in its elements (AX-32).
      'xmlns:dc': model.metadata?.length ? NAMESPACES.dc : undefined,
      // The schema is named by a file it holds, and by no other (AX-26); with it Dublin Core's, where the model's
      // metadata is written in its elements, which the format's schema asks to be declared (AX-32).
      'xsi:schemaLocation':
        version.schemaLocation && !beyondTheSchema(model)
          ? `${version.xmlns} ${version.schemaLocation}${model.metadata?.length ? ` ${NAMESPACES.dc} ${DUBLIN_CORE_SCHEMA.location}` : ''}`
          : undefined,
      identifier: model.identifier ?? 'id-model',
      version: model.modelVersion,
    },
    () => {
      texts('name', model.names, model.name ?? 'Model', model.lang, true);
      texts('documentation', model.documentations, model.documentation, model.lang);
      properties(model.properties);
      // Its metadata, after its properties as the schema orders them: the schema the elements are of, then each.
      const metadata = model.metadata;
      if (metadata?.length) {
        xml.element('metadata', {}, () => {
          xml.text('schema', {}, DUBLIN_CORE_SCHEMA.name);
          xml.text('schemaversion', {}, DUBLIN_CORE_SCHEMA.version);
          for (const m of metadata) xml.text(`dc:${m.name}`, { 'xml:lang': m.lang }, m.value);
        });
      }
      if (model.elements.length > 0) {
        xml.element('elements', {}, () => {
          for (const e of model.elements) {
            xml.element('element', { identifier: e.id, 'xsi:type': e.type }, () => {
              // The schema asks a name of every element but a junction: one with none has an empty one, which says the
              // same (AX-23, AX-26).
              texts('name', e.names, e.name, e.lang, !JUNCTIONS.has(e.type));
              texts('documentation', e.documentations, e.documentation, e.lang);
              properties(e.properties);
              profiles(e.profiles);
            });
          }
        });
      }
      if (model.relationships.length > 0) {
        xml.element('relationships', {}, () => {
          for (const r of model.relationships) {
            xml.element(
              'relationship',
              {
                identifier: r.id,
                source: r.source,
                target: r.target,
                'xsi:type': r.type,
                accessType: r.accessType,
                isDirected: r.isDirected ? 'true' : undefined,
                sourceMultiplicity: r.sourceMultiplicity,
                targetMultiplicity: r.targetMultiplicity,
                modifier: r.modifier,
              },
              () => {
                texts('name', r.names, r.name, r.lang);
                texts('documentation', r.documentations, r.documentation, r.lang);
                properties(r.properties);
                profiles(r.profiles);
              },
            );
          }
        });
      }
      if (model.folders?.length) {
        const folder = (f: ExchangeFolder): void => {
          xml.element('item', { identifier: f.identifier }, () => {
            labels(f.labels, f.name);
            f.folders.forEach(folder);
            for (const member of f.members) xml.element('item', { identifierRef: member });
          });
        };
        xml.element('organizations', {}, () => model.folders!.forEach(folder));
      }
      if (model.propertyDefinitions?.length) {
        xml.element('propertyDefinitions', {}, () => {
          for (const d of model.propertyDefinitions!) {
            // The profile it is an attribute of, and the values it starts with (AX-24).
            xml.element('propertyDefinition', { identifier: d.id, type: d.type, profileDefinitionRef: d.profile }, () => {
              texts('name', d.names, d.name, undefined, true);
              texts('documentation', d.documentations, undefined);
              texts('defaultValue', d.defaults, undefined);
            });
          }
        });
      }
      // The type definitions and the profile definitions (AX-24), each wanting a name, as a view does: the draft's
      // type definitions first, each saying its kind and identifying a field; a 3.x file's profile definitions first,
      // a type definition saying no kind and naming a field (`ExchangeVersion.typeKinds`).
      const typeDefinitions = () => {
        if (!model.typeDefinitions?.length) return;
        xml.element('typeDefinitions', {}, () => {
          for (const t of model.typeDefinitions!) {
            xml.element('typeDefinition', { identifier: t.id, kind: version.typeKinds ? t.kind : undefined }, () => {
              texts('name', t.names, undefined, undefined, true);
              const names = (of: ExchangeNamed) => () => texts('name', of.names, undefined, undefined, true);
              for (const l of t.literals ?? []) xml.element('literal', { identifier: l.id }, names(l));
              for (const f of t.fields ?? []) xml.element('field', { [version.typeKinds ? 'identifier' : 'fieldRef']: f.id, type: f.type }, names(f));
            });
          }
        });
      };
      const profileDefinitions = () => {
        if (!model.profileDefinitions?.length) return;
        xml.element('profileDefinitions', {}, () => {
          for (const p of model.profileDefinitions!) {
            xml.element('profileDefinition', { identifier: p.id, specialization: p.specialization ? 'true' : undefined }, () => {
              texts('name', p.names, undefined, undefined, true);
              texts('documentation', p.documentations, undefined);
              for (const type of p.assignableTypes) xml.text('assignableType', {}, type);
            });
          }
        });
      };
      for (const write of version.typeKinds ? [typeDefinitions, profileDefinitions] : [profileDefinitions, typeDefinitions]) write();
      /** The viewpoints the model defines (AX-34): before the diagrams, each part in the format's order. */
      const viewpoints = () => {
        if (!model.viewpoints?.length) return;
        xml.element('viewpoints', {}, () => {
          for (const defined of model.viewpoints!) {
            xml.element('viewpoint', { identifier: defined.id }, () => {
              // The format wants a name for each: one that has none is written with an empty one, as a view is (AX-31).
              texts('name', defined.names, undefined, undefined, true);
              texts('documentation', defined.documentations, undefined);
              if (defined.purposes?.length) xml.text('viewpointPurpose', {}, defined.purposes.join(' '));
              for (const type of defined.elementTypes) xml.element('allowedElementType', { type });
              for (const type of defined.relationshipTypes) xml.element('allowedRelationshipType', { type });
            });
          }
        });
      };
      if (model.views.length === 0 && model.viewpoints?.length) xml.element('views', {}, viewpoints);
      if (model.views.length > 0) {
        xml.element('views', {}, () => {
          viewpoints();
          xml.element('diagrams', {}, () => {
            for (const v of model.views) {
              xml.element('view', { identifier: v.id, 'xsi:type': 'Diagram', viewpoint: v.viewpoint, viewpointRef: v.viewpointRef }, () => {
                texts('name', v.names, v.name, undefined, true);
                texts('documentation', v.documentations, undefined);
                properties(v.properties);
                const inside = new Map<string, ExchangeNode[]>();
                for (const n of v.nodes) {
                  const parent = n.parentId ?? '';
                  if (!inside.has(parent)) inside.set(parent, []);
                  inside.get(parent)!.push(n);
                }
                const node = (n: ExchangeNode): void => {
                  xml.element(
                    'node',
                    { identifier: n.id, elementRef: n.elementRef, 'xsi:type': n.kind, notation: n.notation, x: n.x, y: n.y, w: n.w, h: n.h },
                    () => {
                      if (n.kind !== 'Element') labels(n.labels, n.label);
                      style(n.style, n.kind);
                      if (n.viewRef) xml.element('viewRef', { ref: n.viewRef });
                      for (const child of inside.get(n.id) ?? []) node(child);
                    },
                  );
                };
                for (const n of inside.get('') ?? []) node(n);
                for (const c of v.connections) {
                  xml.element(
                    'connection',
                    {
                      identifier: c.id,
                      relationshipRef: c.relationshipRef,
                      'xsi:type': c.relationshipRef ? 'Relationship' : 'Line',
                      source: c.source,
                      target: c.target,
                    },
                    () => {
                      if (!c.relationshipRef) labels(c.labels, c.label);
                      style(c.style);
                      const at = c.labelPosition;
                      if (at) xml.element('labelPosition', { x: at.x, y: at.y, w: at.w, h: at.h });
                      if (c.sourceAttachment) xml.element('sourceAttachment', { x: c.sourceAttachment.x, y: c.sourceAttachment.y });
                      for (const p of c.bendpoints) xml.element('bendpoint', { x: p.x, y: p.y });
                      if (c.targetAttachment) xml.element('targetAttachment', { x: c.targetAttachment.x, y: c.targetAttachment.y });
                    },
                  );
                }
              });
            }
          });
        });
      }
    },
  );
  return xml.toString();
}

/** The model `modelIri` as an exchange file's text, and what was written and left out. */
export function exportArchiMateExchange(store: RdfStore, modelIri: string, deps: ExportDeps): { xml: string; report: ExportReport } {
  const { model, report } = readExchangeModel(store, modelIri, deps);
  return { xml: writeArchiMateExchange(model), report };
}

// ── Said ────────────────────────────────────────────────────────────────────

const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
/** `a`, `a and b`, `a, b and c`. */
const list = (parts: readonly string[]) => (parts.length <= 1 ? parts.join('') : `${parts.slice(0, -1).join(', ')} and ${parts.at(-1)}`);

/**
 * What the export says (AX-17): *Exported 120 elements, 340 relationships and 12 views to shop.xml.* — with the
 * annotations written as part of their diagrams, *3 annotations written as part of the diagram they are drawn over.*
 * (AL-13) — and when something was left out, what: *Left out: 3 elements of types the exchange format does not have.* Several parts
 * left out are each on a line of their own, as what an import did not keep is (AX-25).
 */
export function exportMessage(report: ExportReport, fileName: string): string {
  const annotations = report.annotationCount
    ? ` ${count(report.annotationCount, 'annotation')} written as part of the diagram ${report.annotationCount === 1 ? 'it is' : 'they are'} drawn over.`
    : '';
  const said = `Exported ${list([count(report.elementCount, 'element'), count(report.relationshipCount, 'relationship'), count(report.viewCount, 'view')])} to ${fileName}.${annotations}`;
  const l = report.leftOut;
  const parts: string[] = [];
  const types = [l.elements ? count(l.elements, 'element') : '', l.relationships ? count(l.relationships, 'relationship') : ''].filter(Boolean);
  if (types.length > 0) parts.push(`${list(types)} of types the exchange format does not have`);
  if (l.relationshipEnds) parts.push(`${count(l.relationshipEnds, 'relationship')} to what was left out`);
  const drawn = [l.placements ? count(l.placements, 'placement') : '', l.lines ? count(l.lines, 'line') : ''].filter(Boolean);
  if (drawn.length > 0) parts.push(`${list(drawn)} of what was left out`);
  if (l.shapes) parts.push(`${count(l.shapes, 'shape')}, which the format does not draw`);
  if (l.views) parts.push(`${count(l.views, 'view')} that ${l.views === 1 ? 'is not a diagram' : 'are not diagrams'}`);
  if (l.viewpoints) parts.push(`the viewpoint of ${count(l.viewpoints, 'view')}, which the format does not name`);
  if (l.viewpointStatements) parts.push(`${count(l.viewpointStatements, 'statement')} of the model’s own viewpoints that an export does not write`);
  if (l.multiplicities) parts.push(`${count(l.multiplicities, 'multiplicity', 'multiplicities')} the format cannot hold`);
  if (l.currencies) parts.push(`the currency of ${count(l.currencies, 'amount')}, which the format has no place for`);
  if (l.highlights) parts.push(`${count(l.highlights, 'highlight')}, which the format does not draw`);
  if (parts.length === 0) return said;
  return parts.length === 1 ? `${said} Left out: ${parts[0]}.` : `${said}\nLeft out:\n${parts.map((part) => `• ${part}`).join('\n')}`;
}
