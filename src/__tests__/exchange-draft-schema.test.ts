// @vitest-environment jsdom
/**
 * An ArchiMate 4 model's export, checked against the schemas of the draft ArchiMate 4 exchange format (AX4-15). The
 * draft changes and its schemas are not in the repository: each part runs where a folder that holds a set of them is
 * named to it, and is skipped everywhere else.
 *
 *     LA_GRAM_DRAFT_SCHEMAS=<the folder of the draft's schemas> \
 *     LA_GRAM_DRAFT_SCHEMAS_INCREMENTAL=<the folder of its incremental set> \
 *     npx vitest run src/__tests__/exchange-draft-schema.test.ts
 *
 * - **The draft's schemas.** Every export validates, but for what is the draft's own to settle ({@link DRAFTS_OWN}):
 *   an error anywhere else fails the test, and the export without those validates.
 * - **Its incremental set**, the published 3.1 schemas with ArchiMate 4's types and multiplicities, and no place
 *   for profiles or for what the draft adds to a view. An export validates against it exactly when it holds nothing
 *   beyond the published schemas (`beyondTheSchema`), as a 3.x export names its schema exactly then (AX-26).
 *
 * Nothing here says what a schema's text is: the expectations are of the export.
 */

import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createApp } from '../app.js';
import { beyondTheSchema } from '../import-export/archimate-exporter.js';
import { parseArchiMateExchange } from '../import-export/archimate-importer.js';
import { EXCHANGE4_XMLNS } from '../import-export/exchange-versions.js';
import { schemaSetErrors } from '../import-export/__tests__/exchange-schema.js';

const FULL = process.env.LA_GRAM_DRAFT_SCHEMAS;
const INCREMENTAL = process.env.LA_GRAM_DRAFT_SCHEMAS_INCREMENTAL;

const fixture = (name: string) => readFileSync(join(__dirname, 'fixtures', name), 'utf8');
/**
 * The documentation's example, an ArchiMate 4.0 model made in la-gram, one of its relationships given how many at each
 * end, the model a version and a title in Dublin Core's element (AX-32), and a viewpoint of its own that a view
 * conforms to (AX-34).
 */
const SHOP =
  readFileSync(join(__dirname, '..', '..', 'docs-site', 'examples', 'shop.ttl'), 'utf8') +
  '\n<https://example.org/acme/shop/card-payment-serves-web-shop> <https://meta.linked.archi/archimate4/onto#sourceMultiplicity> "1"; <https://meta.linked.archi/archimate4/onto#targetMultiplicity> "*".\n' +
  '<https://example.org/acme/shop/model> <http://www.w3.org/2002/07/owl#versionInfo> "1.0"; <http://purl.org/dc/elements/1.1/title> "The shop".\n' +
  '<https://example.org/acme/shop/viewpoint/money-flow> a <https://meta.linked.archi/core#Viewpoint>; <http://www.w3.org/2004/02/skos/core#prefLabel> "Payments"@en; ' +
  '<https://meta.linked.archi/core#viewpointHasPurpose> <https://meta.linked.archi/archimate4/viewpoints#Informing>; ' +
  '<https://meta.linked.archi/core#includesConcept> <https://meta.linked.archi/archimate4/onto#ApplicationComponent>, <https://meta.linked.archi/archimate4/onto#Serving>.\n' +
  '<https://example.org/acme/shop/view-payments> a <https://meta.linked.archi/core#Diagram>, <https://meta.linked.archi/core#View>; <http://www.w3.org/2004/02/skos/core#prefLabel> "Payments"@en; ' +
  '<https://meta.linked.archi/core#inModel> <https://example.org/acme/shop/model>; <https://meta.linked.archi/core#viewConformsToViewpoint> <https://example.org/acme/shop/viewpoint/money-flow>.\n';

/** The ArchiMate 4 models exported: one made in la-gram, and each file of the draft imported. */
const MODELS: Record<string, () => Promise<string>> = {
  'a model made in la-gram': async () => {
    const app = await createApp({ assetMode: 'offline', validate: false });
    app.setArchimate4Exchange(true);
    await app.openModel(SHOP, 'shop.ttl');
    return app.exportArchiMate().text;
  },
  ...Object.fromEntries(
    ['archimate4-roundtrip.xml', 'archimate4-content.xml'].map((name) => [
      `${name}, imported`,
      async () => {
        const app = await createApp({ assetMode: 'offline', validate: false });
        app.setArchimate4Exchange(true);
        await app.importArchiMate(fixture(name), name);
        return app.exportArchiMate().text;
      },
    ]),
  ),
};

