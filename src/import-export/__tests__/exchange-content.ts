/**
 * What an ArchiMate exchange file holds, to hold an export to the file it was imported from (AX-23): a line for each
 * of its elements — where it is, its attributes and its text — sorted. Two files hold the same where their lines are
 * the same: neither the order a file lists its elements in nor its spacing says anything, nor does what says nothing
 * of the model — a namespace's declaration, and the place of a schema (`xsi:schemaLocation`), a hint to whoever
 * checks the file.
 *
 *     model > elements > element#id-web > name @en = "Web Shop"
 *
 * An element is placed by what identifies it, so that its line stays the same whatever stands beside it: its
 * identifier; the definition a property or a profile names, a property with what it says; a folder's labels; a
 * structure's field; a bendpoint's place in its route, the one order that is content.
 *
 * The same said another way is the same line (AX-23):
 *
 * - a value by what it is worth: a number (`450.50`, `450.5`), true (`1`, `true`), a language (`en-GB`, `en-gb`);
 * - a default left out: a node's `notation="box"`, `isDirected` and `specialization` saying false, an access with no
 *   `accessType`, which la-gram reads as the format's `Write`, a colour that is opaque (`a="100"`), a font that is
 *   plain (`style="plain"`), and a diagram's `xsi:type`, which a `<view>` among the `<diagrams>` is anyway;
 * - a line's end left out where its bends give it (AX-22);
 * - a text that says nothing — a `<name>`, a `<documentation>`, a `<label>` or a `<value>` with no text, as a file
 *   writes what has none — left out;
 * - a text that names no language coming back in the model's ({@link contentDifference});
 * - the language of a value that is a number, a date, true or false, or one of a list, and of an amount with its
 *   unit, which a typed value has no place for.
 */

import { lineEnds, type Box, type Point } from '../line-ends.js';

const XSI_NS = 'http://www.w3.org/2001/XMLSchema-instance';
const XML_NS = 'http://www.w3.org/XML/1998/namespace';
const XMLNS_NS = 'http://www.w3.org/2000/xmlns/';

/** The elements whose text is in a language (`xml:lang`). */
const TEXTS = new Set(['name', 'documentation', 'label', 'value', 'defaultValue']);
/** The basic types whose value is a number. */
const NUMBERS = new Set(['number', 'integer', 'real', 'currency']);
/** The basic types a value of a profile's attribute is written typed for: every one but text. */
const TYPED = ['boolean', 'currency', 'date', 'time', 'number', 'integer', 'real', 'url'];
/** The attributes that say true or false, each false where it is left out. */
const SWITCHES = ['isDirected', 'specialization'];

const childrenOf = (el: Element, name?: string): Element[] => [...el.children].filter((c) => name === undefined || c.localName === name);
const attributeOf = (el: Element, name: string): string | undefined => el.getAttribute(name)?.trim() || undefined;
const textOf = (el: Element): string => el.textContent?.trim() ?? '';
const languageOf = (el: Element): string | undefined => (el.getAttributeNS(XML_NS, 'lang') || el.getAttribute('xml:lang') || '').trim().toLowerCase() || undefined;

/** A decimal number as its value is written once: no sign that says nothing, no zeros that do. Any other text, none. */
function numberOf(text: string): string | undefined {
  const parts = /^([+-]?)(\d*)(?:\.(\d*))?$/.exec(text);
  if (!parts || (!parts[2] && !parts[3])) return undefined;
  const whole = parts[2]!.replace(/^0+(?=\d)/, '') || '0';
  const fraction = (parts[3] ?? '').replace(/0+$/, '');
  const value = fraction ? `${whole}.${fraction}` : whole;
  return parts[1] === '-' && value !== '0' ? `-${value}` : value;
}

/** `xml`'s root, or an error where it is not well-formed. */
function rootOf(xml: string): Element {
  const doc = new DOMParser().parseFromString(xml, 'application/xml');
  if (doc.getElementsByTagName('parsererror').length > 0) throw new Error('Not well-formed XML');
  return doc.documentElement;
}

