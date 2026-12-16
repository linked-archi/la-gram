/**
 * The versions of the ArchiMate Model Exchange File Format la-gram reads and writes (AX4-1): what differs between them, in one place, so that the import (`archimate-importer.ts`) and the export
 * (`archimate-exporter.ts`) are one piece of code for both.
 *
 * - **3.x** — the exchange format of ArchiMate 3.0 to 3.2: its namespace, the ArchiMate 3.2 ontology, metamodel and
 *   viewpoints.
 * - **The ArchiMate 4 draft** — a test feature (AX4-2): the draft exchange format for ArchiMate 4, its own namespace,
 *   ArchiMate 4's types, and what it adds — relationship multiplicities ({@link ExchangeVersion.multiplicities}) and,
 *   in a view, text alignment, box or icon and where a relationship's name was moved to. What it adds to a view is
 *   read from a 3.x file too, and written to one, since 3.x files hold it (AX-30). It follows the draft as the draft
 *   changes.
 *
 * A file says which it is by its root element's namespace ({@link exchangeVersionOfNamespace}).
 */

/** Which version of the format. */
export type ExchangeVersionId = 'archimate3' | 'archimate4';

/** A version of the format, and what la-gram maps it to. */
export interface ExchangeVersion {
  id: ExchangeVersionId;
  /** The metamodel's name, as messages say it. */
  label: string;
  /** The XML namespace of its files. */
  xmlns: string;
  /** The schema its files name (`xsi:schemaLocation`); none where no schema is published at a fixed place. */
  schemaLocation?: string;
  /** The ontology its types map into. */
  ontology: string;
  /** The metamodel an imported model conforms to, and an exported one must. */
  metamodel: string;
  /** The namespace of the viewpoints its viewpoint names resolve to. */
  viewpointNamespace: string;
  /** The format's viewpoint names this metamodel has a viewpoint of, each with the viewpoint's local name. */
  viewpoints: ReadonlyArray<readonly [name: string, local: string]>;
  /**
   * The format's viewpoint names this metamodel has no viewpoint of (AX-34): a view that names one conforms to a
   * viewpoint of the model's own, which has that name and says nothing else. They are the version's own list's and
   * ArchiMate 2.1's ({@link VIEWPOINTS_OF_2_1}): a file in 2.1's form is read as a 3.x file (AX-38), and a tool may
   * write a 2.1 name into a file of any version.
   */
  otherViewpoints: readonly string[];
  /** Its element types, in the order a file lists them: its specification's. */
  elementTypes: readonly string[];
  /** The element types the ontology spells differently: the format's name, the class's local name. */
  classOfType: Readonly<Record<string, string>>;
  /**
   * The types ArchiMate 2.1's files name otherwise than the version lists them, each with the name it lists (AX-36),
   * as the converter reads them (`EXCHANGE_TYPE_ALIASES`); a relationship's without *Relationship* after it.
   */
  olderTypes: { elements: Readonly<Record<string, string>>; relationships: Readonly<Record<string, string>> };
  /**
   * Whether it holds how many there are at each end of a relationship, the ArchiMate 4 draft's `sourceMultiplicity`
   * and `targetMultiplicity` (AX4-5): read and written for its files alone, since ArchiMate 3.2 has no place for
   * them. What the draft adds to a view — an element node's `notation`, a style's `labelAlignment`, a connection's
   * `labelPosition` (AX4-7–AX4-9) — is every version's (AX-30), as profile, type and property definitions are (AX-24).
   */
  multiplicities: boolean;
  /**
   * How its files write a type definition (AX-24): the draft says its `kind`, identifies a field by `identifier` and
   * lists the type definitions before the profile definitions; a 3.x file says no kind, names a field by `fieldRef`
   * and lists the profile definitions first.
   */
  typeKinds: boolean;
  /**
   * The basic type a property definition's datatype is written back as, by the datatype's local name (AX-23): 3.x
   * has one type for a number, the draft a whole number and a real one beside it. A datatype it has none for is
   * `string`.
   */
  basicTypes: Readonly<Record<string, string>>;
  /**
   * Whether its files write an amount with its unit, as the `unit` and `value` fields of a value (AX-35): a 3.x file
   * does. The ArchiMate 4 draft's `currency` is an amount alone, and a field of a value is one a type definition
   * declares: an amount's currency is left out of its file, and counted.
   */
  amountUnits: boolean;
  /** A test feature: imported and exported only with its module on (AX4-2). */
  experimental: boolean;
}

