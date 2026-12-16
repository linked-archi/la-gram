/**
 * Where the History tab parses and compares Git versions (Task 21): on the calling thread as in a worker,
 * the same answers; the last versions parsed kept; one request at a time, one no longer wanted not run; a
 * worker that fails leaves the work to the calling thread; the single-valued rules survive the message.
 * A comparison in short — which concepts changed — is answered the same in each.
 */
import { describe, it, expect } from 'vitest';
import { DataFactory, Store } from 'n3';
import { SingleValued } from '@linked.archi/kernel/rdf-engine/single-valued.js';
import { snapshotOfText } from '@linked.archi/kernel/model-manager/model-merge.js';
import { diffByElement } from '@linked.archi/kernel/model-manager/model-diff.js';
import {
  HistoryEngine,
  InlineHistoryCompare,
  WorkerHistoryCompare,
  createHistoryCompare,
  withRules,
  type HistoryAnswer,
  type HistoryRequest,
  type HistoryWorkerLike,
} from '../history-compare.js';

const PATH = 'models/shop.nt';
const EX = 'https://example.org/m/';
const TYPE = 'http://www.w3.org/1999/02/22-rdf-syntax-ns#type';
const SH = 'http://www.w3.org/ns/shacl#';
const LABEL = 'http://www.w3.org/2004/02/skos/core#prefLabel';
const triple = (s: string, p: string, o: string) => `<${EX}${s}> <${p}> ${o} .`;
const version = (status: string) =>
  [triple('e1', TYPE, `<${EX}Thing>`), triple('e1', LABEL, '"One"@en'), triple('e1', `${EX}status`, `"${status}"`)].join('\n') + '\n';
const V1 = version('draft');
const V2 = version('approved');

/** `ex:status` takes one value on a `Thing`: a shape's `sh:maxCount 1`, for that class only. */
function rules(): SingleValued {
  const { namedNode: n, literal } = DataFactory;
  const store = new Store();
  store.addQuad(n(`${EX}ThingShape`), n(`${SH}targetClass`), n(`${EX}Thing`));
  store.addQuad(n(`${EX}ThingShape`), n(`${SH}property`), n(`${EX}statusShape`));
  store.addQuad(n(`${EX}statusShape`), n(`${SH}path`), n(`${EX}status`));
  store.addQuad(n(`${EX}statusShape`), n(`${SH}maxCount`), literal('1', n('http://www.w3.org/2001/XMLSchema#integer')));
  return SingleValued.from(store as never);
}

describe('parsing and comparing versions', () => {
  it('on the calling thread: a version’s snapshot, nothing where the file was not, two compared by element', async () => {
    const compare = createHistoryCompare();
    expect(compare.where).toBe('inline');
    expect(await compare.snapshot({ text: V1, path: PATH })).toEqual(snapshotOfText(V1, PATH));
    expect(await compare.snapshot({ text: null, path: PATH })).toEqual([]);
    const diff = await compare.diff({ text: V1, path: PATH }, { text: V2, path: PATH }, { singleValued: rules() });
    expect(diff).toEqual(diffByElement(snapshotOfText(V1, PATH), snapshotOfText(V2, PATH), { singleValued: rules() }));
    expect(diff.changes[0]?.values).toEqual([{ predicate: `${EX}status`, from: ['"draft"'], to: ['"approved"'] }]);
  });

  it('a request no longer wanted is not run', async () => {
    const controller = new AbortController();
    controller.abort();
    await expect(new InlineHistoryCompare().snapshot({ text: V1, path: PATH }, controller.signal)).rejects.toThrow();
  });

  it('the last versions parsed are kept by key', () => {
    const engine = new HistoryEngine();
    const first = engine.snapshot({ key: 'c1', text: V1, path: PATH });
    expect(engine.snapshot({ key: 'c1', text: V1, path: PATH })).toBe(first);
    expect(engine.snapshot({ text: V1, path: PATH })).not.toBe(first);
    for (const key of ['c2', 'c3', 'c4', 'c5']) engine.snapshot({ key, text: V2, path: PATH });
    expect(engine.snapshot({ key: 'c1', text: V1, path: PATH })).not.toBe(first);
  });

  it('the single-valued rules survive a message: copied, as a worker gets them, they compare alike', () => {
    const options = { singleValued: rules(), language: 'en' };
    const copied = structuredClone(options);
    expect(copied.singleValued).not.toBeInstanceOf(SingleValued);
    const engine = new HistoryEngine();
    const direct = engine.diff({ text: V1, path: PATH }, { text: V2, path: PATH }, options);
    expect(engine.diff({ text: V1, path: PATH }, { text: V2, path: PATH }, copied)).toEqual(direct);
    expect(withRules(options)).toBe(options);
    // Without them, the status is a value removed and one added, not one changed.
    expect(engine.diff({ text: V1, path: PATH }, { text: V2, path: PATH }, {}).changes[0]?.values).toEqual([]);
  });

  it('an error is answered, not thrown', () => {
    const answer = new HistoryEngine().answer({ type: 'snapshot', id: 7, version: { text: '<broken', path: PATH } });
    expect(answer).toMatchObject({ type: 'error', id: 7 });
    expect(new HistoryEngine().answer({ type: 'changed', id: 8, from: { text: '<broken', path: PATH }, to: { text: V1, path: PATH } })).toMatchObject({
      type: 'error',
      id: 8,
    });
  });

  it('two versions compared in short: the concepts that changed, each with how; none where nothing did', async () => {
    const compare = createHistoryCompare();
    const changed = { concepts: [{ subject: `${EX}e1`, kind: 'element', status: 'changed' }] };
    expect(await compare.changed({ text: V1, path: PATH }, { text: V2, path: PATH })).toEqual(changed);
    expect(await compare.changed({ text: null, path: PATH }, { text: V1, path: PATH })).toEqual({
      concepts: [{ subject: `${EX}e1`, kind: 'element', status: 'added' }],
    });
    expect(await compare.changed({ text: V1, path: PATH }, { text: V1, path: PATH })).toEqual({ concepts: [] });
    const controller = new AbortController();
    controller.abort();
    await expect(compare.changed({ text: V1, path: PATH }, { text: V2, path: PATH }, controller.signal)).rejects.toThrow();
  });
});

