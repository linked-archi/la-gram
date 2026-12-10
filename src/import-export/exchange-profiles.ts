/**
 * The ArchiMate 4 draft's profiles, between an exchange model and the store (AX4-12), both ways.
 *
 * A specialization is a class under its type's, any other profile a class a concept is typed with beside its type's,
 * an attribute a property of those classes with a shape for each, an enumeration a concept scheme. They are the
 * model's own: in its graph and saved with it (key design decision 99), each named as a part of the model (DD-41) and
 * keeping its definition's identifier (`skos:notation`), by which the export writes it back.
 *
 * | Exchange | RDF |
 * |---|---|
 * | `<profileDefinition specialization="true">` | for each class it specializes — each type it may be assigned to, and each kind of one a relationship it is assigned to is — `{model}/profile/{id}/{Class}`: an `owl:Class` under that class, with the profile's names and documentation; a relationship class's with its plain predicate (`arch:unqualifiedForm`); listed where that class is (`skos:broader` each group that lists it); drawn as that class with its name above the concept's (`{class}/notation`, based on that class's descriptor) |
 * | any other `<profileDefinition>` | `{model}/profile/{id}`: an `owl:Class` with its names and documentation; the types it may be assigned to a shape for it (`{class}/shape`: `sh:class`, or `sh:or` of several) |
 * | a `<propertyDefinition>` of a profile | `{model}/attribute/{id}`: a property of the profile's classes (`arch:domainIncludes`), and a property shape for each (`{class}/shape/{id}`) with its datatype, or the concepts of its enumeration (`sh:in`), and a message |
 * | a `<typeDefinition kind="enumeration">` | `{model}/enumeration/{id}`: a `skos:ConceptScheme`, each literal a concept in it, `{scheme}/{literal}` |
 * | a concept's `<profile>` | the concept of the specialization's class in place of its own, and of any other profile's beside it |
 * | a `<property>` of a profile's attribute | a value of that property: of its datatype, or the concept its literal is |
 *
 * Not imported, and counted ({@link ProfileImportReport}): a structure, a value of one kept as text; a specialization
 * that names no type and is assigned to nothing; a specialization on a concept of a type it is not for; a profile that
 * is no specialization on a relationship, whose class the kernel would take for the relationship's own. A value its
 * attribute does not take — not of its datatype, no literal of its enumeration, none — stays a custom property, as a
 * property of no profile is.
 *
 * The export ({@link readExchangeProfiles}) reads the same statements, whoever made them: a concept's classes under
 * one of the version's are its specializations, the classes of the model's own beside them its other profiles.
 */

import { DataFactory } from 'n3';
import type { NamedNode, Quad, Term } from '@rdfjs/types';
import type { RdfStore } from '@linked.archi/kernel/rdf-engine/interfaces.js';
import { NAMESPACES } from '@linked.archi/kernel/rdf-engine/namespaces.js';
import { partIri, pathSegment } from '@linked.archi/kernel/rdf-engine/iri.js';
import { unqualifiedFormOf } from '@linked.archi/kernel/model-manager/cascade.js';
import { fitsDatatype } from '@linked.archi/kernel/model-manager/custom-properties.js';
import { labelOf, superClassesIn } from '@linked.archi/kernel/model-manager/model-queries.js';
import { IRI, localName, nn, triple } from '@linked.archi/kernel/model-manager/vocabulary.js';
import type {
  ExchangeConcept,
  ExchangeModel,
  ExchangeNamed,
  ExchangeProfileDefinition,
  ExchangeProperty,
  ExchangePropertyDefinition,
  ExchangeTypeDefinition,
  LangText,
} from './archimate-importer.js';

const MODEL_GRAPH = DataFactory.defaultGraph() as unknown as NamedNode;
const { rdf: RDF, rdfs: RDFS, owl: OWL, skos: SKOS, sh: SH, xsd: XSD, arch: ARCH } = NAMESPACES;
const VIS = NAMESPACES['arch-vis'];
const OWL_CLASS = OWL + 'Class';
const DATATYPE_PROPERTY = OWL + 'DatatypeProperty';
const OBJECT_PROPERTY = OWL + 'ObjectProperty';
const RANGE = RDFS + 'range';
const DOMAIN = RDFS + 'domain';
const DOMAIN_INCLUDES = ARCH + 'domainIncludes';
const NOTATION = SKOS + 'notation';
const CONCEPT_SCHEME = SKOS + 'ConceptScheme';
const CONCEPT = SKOS + 'Concept';
const IN_SCHEME = SKOS + 'inScheme';
const BROADER = SKOS + 'broader';
const NARROWER = SKOS + 'narrower';
const NODE_SHAPE = SH + 'NodeShape';
const TARGET_CLASS = SH + 'targetClass';
const VISUAL_NOTATION = VIS + 'VisualNotation';
const NOTATION_FOR = VIS + 'notationFor';
const IN_NOTATION_SET = VIS + 'inNotationSet';

