// @vitest-environment jsdom
/**
 * The ArchiMate 4 draft of the exchange format is a test feature (AX4-2): with its module off, a file of the draft is
 * not imported and an ArchiMate 4 model not exported — saying how to switch it on where the module is offered, and
 * nothing of the draft where it is not; on, a file of the draft is an ArchiMate 4 model, exported back in the draft.
 */

import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  ARCHIMATE4_EXCHANGE_OFF,
  ARCHIMATE_EXPORT_ONLY,
  ARCHIMATE_EXPORT_ONLY_3_OR_4,
  EXCHANGE_VERSION_NOT_READ,
  createApp,
} from '../app.js';
import { ARCHIMATE3_METAMODEL, ARCHIMATE4_METAMODEL, EXCHANGE4_XMLNS } from '../import-export/exchange-versions.js';

const fixture = (name: string) => readFileSync(join(__dirname, 'fixtures', name), 'utf8');

describe('the ArchiMate 4 exchange (draft) module (AX4-2)', () => {
  it('not offered: a file of the draft is not imported, and an ArchiMate 4 model not exported, saying nothing of the draft', async () => {
    const app = await createApp();
    expect(app.archimate4ExchangeOn()).toBe(false);
    await expect(app.importArchiMate(fixture('archimate4-roundtrip.xml'), 'parcels.xml')).rejects.toThrow(EXCHANGE_VERSION_NOT_READ);
    app.session.newModel({ label: 'Parcels', metamodelIris: [ARCHIMATE4_METAMODEL] });
    expect(app.archimateExportProblem()).toBe(ARCHIMATE_EXPORT_ONLY);
  });

  it('offered and off: a file of the draft is not imported, saying how to switch it on', async () => {
    const app = await createApp();
    app.setArchimate4ExchangeOffered(true);
    await expect(app.importArchiMate(fixture('archimate4-roundtrip.xml'), 'parcels.xml')).rejects.toThrow(ARCHIMATE4_EXCHANGE_OFF);
    // A 3.x file is imported as before.
    await app.importArchiMate(fixture('archimate-roundtrip.xml'), 'shop.xml');
    expect(app.session.metamodelIris()).toEqual([ARCHIMATE3_METAMODEL]);
    expect(app.archimateExportProblem()).toBeUndefined();
  });

  it('on: a file of the draft is an ArchiMate 4 model, exported in the draft; off again, its export says how to switch it on', async () => {
    const app = await createApp();
    app.setArchimate4Exchange(true);
    const report = await app.importArchiMate(fixture('archimate4-roundtrip.xml'), 'parcels.xml');
    expect(report).toMatchObject({ elementCount: 45, relationshipCount: 19, viewCount: 2, unrecognizedTypes: [], profileCount: 2 });
    expect(app.session.metamodelIris()).toEqual([ARCHIMATE4_METAMODEL]);
    expect(app.archimateExportProblem()).toBeUndefined();

    const exported = app.exportArchiMate();
    expect(exported.fileName).toBe('Parcel-delivery.xml');
    expect(new DOMParser().parseFromString(exported.text, 'application/xml').documentElement.namespaceURI).toBe(EXCHANGE4_XMLNS);

    app.setArchimate4ExchangeOffered(true);
    app.setArchimate4Exchange(false);
    expect(app.archimateExportProblem()).toBe(ARCHIMATE4_EXCHANGE_OFF);
    expect(() => app.exportArchiMate()).toThrow(ARCHIMATE4_EXCHANGE_OFF);
    // Not offered, an ArchiMate 4 model is one of another metamodel.
    app.setArchimate4ExchangeOffered(false);
    expect(app.archimateExportProblem()).toBe(ARCHIMATE_EXPORT_ONLY);
  });

  it('a model of another metamodel is not exported: the message names ArchiMate 4 with the module on', async () => {
    const app = await createApp();
    app.session.newModel({ label: 'Other', metamodelIris: [] });
    expect(app.archimateExportProblem()).toBe(ARCHIMATE_EXPORT_ONLY);
    app.setArchimate4Exchange(true);
    expect(app.archimateExportProblem()).toBe(ARCHIMATE_EXPORT_ONLY_3_OR_4);
  });
});
