/**
 * The benchmark's generated model (`scripts/bench-model.mjs`, Task 22) is a model
 * la-gram opens as it writes one — and validation finds in it exactly the
 * faults planted, so that the benchmark's findings mean the same each time.
 */
import { describe, it, expect } from 'vitest';
import { createApp } from '../app.js';
import type { ValidationResult } from '@linked.archi/kernel/rdf-engine/interfaces.js';
import { IRI, nn } from '@linked.archi/kernel/model-manager/vocabulary.js';
// @ts-expect-error — a build script, plain JavaScript without types.
import { generateModel, NOT_PERMITTED_EVERY, UNNAMED_EVERY } from '../../scripts/bench-model.mjs';

describe('the benchmark model', () => {
  it('is the same for the same options, about as large as asked', () => {
    const a = generateModel({ triples: 20000, seed: 3 });
    expect(generateModel({ triples: 20000, seed: 3 }).text).toBe(a.text);
    expect(generateModel({ triples: 20000, seed: 4 }).text).not.toBe(a.text);
    expect(a.triples).toBeGreaterThan(18000);
    expect(a.triples).toBeLessThan(22000);
  });

  it('opens with its elements, relationships and views; validation finds the faults planted and no others', async () => {
    const model = generateModel({ elements: 1000 });
    expect(model).toMatchObject({ elements: 1000, relationships: 2000, views: 25 });
    expect(model.faults.unnamed).toHaveLength(Math.floor(1000 / UNNAMED_EVERY));
    expect(model.faults.notPermitted).toHaveLength(Math.floor(2000 / NOT_PERMITTED_EVERY));

    const app = await createApp({ assetMode: 'offline', validationDelayMs: 1e9, validation: 'inline' });
    const opened = await app.openModel(model.text, 'bench.ttl');
    expect(opened.missingMetamodels).toEqual([]);
    expect(app.components.viewManager.getViews()).toHaveLength(25);
    const view = app.components.viewManager.getViews().find((v) => v.label === 'View 0');
    expect(app.components.viewManager.getNodes(view!.iri)).toHaveLength(44);
    expect(app.components.viewManager.getLinks(view!.iri).length).toBeGreaterThan(40);

    let results: ValidationResult[] = [];
    app.components.eventBus.on('validation-updated', (e) => (results = (e.detail as { results: ValidationResult[] }).results));
    app.runValidation();
    // The SPARQL-based constraints find what the generator does not plant (meta's rules and tables differ): apart, below.
    const byRules = (r: ValidationResult) => r.sourceConstraintComponent?.value === 'http://www.w3.org/ns/shacl#SPARQLConstraintComponent';
    const violations = results.filter((r) => r.severity === 'Violation' && !byRules(r)).map((r) => r.focusNode.value).sort();
    // The unnamed element; each relationship not permitted, and its direct triple's source.
    const planted = [
      ...model.faults.unnamed,
      ...model.faults.notPermitted.flatMap((f: { relationship: string; source: string }) => [f.relationship, f.source]),
    ];
    expect(violations).toEqual(planted.sort());
    // Every view lacks a viewpoint: a warning.
    expect(results.filter((r) => r.severity === 'Warning' && !byRules(r))).toHaveLength(25);
    // Every reference is to something the model has.
    expect(results.filter((r) => r.sourceShape.value === '')).toEqual([]);
    expect(results.some(byRules)).toBe(true);
  }, 120_000);

  it('with nesting, draws that share of each view\'s other nodes inside its Location, and validation finds the same', async () => {
    const validated = async (text: string) => {
      const app = await createApp({ assetMode: 'offline', validationDelayMs: 1e9, validation: 'inline' });
      await app.openModel(text, 'bench.ttl');
      let results: ValidationResult[] = [];
      app.components.eventBus.on('validation-updated', (e) => (results = (e.detail as { results: ValidationResult[] }).results));
      app.runValidation();
      // A property shape is a blank node, labelled anew by each app: by its constraint and path instead.
      const shape = (r: ValidationResult) =>
        r.sourceShape.value.includes(':') ? r.sourceShape.value : `${r.sourceConstraintComponent?.value} ${r.resultPath?.value}`;
      return { app, findings: results.map((r) => `${shape(r)} ${r.focusNode.value} ${r.severity}`).sort() };
    };
    const plain = generateModel({ elements: 1000 });
    const model = generateModel({ elements: 1000, nesting: 0.5 });
    // A triple for each node drawn inside another; nothing else changes.
    expect(model.triples).toBe(plain.triples + model.nested);
    expect(model.text).not.toBe(plain.text);

    const { app, findings } = await validated(model.text);
    const view = app.components.viewManager.getViews().find((v) => v.label === 'View 0');
    const nodes = app.components.viewManager.getNodes(view!.iri);
    const inside = nodes.filter((n) => n.parentNodeIri);
    // Half of the 43 nodes besides the container, rounded down.
    expect(inside).toHaveLength(21);
    const container = nodes.find((n) => n.nodeIri === inside[0]!.parentNodeIri)!;
    expect(app.components.store.getQuads(nn(container.elementIri), nn(IRI.rdfType)).map((q) => q.object.value)).toContain(
      'https://meta.linked.archi/archimate4/onto#Location',
    );
    const box = container.bounds;
    for (const n of inside) {
      expect(n.parentNodeIri).toBe(container.nodeIri);
      expect(n.bounds.x).toBeGreaterThanOrEqual(box.x);
      expect(n.bounds.y).toBeGreaterThanOrEqual(box.y);
      expect(n.bounds.x + n.bounds.width).toBeLessThanOrEqual(box.x + box.width);
      expect(n.bounds.y + n.bounds.height).toBeLessThanOrEqual(box.y + box.height);
    }
    // No node outside the container overlaps it.
    for (const n of nodes.filter((n) => !n.parentNodeIri && n !== container)) expect(n.bounds.x).toBeGreaterThan(box.x + box.width);
    // Every nested node is in its container's view, and none in itself: what validation finds is what it finds without.
    expect(findings).toEqual((await validated(plain.text)).findings);
  }, 120_000);
});
