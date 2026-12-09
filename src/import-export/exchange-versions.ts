/**
 * The versions of the ArchiMate Model Exchange File Format la-gram reads and writes (`.agents/tasks/archimate4-exchange/`,
 * AX4-1): what differs between them, in one place, so that the import (`archimate-importer.ts`) and the export
 * (`archimate-exporter.ts`) are one piece of code for both.
 *
 * - **3.x** — the exchange format of ArchiMate 3.0 to 3.2: its namespace, the ArchiMate 3.2 ontology, metamodel and
 *   viewpoints.
 * - **The ArchiMate 4 draft** — a test feature (AX4-2): the draft exchange format for ArchiMate 4, its own namespace,
 *   ArchiMate 4's types, and what it adds — relationship multiplicities, the strength of an influence, text alignment,
 *   box or icon, where a relationship's name was moved to, and a line's ends ({@link ExchangeVersion.additions}). It
 *   follows the draft as the draft changes.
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
  /** Its element types, in the order a file lists them: its specification's. */
  elementTypes: readonly string[];
  /** The element types the ontology spells differently: the format's name, the class's local name. */
  classOfType: Readonly<Record<string, string>>;
  /**
   * Whether it holds what the ArchiMate 4 draft adds (AX4-5–AX4-10): a relationship's `sourceMultiplicity`,
   * `targetMultiplicity` and an influence's `modifier`; an element node's `notation`; a style's `labelAlignment`; a
   * connection's `labelPosition`, `sourceAttachment` and `targetAttachment`. Read and written for its files alone.
   */
  additions: boolean;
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
  additions: false,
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
  additions: true,
  experimental: true,
};

/** Every version, the 3.x format first: what a model conforming to more than one is exported as. */
export const EXCHANGE_VERSIONS: readonly ExchangeVersion[] = [ARCHIMATE3_EXCHANGE, ARCHIMATE4_EXCHANGE];

/** The version a file is, by its root element's namespace: the draft's is ArchiMate 4, any other 3.x (AX4-4). */
export function exchangeVersionOfNamespace(namespace: string | null | undefined): ExchangeVersion {
  return namespace?.trim() === EXCHANGE4_XMLNS ? ARCHIMATE4_EXCHANGE : ARCHIMATE3_EXCHANGE;
}

/** The version a model is exported as: the first whose metamodel it conforms to; `undefined` for none. */
export function exchangeVersionOfMetamodels(metamodels: readonly string[]): ExchangeVersion | undefined {
  return EXCHANGE_VERSIONS.find((version) => metamodels.includes(version.metamodel));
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
 * `undefined` for a name the version's metamodel has no viewpoint of (ArchiMate 2.1's *Introductory*).
 */
export function viewpointIriOf(version: ExchangeVersion, name: string): string | undefined {
  const key = viewpointKey(name);
  const found = key ? version.viewpoints.find(([n]) => viewpointKey(n) === key) : undefined;
  return found ? version.viewpointNamespace + found[1] : undefined;
}

/** The format's name of one of the version's viewpoints ({@link viewpointIriOf} reversed); `undefined` for any other. */
export function viewpointNameOf(version: ExchangeVersion, viewpointIri: string): string | undefined {
  if (!viewpointIri.startsWith(version.viewpointNamespace)) return undefined;
  const local = viewpointIri.slice(version.viewpointNamespace.length);
  return version.viewpoints.find(([, l]) => l === local)?.[0];
}

/** The class an element type of the version maps to. */
export function elementClassOf(version: ExchangeVersion, type: string): string {
  return version.ontology + (version.classOfType[type] ?? type);
}

/** The version's element type of a class, from its classes: one of the version's element types; `undefined` for none. */
export function elementTypeOfClasses(version: ExchangeVersion, classes: readonly string[]): string | undefined {
  const typeOfClass = Object.fromEntries(Object.entries(version.classOfType).map(([type, local]) => [local, type]));
  for (const cls of classes) {
    if (!cls.startsWith(version.ontology)) continue;
    const local = cls.slice(version.ontology.length);
    const name = typeOfClass[local] ?? local;
    if (version.elementTypes.includes(name)) return name;
  }
  return undefined;
}

/** A multiplicity the draft holds (AX4-5), as ArchiMate 4 writes one: a whole number, `*`, `n..m` or `n..*`. */
export const MULTIPLICITY = /^(?:\*|\d+|\d+\.\.\d+|\d+\.\.\*)$/;