/**
 * The draft's basic types, each as the XSD datatype a value of it is written with. A currency has no datatype of its
 * own: an amount. A type that is none of these, nor an enumeration — a structure — is text.
 */
const DATATYPE_OF: Readonly<Record<string, string>> = {
  string: XSD + 'string',
  boolean: XSD + 'boolean',
  integer: XSD + 'integer',
  real: XSD + 'decimal',
  number: XSD + 'decimal',
  currency: XSD + 'decimal',
  date: XSD + 'date',
  time: XSD + 'time',
  url: XSD + 'anyURI',
};

/** The basic type a datatype is written back as: a number that is no whole number `real`; one it has none for, `string`. */
const BASIC_TYPE_OF: Readonly<Record<string, string>> = {
  string: 'string',
  boolean: 'boolean',
  integer: 'integer',
  long: 'integer',
  int: 'integer',
  short: 'integer',
  byte: 'integer',
  nonNegativeInteger: 'integer',
  positiveInteger: 'integer',
  decimal: 'real',
  double: 'real',
  float: 'real',
  date: 'date',
  time: 'time',
  anyURI: 'url',
};

/** What a value of a datatype is, as a finding says it: the words after *is*. */
const TAKES: Readonly<Record<string, string>> = {
  string: 'text',
  boolean: 'true or false',
  integer: 'a whole number',
  decimal: 'a number',
  date: 'a date, such as 2026-12-10',
  time: 'a time, such as 14:30:00',
  anyURI: 'a web address',
};

const named = (term: Term): term is NamedNode => term.termType === 'NamedNode';
const byCodePoints = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
/** `a, b or c`. */
const either = (parts: readonly string[]) => (parts.length <= 1 ? parts.join('') : `${parts.slice(0, -1).join(', ')} or ${parts.at(-1)}`);

// ── Import ──────────────────────────────────────────────────────────────────

/** A concept the file assigns profiles, with the classes its type maps to. */
export interface AssignedConcept {
  concept: ExchangeConcept;
  /** The class of its type: an access's, `am4:Access`. */
  type: string;
  /** The class it is of: its type's, or that of the kind of it the file says it is, `am4:ReadAccess`. */
  cls: string;
  relationship: boolean;
}

/** What the import made of a file's profiles, and what it did not (AX4-12). */
export interface ProfileImportReport {
  /** The profile definitions written as classes: specializations and others. */
  profiles: number;
  /** The structures: type definitions not imported, a value of one kept as text. */
  structures: number;
  /** The specializations that name no type and are assigned to no concept: nothing to make a class under. */
  untyped: number;
  /** A specialization assigned to a concept of a type it is not for: each assignment. */
  misassigned: number;
  /** A profile a concept is assigned that the file does not define: each assignment. */
  undefined: number;
  /** A profile that is no specialization assigned to a relationship: each assignment. */
  onRelationships: number;
  /** The properties of a profile's attribute kept as custom properties: the attribute does not take their value. */
  kept: number;
}

/** The report of a file with no profiles. */
export const NO_PROFILES_IMPORTED: Readonly<ProfileImportReport> = { profiles: 0, structures: 0, untyped: 0, misassigned: 0, undefined: 0, onRelationships: 0, kept: 0 };

/** What {@link writeExchangeProfiles} wrote, for the concepts and their properties to be written by. */
export interface WrittenProfiles {
  report: ProfileImportReport;
  /** The assignable types the loaded ontology does not define. */
  unknownTypes: string[];
  /** The classes a concept is of in place of its own: its specializations'. None: its own. */
  specializationsOf(concept: ExchangeConcept): readonly string[];
  /** The classes a concept is typed with beside its own: those of its profiles that are no specialization. */
  othersOf(concept: ExchangeConcept): readonly string[];
  /**
   * A property as a value of its attribute — the statement to make of what has it — where it names a profile's
   * attribute and the attribute takes its value; none for any other, which stays a custom property.
   */
  valueOf(property: ExchangeProperty): { predicate: string; object: Term } | undefined;
}

/** What {@link writeExchangeProfiles} needs of the import. */
export interface ProfileImportDeps {
  store: RdfStore;
  modelIri: string;
  /** The class of an element or relationship type the file names; none for one the loaded ontology does not define. */
  classOfType(type: string): string | undefined;
  /** The language a text that says none is in: the model's. */
  language: string;
}

const NONE: readonly string[] = [];

