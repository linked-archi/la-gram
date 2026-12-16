/**
 * What a commit changed, in short, and kept (Req 18.33): the concepts of a comparison by element, each with
 * how it changed and the record of its edit, whatever rules and language the comparison was made with; kept
 * by host, repository, file and commit, a record in another form or a damaged one read as none.
 */
import { describe, it, expect } from 'vitest';
import { diffByElement } from '@linked.archi/kernel/model-manager/model-diff.js';
import { SingleValued } from '@linked.archi/kernel/rdf-engine/single-valued.js';
import { CHANGES_FORMAT, CommitChangesKept, changesOf, createCommitChanges, type CommitChanges } from '../commit-changes.js';
import { createVersionTexts, type VersionAt } from '../version-texts.js';

const EX = 'https://example.org/m/';
const TYPE = 'http://www.w3.org/1999/02/22-rdf-syntax-ns#type';
const LABEL = 'http://www.w3.org/2004/02/skos/core#prefLabel';
const ARCH = 'https://meta.linked.archi/core#';
const PROV = 'http://www.w3.org/ns/prov#';
const SCHEMA = 'https://schema.org/';
const t = (s: string, p: string, o: string) => `<${EX}${s}> <${p}> ${o} .`;

/** An element, as a model has one: typed, in its model, named. */
const element = (id: string, name: string) => [t(id, TYPE, `<${ARCH}Element>`), t(id, `${ARCH}inModel`, `<${EX}model>`), t(id, LABEL, `"${name}"@en`)];
/** The record of an element's last edit: when, the activity, who. */
const edited = (id: string, activity: string, at: string, by: string) => [
  t(id, `${PROV}wasGeneratedBy`, `<${EX}${activity}>`),
  t(id, `${PROV}generatedAtTime`, `"${at}"^^<http://www.w3.org/2001/XMLSchema#dateTime>`),
  t(activity, TYPE, `<${PROV}Activity>`),
  t(activity, `${PROV}wasAssociatedWith`, `<${EX}${by}>`),
  t(by, TYPE, `<${PROV}Person>`),
  t(by, `${SCHEMA}name`, `"${by}"`),
];

const BEFORE = [...element('clerk', 'Clerk'), ...element('till', 'Till'), ...element('old', 'Old')].sort();
const AFTER = [...element('clerk', 'Sales clerk'), ...edited('clerk', 'edit-1', '2026-12-01T09:00:00Z', 'ada'), ...element('till', 'Till'), ...element('shop', 'Shop')].sort();

const at = (commit: string, host = 'github.com'): VersionAt => ({ host, repository: 'acme/arch', path: 'models/shop.ttl', commit });

describe('what a commit changed, in short', () => {
  it('the concepts that changed, each with how and the record of its edit; what only records an edit is no change', () => {
    const changes = changesOf(diffByElement(BEFORE, AFTER));
    // In the comparison's order: by kind, then by name.
    expect(changes.concepts).toEqual([
      { subject: `${EX}old`, kind: 'element', status: 'removed' },
      { subject: `${EX}clerk`, kind: 'element', status: 'changed', edit: { at: '2026-12-01T09:00:00Z', by: 'ada' } },
      { subject: `${EX}shop`, kind: 'element', status: 'added' },
    ]);
    // Only the record of an edit differs: no concept changed.
    const stamped = [...BEFORE, ...edited('till', 'edit-2', '2026-12-02T09:00:00Z', 'ada')].sort();
    expect(changesOf(diffByElement(BEFORE, stamped))).toEqual({ concepts: [] });
  });

  it('what has no IRI is not recorded: a blank node is not the same node in two versions', () => {
    const list = (node: string) => [`<${EX}folder> <${SCHEMA}itemListElement> _:${node} .`, `_:${node} <${SCHEMA}item> <${EX}clerk> .`];
    const diff = diffByElement([...BEFORE, ...list('b0_1')].sort(), [...BEFORE, ...list('b1_1')].sort());
    expect(diff.changes.map((c) => c.subject).sort()).toEqual(['_:b0_1', '_:b1_1', `${EX}folder`]);
    expect(changesOf(diff).concepts.map((c) => c.subject)).toEqual([`${EX}folder`]);
  });

  it('the same whichever rules and language the comparison was made with', () => {
    const plain = changesOf(diffByElement(BEFORE, AFTER));
    expect(changesOf(diffByElement(BEFORE, AFTER, { language: 'bg', singleValued: SingleValued.builtIn() }))).toEqual(plain);
    expect(JSON.parse(JSON.stringify(plain))).toEqual(plain);
  });
});

describe('commits’ records, kept', () => {
  const record: CommitChanges = { concepts: [{ subject: `${EX}clerk`, kind: 'element', status: 'changed', edit: { by: 'ada' } }] };

  it('a commit’s record, by host, repository, file and commit; none where none is kept; forgotten with its host', async () => {
    const kept = createCommitChanges('changes-test');
    await kept.put(at('c1'), record, false);
    await kept.put(at('c2'), { concepts: [] }, true);
    await kept.put(at('c1', 'gitlab.example.org'), record, true);
    expect(await kept.get(at('c1'), true)).toEqual(record);
    expect(await kept.get(at('c2'), false)).toEqual({ concepts: [] });
    expect(await kept.get(at('c3'), true)).toBeUndefined();
    await kept.forget('GitHub.com');
    expect(await kept.get(at('c1'), true)).toBeUndefined();
    expect(await kept.get(at('c1', 'gitlab.example.org'), true)).toEqual(record);
  });

  it('a record kept in another form, or one that is not a record, is none: worked out again', async () => {
    const texts = createVersionTexts('changes-test', false);
    const kept = new CommitChangesKept(texts);
    await texts.put(at('older'), JSON.stringify({ format: CHANGES_FORMAT + 1, concepts: record.concepts }), false);
    await texts.put(at('none'), JSON.stringify({ concepts: record.concepts }), false);
    await texts.put(at('broken'), '{ "format": 1, "concepts": [', false);
    await texts.put(at('shape'), JSON.stringify({ format: CHANGES_FORMAT, concepts: 'all' }), false);
    await texts.put(at('absent'), null, false);
    for (const commit of ['older', 'none', 'broken', 'shape', 'absent']) expect(await kept.get(at(commit), true)).toBeUndefined();
    await kept.put(at('older'), record, false);
    expect(await kept.get(at('older'), true)).toEqual(record);
    expect(JSON.parse((await texts.get(at('older'), true)) as string)).toEqual({ format: CHANGES_FORMAT, concepts: record.concepts });
  });
});
