/**
 * A folder with no name, as an import or a conversion keeps it (AX-37): shown as *Untitled*, *Untitled 2*, where the
 * kernel shows the end of its IRI; any other folder as the kernel shows it.
 */

import { describe, it, expect } from 'vitest';
import { DataFactory } from 'n3';
import type { NamedNode, Quad } from '@rdfjs/types';
import { OxigraphRdfStore } from '@linked.archi/kernel/rdf-engine/rdf-store.js';
import { NAMESPACES } from '@linked.archi/kernel/rdf-engine/namespaces.js';
import { readFolders, type ModelContents } from '@linked.archi/kernel/model-manager/model-queries.js';
import { untitledFolderLabel, untitledFolderPlace, withUntitledFolders } from '../untitled-folders.js';
import { untitledPlace, untitledSegment } from '../archimate-importer.js';

const NS = 'https://example.org/la/model/rental/';
const nn = (iri: string) => DataFactory.namedNode(iri) as unknown as NamedNode;

/** A folder of the model at `path`, in the folder `parent` or at the top, named `name` where it is given one. */
function folder(path: string, extra: Array<[string, Quad['object']]> = [], parent?: string): Quad[] {
  const iri = nn(`${NS}folder/${path}`);
  return [
    [NAMESPACES.rdf + 'type', nn(NAMESPACES.arch + 'Folder')],
    [NAMESPACES.skos + 'notation', DataFactory.literal(path) as unknown as Quad['object']],
    [NAMESPACES.dcterms + 'isPartOf', nn(parent ? `${NS}folder/${parent}` : `${NS}model`)],
    ...extra,
  ].map(([p, o]) => DataFactory.quad(iri, nn(p as string), o as never) as unknown as Quad);
}

const named = (name: string, language = 'en'): [string, Quad['object']] => [
  NAMESPACES.schema + 'name',
  DataFactory.literal(name, language) as unknown as Quad['object'],
];

describe('a folder with no name, as la-gram shows it (AX-37)', () => {
  it('shows each an import keeps with no name as Untitled, by its place, and any other as the kernel does', () => {
    const store = new OxigraphRdfStore();
    try {
      store.addQuads([
        ...folder('untitled'),
        ...folder('untitled-2'),
        ...folder('business', [named('Business')]),
        ...folder('business--untitled', [], 'business'),
        ...folder('business--untitled-12', [], 'business'),
        // Named by a name another vocabulary gives, or in another language alone.
        ...folder('untitled-3', [[NAMESPACES.rdfs + 'label', DataFactory.literal('Front desk', 'en') as unknown as Quad['object']]]),
        ...folder('untitled-4', [named('Balie', 'nl')]),
        // With no name and a path an import does not give: not one the import made, shown by its IRI as before.
        ...folder('loose'),
        // One with a name says *Untitled* because someone named it so.
        ...folder('untitled-5', [named('Untitled 5')]),
      ]);
      const contents: ModelContents = { elements: [], relationships: [], views: [], unclassified: [], folders: readFolders(store) } as unknown as ModelContents;
      const shown = withUntitledFolders(store, contents);
      const labelOf = (path: string) => shown.folders!.find((f) => f.iri === `${NS}folder/${path}`)!.label;
      expect(
        ['untitled', 'untitled-2', 'business', 'business--untitled', 'business--untitled-12', 'untitled-3', 'untitled-4', 'loose', 'untitled-5'].map(labelOf),
      ).toEqual(['Untitled', 'Untitled 2', 'Business', 'Untitled', 'Untitled 12', 'Front desk', 'Balie', 'loose', 'Untitled 5']);
      // What else the tree is told of each is as it was.
      expect(shown.folders!.map(({ label: _label, ...rest }) => rest)).toEqual(contents.folders!.map(({ label: _label, ...rest }) => rest));

      expect(untitledFolderPlace(store, `${NS}folder/business--untitled-12`)).toBe(12);
      expect(untitledFolderPlace(store, `${NS}folder/untitled-5`)).toBeUndefined();
      expect(untitledFolderPlace(store, `${NS}folder/loose`)).toBeUndefined();
    } finally {
      store.dispose();
    }
  });

  it('leaves the contents as they are where every folder has a name, or there is none', () => {
    const store = new OxigraphRdfStore();
    try {
      store.addQuads(folder('business', [named('Business')]));
      const contents = { elements: [], relationships: [], views: [], unclassified: [], folders: readFolders(store) } as unknown as ModelContents;
      expect(withUntitledFolders(store, contents)).toBe(contents);
      const none = { elements: [], relationships: [], views: [], unclassified: [] } as unknown as ModelContents;
      expect(withUntitledFolders(store, none)).toBe(none);
    } finally {
      store.dispose();
    }
  });

  it('names the place and reads it back: `untitled`, `untitled-2`, and nothing else', () => {
    expect([1, 2, 10].map(untitledSegment)).toEqual(['untitled', 'untitled-2', 'untitled-10']);
    expect([1, 2, 10].map((n) => untitledPlace(untitledSegment(n)))).toEqual([1, 2, 10]);
    expect(['untitled-0', 'untitled-02', 'untitled-x', 'untitled2', 'business', ''].map(untitledPlace)).toEqual([
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
    ]);
    expect([1, 2, 12].map(untitledFolderLabel)).toEqual(['Untitled', 'Untitled 2', 'Untitled 12']);
  });
});