/**
 * Write a file's profile, type and property definitions into the model's graph (the table above), and say what each
 * concept in `assigned` is typed with for them. Before the concepts are written: a relationship is made of its
 * specialization's class, which names its plain predicate.
 */
export function writeExchangeProfiles(model: ExchangeModel, assigned: readonly AssignedConcept[], deps: ProfileImportDeps): WrittenProfiles {
  const { store, modelIri } = deps;
  const report: ProfileImportReport = { ...NO_PROFILES_IMPORTED };
  const quads: Quad[] = [];
  const add = (subject: string, predicate: string, object: string | Term) =>
    quads.push(triple(nn(subject), nn(predicate), typeof object === 'string' ? nn(object) : object));
  const plain = (value: string) => DataFactory.literal(value) as unknown as Term;
  const english = (value: string) => DataFactory.literal(value, 'en') as unknown as Term;
  const segment = (id: string) => pathSegment(id.trim() || 'unnamed');
  /** Its texts, each in its language, one a language: the first, as a concept's are written (AX-13). */
  const texts = (subject: string, predicate: string, said: readonly LangText[] | undefined) => {
    const languages = new Set<string>();
    for (const text of said ?? []) {
      const language = text.lang ?? deps.language;
      if (!text.value || languages.has(language.toLowerCase())) continue;
      languages.add(language.toLowerCase());
      add(subject, predicate, DataFactory.literal(text.value, language) as unknown as Term);
    }
  };
  /** What a definition is called in a finding: its English name, else its first, else its identifier. */
  const called = (of: { id: string; names?: readonly LangText[] }) =>
    (of.names?.find((n) => n.lang?.toLowerCase().startsWith('en')) ?? of.names?.[0])?.value ?? of.id;
  /** What every definition keeps: its identifier (`skos:notation`), and its names. */
  const identified = (iri: string, of: ExchangeNamed) => {
    add(iri, NOTATION, plain(of.id));
    texts(iri, IRI.prefLabel, of.names);
  };
  /** A list of the model's own: each cell named under `owner`, from 1, model data having no blank nodes. */
  const list = (owner: string, kind: string, members: readonly string[]): string => {
    const cells = members.map((_, i) => partIri(owner, kind, String(i + 1)));
    members.forEach((member, i) => {
      add(cells[i]!, IRI.rdfFirst, member);
      add(cells[i]!, IRI.rdfRest, cells[i + 1] ?? IRI.rdfNil);
    });
    return cells[0] ?? IRI.rdfNil;
  };
  const shapes = new Set<string>();
  /** The shape for a class of the model's own, made once. */
  const shapeOf = (cls: string): string => {
    const shape = partIri(cls, 'shape');
    if (!shapes.has(shape)) {
      shapes.add(shape);
      add(shape, IRI.rdfType, NODE_SHAPE);
      add(shape, TARGET_CLASS, cls);
    }
    return shape;
  };

  // 1. The enumerations: a scheme each, its literals its concepts. A structure is not imported.
  const literalsOf = new Map<string, { type: ExchangeTypeDefinition; iris: Map<string, string> }>();
  for (const type of model.typeDefinitions ?? []) {
    if (type.kind === 'structure') {
      report.structures += 1;
      continue;
    }
    const scheme = partIri(modelIri, 'enumeration', segment(type.id));
    add(scheme, IRI.rdfType, CONCEPT_SCHEME);
    identified(scheme, type);
    const iris = new Map<string, string>();
    for (const literal of type.literals ?? []) {
      const iri = partIri(scheme, segment(literal.id));
      add(iri, IRI.rdfType, CONCEPT);
      add(iri, IN_SCHEME, scheme);
      identified(iri, literal);
      iris.set(literal.id, iri);
    }
    literalsOf.set(type.id, { type, iris });
  }

  // 2. The profiles. A specialization: a class under each class it specializes.
  const definitions = new Map((model.profileDefinitions ?? []).map((profile) => [profile.id, profile]));
  const described = (cls: string, profile: ExchangeProfileDefinition) => {
    add(cls, IRI.rdfType, OWL_CLASS);
    identified(cls, profile);
    texts(cls, IRI.definition, profile.documentations);
  };
  /** The descriptor a notation set has for `cls`, or for the nearest class above it that has one: the first by IRI. */
  const descriptorOf = (cls: string): { iri: string; sets: string[] } | undefined => {
    for (const above of superClassesIn(store, cls)) {
      const found = store
        .getQuads(null, nn(NOTATION_FOR), nn(above))
        .map((q) => q.subject)
        .filter(named)
        .map((descriptor) => ({
          iri: descriptor.value,
          sets: [...new Set(store.getQuads(descriptor, nn(IN_NOTATION_SET), null).map((q) => q.object).filter(named).map((set) => set.value))].sort(),
        }))
        .filter((descriptor) => descriptor.sets.length > 0)
        .sort((a, b) => byCodePoints(a.iri, b.iri))[0];
      if (found) return found;
    }
    return undefined;
  };
  const specializations = new Map<string, Map<string, string>>();
  /** The class of `profile` under `parent`, a class of the language: made once. */
  const specialize = (profile: ExchangeProfileDefinition, parent: string): string => {
    const made = specializations.get(profile.id) ?? new Map<string, string>();
    specializations.set(profile.id, made);
    const known = made.get(parent);
    if (known) return known;
    const cls = partIri(modelIri, 'profile', segment(profile.id), segment(localName(parent)));
    made.set(parent, cls);
    described(cls, profile);
    add(cls, IRI.subClassOf, parent);
    // A relationship of it is written with its type's plain triple: the kernel takes none from a class above.
    const plainForm = unqualifiedFormOf(store, parent);
    if (plainForm) add(cls, IRI.unqualifiedForm, plainForm);
    // Listed where the class it is under is: in each group of the classification that lists that one (Req 2.24).
    const groups = new Set([
      ...store.getQuads(null, nn(NARROWER), nn(parent)).map((q) => q.subject),
      ...store.getQuads(nn(parent), nn(BROADER), null).map((q) => q.object),
    ].filter(named).map((group) => group.value));
    for (const group of [...groups].sort()) add(cls, BROADER, group);
    // Drawn as the class it is under, its name above the concept's: a descriptor based on that class's (Req 2.16).
    const base = descriptorOf(parent);
    if (base) {
      const descriptor = partIri(cls, 'notation');
      const label = partIri(descriptor, 'label-expression');
      add(descriptor, IRI.rdfType, VISUAL_NOTATION);
      add(descriptor, NOTATION_FOR, cls);
      for (const set of base.sets) add(descriptor, IN_NOTATION_SET, set);
      add(descriptor, IRI.basedOn, base.iri);
      add(descriptor, IRI.labelExpression, label);
      add(label, IRI.rdfType, IRI.LabelExpression);
      add(label, IRI.expression, plain('«{type}»\n{name}'));
    }
    return cls;
  };
  const unknownTypes = new Set<string>();
  /** The classes of the types a profile names, each once; a type the ontology does not define is said. */
  const assignable = (profile: ExchangeProfileDefinition): string[] => [
    ...new Set(
      profile.assignableTypes.flatMap((type) => {
        const cls = deps.classOfType(type);
        if (!cls) unknownTypes.add(type);
        return cls ?? [];
      }),
    ),
  ];
  const typesOf = new Map<string, string[]>();
  for (const profile of definitions.values()) {
    const types = assignable(profile);
    typesOf.set(profile.id, types);
    if (profile.specialization) for (const type of types) specialize(profile, type);
  }
  // Any other profile: a class a concept is typed with beside its own, the types it is for a shape.
  const others = new Map<string, string>();
  for (const profile of definitions.values()) {
    if (profile.specialization) continue;
    const cls = partIri(modelIri, 'profile', segment(profile.id));
    others.set(profile.id, cls);
    described(cls, profile);
    const types = typesOf.get(profile.id)!;
    if (types.length === 0) continue;
    const shape = shapeOf(cls);
    if (types.length === 1) add(shape, SH + 'class', types[0]!);
    else {
      const members = types.map((_, i) => partIri(shape, 'or', String(i + 1), 'shape'));
      types.forEach((type, i) => add(members[i]!, SH + 'class', type));
      add(shape, SH + 'or', list(shape, 'or', members));
    }
    add(shape, SH + 'message', english(`${called(profile)} is for ${either(types.map((type) => labelOf(store, type)))}.`));
  }

  // 3. What each concept is of. A specialization with no type is for the types of the concepts it is assigned to;
  // a relationship of a kind of its type — a read access — is of the specialization's class under that kind, so
  // that it is of one class, as the kernel reads a relationship.
  const own = new Map<ExchangeConcept, string[]>();
  const beside = new Map<ExchangeConcept, string[]>();
  for (const { concept, type, cls, relationship } of assigned) {
    for (const id of concept.profiles ?? []) {
      const profile = definitions.get(id);
      if (!profile) {
        report.undefined += 1;
      } else if (!profile.specialization) {
        if (relationship) report.onRelationships += 1;
        else beside.set(concept, [...(beside.get(concept) ?? []), others.get(id)!]);
      } else if (typesOf.get(id)!.length > 0 && !typesOf.get(id)!.includes(type)) {
        report.misassigned += 1;
      } else {
        specialize(profile, type);
        own.set(concept, [...(own.get(concept) ?? []), specialize(profile, cls)]);
      }
    }
  }
  report.untyped = [...definitions.values()].filter((profile) => profile.specialization && !specializations.has(profile.id)).length;
  report.profiles = definitions.size - report.untyped;

  // 4. The attributes: a profile's property definitions, each a property of its classes with a shape for each.
  const attributes = new Map<string, { iri: string; datatype?: string; literals?: Map<string, string> }>();
  for (const definition of model.propertyDefinitions ?? []) {
    const profile = definition.profile ? definitions.get(definition.profile) : undefined;
    if (!profile) continue;
    const classes = profile.specialization ? [...(specializations.get(profile.id)?.values() ?? [])].sort() : [others.get(profile.id)!];
    // The attribute of a profile that is not imported is a property as any other.
    if (classes.length === 0) continue;
    const iri = partIri(modelIri, 'attribute', segment(definition.id));
    const enumeration = literalsOf.get(definition.type);
    const datatype = enumeration ? undefined : (DATATYPE_OF[definition.type] ?? DATATYPE_OF['string']!);
    add(iri, IRI.rdfType, enumeration ? OBJECT_PROPERTY : DATATYPE_PROPERTY);
    identified(iri, { id: definition.id, names: definition.names ?? (definition.name ? [{ value: definition.name }] : []) });
    texts(iri, IRI.definition, definition.documentations);
    if (datatype) add(iri, RANGE, datatype);
    // A finding of a shape with no message is worded from the last part of the shape's IRI, a file's identifier.
    const name = called({ id: definition.id, ...(definition.names ? { names: definition.names } : definition.name ? { names: [{ value: definition.name }] } : {}) });
    const takes = enumeration
      ? `one of: ${(enumeration.type.literals ?? []).map(called).join(', ')}`
      : (TAKES[datatype!.slice(XSD.length)] ?? 'text');
    for (const cls of classes) {
      add(iri, DOMAIN_INCLUDES, cls);
      const shape = shapeOf(cls);
      const property = partIri(shape, segment(definition.id));
      add(shape, SH + 'property', property);
      add(property, SH + 'path', iri);
      if (enumeration) add(property, SH + 'in', list(property, 'in', [...enumeration.iris.values()]));
      else add(property, SH + 'datatype', datatype!);
      add(property, SH + 'message', english(`${name} is ${takes}.`));
    }
    attributes.set(definition.id, { iri, ...(datatype ? { datatype } : {}), ...(enumeration ? { literals: enumeration.iris } : {}) });
  }

  store.addQuads(quads);
  return {
    report,
    unknownTypes: [...unknownTypes],
    specializationsOf: (concept) => own.get(concept) ?? NONE,
    othersOf: (concept) => beside.get(concept) ?? NONE,
    valueOf: (property) => {
      const attribute = property.propertyId !== undefined ? attributes.get(property.propertyId) : undefined;
      if (!attribute) return undefined;
      const value = property.value;
      const literal = value !== undefined ? attribute.literals?.get(value) : undefined;
      if (literal) return { predicate: attribute.iri, object: nn(literal) };
      if (value !== undefined && attribute.datatype && fitsDatatype(value, attribute.datatype)) {
        const typed = attribute.datatype === DATATYPE_OF['string'] ? plain(value) : (DataFactory.literal(value, nn(attribute.datatype) as never) as unknown as Term);
        return { predicate: attribute.iri, object: typed };
      }
      report.kept += 1;
      return undefined;
    },
  };
}