/** The 3.x format's namespace, as every 3.x file writes it. */
export const EXCHANGE3_XMLNS = 'http://www.opengroup.org/xsd/archimate/3.0/';
/** The ArchiMate 4 draft's namespace. */
export const EXCHANGE4_XMLNS = 'http://www.opengroup.org/xsd/archimate/4.0/';

/** The ArchiMate 3.2 ontology namespace 3.x types map into. */
export const ARCHIMATE_NS = 'https://meta.linked.archi/archimate3/onto#';
/** The ArchiMate 3.2 metamodel a model imported from a 3.x file conforms to. */
export const ARCHIMATE3_METAMODEL = 'https://meta.linked.archi/archimate3/metamodel#ArchiMate3.2';
/** ArchiMate 3.2's viewpoint catalogue, the namespace the converter resolves the 3.x format's viewpoint names into. */
export const ARCHIMATE3_VIEWPOINTS_NS = 'https://meta.linked.archi/archimate3/viewpoints#';

/** The ArchiMate 4 ontology namespace the draft's types map into. */
export const ARCHIMATE4_NS = 'https://meta.linked.archi/archimate4/onto#';
/** The ArchiMate 4 metamodel a model imported from a draft file conforms to. */
export const ARCHIMATE4_METAMODEL = 'https://meta.linked.archi/archimate4/metamodel#ArchiMate4';
/** ArchiMate 4's viewpoint catalogue. */
export const ARCHIMATE4_VIEWPOINTS_NS = 'https://meta.linked.archi/archimate4/viewpoints#';

/**
 * The 3.x format's viewpoint names (its `ViewpointsEnum`) that ArchiMate 3.2 has, each with its viewpoint's local name in
 * {@link ARCHIMATE3_VIEWPOINTS_NS} — the converter's table (`ARCHIMATE_VIEWPOINTS`). The format's *Application
 * Platform*, *Goal Contribution* and *Principles* are ArchiMate 3.0's, which 3.2 does not have.
 */
const VIEWPOINTS3: ReadonlyArray<readonly [name: string, local: string]> = [
  ['Organization', 'OrganizationViewpoint'],
  ['Application Structure', 'ApplicationStructureViewpoint'],
  ['Information Structure', 'InformationStructureViewpoint'],
  ['Technology', 'TechnologyViewpoint'],
  ['Layered', 'LayeredViewpoint'],
  ['Physical', 'PhysicalViewpoint'],
  ['Product', 'ProductViewpoint'],
  ['Application Usage', 'ApplicationUsageViewpoint'],
  ['Technology Usage', 'TechnologyUsageViewpoint'],
  ['Business Process Cooperation', 'BusinessProcessCooperationViewpoint'],
  ['Application Cooperation', 'ApplicationCooperationViewpoint'],
  ['Service Realization', 'ServiceRealizationViewpoint'],
  ['Implementation and Deployment', 'ImplementationAndDeploymentViewpoint'],
  ['Stakeholder', 'StakeholderViewpoint'],
  ['Goal Realization', 'GoalRealizationViewpoint'],
  ['Requirements Realization', 'RequirementsRealizationViewpoint'],
  ['Motivation', 'MotivationViewpoint'],
  ['Strategy', 'StrategyViewpoint'],
  ['Capability Map', 'CapabilityMapViewpoint'],
  ['Value Stream', 'ValueStreamViewpoint'],
  ['Outcome Realization', 'OutcomeRealizationViewpoint'],
  ['Resource Map', 'ResourceMapViewpoint'],
  ['Project', 'ProjectViewpoint'],
  ['Migration', 'MigrationViewpoint'],
  ['Implementation and Migration', 'ImplementationAndMigrationViewpoint'],
];

/**
 * ArchiMate 2.1's viewpoint names (its exchange format's `viewpointsEnum`) that neither ArchiMate 3.2 nor ArchiMate 4
 * has a viewpoint of, and no later list of the format has either: the viewpoints ArchiMate 3.0 removed or renamed,
 * which a file in 2.1's form names (AX-38), and which a tool may still write into a later file. Each as 2.1 lists
 * it — the converter's `LISTED_VIEWPOINTS` has the same. None is read as a later viewpoint it might have become:
 * *Infrastructure* is not *Technology*.
 */
