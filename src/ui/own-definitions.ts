/**
 * What a model defines for itself (Req 2.29): its profiles, its property definitions and its lists of values, as
 * Model settings lists them — to read; nothing here makes or changes one.
 *
 * Read from the model's graph, whoever wrote them there — the import of an ArchiMate exchange file's definitions
 * (`exchange-profiles.ts`) or a model file that declares them (Req 2.27) — and never from a loaded metamodel's:
 *
 * | Listed | In the model's graph |
 * |---|---|
 * | a profile that is a kind of a type | a class the model declares (`owl:Class`) under a class of a loaded document; the classes that keep one identifier (`dcterms:identifier`), a profile's for each type it is a kind of, are one |
 * | any other profile | a class the model declares under no class of a loaded document: one a concept has beside its type. The types a shape for it holds its concepts to (`sh:class`, straight or in `sh:or`) are what it is for |
 * | a property definition | a property the model declares (`rdf:Property`, or an `owl:` kind of one), with the classes it is for (`arch:domainIncludes`, `rdfs:domain`) and what it takes: the list a shape for it names its values from (`sh:in`), else what is said beside its datatype (`schema:rangeIncludes`), else its datatype |
 * | a list of values | a concept scheme the model declares (`skos:ConceptScheme`), its values the concepts in it, in the order a shape lists them |
 *
 * A concept has a property by a statement of it, or by a custom property that names the definition as a file's did:
 * its `schema:propertyID` the definition's identifier, and its name, where it has one, one of the definition's — its
 * `skos:prefLabel`s, else its `rdfs:label`s — as an export reads it (AX-23).
 */

import { DataFactory } from 'n3';
import type { NamedNode, Term } from '@rdfjs/types';
import type { RdfStore } from '@linked.archi/kernel/rdf-engine/interfaces.js';
import { NAMESPACES } from '@linked.archi/kernel/rdf-engine/namespaces.js';
import { CUSTOM_PROPERTY, PAIR_NAME, PAIR_PROPERTY_ID } from '@linked.archi/kernel/model-manager/custom-properties.js';
import { labelOf, superClassesIn } from '@linked.archi/kernel/model-manager/model-queries.js';
import { IRI, humanize, localName, nn } from '@linked.archi/kernel/model-manager/vocabulary.js';

const MODEL_GRAPH = DataFactory.defaultGraph() as unknown as NamedNode;
const { rdf: RDF, rdfs: RDFS, owl: OWL, skos: SKOS, sh: SH, xsd: XSD, arch: ARCH, schema: SCHEMA } = NAMESPACES;
const OWL_CLASS = OWL + 'Class';
/** What a property is declared as: a plain one, which no class has (AX-23), or one of OWL's kinds. */
const PROPERTY_KINDS = [RDF + 'Property', OWL + 'DatatypeProperty', OWL + 'ObjectProperty', OWL + 'AnnotationProperty'];
const OBJECT_PROPERTY = OWL + 'ObjectProperty';
const CONCEPT_SCHEME = SKOS + 'ConceptScheme';
const IN_SCHEME = SKOS + 'inScheme';
const RANGE_INCLUDES = SCHEMA + 'rangeIncludes';

/** A profile of the model's own. */
export interface OwnProfile {
  /** Its class, or its classes: one for each type it is a kind of. */
  classes: string[];
  name: string;
  /** The types it is a kind of, by name; none for a profile a concept has beside its type. */
  kindOf: string[];
  /** The types a concept that has it is of, by name, where a shape for it says: none, any concept. */
  for: string[];
  /** How many of the model's concepts have it. */
  concepts: number;
}

/** A property definition of the model's own. */
export interface OwnProperty {
  iri: string;
  name: string;
  /** What a value of it is, in words: `text`, `whole number`, `one of Phases`. */
  takes: string;
  /** What it is a property of, by name: its profiles, or a type of the language's; none, a definition of no profile. */
  of: string[];
  /** How many of the model's concepts have a value of it. */
  concepts: number;
}

/** A list of values of the model's own. */
export interface OwnList {
  iri: string;
  name: string;
  /** Its values, by name. */
  values: string[];
}

/** What a model defines for itself, each kind by name. */
export interface OwnDefinitions {
  profiles: OwnProfile[];
  properties: OwnProperty[];
  lists: OwnList[];
}

/** A datatype in words, as a cell of the list says what a property takes. */
const DATATYPE_WORDS: Record<string, string> = {
  string: 'text',
  normalizedString: 'text',
  integer: 'whole number',
  int: 'whole number',
  long: 'whole number',
  short: 'whole number',
  nonNegativeInteger: 'whole number',
  positiveInteger: 'whole number',
  decimal: 'number',
  double: 'number',
  float: 'number',
  boolean: 'true or false',
  date: 'date',
  dateTime: 'date and time',
  time: 'time',
  gYear: 'year',
  anyURI: 'web address',
};