const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const all = (parts: readonly string[]) => (parts.length <= 1 ? parts.join('') : `${parts.slice(0, -1).join(', ')} and ${parts.at(-1)}`);

/**
 * What an import did not make of a file's profiles, as it is said after the import (AX4-12): what was not imported,
 * then the properties kept as custom properties. None when everything was.
 */
export function profilesNotImported(report: ProfileImportReport): string | undefined {
  const { structures, untyped, misassigned, onRelationships, kept } = report;
  const left = [
    ...(structures > 0 ? [`${count(structures, 'structure')} (${structures === 1 ? 'a value of it is' : 'their values are'} kept as text)`] : []),
    ...(untyped > 0 ? [`${count(untyped, 'specialization')} that ${untyped === 1 ? 'names no type and is' : 'name no type and are'} assigned to no concept`] : []),
    ...(misassigned > 0 ? [`${count(misassigned, 'assignment')} of a specialization to a concept of a type it is not for`] : []),
    ...(report.undefined > 0 ? [`${count(report.undefined, 'assignment')} of a profile the file does not define`] : []),
    ...(onRelationships > 0 ? [`${count(onRelationships, 'assignment')} of a profile that is no specialization to a relationship`] : []),
  ];
  const custom =
    kept === 1
      ? 'Kept as a custom property: 1 property whose value is not what its profile takes.'
      : `Kept as custom properties: ${kept} properties whose value is not what their profile takes.`;
  const sentences = [...(left.length > 0 ? [`Not imported: ${all(left)}.`] : []), ...(kept > 0 ? [custom] : [])];
  return sentences.length > 0 ? sentences.join(' ') : undefined;
}

