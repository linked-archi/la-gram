/**
 * Which of the catalogue's metamodels the Metamodels menu offers (Req 19.8): the deployment's list
 * (`la-gram.config.json`, `metamodels.offered`), else la-gram's own ({@link DEFAULT_OFFERED_METAMODELS}); over either,
 * what each user ticks or unticks in *File › Settings… › Metamodels*. A metamodel that is loaded is listed in the menu
 * anyway, and *Load by IRI…* reaches any.
 */

/**
 * la-gram's own choice, by `arch:Metamodel` IRI, as the catalogue names them: the languages, frameworks and extensions
 * architecture work most often starts from. The catalogue's other entries — and any it gains later — are not offered
 * until a user or the deployment asks for them (key design decision 68).
 */
export const DEFAULT_OFFERED_METAMODELS: readonly string[] = [
  // Modelling languages
  'https://meta.linked.archi/archimate4/metamodel#ArchiMate4',
  'https://meta.linked.archi/archimate3/metamodel#ArchiMate3.2',
  'https://meta.linked.archi/c4/metamodel#C4Model',
  'https://meta.linked.archi/edgy/metamodel#EDGY23',
  'https://meta.linked.archi/uml/metamodel#UML2',
  // Frameworks
  'https://meta.linked.archi/admit/metamodel#ADMIT',
  'https://meta.linked.archi/atam/metamodel#ATAM',
  'https://meta.linked.archi/dodaf/metamodel#DoDAF2',
  'https://meta.linked.archi/eaonapage/metamodel#EAOnAPage',
  'https://meta.linked.archi/togaf/metamodel#TOGAF10',
  'https://meta.linked.archi/uaf/metamodel#UAF1',
  // Extensions
  'https://meta.linked.archi/arch-decision/metamodel#ArchitectureDecisions',
  'https://meta.linked.archi/arch-processes/metamodel#ArchitectureProcesses',
  'https://meta.linked.archi/ref-arch/metamodel#ReferenceArchitecture',
];

/** What the menu offers where a user has not chosen: every entry, or those listed. */
export type OfferedMetamodels = readonly string[] | 'all';

/** A user's choices over that: entries shown that it leaves out, and entries hidden that it offers. */
export interface MetamodelChoices {
  shown: readonly string[];
  hidden: readonly string[];
}

/** Whether the menu offers a metamodel where its user has not chosen. */
export function offeredByDefault(iri: string, offered: OfferedMetamodels): boolean {
  return offered === 'all' || offered.includes(iri);
}

/** Whether the menu offers a metamodel: as its user chose, else as by default. */
export function isOffered(iri: string, offered: OfferedMetamodels, choices: MetamodelChoices): boolean {
  if (choices.shown.includes(iri)) return true;
  if (choices.hidden.includes(iri)) return false;
  return offeredByDefault(iri, offered);
}

/**
 * The choices to keep after the user ticked `ticked` of `entries`: each entry's choice where it differs from the
 * default, so that one left as it is follows the default if the default changes; and those already made of entries
 * not listed this time (a catalogue not reached, offline).
 */
export function choicesAfter(
  entries: readonly string[],
  ticked: (iri: string) => boolean,
  offered: OfferedMetamodels,
  before: MetamodelChoices,
): MetamodelChoices {
  const listed = new Set(entries);
  const shown = before.shown.filter((iri) => !listed.has(iri));
  const hidden = before.hidden.filter((iri) => !listed.has(iri));
  for (const iri of entries) {
    const on = ticked(iri);
    if (on === offeredByDefault(iri, offered)) continue;
    (on ? shown : hidden).push(iri);
  }
  return { shown, hidden };
}