/** A worker that answers when told: what was posted, and the engine's answer to it. */
function fakeWorker() {
  const posted: HistoryRequest[] = [];
  const engine = new HistoryEngine();
  const worker: HistoryWorkerLike = {
    postMessage: (message) => posted.push(structuredClone(message)),
    onmessage: null,
    onerror: null,
    terminate: () => undefined,
  };
  const answer = (index: number, override?: Partial<HistoryAnswer>) =>
    worker.onmessage?.({ data: { ...engine.answer(posted[index]!), ...override } as HistoryAnswer });
  return { worker, posted, answer };
}

describe('in a worker', () => {
  it('one request at a time, answered in turn; the rules copied as a message copies them', async () => {
    const { worker, posted, answer } = fakeWorker();
    const compare = new WorkerHistoryCompare(worker);
    const snapshot = compare.snapshot({ key: 'c1', text: V1, path: PATH });
    const diff = compare.diff({ key: 'c1', text: V1, path: PATH }, { key: 'c2', text: V2, path: PATH }, { singleValued: rules() });
    expect(posted.map((r) => r.type)).toEqual(['snapshot']);
    answer(0);
    expect(await snapshot).toEqual(snapshotOfText(V1, PATH));
    expect(posted.map((r) => r.type)).toEqual(['snapshot', 'diff']);
    answer(1);
    expect((await diff).changes[0]?.values).toEqual([{ predicate: `${EX}status`, from: ['"draft"'], to: ['"approved"'] }]);
  });

  it('a request no longer wanted is not posted; an answer to another is ignored; an error is thrown to its caller', async () => {
    const { worker, posted, answer } = fakeWorker();
    const compare = new WorkerHistoryCompare(worker);
    const first = compare.snapshot({ text: V1, path: PATH });
    const controller = new AbortController();
    const dropped = compare.snapshot({ text: V2, path: PATH }, controller.signal);
    const last = compare.snapshot({ text: '<broken', path: PATH });
    controller.abort();
    answer(0, { id: 99 });
    expect(posted).toHaveLength(1);
    answer(0);
    await first;
    await expect(dropped).rejects.toMatchObject({ name: 'AbortError' });
    expect(posted).toHaveLength(2);
    answer(1);
    await expect(last).rejects.toThrow();
  });

  it('a worker that fails: what it was given, and what comes after, runs on the calling thread', async () => {
    const { worker, posted } = fakeWorker();
    const compare = new WorkerHistoryCompare(worker);
    const running = compare.snapshot({ text: V1, path: PATH });
    const queued = compare.snapshot({ text: V2, path: PATH });
    worker.onerror?.({ message: 'boom' });
    expect(await running).toEqual(snapshotOfText(V1, PATH));
    expect(await queued).toEqual(snapshotOfText(V2, PATH));
    expect(await compare.snapshot({ text: V1, path: PATH })).toEqual(snapshotOfText(V1, PATH));
    expect(posted).toHaveLength(1);
  });

  it('a comparison in short: asked of the worker, answered as on the calling thread; from the calling thread where the worker failed', async () => {
    const { worker, posted, answer } = fakeWorker();
    const compare = new WorkerHistoryCompare(worker);
    const changed = compare.changed({ key: 'c1', text: V1, path: PATH }, { key: 'c2', text: V2, path: PATH });
    expect(posted.map((r) => r.type)).toEqual(['changed']);
    answer(0);
    const inline = await new InlineHistoryCompare().changed({ text: V1, path: PATH }, { text: V2, path: PATH });
    expect(await changed).toEqual(inline);
    // An answer of another kind is not taken for it.
    const wrong = compare.changed({ key: 'c1', text: V1, path: PATH }, { key: 'c2', text: V2, path: PATH });
    worker.onmessage?.({ data: { type: 'snapshot', id: posted[1]!.id, snapshot: [] } });
    await expect(wrong).rejects.toThrow('The history worker answered something else.');
    const lost = compare.changed({ text: V1, path: PATH }, { text: V2, path: PATH });
    worker.onerror?.({ message: 'boom' });
    expect(await lost).toEqual(inline);
    expect(await compare.changed({ text: V1, path: PATH }, { text: V2, path: PATH })).toEqual(inline);
  });

  it('made where there is a worker to make', () => {
    const { worker } = fakeWorker();
    expect(createHistoryCompare({ createWorker: () => worker }).where).toBe('worker');
    expect(createHistoryCompare({ inline: true, createWorker: () => worker }).where).toBe('inline');
  });
});