/** What is said in two ways made one (the list above), in a file read for this alone. */
function sayOneWay(root: Element): void {
  const all = (name: string) => [...root.getElementsByTagNameNS('*', name)];

  // A text that says nothing is none.
  for (const name of TEXTS) for (const el of all(name)) if (el.children.length === 0 && !textOf(el)) el.remove();

  // A value by what it is worth: the numbers of a property, a default and a structure's field, by their definitions.
  const fieldTypes = new Map<string, Map<string, string>>();
  /** The types a profile's attribute is written typed for: the basic ones but text, and the lists. */
  const typed = new Set(TYPED);
  for (const type of all('typeDefinition')) {
    const id = attributeOf(type, 'identifier') ?? '';
    const fields = childrenOf(type, 'field').flatMap((field): Array<[string, string]> => {
      const named = attributeOf(field, 'identifier') ?? attributeOf(field, 'fieldRef');
      return named ? [[named, attributeOf(field, 'type') ?? 'string']] : [];
    });
    fieldTypes.set(id, new Map(fields));
    if (childrenOf(type, 'literal').length > 0) typed.add(id);
  }
  const worth = (el: Element) => {
    const number = numberOf(textOf(el));
    if (number !== undefined) el.textContent = number;
  };
  const definitions = new Map<string, { type: string; profile: boolean }>();
  for (const definition of all('propertyDefinition')) {
    const type = attributeOf(definition, 'type') ?? 'string';
    const profile = attributeOf(definition, 'profileDefinitionRef') !== undefined;
    definitions.set(attributeOf(definition, 'identifier') ?? '', { type, profile });
    for (const value of childrenOf(definition, 'defaultValue')) {
      if (NUMBERS.has(type)) worth(value);
      if (profile && typed.has(type)) value.removeAttributeNS(XML_NS, 'lang');
    }
  }
  for (const property of all('property')) {
    const definition = definitions.get(attributeOf(property, 'propertyDefinitionRef') ?? '');
    if (!definition) continue;
    for (const value of childrenOf(property, 'value')) {
      const fields = childrenOf(value, 'field');
      if (NUMBERS.has(definition.type) && fields.length === 0) worth(value);
      // An amount's fields are its unit and its value; a structure's are its type definition's.
      const types = fieldTypes.get(definition.type) ?? (definition.type === 'currency' ? new Map([['value', 'number']]) : undefined);
      for (const field of fields) if (NUMBERS.has(types?.get(attributeOf(field, 'fieldRef') ?? '') ?? '')) worth(field);
      // A typed value has no place for a language: a profile's attribute that is not text, and an amount with its unit.
      const refs = fields.map((field) => attributeOf(field, 'fieldRef'));
      const amount = definition.type === 'currency' && refs.length === 2 && refs.includes('unit') && refs.includes('value') && fields.every(textOf);
      if ((definition.profile && typed.has(definition.type)) || amount) value.removeAttributeNS(XML_NS, 'lang');
    }
  }
  for (const el of [...all('relationship'), ...all('profileDefinition')]) {
    for (const name of SWITCHES) {
      const said = attributeOf(el, name);
      if (said === '1') el.setAttribute(name, 'true');
      else if (said === '0' || said === 'false') el.removeAttribute(name);
    }
  }

  // A default left out.
  for (const node of all('node')) if (attributeOf(node, 'notation') === 'box') node.removeAttribute('notation');
  for (const name of ['fillColor', 'lineColor', 'color']) for (const colour of all(name)) if (attributeOf(colour, 'a') === '100') colour.removeAttribute('a');
  for (const font of all('font')) if (attributeOf(font, 'style') === 'plain') font.removeAttribute('style');
  for (const diagrams of all('diagrams')) {
    for (const view of childrenOf(diagrams, 'view')) {
      if ((view.getAttributeNS(XSI_NS, 'type') || view.getAttribute('xsi:type')) !== 'Diagram') continue;
      view.removeAttributeNS(XSI_NS, 'type');
      view.removeAttribute('xsi:type');
    }
  }
  for (const relationship of all('relationship')) {
    const type = (relationship.getAttributeNS(XSI_NS, 'type') || relationship.getAttribute('xsi:type') || '').replace(/(.)Relationship$/, '$1');
    if (type === 'Access' && !relationship.hasAttribute('accessType')) relationship.setAttribute('accessType', 'Write');
  }

  // A line's end left out where its bends give it.
  const number = (el: Element, name: string) => Number(el.getAttribute(name) ?? NaN);
  for (const view of all('view')) {
    const boxes = new Map<string, Box>();
    for (const node of [...view.getElementsByTagNameNS('*', 'node')]) {
      boxes.set(attributeOf(node, 'identifier') ?? '', { x: number(node, 'x'), y: number(node, 'y'), w: number(node, 'w'), h: number(node, 'h') });
    }
    for (const connection of childrenOf(view, 'connection')) {
      const bends: Point[] = childrenOf(connection, 'bendpoint').map((bend) => ({ x: number(bend, 'x'), y: number(bend, 'y') }));
      const worked = lineEnds(boxes.get(attributeOf(connection, 'source') ?? ''), boxes.get(attributeOf(connection, 'target') ?? ''), bends);
      for (const [name, end] of [['sourceAttachment', worked.start], ['targetAttachment', worked.end]] as const) {
        const given = childrenOf(connection, name)[0];
        if (given && end && number(given, 'x') === end.x && number(given, 'y') === end.y) given.remove();
      }
    }
  }
}