const VIEWPOINTS_OF_2_1: readonly string[] = [
  'Introductory',
  'Actor Co-operation',
  'Business Function',
  'Business Process',
  'Application Behavior',
  'Infrastructure',
  'Infrastructure Usage',
  'Landscape Map',
];

/**
 * The draft's viewpoint names that ArchiMate 4 has, each with its viewpoint's local name in
 * {@link ARCHIMATE4_VIEWPOINTS_NS} (AX4-11): *Process Cooperation* in place of 3.x's *Business Process Cooperation*.
 * *Physical* is ArchiMate 4's viewpoint too, which the draft's list leaves out; a file may still name it, as the
 * format takes any name. The draft's *Goal Contribution* and *Principles* are viewpoints ArchiMate 4 does not have.
 */
const VIEWPOINTS4: ReadonlyArray<readonly [name: string, local: string]> = [
  ['Organization', 'OrganizationViewpoint'],
  ['Application Structure', 'ApplicationStructureViewpoint'],
  ['Information Structure', 'InformationStructureViewpoint'],
  ['Technology', 'TechnologyViewpoint'],
  ['Layered', 'LayeredViewpoint'],
  ['Physical', 'PhysicalViewpoint'],
  ['Product', 'ProductViewpoint'],
  ['Application Usage', 'ApplicationUsageViewpoint'],
  ['Technology Usage', 'TechnologyUsageViewpoint'],
  ['Process Cooperation', 'ProcessCooperationViewpoint'],
  ['Application Cooperation', 'ApplicationCooperationViewpoint'],
  ['Service Realization', 'ServiceRealizationViewpoint'],
  ['Implementation and Deployment', 'ImplementationAndDeploymentViewpoint'],
  ['Stakeholder', 'StakeholderViewpoint'],
  ['Goal Realization', 'GoalRealizationViewpoint'],
  ['Requirements Realization', 'RequirementsRealizationViewpoint'],
  ['Motivation', 'MotivationViewpoint'],
  ['Strategy', 'StrategyViewpoint'],
  ['Capability Map', 'CapabilityMapViewpoint'],
  ['Value Stream', 'ValueStreamViewpoint'],
  ['Outcome Realization', 'OutcomeRealizationViewpoint'],
  ['Resource Map', 'ResourceMapViewpoint'],
  ['Project', 'ProjectViewpoint'],
  ['Migration', 'MigrationViewpoint'],
  ['Implementation and Migration', 'ImplementationAndMigrationViewpoint'],
];

/** What every version writes a datatype back as. */
const BASIC_TYPES: Readonly<Record<string, string>> = { string: 'string', boolean: 'boolean', date: 'date', time: 'time' };
/** The datatypes of a whole number, by local name. */
const WHOLE_NUMBERS = ['integer', 'long', 'int', 'short', 'byte', 'nonNegativeInteger', 'positiveInteger'];
/** The datatypes of any other number. */
const OTHER_NUMBERS = ['decimal', 'double', 'float'];
const each = (datatypes: readonly string[], type: string) => Object.fromEntries(datatypes.map((datatype) => [datatype, type]));