/** A file with no profiles: nothing written, every concept of its own class, every property a custom property. */
export const NO_PROFILES_WRITTEN: WrittenProfiles = {
  report: { ...NO_PROFILES_IMPORTED },
  unknownTypes: [],
  specializationsOf: () => NONE,
  othersOf: () => NONE,
  valueOf: () => undefined,
};

// ── Export ──────────────────────────────────────────────────────────────────

/** What {@link readExchangeProfiles} needs of the export. */
export interface ProfileExportDeps {
  /** A class and the classes above it (the kernel's `typeClosure`). */
  superclasses(cls: string): readonly string[];
  /** The version's type a class is written as — its own, or that of the nearest of the version's it is under; none for a class under none. */
  typeOf(cls: string): string | undefined;
  /** Whether a class is the version's own, one of its ontology's. */
  ofVersion(cls: string): boolean;
  /** Where the version lists a type: its element types, then its relationship types. */
  typeOrder(type: string): number;
  /** A resource's texts of a predicate, each with its language, as the export orders them: the model's, else every graph's. */
  texts(iri: string, predicate: string): LangText[];
  /** The identifier an IRI keeps (`identifierOf`). */
  identifierOf(iri: string): string;
  /** `wanted` as an identifier of the file, taken (`Identifiers.take`). */
  take(wanted: string): string;
}

