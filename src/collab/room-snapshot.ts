/**
 * A collaboration room's model written as la-gram writes a model (Req 9.9; key design decision 69): TriG in the
 * model's DD-15 graphs by default, or any format of Req 9.8 — by the kernel's own `ModelIO`, with the prefixes of the
 * metamodels the model declares. That is what *File › Save* writes once the model is opened, and what `la-gram-git
 * check` asks of a model file kept in Git, so a room's snapshot committed to Git passes it.
 *
 * The collaboration server (`server/collab-server.mjs`) writes each room's snapshot with it and answers
 * `/rooms/<room>.trig` and `.ttl` with it. In Node: the metamodels come from the kernel's bundled assets, read from
 * disk, never from the network. A metamodel the bundle does not have is left out, and its terms are written in full.
 */
import { DataFactory } from 'n3';
import { OxigraphRdfStore, initOxigraph } from '@linked.archi/kernel/rdf-engine/rdf-store.js';
import { N3TtlParser } from '@linked.archi/kernel/rdf-engine/ttl-parser.js';
import { N3MetamodelLoader } from '@linked.archi/kernel/metamodel-manager/metamodel-loader.js';
import { ModelIO, type ModelFormat } from '@linked.archi/kernel/import-export/model-io.js';
import { NAMESPACES } from '@linked.archi/kernel/rdf-engine/namespaces.js';

const RDF_TYPE = `<${NAMESPACES.rdf}type>`;
const MODEL = `<${NAMESPACES.arch}Model>`;
const CONFORMS = `<${NAMESPACES.arch}modelConformsToMetamodel>`;
/** An N-Triples line's subject, predicate and object, when the object is an IRI. */
const IRI_TRIPLE = /^<([^>]*)>\s+(<[^>]*>)\s+<([^>]*)>\s*\.?\s*$/;

/**
 * The room's model and the metamodels it declares, from its N-Triples lines, without parsing them all: the first
 * `arch:Model`, as the editor takes it.
 */
export function modelOfLines(lines: readonly string[]): { modelIri?: string; metamodels: string[] } {
  let modelIri: string | undefined;
  const conforms: Array<[string, string]> = [];
  for (const line of lines) {
    const m = IRI_TRIPLE.exec(line);
    if (!m) continue;
    if (!modelIri && m[2] === RDF_TYPE && `<${m[3]}>` === MODEL) modelIri = m[1];
    else if (m[2] === CONFORMS) conforms.push([m[1]!, m[3]!]);
  }
  const metamodels = [...new Set(conforms.filter(([s]) => s === modelIri).map(([, o]) => o))].sort();
  return { ...(modelIri ? { modelIri } : {}), metamodels };
}

/** Writes rooms' models, keeping a store for each set of declared metamodels, those loaded once. */
export class RoomWriter {
  private readonly stores = new Map<string, Promise<OxigraphRdfStore>>();

  /**
   * The room's model, from its N-Triples lines (`<s> <p> <o>`, the final `.` optional), as la-gram writes it:
   * TriG unless another format is asked for. An empty room is an empty text.
   */
  async write(lines: readonly string[], format: ModelFormat = 'trig'): Promise<string> {
    const { modelIri, metamodels } = modelOfLines(lines);
    const store = await this.storeFor(metamodels);
    // From here to the end without a pause: two rooms sharing the store cannot interleave.
    const io = new ModelIO(store);
    io.load(lines.map((line) => (/\.\s*$/.test(line) ? line : `${line} .`)).join('\n'), 'room.nt');
    try {
      return io.serialize(modelIri, { format });
    } finally {
      store.removeQuads(store.getQuads(null, null, null, DataFactory.defaultGraph() as never));
    }
  }

  /** Release the stores. */
  dispose(): void {
    for (const store of this.stores.values()) void store.then((s) => s.dispose?.());
    this.stores.clear();
  }

  /** The core documents and the declared metamodels, as la-gram loads them on opening the model (Req 9.17). */
  private storeFor(metamodels: readonly string[]): Promise<OxigraphRdfStore> {
    const key = metamodels.join(' ');
    let store = this.stores.get(key);
    if (!store) {
      store = (async () => {
        await initOxigraph();
        const created = new OxigraphRdfStore();
        const loader = new N3MetamodelLoader(new N3TtlParser(), created);
        await loader.loadCoreAssets();
        for (const iri of metamodels) {
          try {
            await loader.loadMetamodelByIri(iri);
          } catch {
            // Not in the bundle: its terms are written in full.
          }
        }
        return created;
      })();
      this.stores.set(key, store);
    }
    return store;
  }
}
