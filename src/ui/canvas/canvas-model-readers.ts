import { contextNameOf } from '@linked-archi/kernel/model-manager/context-names.js';
import { derivationStatus, ruleOf } from '@linked-archi/kernel/model-manager/derivations.js';
import { pictureOf } from '@linked-archi/kernel/model-manager/element-pictures.js';
import { multiplicityOf } from '@linked-archi/kernel/model-manager/multiplicity.js';
import type { LabelSource } from '@linked-archi/kernel/model-manager/label-expression.js';
import { hasLabel, labelOf, modelNameOf, statementsOf, type TypeClosure } from '@linked-archi/kernel/model-manager/model-queries.js';
import { IRI, localName, nn, T } from '@linked-archi/kernel/model-manager/vocabulary.js';
import type { PrefixMap, RdfStore } from '@linked-archi/kernel/rdf-engine/interfaces.js';
import type { ConceptDescription } from './diagram-canvas.js';

/** The most specific type, preferring it to the generic relationship and concept classes. */
export function mainType(types: string[], closure: TypeClosure): string | undefined {
  const specific = types.filter((type) => type !== IRI.QualifiedRelationship && type !== IRI.ModelConcept);
  return [...(specific.length ? specific : types)].sort((a, b) => closure(b).length - closure(a).length)[0];
}

/** The canvas only asks for each name or derivation when it needs it. */
export function describeCanvasConcept(store: RdfStore, iri: string, closure: TypeClosure, language = 'en'): ConceptDescription | undefined {
  const types = statementsOf(store, nn(iri), T.rdfType).map((q) => q.object.value);
  if (!types.length) return undefined;
  return {
    typeIri: mainType(types, closure),
    get label() { return labelOf(store, iri, language); },
    get named() { return hasLabel(store, iri); },
    get modelName() { return modelNameOf(store, iri, language); },
    get derivation() {
      const status = derivationStatus(store, iri);
      return status && !status.confirmed ? status.certainty : undefined;
    },
    get derivationRule() {
      const rule = ruleOf(store, iri);
      return rule ? localName(rule) : undefined;
    },
    // Under the core's properties and the loaded languages' subproperties of them (core 0.8.0, kernel KD-18).
    get multiplicity() {
      const multiplicity = multiplicityOf(store, iri);
      return multiplicity.source || multiplicity.target ? multiplicity : undefined;
    },
  };
}

/** Resolve label expressions and pictures against the same RDF as the view. */
export function canvasLabelSource(
  store: RdfStore,
  describe: (iri: string) => ConceptDescription | undefined,
  prefixes: () => PrefixMap,
  context: () => string | undefined,
  language = 'en',
): LabelSource {
  const nameForContext = (iri: string) => contextNameOf(store, iri, context(), language);
  return {
    values: (subject, predicate) =>
      statementsOf(store, nn(subject), nn(predicate)).map(({ object }) =>
        object.termType === 'Literal'
          ? { literal: object.value, ...(object.language ? { language: object.language } : {}) }
          : { iri: object.value },
      ),
    subjectsOf: (object, predicate) => store.getQuads(null, nn(predicate), nn(object)).map((q) => q.subject.value),
    nameOf: (iri) => nameForContext(iri) ?? (hasLabel(store, iri) ? labelOf(store, iri, language) : undefined),
    nameForContext,
    pictureFor: (iri) => pictureOf(store, iri, context()),
    typeOf: (iri) => {
      const typeIri = describe(iri)?.typeIri;
      return typeIri ? labelOf(store, typeIri, language) : undefined;
    },
    get prefixes() { return prefixes(); },
  };
}
