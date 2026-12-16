/**
 * An ArchiMate exchange file checked against the format's published schemas (AX-26): those of 3.1, which hold for a
 * model of ArchiMate 3.1 and 3.2 alike, no 3.2 schemas being published. They are in `__tests__/fixtures/xsd/` as
 * published, unchanged, with the W3C's `xml.xsd` that the model schema imports by its web address
 * ({@link PUBLISHED}); `xmllint-wasm` validates, libxml2's `xmllint` compiled to WebAssembly, the same on every machine.
 *
 * A file with metadata names Dublin Core's schema beside the format's, whose elements the format's schemas ask to be
 * declared: a stand-in that declares them is read with the format's ({@link DUBLIN_CORE}, AX-32).
 *
 * Each error is said as xmllint says it, without the file and the line, the format's namespace, and the list of what
 * the schema expected in its place, which says where an element stands more than what is wrong with it:
 *
 *     Element 'profiles': This element is not expected.
 *
 * The schemas of the draft ArchiMate 4 exchange format are not held here: {@link schemaSetErrors} checks a file
 * against a set of schemas in a folder it is given, read where they are (AX4-15).
 */

import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { validateXML } from 'xmllint-wasm';
import { DUBLIN_CORE_ELEMENTS } from '../archimate-importer.js';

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

/** Dublin Core's namespace, whose elements a model's metadata is written in (AX-32). */
const DC_NS = 'http://purl.org/dc/elements/1.1/';

/**
 * A stand-in for Dublin Core's schema, which a file with metadata names beside the format's: the format's schemas ask
 * that an element in `<metadata>` be declared, and declare none themselves. It declares Dublin Core's fifteen
 * elements, each a text that may say its language, and is no copy of the schema Dublin Core publishes.
 *
 * Compared on 2026-12-14 with the schema an export names (`DUBLIN_CORE_SCHEMA` in `archimate-importer.ts`; of
 * 2008-02-11): that one declares the same fifteen elements, each of a type that takes text and an optional
 * `xml:lang` and no child element, so for these elements a file valid against the one is valid against the other.
 */
const DUBLIN_CORE: SchemaFile = {
  fileName: 'dublin-core-stand-in.xsd',
  contents: `<?xml version="1.0" encoding="UTF-8"?>
<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema" xmlns:dc="${DC_NS}" targetNamespace="${DC_NS}" elementFormDefault="qualified">
  <xs:import namespace="http://www.w3.org/XML/1998/namespace" schemaLocation="xml.xsd"/>
  <xs:complexType name="text">
    <xs:simpleContent>
      <xs:extension base="xs:string">
        <xs:attribute ref="xml:lang"/>
      </xs:extension>
    </xs:simpleContent>
  </xs:complexType>
${DUBLIN_CORE_ELEMENTS.map((name) => `  <xs:element name="${name}" type="dc:text"/>`).join('\n')}
</xs:schema>
`,
};

/**
 * The schema a file is checked against: the format's, named by `entry` and of `namespace`, and beside it Dublin
 * Core's stand-in, each imported for its namespace, as a file that names both has them read.
 */
const checkedAgainst = (namespace: string, entry: string): SchemaFile => ({
  fileName: 'checked-against.xsd',
  contents: `<?xml version="1.0" encoding="UTF-8"?>
<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema">
  <xs:import namespace="${namespace}" schemaLocation="${entry}"/>
  <xs:import namespace="${DC_NS}" schemaLocation="${DUBLIN_CORE.fileName}"/>
</xs:schema>
`,
});

