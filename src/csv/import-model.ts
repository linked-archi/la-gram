/**
 * Reads from the model what the import of a CSV file compares the file with (Req 12.9 to 12.11): the catalog as it is
 * now, the model's elements with their types and values, and the properties that they can have.
 */

import type { Quad } from '@rdfjs/types';
import type { RdfStore } from '@linked.archi/kernel/rdf-engine/interfaces.js';
import { NAMESPACES } from '@linked.archi/kernel/rdf-engine/namespaces.js';
import { isQualifiedPredicate } from '@linked.archi/kernel/model-manager/cascade.js';
import { CUSTOM_PROPERTY } from '@linked.archi/kernel/model-manager/custom-properties.js';
import { fieldName } from '@linked.archi/kernel/model-manager/field-names.js';
import { modelQuads } from '@linked.archi/kernel/model-manager/model-queries.js';
import type { PropertyCatalog } from '@linked.archi/kernel/model-manager/property-catalog.js';
import { T, nn } from '@linked.archi/kernel/model-manager/vocabulary.js';
import { isNoProperty, propertyStatements } from '../ui/concept-properties.js';
import { customPropertyKey } from '../ui/panels/tree-filter.js';
import type { ShaclPropertyShape } from '../ui/property-shapes.js';
import { customWrittenAlike, writtenAlike, type AddedAs } from '../ui/views/catalog-edits.js';
import {
  comparable,
  customPropertiesReader,
  listedValues,
  readCatalog,
  rowsOf,
  type CatalogColumn,
  type CatalogContents,
  type CatalogReading,
  type CatalogRow,
  type CustomPropertiesOf,
} from '../ui/views/catalog-rows.js';
import { modelElements } from '../ui/views/view-members.js';
import { cellValues, tableColumns } from './catalog-table.js';
import { CURRENCY, IDENTIFIER, valuesIn, type HeadingSource, type ImportColumn } from './import-columns.js';
import type { ModelElements } from './import-rows.js';

const XSD_STRING = NAMESPACES.xsd + 'string';
const RDF_LANG_STRING = NAMESPACES.rdf + 'langString';

/** Properties whose values are codes. They are in no language, although their vocabularies have texts in English. */
const CODES: ReadonlySet<string> = new Set([IDENTIFIER, NAMESPACES.skos + 'notation']);

/** The catalog that a file is imported into, and what la-gram knows about its model. */
export interface ImportTarget {
  store: RdfStore;
  /** The catalog's IRI. */
  viewIri: string;
  /** How the catalog is read, so that the file is compared with what the catalog shows. */
  reading: CatalogReading;
  /** The names of the element types in the loaded metamodels, by the types' IRIs. */
  elementTypes: ReadonlyMap<string, string>;
  /** Finds the properties of the loaded metamodels and of the model. */
  properties: Pick<PropertyCatalog, 'suggest' | 'resolve' | 'takesLinks' | 'datatypeOf' | 'curie'>;
}

/** How an element gets a value in a column where it has none. */
export interface NewValue {
  /** How the value is written, or `undefined` if the property takes links only. */
  as: AddedAs;
  /** The values that the catalog's other elements of the same type have in the column. */
  others: readonly string[];
}

/** The model as it was when the object was made. It is read once, because a file can have thousands of rows. */
export class ImportModel {
  /** The type of each element of the model, by the element's IRI. It is the one that the model tree lists it under. */
  readonly typeOf: ReadonlyMap<string, string>;

  private readonly quads: Quad[];
  private readonly contents: CatalogContents;
  private readonly isProperty: (q: Quad) => boolean;
  private readonly customOf: CustomPropertiesOf;
  /** All types that each element is stated to have, in one text with spaces between them. */
  private readonly allTypesOf = new Map<string, string>();
  /** The element types of the loaded metamodels and of the model. */
  private readonly types = new Set<string>();
  /** These types by their names, in the form that `comparable` gives them. */
  private readonly typesByLabel = new Map<string, Set<string>>();