/** What is said beside a datatype (`schema:rangeIncludes`), in words: the datatype alone does not say it. */
const SAID_BESIDE_WORDS: Record<string, string> = {
  [SCHEMA + 'MonetaryAmount']: 'amount of money',
  [SCHEMA + 'Number']: 'number',
};

const byName = (a: { name: string }, b: { name: string }): number => a.name.localeCompare(b.name);

/** Whether a loaded document declares `iri`: what it then is, is the document's, whatever the model says of it too. */
function declaredByLoaded(store: RdfStore, iri: string): boolean {
  return store.getQuads(nn(iri), nn(IRI.rdfType), null).some((q) => q.graph.termType !== 'DefaultGraph');
}

/** Whether `cls` is a class of the model's own: the model declares it, and no loaded document does. */
export function isOwnClass(store: RdfStore, cls: string): boolean {
  return store.getQuads(nn(cls), nn(IRI.rdfType), nn(OWL_CLASS), MODEL_GRAPH).length > 0 && !declaredByLoaded(store, cls);
}

/**
 * The types a class is a kind of: the nearest classes above it that a loaded document declares, through the classes
 * no document declares — the model's own, by whichever graph says what a class is under (the kernel's KD-36). None for
 * a class under no type: a profile's that a concept has beside its type.
 */
export function typesAbove(store: RdfStore, cls: string): string[] {
  const found = new Set<string>();
  const seen = new Set([cls]);
  const walk = [cls];
  for (let i = 0; i < walk.length; i++) {
    for (const q of store.getQuads(nn(walk[i]!), nn(IRI.subClassOf), null)) {
      const above = q.object.value;
      if (q.object.termType !== 'NamedNode' || seen.has(above)) continue;
      seen.add(above);
      if (declaredByLoaded(store, above)) found.add(above);
      else walk.push(above);
    }
  }
  return [...found];
}