/** The 3.x format: ArchiMate 3.2. */
export const ARCHIMATE3_EXCHANGE: ExchangeVersion = {
  id: 'archimate3',
  label: 'ArchiMate 3.2',
  xmlns: EXCHANGE3_XMLNS,
  // The 3.1 diagram schema, which holds the model's.
  schemaLocation: 'http://www.opengroup.org/xsd/archimate/3.1/archimate3_Diagram.xsd',
  ontology: ARCHIMATE_NS,
  metamodel: ARCHIMATE3_METAMODEL,
  viewpointNamespace: ARCHIMATE3_VIEWPOINTS_NS,
  viewpoints: VIEWPOINTS3,
  otherViewpoints: ['Application Platform', 'Goal Contribution', 'Principles', ...VIEWPOINTS_OF_2_1],
  // The layers, then the other elements and the junctions.
  elementTypes: [
    'BusinessActor', 'BusinessRole', 'BusinessCollaboration', 'BusinessInterface', 'BusinessProcess', 'BusinessFunction',
    'BusinessInteraction', 'BusinessEvent', 'BusinessService', 'BusinessObject', 'Contract', 'Representation', 'Product',
    'ApplicationComponent', 'ApplicationCollaboration', 'ApplicationInterface', 'ApplicationFunction',
    'ApplicationInteraction', 'ApplicationProcess', 'ApplicationEvent', 'ApplicationService', 'DataObject',
    'Node', 'Device', 'SystemSoftware', 'TechnologyCollaboration', 'TechnologyInterface', 'Path', 'CommunicationNetwork',
    'TechnologyFunction', 'TechnologyProcess', 'TechnologyInteraction', 'TechnologyEvent', 'TechnologyService', 'Artifact',
    'Equipment', 'Facility', 'DistributionNetwork', 'Material',
    'Stakeholder', 'Driver', 'Assessment', 'Goal', 'Outcome', 'Principle', 'Requirement', 'Constraint', 'Meaning', 'Value',
    'Resource', 'Capability', 'CourseOfAction', 'ValueStream',
    'WorkPackage', 'Deliverable', 'ImplementationEvent', 'Plateau', 'Gap',
    'Grouping', 'Location', 'AndJunction', 'OrJunction',
  ],
  classOfType: { AndJunction: 'Junction_And', OrJunction: 'Junction_Or' },
  // A 2.1 file is read as a 3.x file: its infrastructure is 3.x's technology, and its one junction an and-junction.
  olderTypes: {
    elements: {
      Junction: 'AndJunction',
      InfrastructureService: 'TechnologyService',
      InfrastructureFunction: 'TechnologyFunction',
      InfrastructureInterface: 'TechnologyInterface',
      Network: 'CommunicationNetwork',
      CommunicationPath: 'Path',
    },
    relationships: { UsedBy: 'Serving', Realisation: 'Realization', Specialisation: 'Specialization' },
  },
  multiplicities: false,
  typeKinds: false,
  // 3.x's six types: a number is a `number`, whole or not, and an address is text.
  basicTypes: { ...BASIC_TYPES, ...each([...WHOLE_NUMBERS, ...OTHER_NUMBERS], 'number') },
  amountUnits: true,
  experimental: false,
};

/** The ArchiMate 4 draft: ArchiMate 4. A test feature (AX4-2). */
export const ARCHIMATE4_EXCHANGE: ExchangeVersion = {
  id: 'archimate4',
  label: 'ArchiMate 4',
  xmlns: EXCHANGE4_XMLNS,
  // No schema is published at a fixed place yet: the file names none rather than one that does not hold it.
  ontology: ARCHIMATE4_NS,
  metamodel: ARCHIMATE4_METAMODEL,
  viewpointNamespace: ARCHIMATE4_VIEWPOINTS_NS,
  viewpoints: VIEWPOINTS4,
  otherViewpoints: ['Goal Contribution', 'Principles', ...VIEWPOINTS_OF_2_1],
  // ArchiMate 4's domains in its specification's order — Common, Motivation, Strategy, Business, Application,
  // Technology, Implementation and Migration — then the junctions, as the ontology lists them (AX4-3).
  elementTypes: [
    'Role', 'Collaboration', 'Path', 'Service', 'Process', 'Function', 'Event', 'Grouping', 'Location',
    'Stakeholder', 'Driver', 'Assessment', 'Goal', 'Outcome', 'Principle', 'Requirement', 'Meaning', 'Value',
    'Resource', 'Capability', 'ValueStream', 'CourseOfAction',
    'BusinessActor', 'BusinessInterface', 'BusinessObject', 'Product',
    'ApplicationComponent', 'ApplicationInterface', 'DataObject',
    'Node', 'TechnologyInterface', 'Device', 'SystemSoftware', 'Equipment', 'Facility', 'CommunicationNetwork',
    'DistributionNetwork', 'Artifact', 'Material',
    'WorkPackage', 'Deliverable', 'Plateau',
    'AndJunction', 'OrJunction',
  ],
  // The ontology names its junctions as the draft does.
  classOfType: {},
  // A file of the draft is ArchiMate 4's, which names no type as 2.1 did.
  olderTypes: { elements: {}, relationships: {} },
  multiplicities: true,
  typeKinds: true,
  basicTypes: { ...BASIC_TYPES, ...each(WHOLE_NUMBERS, 'integer'), ...each(OTHER_NUMBERS, 'real'), anyURI: 'url' },
  amountUnits: false,
  experimental: true,
};