/** The profiles of a model, as the draft writes them: what {@link readExchangeProfiles} read. */
export interface ReadProfiles {
  profileDefinitions: ExchangeProfileDefinition[];
  typeDefinitions: ExchangeTypeDefinition[];
  /** The property definitions of the profiles' attributes. */
  propertyDefinitions: ExchangePropertyDefinition[];
  /** The profiles a concept of these classes is assigned: their definitions' identifiers. */
  profilesOf(classes: readonly string[]): string[];
  /** What has values of the profiles' attributes: each value a property of the attribute's definition. */
  propertiesOf(iri: string): ExchangeProperty[];
  /** Whether a property is one {@link propertiesOf} gave: it names its definition already. */
  isValue(property: ExchangeProperty): boolean;
  /** The definition of the attribute an identifier names as a file's did: a custom property that names it is of that definition. */
  attributeOf(identifier: string): ExchangePropertyDefinition | undefined;
}

/**
 * Read a model's profiles from the store (the table above, backwards), for the concepts written, each with its
 * classes. A class under one of the version's that is not the version's own is a specialization — the model's own, or
 * a metamodel's the model conforms to (gap X1) —, of the concepts' classes and those above them, and of the model's
 * own whether a concept is of it or not. Any other class the model's own graph declares is a profile that is none.
 * Classes that keep one identifier are one profile, as the import makes a specialization a class for each class it
 * specializes. The definitions are in the order of their identifiers.
 */