/** What the model defines for itself ({@link OwnDefinitions}); empty lists for a model that defines nothing. */
export function ownDefinitions(store: RdfStore): OwnDefinitions {
  const named = (term: Term): boolean => term.termType === 'NamedNode';
  const said = (subject: string | null, predicate: string, object: string | null = null) =>
    store.getQuads(subject === null ? null : nn(subject), nn(predicate), object === null ? null : nn(object), MODEL_GRAPH);
  const objects = (subject: string, predicate: string): Term[] => said(subject, predicate).map((q) => q.object);
  const name = (iri: string): string => labelOf(store, iri);
  const names = (iris: Iterable<string>): string[] => [...new Set([...iris].map(name))].sort((a, b) => a.localeCompare(b));
  /** What the model declares as `type`, a loaded document's left out. */
  const own = (type: string): string[] =>
    [...new Set(said(null, IRI.rdfType, type).filter((q) => named(q.subject)).map((q) => q.subject.value))].filter((iri) => !declaredByLoaded(store, iri));
  /** The members of an RDF list, in its order. */
  const members = (first: Term): Term[] => {
    const found: Term[] = [];
    const seen = new Set<string>();
    for (let cell: Term | undefined = first; cell && cell.value !== IRI.rdfNil && !seen.has(cell.value); cell = objects(cell.value, IRI.rdfRest)[0]) {
      seen.add(cell.value);
      found.push(...objects(cell.value, IRI.rdfFirst).slice(0, 1));
    }
    return found;
  };
  const identifierOf = (iri: string): string | undefined => objects(iri, IRI.dctermsIdentifier).map((id) => id.value).sort()[0];

  // 1. The profiles: the model's classes. Those that are kinds of a type and keep one identifier are one profile.
  const classes = own(OWL_CLASS);
  const kinds = new Map(classes.map((cls) => [cls, typesAbove(store, cls)]));
  const grouped = new Map<string, string[]>();
  for (const cls of [...classes].sort()) {
    const identifier = kinds.get(cls)!.length > 0 ? identifierOf(cls) : undefined;
    const key = identifier !== undefined ? `id ${identifier}` : `class ${cls}`;
    grouped.set(key, [...(grouped.get(key) ?? []), cls]);
  }
  /** The model's classes that are `cls` or under it: a concept of one of them is of `cls`. */
  const within = (cls: string): string[] => classes.filter((other) => other === cls || superClassesIn(store, other).includes(cls));
  /** The types a shape for `cls` holds its concepts to. */
  const heldTo = (cls: string): string[] =>
    said(null, SH + 'targetClass', cls)
      .filter((q) => named(q.subject))
      .flatMap((q) => [
        ...objects(q.subject.value, SH + 'class'),
        ...objects(q.subject.value, SH + 'or').flatMap(members).flatMap((member) => (named(member) ? objects(member.value, SH + 'class') : [])),
      ])
      .filter(named)
      .map((type) => type.value);
  const profileOf = new Map<string, OwnProfile>();
  const profiles = [...grouped.values()].map((of): OwnProfile => {
    const concepts = new Set(of.flatMap(within).flatMap((cls) => said(null, IRI.rdfType, cls).map((q) => q.subject.value)));
    const profile: OwnProfile = {
      classes: of,
      name: name(of[0]!),
      kindOf: names(of.flatMap((cls) => kinds.get(cls)!)),
      for: names(of.flatMap(heldTo)),
      concepts: concepts.size,
    };
    for (const cls of of) profileOf.set(cls, profile);
    return profile;
  });

  // 2. The lists of values: the model's concept schemes, each with its concepts — in the order a shape lists them,
  // then its others by name.
  const listed = said(null, SH + 'in').flatMap((q) => members(q.object).filter(named).map((value) => value.value));
  const lists = own(CONCEPT_SCHEME).map((scheme): OwnList => {
    const inScheme = [...new Set(said(null, IN_SCHEME, scheme).filter((q) => named(q.subject)).map((q) => q.subject.value))];
    const others = inScheme.filter((value) => !listed.includes(value)).sort((a, b) => name(a).localeCompare(name(b)) || a.localeCompare(b));
    return { iri: scheme, name: name(scheme), values: [...new Set(listed.filter((value) => inScheme.includes(value))), ...others].map(name) };
  });

  // 3. The property definitions. The custom properties that name one, by the identifier they name.
  const naming = new Map<string, Array<{ pair: string; names: string[] }>>();
  for (const q of said(null, PAIR_PROPERTY_ID)) {
    const entry = { pair: q.subject.value, names: objects(q.subject.value, PAIR_NAME).map((n) => n.value) };
    naming.set(q.object.value, [...(naming.get(q.object.value) ?? []), entry]);
  }
  const properties = [...new Set(PROPERTY_KINDS.flatMap(own))].map((iri): OwnProperty => {
    const shapes = said(null, SH + 'path', iri).filter((q) => named(q.subject)).map((q) => q.subject.value).sort();
    const values = shapes.flatMap((shape) => objects(shape, SH + 'in').slice(0, 1)).slice(0, 1).flatMap(members).filter(named);
    const schemes = [...new Set(values.flatMap((value) => objects(value.value, IN_SCHEME).filter(named).map((scheme) => scheme.value)))].sort();
    const beside = objects(iri, RANGE_INCLUDES).flatMap((term) => SAID_BESIDE_WORDS[term.value] ?? []).sort()[0];
    const datatype = [...shapes.flatMap((shape) => objects(shape, SH + 'datatype')), ...objects(iri, RDFS + 'range')].find((type) => type.value.startsWith(XSD))?.value;
    const takes =
      schemes.length > 0
        ? `one of ${name(schemes[0]!)}`
        : values.length > 0
          ? `one of ${values.length} values`
          : (beside ??
            (datatype
              ? (DATATYPE_WORDS[datatype.slice(XSD.length)] ?? humanize(localName(datatype)).toLowerCase())
              : said(iri, IRI.rdfType, OBJECT_PROPERTY).length > 0
                ? 'link'
                : 'text'));
    const classesOf = [...objects(iri, ARCH + 'domainIncludes'), ...objects(iri, RDFS + 'domain')].filter(named).map((cls) => cls.value);
    // Who has a value: by a statement of the property, or by a custom property that names the definition.
    const holders = new Set(said(null, iri).filter((q) => named(q.subject)).map((q) => q.subject.value));
    const identifier = identifierOf(iri);
    // Its names as an export reads them (AX-23): its `skos:prefLabel`s, else its `rdfs:label`s, else what it is called.
    const called = [IRI.prefLabel, IRI.rdfsLabel].map((predicate) => objects(iri, predicate).map((n) => n.value)).find((found) => found.length > 0) ?? [name(iri)];
    for (const { pair, names: pairNames } of identifier !== undefined ? (naming.get(identifier) ?? []) : []) {
      // A custom property with no name is the definition's by its identifier alone.
      if (pairNames.length > 0 && !pairNames.some((n) => called.includes(n))) continue;
      for (const q of said(null, CUSTOM_PROPERTY, pair)) holders.add(q.subject.value);
    }
    return {
      iri,
      name: name(iri),
      takes,
      of: [...new Set(classesOf.map((cls) => profileOf.get(cls)?.name ?? name(cls)))].sort((a, b) => a.localeCompare(b)),
      concepts: holders.size,
    };
  });

  return {
    profiles: profiles.sort((a, b) => byName(a, b) || a.classes[0]!.localeCompare(b.classes[0]!)),
    properties: properties.sort((a, b) => byName(a, b) || a.iri.localeCompare(b.iri)),
    lists: lists.sort((a, b) => byName(a, b) || a.iri.localeCompare(b.iri)),
  };
}