  constructor(private readonly target: ImportTarget) {
    const { store, viewIri, reading, elementTypes } = target;
    this.quads = modelQuads(store);
    this.contents = readCatalog(store, this.quads, viewIri, reading);
    this.isProperty = propertyStatements(store, this.quads);
    this.customOf = customPropertiesReader(store, this.quads);
    this.typeOf = new Map([...modelElements(this.quads, reading.classesAbove).values()].map(({ iri, typeIri }) => [iri, typeIri]));
    for (const { subject, predicate, object } of this.quads) {
      if (!predicate.equals(T.rdfType) || !this.typeOf.has(subject.value)) continue;
      const types = this.allTypesOf.get(subject.value);
      this.allTypesOf.set(subject.value, types === undefined ? object.value : `${types} ${object.value}`);
    }
    // The model can have elements of a type that no loaded metamodel has. An export names such a type too.
    const typesOfModel = [...new Set(this.typeOf.values())].map((iri) => [iri, reading.typeLabelOf(iri)] as const);
    for (const [iri, label] of [...elementTypes, ...typesOfModel]) {
      const name = comparable(label);
      this.types.add(iri);
      this.typesByLabel.set(name, (this.typesByLabel.get(name) ?? new Set()).add(iri));
    }
  }

  /** Checks whether the catalog lists an element. */
  lists(element: string): boolean {
    return this.contents.typeOf.has(element);
  }

  /** Returns the name of an element's type, as the palette shows it. */
  typeLabelOf(element: string): string {
    return this.target.reading.typeLabelOf(this.typeOf.get(element)!);
  }

  /** Returns the IRIs of the element types with this name. The name can also be a prefixed name or an IRI. */
  readonly typesNamed = remembered((name: string): ReadonlySet<string> => {
    const iri = this.iriOf(name);
    if (iri !== undefined && this.types.has(iri)) return new Set([iri]);
    return this.typesByLabel.get(comparable(name)) ?? new Set();
  });

  /** Returns the rows of some elements, by their IRIs, with the values that they have in these columns. */
  rowsOf(elements: Iterable<string>, columns: readonly CatalogColumn[]): Map<string, CatalogRow> {
    return rowsOf(this.quads, elements, columns, this.isProperty, this.customOf);
  }

  /** Returns the elements, to compare with them the rows of a file that has these columns. */
  elementsFor(columns: readonly ImportColumn[]): ModelElements {
    const rows = remembered((predicate: string) => this.rowsOf(this.typeOf.keys(), [{ predicate, label: predicate }]));
    const types = this.contents.groups.map(({ typeIri }) => typeIri);
    return {
      typeOf: this.typeOf,
      textsOf: (element, column) => {
        const row = rows(column.column.predicate).get(element)!;
        return cellValues(valuesIn(column, row, columns), column.column).map(({ text }) => text);
      },
      typeLabelOf: this.target.reading.typeLabelOf,
      typesNamed: this.typesNamed,
      ...(types.length === 1 ? { onlyType: types[0] } : {}),
    };
  }

  /**
   * Returns what the headings of a file with these elements can mean. Without `elements`, only the headings that the
   * catalog has and those that always mean the same are known.
   */
  headings(elements?: Iterable<string>): HeadingSource {
    const { store, properties, reading } = this.target;
    const nameOf = reading.naming?.nameOf;
    const table = tableColumns(this.contents);
    const inCatalog = new Map(table.map(({ column }) => [column.predicate, column]));

    // The properties depend on the types alone. So one element is looked at for each combination of types.
    const examples = elements ? new Map([...elements, ...this.contents.typeOf.keys()].map((iri) => [this.allTypesOf.get(iri)!, iri])) : [];
    const shapes = [...examples].map(([types, element]) => ({ element, shapeOf: this.shapesFor(types) }));
    const columnOf = (predicate: string, label?: string): CatalogColumn => {
      const own = shapes.flatMap(({ shapeOf }) => shapeOf.get(predicate) ?? []);
      const choices = listedValues(own, nameOf);
      return inCatalog.get(predicate) ?? { predicate, label: label ?? fieldName(predicate, own[0], nameOf), ...(choices ? { choices } : {}) };
    };
    const isShown = (predicate: string): boolean =>
      !isNoProperty(predicate) &&
      predicate !== CUSTOM_PROPERTY &&
      !isQualifiedPredicate(store, predicate) &&
      store.getQuads(null, T.unqualifiedForm, nn(predicate)).length === 0;
    return {
      table,
      columnOf,
      others: () => {
        const offered = shapes.flatMap(({ element, shapeOf }) =>
          properties.suggest(element).map(({ iri, customName }) => ({ iri, customName, shape: shapeOf.get(iri) })),
        );
        // Every element can have a state such as `arch:approvalState`, whose values are listed by a shape for whatever
        // has the property. The Properties tab suggests it only if an element of the model has one already.
        const states = shapes.flatMap(({ shapeOf }) =>
          [...shapeOf].flatMap(([iri, shape]) => (listedValues([shape], nameOf) && isShown(iri) ? [{ iri, customName: undefined, shape }] : [])),
        );
        return {
          properties: [...offered, ...states].flatMap(({ iri, customName, shape }) =>
            customName === undefined ? [columnOf(iri, fieldName(iri, shape, nameOf))] : [],
          ),
          custom: offered.flatMap(({ customName }) =>
            customName === undefined ? [] : [{ predicate: customPropertyKey(customName), label: customName, customName }],
          ),
        };
      },
      iriOf: (text) => this.iriOf(text),
      prefixedNameOf: (predicate) => properties.curie(predicate),
      isShown,
    };
  }

