# Specializations and profiles with what Linked.Archi has

Recorded 2026-12-09: an exploration of how far the constructs Linked.Archi already has go (subclasses, properties and
shapes, visual notations, presentation contexts), and the decisions taken on it the same day. Nothing has been changed
yet in meta, the kernel, the converters or la-gram's code.

It replaces a proposal recorded earlier the same day that made a profile a resource of the model, with terms of its own
in core (`arch:Profile`, `arch:hasProfile`, `arch:profileFor`, `arch:PropertyDefinition`). That proposal missed meta's
AM-DD-2, which had already decided the question (below). It is compared with this approach at the end.

## Decisions

Decisions confirmed on 2026-12-09:

1. **A specialization is a subclass of its type**, as AM-DD-2 has it. The earlier proposal is withdrawn.
2. **A profile that is not a specialization is a class the concept is also typed with** (a mixin):
   `a am4:ApplicationComponent, ex:Roadmap`. Both are classes. A specialization is the class that is a subclass of
   the concept's type.
3. **A model's own profiles live in the model's own graph** and are saved with it, unless the model already names a
   custom metamodel that declares them. Read here as: where the model conforms to a custom metamodel
   (`arch:modelConformsToMetamodel`), a profile that one of its classes stands for is that class; any other profile
   is the model's own. How a profile is matched to a class (its name and its type) is to settle when it is built.
4. **A specialization's descriptor builds on its parent's with `arch-vis:basedOn`**, widened from styles to
   descriptors (gap N1). It is a core-vis change in meta.
5. **The docs-site lists the module** in the Modules tab, with its switch, default and messages. The format itself is
   not described there.

## What ArchiMate 4 says

Chapter 14 of the ArchiMate 4 specification has two customization mechanisms, which are one mechanism:

- **A profile** is a named set of typed attributes, defined apart from the language and assigned to a concept when
  the modeller chooses. An attribute may have a default value. Basic types: string, integer, real, boolean,
  currency, date, URL; complex types: a structure of fields, and a list.
- **A specialization** is a profile whose name is the specialized concept's (*Social Network*, a specialization of
  Collaboration), assigned to the general concept. It has all the general concept's properties and may have attributes
  of its own. Several specializations may be assigned to one concept, and relationships can be specialized too.
  The default notation is a stereotype, *«Social Network»*, or *«a, b»* for several. A specialization may also be
  drawn with an icon, colours or fonts of its own.

## What the draft exchange format writes

A specialization is a profile in the draft's XML too. There is one construct, and a flag tells the two apart:

- `<profileDefinitions>` holds every profile and every specialization of the model. Each `<profileDefinition>` has its
  names (one per language), its documentation, the types it may be assigned to (`assignableType`, none: any concept),
  and `specialization="true"` for a specialization (default `false`). A specialization may name several assignable
  types, or none, as any profile may.
- A profile's attributes are not inside it: each is one of the model's `<propertyDefinition>`s, which names its profile
  (`profileDefinitionRef`). Its `type` is a basic type or the identifier of a type definition.
- `<typeDefinitions>`: named types, each a *structure* (fields, each a basic type or another type definition) or an
  *enumeration* (named literals), each name in several languages.
- A concept, element or relationship, lists the profiles assigned to it in `<profiles>`
  (`<profile profileDefinitionRef>`), specializations and other profiles alike. A view has none.
- A property's `<value>` is text, or, for a structure, its `<field fieldRef>` values.
- The draft has no default values: an attribute's default, which the specification has, is not exchanged.

## What a profile is in Linked.Archi: metamodel content, a custom metamodel when shared

A profile becomes the kind of resources a custom metamodel is made of: a class, the properties for it, a shape and,
for a look of its own, a notation descriptor. What differs is only where they are kept and who uses them:

- **An organization's profiles, used by many models, are a custom metamodel** (AM-DD-2, DD-13): a manifest
  (`arch:Metamodel`) that imports ArchiMate and names its documents: `arch:modelConcepts` for the classes and
  properties, `arch:formalRules` for the shapes, a notation set (`arch:notationSet`), and taxonomy additions. Models
  conform to it. la-gram loads it as it loads any uploaded metamodel (Req 1.15–1.18; LU-13).
- **A model's own profiles are the same resources in the model's own graph** (decision 3), with no manifest, saved with
  the model. The draft exchange format keeps them the same way, with the model.

Making a model's own profiles an organization's is moving those resources into a document of their own with a
manifest. la-gram could offer that later.