/** What elements say, sorted: each one's text, a structure's value as its fields'. */
function said(elements: readonly Element[]): string {
  return elements
    .map((el) => (childrenOf(el, 'field').length > 0 ? fieldsOf(el) : textOf(el)))
    .sort()
    .join(' | ');
}

/** A structure's value: each field with its text, sorted. */
function fieldsOf(value: Element): string {
  return childrenOf(value, 'field')
    .map((field) => `${attributeOf(field, 'fieldRef') ?? ''}=${textOf(field)}`)
    .sort()
    .join(', ');
}

/** What places an element among those beside it, and the attributes that say so. */
function placeOf(el: Element): { key: string; by: readonly string[] } {
  const name = el.localName;
  if (el === el.ownerDocument.documentElement) return { key: name, by: [] };
  const id = attributeOf(el, 'identifier');
  if (id !== undefined) return { key: `${name}#${id}`, by: ['identifier'] };
  switch (name) {
    case 'item': {
      const ref = attributeOf(el, 'identifierRef') ?? attributeOf(el, 'identifierref');
      return ref !== undefined ? { key: `item→${ref}`, by: ['identifierRef', 'identifierref'] } : { key: `item(${said(childrenOf(el, 'label'))})`, by: [] };
    }
    case 'property':
      return { key: `property[${attributeOf(el, 'propertyDefinitionRef') ?? ''}](${said(childrenOf(el, 'value'))})`, by: ['propertyDefinitionRef'] };
    case 'profile':
      return { key: `profile[${attributeOf(el, 'profileDefinitionRef') ?? ''}]`, by: ['profileDefinitionRef'] };
    case 'value':
      return { key: childrenOf(el, 'field').length > 0 ? `value(${fieldsOf(el)})` : name, by: [] };
    case 'field':
      return { key: `field[${attributeOf(el, 'fieldRef') ?? ''}]`, by: ['fieldRef'] };
    case 'bendpoint':
      return { key: `bendpoint[${childrenOf(el.parentElement!, 'bendpoint').indexOf(el) + 1}]`, by: [] };
    default:
      return { key: name, by: [] };
  }
}

/**
 * An attribute's name as a file would write it, whatever prefix it chose; none for what says nothing of the model: a
 * namespace's declaration, and the place of a schema.
 */