/** Every version, the 3.x format first: what a model conforming to more than one is exported as. */
export const EXCHANGE_VERSIONS: readonly ExchangeVersion[] = [ARCHIMATE3_EXCHANGE, ARCHIMATE4_EXCHANGE];

/** The version a file is, by its root element's namespace: the draft's is ArchiMate 4, any other 3.x (AX4-4). */
export function exchangeVersionOfNamespace(namespace: string | null | undefined): ExchangeVersion {
  return namespace?.trim() === EXCHANGE4_XMLNS ? ARCHIMATE4_EXCHANGE : ARCHIMATE3_EXCHANGE;
}

/** The document an IRI is defined in, as the kernel names its graph: the IRI up to and including its `#`. */
const documentOf = (iri: string) => (iri.includes('#') ? iri.slice(0, iri.indexOf('#') + 1) : iri);

/**
 * The version a model is exported as: the first whose metamodel it conforms to; or else the first whose ontology or
 * metamodel is among `documents`, what the metamodels it conforms to loaded — a custom metamodel built on ArchiMate
 * imports one of them (`owl:imports`, meta's AM-DD-2); `undefined` for none.
 *
 * @param documents the documents the metamodels the model conforms to loaded or found loaded, each by its graph IRI
 */
export function exchangeVersionOfMetamodels(
  metamodels: readonly string[],
  documents: readonly string[] = [],
): ExchangeVersion | undefined {
  return (
    EXCHANGE_VERSIONS.find((version) => metamodels.includes(version.metamodel)) ??
    EXCHANGE_VERSIONS.find(
      (version) => documents.includes(version.ontology) || documents.includes(documentOf(version.metamodel)),
    )
  );
}

/** A viewpoint name as the converter keys it: its letters and digits in lower case, without a closing `viewpoint`. */
const viewpointKey = (name: string) =>
  name
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, '')
    .replace(/viewpoint$/, '');

/**
 * The viewpoint a file's `viewpoint` names, as the converter resolves it: by its letters and digits, in any case,
 * *Viewpoint* after them or not (`Application Cooperation` is `…/viewpoints#ApplicationCooperationViewpoint`);
 * `undefined` for a name the version's metamodel has no viewpoint of (ArchiMate 2.1's *Introductory*, which
 * {@link listedViewpointOf} knows).
 */
export function viewpointIriOf(version: ExchangeVersion, name: string): string | undefined {
  const key = viewpointKey(name);
  const found = key ? version.viewpoints.find(([n]) => viewpointKey(n) === key) : undefined;
  return found ? version.viewpointNamespace + found[1] : undefined;
}

/**
 * The name the format lists a viewpoint under that the version's metamodel has no viewpoint of (AX-34) — for 3.x,
 * ArchiMate 2.1's names among them (AX-38): a file's `viewpoint` in any case, *Viewpoint* after it or not, as
 * {@link viewpointIriOf} reads one; `undefined` for any other.
 */
export function listedViewpointOf(version: ExchangeVersion, name: string): string | undefined {
  const key = viewpointKey(name);
  return key ? version.otherViewpoints.find((other) => viewpointKey(other) === key) : undefined;
}

/** What a viewpoint is for, as the format lists it and as each version's viewpoint catalogue names it (AX-34). */
export const VIEWPOINT_PURPOSES: readonly string[] = ['Designing', 'Deciding', 'Informing'];

/** The format's name of one of the version's viewpoints ({@link viewpointIriOf} reversed); `undefined` for any other. */
export function viewpointNameOf(version: ExchangeVersion, viewpointIri: string): string | undefined {
  if (!viewpointIri.startsWith(version.viewpointNamespace)) return undefined;
  const local = viewpointIri.slice(version.viewpointNamespace.length);
  return version.viewpoints.find(([, l]) => l === local)?.[0];
}

/** A table's entry for a name, none for a name it does not hold (`constructor` too). */
const entryOf = (table: Readonly<Record<string, string>>, name: string): string | undefined => (Object.hasOwn(table, name) ? table[name] : undefined);

