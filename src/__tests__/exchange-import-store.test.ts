// @vitest-environment jsdom
/**
 * An ArchiMate exchange file imported is one change to the store, written to the store's copy alone: Oxigraph is
 * given the model when SPARQL asks (key design decision 75; the kernel's KD-28). Written quad by quad, a file of
 * 3 484 elements held the page for 8 of the 12 s its import took, and the validation worker was posted a message a
 * write: 137 000 of them.
 */

import { describe, it, expect, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createApp } from '../app.js';
import type { ObservableRdfStore } from '@linked.archi/kernel/rdf-engine/observable-store.js';
import { modelQuads } from '@linked.archi/kernel/model-manager/model-queries.js';

const fixture = (name: string) => readFileSync(join(__dirname, 'fixtures', 'converters', name), 'utf8');

describe('an exchange file imported', () => {
  it('is one change, and reaches Oxigraph only when SPARQL asks, whole', async () => {
    const app = await createApp();
    const store = app.components.store as ObservableRdfStore;
    const changes: number[] = [];
    store.subscribe((change) => changes.push(change.added.length));
    const written = vi.spyOn(store.inner, 'addQuads');

    await app.importArchiMate(fixture('archimate-folders.xml'), 'archimate-folders.xml');

    // The file's statements in one change, not a change a write — each of a few statements; before it, the new model
    // the file is imported into.
    expect(changes.filter((added) => added > 20), JSON.stringify(changes)).toHaveLength(1);
    expect(changes.length, JSON.stringify(changes)).toBeLessThan(10);
    // Of the model, Oxigraph was given the new model's few statements, and none of the file's (the metamodel the
    // import loads goes into graphs of its own).
    const model = written.mock.calls.flatMap(([quads]) => quads.filter((q) => q.graph.termType === 'DefaultGraph'));
    expect(model.length).toBeLessThan(20);
    expect(store.behind).toBe(true);

    // SPARQL over the model sees all of it.
    const size = modelQuads(store).length;
    const rows = store.query('SELECT (COUNT(*) AS ?n) WHERE { ?s ?p ?o }');
    expect(rows.type === 'bindings' ? Number((rows.results[0] as Record<string, { value: string }>)['n']!.value) : NaN).toBe(size);
    expect(store.behind).toBe(false);
  });
});