function attributeName(attribute: Attr): string | undefined {
  if (attribute.namespaceURI === XMLNS_NS || attribute.name === 'xmlns' || attribute.name.startsWith('xmlns:')) return undefined;
  if (attribute.namespaceURI === XSI_NS) return attribute.localName === 'type' ? 'xsi:type' : undefined;
  if (attribute.namespaceURI === XML_NS) return `xml:${attribute.localName}`;
  return attribute.localName;
}

/** A line, and for a text that names no language the line it would be in `language`. */
interface Line {
  line: string;
  inLanguage?: string;
}

/** The lines of a file made one way ({@link sayOneWay}); `language` is the one a text with none may come back in. */
function linesOf(root: Element, language: string): Line[] {
  const lines: Line[] = [];
  const walk = (el: Element, path: string): void => {
    const { key, by } = placeOf(el);
    const here = path ? `${path} > ${key}` : key;
    const inner = childrenOf(el);
    const attributes = [...el.attributes]
      .flatMap((attribute): Array<[string, string]> => {
        const name = attributeName(attribute);
        return name === undefined || name === 'xml:lang' || by.includes(name) ? [] : [[name, attribute.value]];
      })
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
      .map(([name, value]) => ` ${name}=${JSON.stringify(value)}`)
      .join('');
    const namespace = el === root ? ` xmlns=${JSON.stringify(el.namespaceURI ?? '')}` : '';
    const text = inner.length === 0 && textOf(el) ? ` = ${JSON.stringify(textOf(el))}` : '';
    const rest = `${namespace}${attributes}${text}`;
    if (TEXTS.has(el.localName) && inner.length === 0) {
      const lang = languageOf(el);
      lines.push({ line: `${here} @${lang ?? '-'}${rest}`, ...(lang ? {} : { inLanguage: `${here} @${language}${rest}` }) });
    } else {
      // A value written as fields may name a language too.
      const lang = TEXTS.has(el.localName) ? languageOf(el) : undefined;
      lines.push({ line: `${here}${lang ? ` @${lang}` : ''}${rest}` });
    }
    for (const child of inner) walk(child, here);
  };
  walk(root, '');
  return lines;
}

/** The language a text of the file that names none is in: its first name's, else English, as the import reads one. */
function modelLanguage(root: Element): string {
  const name = childrenOf(root, 'name')[0];
  return (name && languageOf(name)) || 'en';
}

/** What a file holds, a line for each element, sorted. */
export function exchangeContent(xml: string): string[] {
  const root = rootOf(xml);
  sayOneWay(root);
  return linesOf(root, modelLanguage(root))
    .map((l) => l.line)
    .sort();
}

/** What a file and its export do not share: the lines of each the other has not. */
export interface ContentDifference {
  onlyInFile: string[];
  onlyInExport: string[];
}

/**
 * What `file` and `exported`, the export of the model it was imported as, do not share (AX-23). A text of the file
 * that names no language is also the export's text in the model's language: la-gram's names carry one.
 */
export function contentDifference(file: string, exported: string): ContentDifference {
  const original = rootOf(file);
  const other = rootOf(exported);
  sayOneWay(original);
  sayOneWay(other);
  const language = modelLanguage(original);
  const left = new Map<string, number>();
  for (const { line } of linesOf(other, language)) left.set(line, (left.get(line) ?? 0) + 1);
  const take = (line: string): boolean => {
    const count = left.get(line) ?? 0;
    if (count === 0) return false;
    if (count === 1) left.delete(line);
    else left.set(line, count - 1);
    return true;
  };
  // Each line as it is first, so that a text in the model's language is not taken for one that names none.
  const unmatched = linesOf(original, language).filter(({ line }) => !take(line));
  const onlyInFile = unmatched.filter(({ inLanguage }) => inLanguage === undefined || !take(inLanguage)).map(({ line }) => line);
  const onlyInExport = [...left].flatMap(([line, count]) => Array.from({ length: count }, () => line));
  return { onlyInFile: onlyInFile.sort(), onlyInExport: onlyInExport.sort() };
}