export function readExchangeProfiles(store: RdfStore, concepts: ReadonlyArray<readonly string[]>, deps: ProfileExportDeps): ReadProfiles {
  const subjects = (predicate: string, object: string, graph: NamedNode | null = null) =>
    store.getQuads(null, nn(predicate), nn(object), graph).map((q) => q.subject);
  const objects = (subject: Term, predicate: string) => store.getQuads(subject as NamedNode, nn(predicate), null).map((q) => q.object);
  /** The identifier a resource keeps: the one it was imported with (`skos:notation`), else the last part of its IRI. */
  const kept = (iri: string) => objects(nn(iri), NOTATION).filter((o) => o.termType === 'Literal').map((o) => o.value).sort(byCodePoints)[0];
  const keyOf = (iri: string) => kept(iri) ?? deps.identifierOf(iri);
  /** Its names, each in its language (`skos:prefLabel`, else `rdfs:label`); with none, what it is called. */
  const names = (iri: string): LangText[] => {
    const said = [IRI.prefLabel, IRI.rdfsLabel].map((predicate) => deps.texts(iri, predicate)).find((texts) => texts.length > 0);
    return said ?? [{ value: labelOf(store, iri) }];
  };
  const documented = (iri: string) => {
    const said = deps.texts(iri, IRI.definition);
    return said.length > 0 ? { documentations: said } : {};
  };
  /** The members of an RDF list, in its order. */
  const members = (first: Term): Term[] => {
    const found: Term[] = [];
    const seen = new Set<string>();
    for (let cell: Term | undefined = first; cell && cell.value !== IRI.rdfNil && !seen.has(cell.value); cell = objects(cell, IRI.rdfRest)[0]) {
      seen.add(cell.value);
      found.push(...objects(cell, IRI.rdfFirst).slice(0, 1));
    }
    return found;
  };
  const inOrder = (types: Iterable<string>) => [...new Set(types)].sort((a, b) => deps.typeOrder(a) - deps.typeOrder(b) || byCodePoints(a, b));

  // 1. The classes: the specializations among the concepts' classes and those above them, and the model's own.
  const specialization = (cls: string) => !deps.ofVersion(cls) && deps.typeOf(cls) !== undefined;
  const above = new Map<string, string[]>();
  /** The specializations a class is or is under. */
  const specializationsOf = (cls: string): string[] => {
    let found = above.get(cls);
    if (!found) above.set(cls, (found = deps.superclasses(cls).filter(specialization)));
    return found;
  };
  const own = new Set(
    [...subjects(IRI.rdfType, OWL_CLASS, MODEL_GRAPH), ...store.getQuads(null, nn(IRI.subClassOf), null, MODEL_GRAPH).map((q) => q.subject)]
      .filter(named)
      .map((cls) => cls.value),
  );
  const specializations = new Set([...concepts.flatMap((classes) => classes.flatMap(specializationsOf)), ...[...own].filter(specialization)]);
  const others = new Set([...own].filter((cls) => !deps.ofVersion(cls) && deps.typeOf(cls) === undefined));

  // 2. The profiles: the classes that keep one identifier one, each other class one of its own.
  interface Profile {
    key: string;
    specialization: boolean;
    classes: string[];
    definition?: ExchangeProfileDefinition;
  }
  const grouped = new Map<string, Profile>();
  const profiles: Profile[] = [];
  for (const [classes, is] of [[[...specializations], true], [others, false]] as const) {
    for (const cls of [...classes].sort(byCodePoints)) {
      const identifier = kept(cls);
      const group = identifier !== undefined ? grouped.get(`${is}\u0000${identifier}`) : undefined;
      if (group) {
        group.classes.push(cls);
        continue;
      }
      const profile: Profile = { key: identifier ?? deps.identifierOf(cls), specialization: is, classes: [cls] };
      if (identifier !== undefined) grouped.set(`${is}\u0000${identifier}`, profile);
      profiles.push(profile);
    }
  }
  profiles.sort((a, b) => byCodePoints(a.key, b.key) || Number(b.specialization) - Number(a.specialization) || byCodePoints(a.classes[0]!, b.classes[0]!));
  /** The types a profile that is no specialization is for: what its class's shapes say it is of (`sh:class`, `sh:or`). */
  const shapedTypes = (cls: string): string[] =>
    subjects(TARGET_CLASS, cls).flatMap((shape) =>
      [...objects(shape, SH + 'class'), ...objects(shape, SH + 'or').flatMap(members).flatMap((member) => objects(member, SH + 'class'))].flatMap(
        (of) => (named(of) ? (deps.typeOf(of.value) ?? []) : []),
      ),
    );
  const profileOf = new Map<string, Profile>();
  for (const profile of profiles) {
    const first = profile.classes[0]!;
    profile.definition = {
      id: deps.take(profile.key),
      names: names(first),
      ...documented(first),
      assignableTypes: inOrder(profile.specialization ? profile.classes.flatMap((cls) => deps.typeOf(cls) ?? []) : profile.classes.flatMap(shapedTypes)),
      ...(profile.specialization ? { specialization: true } : {}),
    };
    for (const cls of profile.classes) profileOf.set(cls, profile);
  }

  // 3. The attributes: the properties whose domain is one of those classes, each with the type its shape gives it.
  const domains = new Map<string, Profile[]>();
  for (const [cls, profile] of profileOf) {
    for (const property of [...subjects(DOMAIN_INCLUDES, cls), ...subjects(DOMAIN, cls)].filter(named)) {
      const of = domains.get(property.value) ?? [];
      if (!of.includes(profile)) of.push(profile);
      domains.set(property.value, of);
    }
  }
  interface Enumeration {
    definition: ExchangeTypeDefinition;
    literals: Map<string, string>;
  }
  const enumerations = new Map<string, Enumeration>();
  /** The enumeration a scheme is, its literals the list's concepts in the list's order, then its others. */
  const enumerationOf = (scheme: string, listed: readonly string[]): Enumeration => {
    let found = enumerations.get(scheme);
    if (found) return found;
    const inScheme = subjects(IN_SCHEME, scheme).filter(named).map((concept) => concept.value);
    const sorted = [...inScheme].sort((a, b) => byCodePoints(keyOf(a), keyOf(b)) || byCodePoints(a, b));
    const concepts = [...new Set([...listed.filter((concept) => inScheme.includes(concept)), ...sorted])];
    const id = deps.take(keyOf(scheme));
    const literals = new Map(concepts.map((concept) => [concept, deps.take(keyOf(concept))]));
    found = {
      definition: { id, names: names(scheme), kind: 'enumeration', literals: concepts.map((concept) => ({ id: literals.get(concept)!, names: names(concept) })) },
      literals,
    };
    enumerations.set(scheme, found);
    return found;
  };
  interface Attribute {
    iri: string;
    key: string;
    definition: ExchangePropertyDefinition;
    enumeration?: Enumeration;
  }
  const attributes: Attribute[] = [];
  for (const iri of [...domains.keys()].sort((a, b) => byCodePoints(keyOf(a), keyOf(b)) || byCodePoints(a, b))) {
    const shapes = subjects(SH + 'path', iri).sort((a, b) => byCodePoints(a.value, b.value));
    // An enumeration: the concepts its shape lists (`sh:in`), of one scheme.
    const listed = shapes.flatMap((shape) => objects(shape, SH + 'in').slice(0, 1)).slice(0, 1).flatMap(members).filter(named).map((concept) => concept.value);
    const scheme = listed.flatMap((concept) => objects(nn(concept), IN_SCHEME).filter(named).map((s) => s.value)).sort(byCodePoints)[0];
    const enumeration = scheme !== undefined ? enumerationOf(scheme, listed) : undefined;
    const datatype = [...shapes.flatMap((shape) => objects(shape, SH + 'datatype')), ...objects(nn(iri), RANGE)].find((type) => type.value.startsWith(XSD))?.value;
    // A property whose values are resources of no enumeration: each written as its address.
    const links = objects(nn(iri), IRI.rdfType).some((type) => type.value === OBJECT_PROPERTY);
    const said = names(iri);
    const key = keyOf(iri);
    attributes.push({
      iri,
      key,
      definition: {
        id: deps.take(key),
        name: said[0]!.value,
        names: said,
        ...documented(iri),
        type: enumeration ? enumeration.definition.id : datatype ? (BASIC_TYPE_OF[datatype.slice(XSD.length)] ?? 'string') : links ? 'url' : 'string',
        profile: domains.get(iri)!.map((profile) => profile.definition!.id).sort(byCodePoints)[0]!,
      },
      ...(enumeration ? { enumeration } : {}),
    });
  }

  // 4. Their values, by what has them: a literal as written, a concept of the enumeration as its literal's identifier.
  const values = new Map<string, ExchangeProperty[]>();
  const given = new Set<ExchangeProperty>();
  for (const attribute of attributes) {
    const stated = store.getQuads(null, nn(attribute.iri), null, MODEL_GRAPH).filter((q) => named(q.subject));
    /** A resource said as a value: a literal of the enumeration by its identifier, another by its IRI's; of no enumeration, its IRI. */
    const said = (iri: string) => (attribute.enumeration ? (attribute.enumeration.literals.get(iri) ?? deps.identifierOf(iri)) : iri);
    const written = stated.map((q) => ({ subject: q.subject.value, value: named(q.object) ? said(q.object.value) : q.object.value }));
    for (const { subject, value } of written.sort((a, b) => byCodePoints(a.value, b.value))) {
      const property: ExchangeProperty = { propertyId: attribute.definition.id, name: attribute.definition.name!, value };
      given.add(property);
      values.set(subject, [...(values.get(subject) ?? []), property]);
    }
  }

  const byKey = new Map(attributes.map((attribute) => [attribute.key, attribute.definition]));
  const byIdentifier = (a: { id: string }, b: { id: string }) => byCodePoints(a.id, b.id);
  return {
    profileDefinitions: profiles.map((profile) => profile.definition!).sort(byIdentifier),
    typeDefinitions: [...enumerations.values()].map((enumeration) => enumeration.definition).sort(byIdentifier),
    propertyDefinitions: attributes.map((attribute) => attribute.definition).sort(byIdentifier),
    profilesOf: (classes) => {
      const of = [...classes.flatMap(specializationsOf), ...classes.filter((cls) => others.has(cls))];
      return [...new Set(of.flatMap((cls) => profileOf.get(cls)?.definition?.id ?? []))].sort(byCodePoints);
    },
    propertiesOf: (iri) => values.get(iri) ?? [],
    isValue: (property) => given.has(property),
    attributeOf: (identifier) => byKey.get(identifier),
  };
}