## A specialization as a subclass: what already works

Everything that reads a concept's type walks `rdfs:subClassOf`:

| What | What a subclass gets today |
|---|---|
| Palette | Its own entry: in its taxonomy group when the tailoring places it there (`am4tax:ApplicationDomain skos:narrower ex:Microservice`), else under **Other** (Req 2.24). |
| Notation | Its own descriptor where a notation set has one; else its parent's, the nearest superclass's (the kernel's `notation-resolver.ts`, step 4, which names AM-DD-2). |
| Label | `{type}` in a label expression is the name of the most specific type (la-gram's `mainType`): «Microservice», not «Application Component». |
| Relationship rules | A shape for a superclass applies to its subclasses (Req 4.2), so a specialization can be related as its parent can. |
| Validation | `sh:targetClass` on a superclass applies: the data graph has every `rdfs:subClassOf` axiom (Req 6.2). |
| Derivation | The rules match `rdf:type/rdfs:subClassOf*`. |
| Viewpoints | A viewpoint that names a class includes its subclasses (Req 2.8). |
| Model tree | The type filter keeps a type's kinds. |
| Properties tab | Properties whose `rdfs:domain` or `arch:domainIncludes` names the class or one of its superclasses, or that a SHACL shape for one of them covers; required from `sh:minCount`; the datatype from `sh:datatype` or `rdfs:range` (the kernel's `property-catalog.ts`). |

The relationship rules read a class's superclasses with the kernel's `graphScope`. That runs a query once over the
model's own graph and once over the metamodel documents, and joins the rows. A walk that starts in one half doesn't go
on into the other. So a subclass declared in a metamodel document of its own has all its superclasses. One declared in
the model's own graph reaches only its parent: the parent's own superclasses (ArchiMate's abstract classes) are in the
other half. This is from reading the code; it hasn't been tried yet. Decision 3 makes it a kernel fix to do first.

## A profile's attributes: properties and a shape

Each part of a profile has a construct already in use:

| Profile | Construct |
|---|---|
| An attribute | An `owl:DatatypeProperty` (an `owl:ObjectProperty` for a reference or an enumeration) with `arch:domainIncludes` the profile's class, as `cp:resilienceLevel` is. |
| Its basic type | `rdfs:range` and `sh:datatype`: `xsd:string`, `xsd:integer`, `xsd:decimal` (real), `xsd:boolean`, `xsd:date`, `xsd:anyURI` (URL). A currency has no XSD type: an amount, `xsd:decimal`, for now. |
| An enumeration | A SKOS concept scheme, each literal a concept (meta's DD-23), listed with `sh:in`; the kernel reads `sh:in` as the values to choose from (`property-shapes.ts`). |
| A list | A property shape with no `sh:maxCount 1`. |
| A structure | `sh:node`, a shape for its fields; the kernel already reads nested shapes. Its value is a resource, named by an IRI, since model data has no blank nodes. Left for later, as before: its value written as text, as the draft allows. |
| A default value | `sh:defaultValue`, SHACL's own term, which validation ignores. Nothing in the kernel reads it yet, and the draft doesn't exchange it. |
| Names, grouping | `sh:name`, `sh:order`; `sh:group` with a `sh:PropertyGroup` named for the profile, so a form lists its attributes together (the kernel reads groups). |
| What it may be assigned to | For a specialization, its superclass. For a mixin, a shape on its class: `sh:targetClass ex:Roadmap ; sh:or ( [ sh:class am4:ApplicationComponent ] [ sh:class am4:Artifact ] )`. Shapes decide what is offered, so la-gram offers the profile where the shape allows it. With no assignable type, there is no such shape. |

A mixin is not a subclass of `arch:Element`, so the palette doesn't list it as an element type, and `mainType` still
picks the ArchiMate type, whose chain of superclasses is longer. The exporter skips a class that is not the version's.
To check when it is built: whether the Properties tab offers the second class's properties, and what the model tree's
type filter shows for it. There is no gesture yet to add a class to a concept or take one away.

## Where the classes live

Decision 3: the model's own graph, and saved with the model, unless a custom metamodel the model conforms to declares
them. This changes three things:

- **la-gram's conventions.** "Model data lives in the store's default graph; each metamodel document in a named graph"
  gains: a model's own profiles (classes, their properties, shapes and notation) are in the model's graph.
- **The kernel reads them there.** The relationship rules' superclass walk has to cross from the model's graph into the
  metamodel documents (above). To check: whether validation takes shapes from the model's graph, and whether the
  notation lookup and the property catalog read descriptors and properties there. The palette snapshot already
  includes the model's graph.
- **Their IRIs.** A profile's class is named from its exchange identifier, as DD-41 names concepts
  (`element/{id}`). A specialization assignable to several types is a class for each, and the export writes them back
  as one profile. The exact form is to settle when it is built.

## Visual notation: a look per kind

Req 2.19 already says it: *a kind of element with a look of its own is a subclass with a descriptor of its own*. For a
specialization:

- **Nothing of its own:** it is drawn as its parent (resolver step 4), without the stereotype.
- **A descriptor of its own**, `arch-vis:notationFor ex:Microservice`, can give it an icon, colours, a shape and a label
  expression. The label expression `«{type}»` on one line and `{name}` on the next puts the stereotype above the name.
  The descriptor can be in two places:
  - **The tailoring's own notation set**, the one its manifest names (`arch:notationSet`). That set is a fallback
    layer, and a descriptor for the class itself (step 2) wins over an inherited one, so it is used in every
    presentation context.
  - **The published set.** The tailoring's own document, or the model's own graph, can say `arch-vis:inNotationSet
    archimate4not:ArchiMate40StandardNotation`: the kernel reads a set's descriptors from every graph
    (`notation.ts`). The descriptor is then used wherever that set is active.

**Gap N1: a descriptor of its own replaces its parent's.** It doesn't add to it, so showing only the stereotype meant
restating the parent's shape, colours, glyph and size. Decision 4: the descriptor says what it builds on,
`ex:MicroserviceNotation arch-vis:basedOn archimate4not:ApplicationComponentNotation`, and takes the parent's values
wherever it sets none, following the parent as it changes. core-vis already works this way for a style based on another.
The published descriptors have IRIs, though their default styles don't, so the descriptor is what is based on. To settle
in meta: which values come through (the default style value by value, the label expressions, the pre-rendered image),
and whether a descriptor based on another may itself be based on (a specialization of a specialization).

**Gap N2: one rule for every specialization.** A label expression on a presentation context (step 5 of core-vis's
order) can't show the stereotype for specializations only, because `{type}` always has a value. That needs a
descriptor for each specialization, which decision 4 makes a few lines, or a new placeholder that has a value only for
a concept drawn with a notation inherited from a superclass. Not needed for now.

## Presentation contexts: a set per audience

- **A label expression for each context, on the same descriptor.** core-vis's order puts the notation's expression for
  the context shown before its expression for every context. A specialization can say «Microservice» to Architects and
  Developers and give the name alone to Executives. This works today. The published ArchiMate 4 notation and contexts
  have no label expressions, so nothing competes with the specialization's.
- **A notation set for each context** (Req 2.15). The five ArchiMate 4 contexts all name the standard set, so today an
  audience differs by its label expressions, not by its set. A tailoring can bring a context of its own with a set of
  its own, such as a platform team's.
- **A type's name for each audience.** A concept's name for an audience is a `skosxl:altLabel` with
  `arch:inPresentationContext`. Given to a class, `{type}` doesn't read it yet: la-gram's `canvasLabelSource` takes the
  type's `skos:prefLabel` (gap N3, small, in la-gram).

```turtle
ex:Microservice a owl:Class ;
    rdfs:subClassOf am4:ApplicationComponent ;
    skos:prefLabel  "Microservice"@en ;
    skos:definition "An application component deployed and scaled on its own."@en .
am4tax:ApplicationDomain skos:narrower ex:Microservice .            # its place in the palette

ex:resilienceLevel a owl:ObjectProperty ;                           # an attribute, its values an enumeration
    skos:prefLabel      "Resilience level"@en ;
    arch:domainIncludes ex:Microservice .
ex:MicroserviceShape a sh:NodeShape ;
    sh:targetClass ex:Microservice ;
    sh:property [ sh:path ex:resilienceLevel ; sh:in ( ex:High ex:Medium ex:Low ) ;
                  sh:defaultValue ex:Medium ; sh:maxCount 1 ] .

ex:MicroserviceNotation a arch-vis:VisualNotation ;
    arch-vis:notationFor     ex:Microservice ;
    arch-vis:inNotationSet   archimate4not:ArchiMate40StandardNotation ;
    arch-vis:basedOn         archimate4not:ApplicationComponentNotation ;   # decision 4: the parent's look
    arch-vis:labelExpression ex:MicroserviceLabel, ex:MicroserviceLabelForExecutives .
ex:MicroserviceLabel a arch-vis:LabelExpression ;
    arch-vis:expression "«{type}»\n{name}" .
ex:MicroserviceLabelForExecutives a arch-vis:LabelExpression ;
    arch-vis:expression        "{name}" ;
    arch:inPresentationContext am4pc:ExecutiveContext .

ex:Roadmap a owl:Class ;                                            # a profile, not a specialization: a mixin
    skos:prefLabel "Roadmap"@en .
ex:RoadmapShape a sh:NodeShape ;                                    # the types it may be assigned to
    sh:targetClass ex:Roadmap ;
    sh:or ( [ sh:class am4:ApplicationComponent ] [ sh:class am4:Artifact ] ) .
```

## The draft exchange format, both ways

- **Import.** A `profileDefinition` with `specialization="true"` becomes a class, a subclass of the class of each type
  it may be assigned to (one class per type), with the profile's names and documentation. A concept it is assigned to
  is typed with that class instead of the general one; with several specializations, with each of them. Any other
  profile becomes a mixin class the concept is also typed with, its assignable types a shape. A `propertyDefinition` of
  a profile becomes a property for the profile's class, and a property shape for it: its datatype from its type,
  `sh:in` from an enumeration's concept scheme. Its values are values of that property, not `schema:PropertyValue`
  pairs. A property in no profile stays a pair, as today. Where the model conforms to a custom metamodel, a profile
  that one of its classes stands for is typed with that class (decision 3).
- **Export.** A concept's type is the version's type nearest above its class. Each class on the way up, and each mixin
  it is typed with, becomes a `profileDefinition` and a `<profile>` on the concept. A class that is a subclass of the
  concept's type is written `specialization="true"`, its assignable type that type. A mixin's assignable types come
  from its shape. The properties for the class become the profile's property definitions.
- **A subclass in the export (gap X1), fixed on 2026-12-09.** The export read only a concept's own classes: a concept
  typed only with `ex:Microservice` was left out of the file, and one typed with both `ex:Microservice` and
  `am4:ApplicationComponent` lost the specialization without a word, in 3.x too. Now `exchangeClassOf`
  (`exchange-versions.ts`) takes the most specific of the version's types above the concept's classes, through the
  kernel's `typeClosure`, which reads every graph, for elements and relationships alike. The specialization is left
  out and counted. The draft counts it too until profiles are written along with their import, so that a file reads
  back the same.
- **«a, b».** When a concept has several specializations, `{type}` gives one name. A path over the concept's types
  gives all of them, joined by ", ", as long as the concept isn't also typed with the general class, which decision 1
  doesn't need.

## Compared

| | A specialization a subclass, a profile a mixin (decided) | A profile a resource of the model (withdrawn) |
|---|---|---|
| New terms | None; `arch-vis:basedOn` widened to descriptors (N1) | Six in core |
| AM-DD-2 | Follows it | The second mechanism it rules out |
| Palette | An entry per specialization | None: assigned after a concept is made |
| A look of its own | A descriptor per kind (Req 2.19), based on its parent's | Only the stereotype, through a path in a label expression; a look can't depend on a value (Req 2.19) |
| Rules, validation, derivation, viewpoints | Inherited, as for any subclass | Unchanged: the concept keeps its type, and nothing can target the specialization |
| Where defined | The model's own graph, or a custom metamodel the model conforms to | The model |
| Exchange | Walks up to the version's type; makes classes on import | Maps one to one |

## Then, in order

Each step is cross-repository where it says so, and waits until it is started.

1. **meta**: core-vis's `arch-vis:basedOn` widened to descriptors, with what comes through (N1). A note in AM-DD-2 on
   profiles that are not specializations (mixins), on a model's own profiles, and on how the draft exchange format's
   profiles map.
2. **kernel**: the descriptor based on another in the notation lookup; the superclass walk across the model's graph
   and the metamodel documents; validation, the notation lookup and the property catalog reading a model's own
   profiles; `sh:defaultValue` read with the other parts of a property shape. A kernel release.
3. **la-gram**: X1 (a subclass exported as its type), done on 2026-12-09; then the draft's
   `<profileDefinitions>`, `<typeDefinitions>` and `<profiles>` imported and exported (AX4-12 replaced); N3; a gesture
   to add or remove a profile; the conventions' line on a model's own profiles.
4. **converters**: the same, by agreement.