/** The element type the version lists a file's as (AX-36): ArchiMate 2.1's `InfrastructureService` is `TechnologyService`. */
export function listedElementType(version: ExchangeVersion, type: string): string {
  return entryOf(version.olderTypes.elements, type) ?? type;
}

/**
 * The relationship type the version lists a file's as: without *Relationship* after it, as ArchiMate 2.1's files and
 * some tools write it (`ServingRelationship` is `Serving`), and ArchiMate 2.1's name of it read as the converter reads
 * it (`UsedByRelationship` is `Serving`, AX-36).
 */
export function listedRelationshipType(version: ExchangeVersion, type: string): string {
  const name = type.replace(/(.)Relationship$/, '$1');
  return entryOf(version.olderTypes.relationships, name) ?? name;
}

/** The class an element type of the version maps to. */
export function elementClassOf(version: ExchangeVersion, type: string): string {
  return version.ontology + (version.classOfType[type] ?? type);
}

/** A class's superclasses, itself first, as the kernel's `typeClosure` gives them. */
export type SuperclassesOf = (cls: string) => readonly string[];

/** A class and none above it: what a concept's classes are where nothing says what is above them. */
const ONLY_ITSELF: SuperclassesOf = (cls) => [cls];

/** What a concept is written as, of a version's classes, and its specializations. */
export interface ExchangeClass {
  /** The version's class it is written as. */
  cls: string;
  /**
   * Its classes under that one, its specializations — `ex:Microservice` for a concept of a subclass of
   * `am4:ApplicationComponent` — which the export writes as profiles the concept is assigned (AX4-12, AX-24).
   */
  specializations: string[];
}

/**
 * The version's class a concept is written as, of its classes and their superclasses (`superclasses`): the most
 * specific of those `rank` gives a place, as a metamodel's own class under one of the version's is written as that
 * one (gap X1) — `ex:Microservice`, a subclass of `am4:ApplicationComponent`, as `am4:ApplicationComponent`;
 * `am3:Contract`, under `am3:BusinessObject`, as itself. Of two as specific, the one `rank` puts first; `undefined`
 * where none has a place.
 */
export function exchangeClassOf(classes: readonly string[], superclasses: SuperclassesOf, rank: (cls: string) => number): ExchangeClass | undefined {
  const candidates = [...new Set(classes.flatMap((c) => superclasses(c)))].filter((c) => rank(c) >= 0);
  // Those no other candidate is under; all of them where each is under another (classes said to be equivalent).
  const nearest = candidates.filter((c) => !candidates.some((d) => d !== c && superclasses(d).includes(c)));
  const cls = (nearest.length > 0 ? nearest : candidates).sort((a, b) => rank(a) - rank(b))[0];
  if (cls === undefined) return undefined;
  return { cls, specializations: classes.filter((c) => c !== cls && superclasses(c).includes(cls)) };
}

/**
 * The version's element type of a concept, from its classes and their superclasses ({@link exchangeClassOf}): one of
 * the version's element types, and the concept's classes under it; `undefined` for none.
 */
export function elementTypeOfClasses(
  version: ExchangeVersion,
  classes: readonly string[],
  superclasses: SuperclassesOf = ONLY_ITSELF,
): { type: string; specializations: string[] } | undefined {
  const typeOfClass = Object.fromEntries(Object.entries(version.classOfType).map(([type, local]) => [local, type]));
  const typeOf = (cls: string): string | undefined => {
    if (!cls.startsWith(version.ontology)) return undefined;
    const local = cls.slice(version.ontology.length);
    const name = typeOfClass[local] ?? local;
    return version.elementTypes.includes(name) ? name : undefined;
  };
  const found = exchangeClassOf(classes, superclasses, (cls) => {
    const type = typeOf(cls);
    return type === undefined ? -1 : version.elementTypes.indexOf(type);
  });
  return found ? { type: typeOf(found.cls)!, specializations: found.specializations } : undefined;
}

/** A multiplicity the draft holds (AX4-5), as ArchiMate 4 writes one: a whole number, `*`, `n..m` or `n..*`. */
export const MULTIPLICITY = /^(?:\*|\d+|\d+\.\.\d+|\d+\.\.\*)$/;
