// @vitest-environment jsdom
/**
 * An ArchiMate 3.2 model's export, checked against the format's published schemas (AX-26): those of 3.1, the only ones
 * published for ArchiMate 3.x, which hold for a 3.2 model (`exchange-schema.ts`). An export validates against the
 * schema it names. One that holds what the schemas do not declare — profiles and what comes with them (AX-24) — names
 * none, and its errors are listed here, a file at a time: an error that comes fails the test, and so does one that
 * goes.
 *
 * The exports of a model made in la-gram and of the converted models are checked where the read-back test makes them
 * (`archimate-exchange-roundtrip.test.ts`), and a custom metamodel's where its export is tested
 * (`exchange-custom-metamodel.test.ts`).
 */

import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createApp } from '../app.js';
import { digestOf, PUBLISHED, schemaErrors, schemaText } from '../import-export/__tests__/exchange-schema.js';

const fixture = (name: string) => readFileSync(join(__dirname, 'fixtures', name), 'utf8');

/** A file imported, and exported at once. */
async function importedAndExported(name: string): Promise<string> {
  const app = await createApp({ assetMode: 'offline', validate: false });
  await app.importArchiMate(fixture(name), name);
  return app.exportArchiMate().text;
}

/** Whether a file names the published schema, as an export that the schema holds does. */
const namesTheSchema = (xml: string) => xml.includes(' xsi:schemaLocation="http://www.opengroup.org/xsd/archimate/3.0/ http://www.opengroup.org/xsd/archimate/3.1/archimate3_Diagram.xsd"');

/** Each fixture, with the errors of what its export holds that the published schemas do not declare. */
const FILES: Record<string, string[]> = {
  'archimate-roundtrip.xml': [],
  'converters/archimate-folders.xml': [],
  'converters/archimate-line-ends.xml': [],
  'converters/archimate-payment-platform.xml': [],
  // A 3.x file's profiles, written as the draft ArchiMate 4 exchange format has them (AX-24).
  'archimate-content.xml': [
    // One for each concept that has profiles: four elements and two relationships.
    ...Array<string>(6).fill("Element 'profiles': This element is not expected."),
    ...Array<string>(6).fill("Element 'propertyDefinition', attribute 'profileDefinitionRef': The attribute 'profileDefinitionRef' is not allowed."),
    ...Array<string>(3).fill("Element 'defaultValue': This element is not expected."),
    "Element 'profileDefinitions': This element is not expected.",
  ],
};

describe('the published exchange schemas the tests hold (AX-26)', () => {
  it('are the published files, unchanged', () => {
    expect(Object.fromEntries(Object.keys(PUBLISHED).map((path) => [path, digestOf(schemaText(path))]))).toEqual(PUBLISHED);
  });

  it('find what they do not declare, and nothing in a file they do declare', async () => {
    const file = fixture('archimate-roundtrip.xml');
    expect(await schemaErrors(file)).toEqual([]);
    // An attribute the schema has no place for, on the first element.
    const coloured = file.replace('<element ', '<element colour="red" ');
    expect(coloured).not.toBe(file);
    expect(await schemaErrors(coloured)).toEqual(["Element 'element', attribute 'colour': The attribute 'colour' is not allowed."]);
  });
});

/**
 * A file that fails the schemas where its export does not: a `Label` that holds a node — only a `Container` or an
 * `Element` holds nodes — and an element with no name, of which the schemas ask one.
 */
const NOT_THE_FORMATS = `<?xml version="1.0" encoding="UTF-8"?>
<model xmlns="http://www.opengroup.org/xsd/archimate/3.0/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" identifier="id-boxed">
  <name xml:lang="en">Boxed</name>
  <elements>
    <element identifier="e-shop" xsi:type="BusinessActor"><name xml:lang="en">Shop</name></element>
    <element identifier="e-till" xsi:type="BusinessRole"/>
  </elements>
  <relationships>
    <relationship identifier="r-assign" source="e-shop" target="e-till" xsi:type="Assignment"/>
  </relationships>
  <views>
    <diagrams>
      <view identifier="v-boxed" xsi:type="Diagram">
        <name xml:lang="en">Boxed</name>
        <node identifier="n-box" xsi:type="Label" x="20" y="20" w="300" h="160">
          <node identifier="n-shop" elementRef="e-shop" xsi:type="Element" x="40" y="80" w="120" h="55"/>
        </node>
        <node identifier="n-till" elementRef="e-till" xsi:type="Element" x="400" y="80" w="120" h="55"/>
        <connection identifier="c-assign" relationshipRef="r-assign" xsi:type="Relationship" source="n-shop" target="n-till"/>
      </view>
    </diagrams>
  </views>
</model>
`;

describe('an ArchiMate 3.2 model’s export, against the published exchange schemas (AX-26)', () => {
  for (const [name, undeclared] of Object.entries(FILES)) {
    it(`validates for ${name}, imported and exported, ${undeclared.length > 0 ? 'but for its profiles, and names no schema' : 'and names the schema'}`, async () => {
      const exported = await importedAndExported(name);
      expect(await schemaErrors(exported)).toEqual([...undeclared].sort());
      // The schema is named by a file it holds, and by no other.
      expect(namesTheSchema(exported)).toBe(undeclared.length === 0);
    }, 60_000);
  }

  it('validates where the file it was imported from does not: a note that holds nodes a group, an element with no name given an empty one (AX-27, AX-23)', async () => {
    expect(await schemaErrors(NOT_THE_FORMATS)).toEqual([
      "Element 'connection': No match found for key-sequence ['n-shop'] of keyref 'ConnectionSourceRef'.",
      "Element 'element': Missing child element(s).",
      "Element 'node': This element is not expected.",
    ]);
    const app = await createApp({ assetMode: 'offline', validate: false });
    await app.importArchiMate(NOT_THE_FORMATS, 'boxed.xml');
    const exported = app.exportArchiMate().text;
    expect(await schemaErrors(exported)).toEqual([]);
    expect(namesTheSchema(exported)).toBe(true);
    expect(exported).toContain('<node identifier="n-box" xsi:type="Container"');
    expect(exported).toContain('<element identifier="e-till" xsi:type="BusinessRole">\n      <name></name>');
  }, 60_000);
});
