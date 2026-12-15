/**
 * A folder with no name, as an import or a conversion keeps it (AX-37). An exchange file may write a folder no label of
 * which says anything; it is kept with what it holds, its path's last part its place among the folders with no name
 * beside it: `untitled`, `untitled-2` (`untitledSegment`). la-gram shows it as *Untitled*, *Untitled 2*, where the
 * kernel would show the end of its IRI, which is its whole path (*business untitled 2*), and the export writes it with
 * no label, as its file has it. A folder with no name that was not named so, which no import or conversion makes, is
 * shown and written as before.
 */
import { DataFactory, type NamedNode } from 'n3';
import type { RdfStore } from '@linked.archi/kernel/rdf-engine/interfaces.js';
import { NAMESPACES } from '@linked.archi/kernel/rdf-engine/namespaces.js';
import { nn } from '@linked.archi/kernel/model-manager/vocabulary.js';
import { SCHEMA_NAME, modelNameOf, type FolderSummary, type ModelContents } from '@linked.archi/kernel/model-manager/model-queries.js';
import { untitledPlace } from './archimate-importer.js';

/** The model: a folder is in the store's default graph. */
const MODEL_GRAPH = DataFactory.defaultGraph() as unknown as NamedNode;

/** A folder's path as an import or a conversion names it (`skos:notation`): the first, should it have several. */
export function folderNotationOf(store: RdfStore, iri: string): string | undefined {
  return store
    .getQuads(nn(iri), nn(NAMESPACES.skos + 'notation'), null, MODEL_GRAPH)
    .map((q) => q.object.value)
    .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0))[0];
}

/** Whether a folder has a name of its own that says something: a `schema:name`, or a name another vocabulary gives it. */
function hasName(store: RdfStore, iri: string): boolean {
  const names = SCHEMA_NAME.flatMap((predicate) => store.getQuads(nn(iri), predicate, null, MODEL_GRAPH));
  return names.some((q) => q.object.termType === 'Literal' && q.object.value.trim() !== '') || (modelNameOf(store, iri) ?? '').trim() !== '';
}

/** The place among those beside it of a folder an import or a conversion keeps with no name: 2 for `untitled-2`. None for any other. */
export function untitledFolderPlace(store: RdfStore, iri: string): number | undefined {
  if (hasName(store, iri)) return undefined;
  return untitledPlace(folderNotationOf(store, iri)?.split('--').at(-1) ?? '');
}

/** What a folder with no name is shown as: *Untitled*, and *Untitled 2* for the second beside it. */
export function untitledFolderLabel(place: number): string {
  return place > 1 ? `Untitled ${place}` : 'Untitled';
}

/** The model's contents with each folder an import or a conversion keeps with no name shown as {@link untitledFolderLabel} says. */
export function withUntitledFolders(store: RdfStore, contents: ModelContents): ModelContents {
  const folders = contents.folders;
  if (!folders?.length) return contents;
  let changed = false;
  const shown = folders.map((folder): FolderSummary => {
    const place = untitledFolderPlace(store, folder.iri);
    if (place === undefined) return folder;
    changed = true;
    return { ...folder, label: untitledFolderLabel(place) };
  });
  return changed ? { ...contents, folders: shown } : contents;
}