  /**
   * Returns a function that says how an element gets a value in a column of the file. The value is written as the
   * catalog's other elements of the same type have theirs in the column. If these differ, or if there are none, it has
   * the language or the currency of the column, or else the datatype of the property. A text that documents the element,
   * such as its name, is then in English. The Properties tab writes a new value in the same way.
   */
  newValues(columns: readonly ImportColumn[]): (element: string, column: ImportColumn) => NewValue {
    const rowsOfType = new Map(this.contents.groups.map(({ typeIri, rows }) => [typeIri, rows]));
    const known = new Map<string, NewValue>();
    return (element, column) => {
      const types = this.allTypesOf.get(element)!;
      const key = `${column.index} ${types}`;
      let value = known.get(key);
      if (!value) {
        const rows = (rowsOfType.get(this.typeOf.get(element)!) ?? []).map((row) => valuesIn(column, row, columns));
        const others = rows.flatMap((row) => cellValues(row, column.column).map(({ text }) => text));
        known.set(key, (value = { as: this.newAs(column, rows, this.shapesFor(types)), others }));
      }
      return value;
    };
  }

  private newAs({ column, mark }: ImportColumn, rows: readonly CatalogRow[], shapes: ReadonlyMap<string, ShaclPropertyShape>): AddedAs {
    const { properties } = this.target;
    const { predicate, customName } = column;
    if (customName !== undefined) {
      const alike = customWrittenAlike(rows.flatMap((row) => row.custom.get(predicate) ?? []));
      if (alike?.language || alike?.currency || !mark) return alike ?? {};
      return CURRENCY.test(mark) ? { currency: mark } : { language: mark };
    }
    const alike = writtenAlike(rows.flatMap((row) => row.properties.get(predicate) ?? []));
    if (alike) return alike;
    if (mark) return { language: mark };
    const shape = shapes.get(predicate);
    const datatype = shape?.datatype ?? properties.datatypeOf(predicate);
    if (datatype === RDF_LANG_STRING) return { language: 'en' };
    if (datatype !== undefined) return { datatype };
    if (shape?.links || properties.takesLinks(predicate)) return undefined;
    const isText = predicate.startsWith(NAMESPACES.skos) || predicate.startsWith(NAMESPACES.dcterms);
    return isText && !CODES.has(predicate) ? { language: 'en' } : { datatype: XSD_STRING };
  }

  /** Returns the property shapes for an element of these types, by the properties' IRIs. */
  private readonly shapesFor = remembered((types: string): ReadonlyMap<string, ShaclPropertyShape> => {
    const shapes = this.target.reading.naming?.shapesOf?.(types.split(' ')) ?? [];
    return new Map(shapes.map((shape) => [shape.path, shape]));
  });

  /** Returns the IRI that a prefixed name or an IRI stands for, or `undefined` for any other text. */
  private iriOf(text: string): string | undefined {
    const resolved = this.target.properties.resolve(text);
    return resolved?.customName === undefined ? resolved?.iri : undefined;
  }
}

/** Returns a function that works out its answer for a text only once. */
function remembered<T>(answerTo: (text: string) => T): (text: string) => T {
  const answers = new Map<string, T>();
  return (text) => {
    if (!answers.has(text)) answers.set(text, answerTo(text));
    return answers.get(text)!;
  };
}
