/**
 * Advice switched off in validation (Req 6.13; the kernel's KD-20): a shape, or a document whole, left out of what
 * the documentation's example reports; a rule named is passed over.
 */
import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { ObservableRdfStore } from '@linked.archi/kernel/rdf-engine/observable-store.js';
import { createApp, type App } from '../app.js';
import { findingsOf } from '../cli/models.js';

const SHOP = readFileSync(new URL('../../docs-site/examples/shop.ttl', import.meta.url), 'utf8');
const PSH = 'https://meta.linked.archi/archimate4/principle-shapes#';
const SPOF = `${PSH}SinglePointOfFailureShape`;

let app: App;
beforeAll(async () => {
  app = await createApp({ assetMode: 'offline', newModel: false, validation: 'inline', validationDelayMs: 1e9 });
  await app.openModel(SHOP, 'shop.ttl');
}, 60_000);
afterAll(() => {
  app.validation?.dispose();
  (app.components.store as ObservableRdfStore).dispose();
});

const found = () =>
  findingsOf(app)
    .map((f) => `${f.sourceShape.value.split('#').pop()} ${f.focusNode.value.split('/').pop()}`)
    .sort();
const ALL = [
  'CriticalNodeSingleDeploymentShape payments',
  'CriticalNodeSingleDeploymentShape web-shop',
  'ServiceWithoutRealizationShape gift-wrapping',
  'SinglePointOfFailureShape hosting',
];

describe('advice switched off', () => {
  it('lists the documents of advice, by title, each with its shapes; not one of rules only', () => {
    const documents = app.shapeDocuments();
    const principles = documents.find((d) => d.iri === PSH)!;
    expect(principles.title).toBe('Linked.Archi ArchiMate 4.0 Architecture Principle Shapes');
    expect(principles.shapes).toHaveLength(21);
    expect(principles.shapes.find((s) => s.iri === SPOF)).toMatchObject({ label: 'Single Point of Failure', severity: 'Info' });
    expect(documents.some((d) => d.iri === 'https://meta.linked.archi/core-shapes#')).toBe(true);
    // The relationship shapes report Violations only.
    expect(documents.some((d) => d.iri === 'https://meta.linked.archi/archimate4/shapes#')).toBe(false);
  });

  it('leaves out a shape switched off, then a document whole, and validates again', () => {
    expect(found()).toEqual(ALL);
    expect(app.switchedOffCount()).toBe(0);

    app.setShapesSwitchedOff({ shapes: [SPOF] });
    expect(found()).toEqual(ALL.filter((f) => !f.startsWith('SinglePointOfFailureShape')));
    expect(app.switchedOffCount()).toBe(1);
    expect(app.shapesSwitchedOff()).toEqual({ documents: [], shapes: [SPOF] });

    app.setShapesSwitchedOff({ documents: [PSH] });
    expect(found()).toEqual([]);
    expect(app.switchedOffCount()).toBe(21);

    app.setShapesSwitchedOff({});
    expect(found()).toEqual(ALL);
    expect(app.switchedOffCount()).toBe(0);
  });

  it('passes over a rule named, and what is not loaded', () => {
    app.setShapesSwitchedOff({
      shapes: ['https://meta.linked.archi/core-shapes#MultiplicityShape', 'https://example.org/not-loaded#Shape'],
      documents: ['https://meta.linked.archi/archimate4/shapes#'],
    });
    expect(found()).toEqual(ALL);
    expect(app.switchedOffCount()).toBe(0);
    app.setShapesSwitchedOff({});
  });
});
