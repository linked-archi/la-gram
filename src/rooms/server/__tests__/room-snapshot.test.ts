import { describe, it, expect, afterAll } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { DataFactory, Parser, Writer } from 'n3';
import { modelOfLines, RoomWriter } from '../room-snapshot.js';
import { asLaGramWrites } from '../../../cli/models.js';

const ROOT = join(__dirname, '..', '..', '..', '..');
/** A model file's triples as the collaboration server keeps a room: N-Triples lines, sorted, without their `.` — a room has no graphs. */
function linesOf(text: string, format = 'text/turtle'): string[] {
  const writer = new Writer({ format: 'N-Triples' });
  for (const q of new Parser({ format }).parse(text)) writer.addQuad(DataFactory.quad(q.subject, q.predicate, q.object));
  let out = '';
  writer.end((_err, result) => (out = result));
  return out.split('\n').filter(Boolean).map((line) => line.replace(/\s*\.\s*$/, '')).sort();
}

const writer = new RoomWriter();
afterAll(() => writer.dispose());

describe('a collaboration room written as la-gram writes a model (Req 9.9; key design decision 69)', () => {
  const shop = readFileSync(join(ROOT, 'docs-site', 'examples', 'shop.ttl'), 'utf8');

  it('writes TriG exactly as la-gram writes the model: what la-gram-git check asks of a file in Git', async () => {
    const trig = await writer.write(linesOf(shop));
    expect(trig).toBe((await asLaGramWrites(shop, 'shop.trig')).text);
    // In the model's graphs, by their prefix.
    for (const graph of ['model', 'semantic', 'views']) expect(trig).toContain(`mg:${graph} {`);
  }, 60_000);

  it('writes Turtle when asked, as la-gram writes that too', async () => {
    expect(await writer.write(linesOf(shop), 'turtle')).toBe((await asLaGramWrites(shop, 'shop.ttl')).text);
  }, 60_000);

  it('writes a converted model’s folders and former IRI in the graphs the converter put them in', async () => {
    const converted = readFileSync(join(ROOT, 'src', '__tests__', 'fixtures', 'converters', 'archimate-payment-platform.trig'), 'utf8');
    const trig = await writer.write(linesOf(converted, 'application/trig'));
    const graphOf = (predicate: string) =>
      new Parser({ format: 'application/trig' })
        .parse(trig)
        .filter((q) => q.predicate.value === predicate)
        .map((q) => q.graph.value.replace(/^.*\/graph\//, ''));
    expect(new Set(graphOf('https://schema.org/itemListElement'))).toEqual(new Set(['model']));
    expect(graphOf('http://purl.org/dc/terms/isReplacedBy')).toEqual(['provenance']);
  }, 60_000);

  it('writes an empty room as an empty text', async () => {
    expect(await writer.write([])).toBe('');
  });

  it('reads the model and the metamodels it declares from the lines alone', () => {
    const lines = linesOf(shop);
    const { modelIri, metamodels } = modelOfLines(lines);
    expect(modelIri).toBe('https://example.org/acme/shop/model');
    expect(metamodels).toEqual(['https://meta.linked.archi/archimate4/metamodel#ArchiMate4']);
    // Another resource's conformance is not the model's.
    const other = '<https://example.org/other> <https://meta.linked.archi/core#modelConformsToMetamodel> <https://example.org/mm>';
    expect(modelOfLines([...lines, other]).metamodels).toEqual(metamodels);
    expect(modelOfLines([])).toEqual({ metamodels: [] });
  });
});