/**
 * What is the draft's own to settle, each as where an error of it stands: how many at an end of a relationship, in the
 * forms `n..m` and `n..*` that the draft describes (AX4-5), and the value a property definition starts with, which a
 * file of the draft holds (AX-24).
 */
const DRAFTS_OWN = ['defaultValue', 'relationship sourceMultiplicity', 'relationship targetMultiplicity'];

/** Where an error stands: its element, with its attribute where it is of one. */
function placeOf(error: string): string {
  const [, element, attribute] = /^Element '([^']+)'(?:, attribute '([^']+)')?/.exec(error) ?? [];
  return [element ?? error, ...(attribute ? [attribute] : [])].join(' ');
}

/** An export without what is the draft's own: no range of how many at an end, no value a definition starts with. */
function withoutTheDraftsOwn(xml: string): string {
  const doc = new DOMParser().parseFromString(xml, 'application/xml');
  for (const relationship of [...doc.getElementsByTagNameNS(EXCHANGE4_XMLNS, 'relationship')]) {
    for (const name of ['sourceMultiplicity', 'targetMultiplicity']) {
      if (relationship.getAttribute(name)?.includes('..')) relationship.removeAttribute(name);
    }
  }
  for (const value of [...doc.getElementsByTagNameNS(EXCHANGE4_XMLNS, 'defaultValue')]) value.remove();
  return new XMLSerializer().serializeToString(doc);
}

describe.skipIf(!FULL)('an ArchiMate 4 model’s export, against the draft’s schemas (AX4-15)', () => {
  for (const [name, exportOf] of Object.entries(MODELS)) {
    it(`validates for ${name}, but for what is the draft’s own to settle`, async () => {
      const exported = await exportOf();
      expect(new DOMParser().parseFromString(exported, 'application/xml').documentElement.namespaceURI).toBe(EXCHANGE4_XMLNS);
      const errors = await schemaSetErrors(FULL!, exported);
      expect([...new Set(errors.map(placeOf))].filter((place) => !DRAFTS_OWN.includes(place))).toEqual([]);
      expect(await schemaSetErrors(FULL!, withoutTheDraftsOwn(exported))).toEqual([]);
    }, 60_000);
  }

  it('finds what the schemas do not declare', async () => {
    const exported = await MODELS['a model made in la-gram']!();
    const coloured = exported.replace('<element ', '<element colour="red" ');
    expect(coloured).not.toBe(exported);
    expect((await schemaSetErrors(FULL!, coloured)).map(placeOf)).toEqual(['element colour']);
  }, 60_000);
});

describe.skipIf(!INCREMENTAL)('an ArchiMate 4 model’s export, against the draft’s incremental set (AX4-15)', () => {
  for (const [name, exportOf] of Object.entries(MODELS)) {
    it(`validates for ${name} exactly when it holds nothing beyond the published schemas`, async () => {
      const exported = await exportOf();
      const errors = await schemaSetErrors(INCREMENTAL!, exported);
      expect(errors.length === 0, errors.join('\n')).toBe(!beyondTheSchema(parseArchiMateExchange(exported)));
    }, 60_000);
  }

  it('holds a model made in la-gram, with how many at each end of a relationship, its version, its metadata and a viewpoint of its own', async () => {
    const exported = await MODELS['a model made in la-gram']!();
    expect(exported).toContain('sourceMultiplicity="1"');
    expect(exported).toContain('targetMultiplicity="*"');
    expect(exported).toContain(' version="1.0"');
    expect(exported).toContain('<dc:title>The shop</dc:title>');
    // Its own viewpoint, defined, and the view that refers to it.
    expect(exported).toContain('<viewpoint identifier="money-flow">');
    expect(exported).toContain('<allowedRelationshipType type="Serving"');
    expect(exported).toContain('viewpointRef="money-flow"');
    expect(await schemaSetErrors(INCREMENTAL!, exported)).toEqual([]);
  }, 60_000);
});
