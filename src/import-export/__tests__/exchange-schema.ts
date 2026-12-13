/**
 * An ArchiMate exchange file checked against the format's published schemas (AX-26): those of 3.1, which hold for a
 * model of ArchiMate 3.1 and 3.2 alike, no 3.2 schemas being published. They are in `__tests__/fixtures/xsd/` as
 * published, unchanged, with the W3C's `xml.xsd` that the model schema imports by its web address
 * ({@link PUBLISHED}); `xmllint-wasm` validates, libxml2's `xmllint` compiled to WebAssembly, the same on every machine.
 *
 * Each error is said as xmllint says it, without the file and the line, the format's namespace, and the list of what
 * the schema expected in its place, which says where an element stands more than what is wrong with it:
 *
 *     Element 'profiles': This element is not expected.
 */

import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { validateXML } from 'xmllint-wasm';

const DIR = join(__dirname, '..', '..', '__tests__', 'fixtures', 'xsd');

/** Each schema the tests hold, by its SHA-256 as it is published, its lines ended by LF. */
export const PUBLISHED: Readonly<Record<string, string>> = {
  // https://www.opengroup.org/xsd/archimate/3.1/
  'archimate-3.1/archimate3_Model.xsd': 'dd451abe3e3193f91dd9544b279af9bbbf17e75ff1ef86f65ad52b3f8cd29794',
  'archimate-3.1/archimate3_View.xsd': 'd708ce176403034b1229b892712cfd69660aefe17da4cc54acea1ac35e4a9854',
  'archimate-3.1/archimate3_Diagram.xsd': '6419080f4c4bc43b4a7b8acf870146a7bae6c3487a3ce08d3c521c028ea6056e',
  // https://www.w3.org/2001/xml.xsd
  'xml.xsd': '61960fb3131e38022caad5360e2f33a3382578ab3c80cd58bd74320ede61b20c',
};

/** A schema the tests hold, as text. */
export const schemaText = (path: string): string => readFileSync(join(DIR, path), 'utf8');

/** The SHA-256 of a text, its lines ended by LF: a checkout that ends them by CRLF holds the same file. */
export const digestOf = (text: string): string => createHash('sha256').update(text.replace(/\r\n/g, '\n')).digest('hex');

/** Where the model schema imports `xml.xsd` from; the copy beside it in its place, as no test reads the web. */
const XML_XSD_IMPORT = 'schemaLocation="http://www.w3.org/2001/xml.xsd"';

let schemas: { diagram: string; view: string; model: string; xml: string } | undefined;
function loaded(): NonNullable<typeof schemas> {
  if (schemas) return schemas;
  const model = schemaText('archimate-3.1/archimate3_Model.xsd');
  if (!model.includes(XML_XSD_IMPORT)) throw new Error('The model schema no longer imports xml.xsd from its web address.');
  schemas = {
    diagram: schemaText('archimate-3.1/archimate3_Diagram.xsd'),
    view: schemaText('archimate-3.1/archimate3_View.xsd'),
    model: model.replace(XML_XSD_IMPORT, 'schemaLocation="xml.xsd"'),
    xml: schemaText('xml.xsd'),
  };
  return schemas;
}

/** Xmllint's words for an error, without what does not say what is wrong. */
function said(message: string): string {
  return message
    .replace(/^.*?Schemas validity error : /s, '')
    .replace(/\{http:\/\/www\.opengroup\.org\/xsd\/archimate\/3\.0\/\}/g, '')
    .replace(/ Expected is (?:one of )?\(.*\)\.\s*$/s, '')
    .trim();
}

/**
 * What the published 3.1 schemas find wrong with `xml`, as the diagram schema — which includes the view and the model
 * schemas — reads it: the errors, sorted; none for a file that validates.
 */
export async function schemaErrors(xml: string): Promise<string[]> {
  const { diagram, view, model, xml: xmlXsd } = loaded();
  const result = await validateXML({
    xml: [{ fileName: 'exported.xml', contents: xml }],
    schema: [{ fileName: 'archimate3_Diagram.xsd', contents: diagram }],
    preload: [
      { fileName: 'archimate3_View.xsd', contents: view },
      { fileName: 'archimate3_Model.xsd', contents: model },
      { fileName: 'xml.xsd', contents: xmlXsd },
    ],
  });
  if (!result.valid && result.errors.length === 0) throw new Error(`xmllint failed without an error: ${result.rawOutput}`);
  return result.errors.map((error) => said(error.message)).sort();
}