/** Xmllint's words for an error, without what does not say what is wrong. */
function said(message: string): string {
  return message
    .replace(/^.*?Schemas validity error : /s, '')
    .replace(/\{http:\/\/www\.opengroup\.org\/xsd\/archimate\/\d\.\d\/\}/g, '')
    .replace(/\{http:\/\/purl\.org\/dc\/elements\/1\.1\/\}/g, 'dc:')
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
    schema: [checkedAgainst('http://www.opengroup.org/xsd/archimate/3.0/', 'archimate3_Diagram.xsd')],
    preload: [
      { fileName: 'archimate3_Diagram.xsd', contents: diagram },
      { fileName: 'archimate3_View.xsd', contents: view },
      { fileName: 'archimate3_Model.xsd', contents: model },
      { fileName: 'xml.xsd', contents: xmlXsd },
      DUBLIN_CORE,
    ],
  });
  if (!result.valid && result.errors.length === 0) throw new Error(`xmllint failed without an error: ${result.rawOutput}`);
  return result.errors.map((error) => said(error.message)).sort();
}

/** A file `xmllint` is given: its name, as a schema names it, and its text. */
interface SchemaFile {
  fileName: string;
  contents: string;
}

/** The schema another names: what it includes, imports or redefines. */
const NAMED = /<(?:\w+:)?(?:include|import|redefine)\b[^>]*?\bschemaLocation="([^"]+)"/g;

const sets = new Map<string, { entry: SchemaFile; others: SchemaFile[] }>();

/**
 * A set of schemas kept in a folder outside the repository, as `xmllint` is given it: every `.xsd` in the folder, read
 * where it is and unchanged but for `xml.xsd`, taken from the copy here where a schema imports it from its web
 * address. The schema a file is checked against is the one no other names. A schema that names a file the folder does
 * not hold is given the folder's one file of that name but for its digits, as a set whose files were renamed and whose
 * includes were not needs.
 *
 * @throws when no schema, or more than one, is named by no other, and when a named file is not found
 */
function schemaSet(dir: string): { entry: SchemaFile; others: SchemaFile[] } {
  const found = sets.get(dir);
  if (found) return found;
  const names = readdirSync(dir).filter((name) => name.toLowerCase().endsWith('.xsd')).sort();
  const texts = new Map(names.map((name) => [name, readFileSync(join(dir, name), 'utf8').replaceAll(XML_XSD_IMPORT, 'schemaLocation="xml.xsd"')]));
  const withoutDigits = (name: string) => name.replace(/\d/g, '');
  const named = new Set<string>();
  const others: SchemaFile[] = [{ fileName: 'xml.xsd', contents: schemaText('xml.xsd') }];
  for (const text of texts.values()) {
    for (const [, asked] of text.matchAll(NAMED)) {
      if (asked === 'xml.xsd' || named.has(asked)) continue;
      named.add(asked);
      if (texts.has(asked)) continue;
      const alike = names.filter((name) => withoutDigits(name) === withoutDigits(asked));
      if (alike.length !== 1) throw new Error(`A schema of the set names ${asked}, which its folder does not hold.`);
      named.add(alike[0]!);
      others.push({ fileName: asked, contents: texts.get(alike[0]!)! });
    }
  }
  const entries = names.filter((name) => !named.has(name));
  if (entries.length !== 1) throw new Error(`The folder holds ${entries.length} schemas that no other names: one is checked against.`);
  for (const name of names) if (name !== entries[0]) others.push({ fileName: name, contents: texts.get(name)! });
  const set = { entry: { fileName: entries[0]!, contents: texts.get(entries[0]!)! }, others };
  sets.set(dir, set);
  return set;
}

/**
 * What the schemas in `dir` find wrong with `xml` ({@link schemaSet}): the errors as {@link schemaErrors} says them,
 * sorted; none for a file that validates.
 */
export async function schemaSetErrors(dir: string, xml: string): Promise<string[]> {
  const { entry, others } = schemaSet(dir);
  const namespace = /\btargetNamespace="([^"]+)"/.exec(entry.contents)?.[1];
  if (!namespace) throw new Error('The schema a file is checked against names no namespace.');
  const result = await validateXML({
    xml: [{ fileName: 'exported.xml', contents: xml }],
    schema: [checkedAgainst(namespace, entry.fileName)],
    preload: [entry, ...others, DUBLIN_CORE],
  });
  if (!result.valid && result.errors.length === 0) throw new Error(`xmllint failed without an error: ${result.rawOutput}`);
  return result.errors.map((error) => said(error.message)).sort();
}
