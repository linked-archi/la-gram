---
title: File formats and vocabulary
description: The RDF formats la-gram reads and writes, and the vocabulary its model files use.
---
# File formats and vocabulary

A la-gram model file is RDF: the model, its views and their layout, in the Linked.Archi vocabulary, in
whichever RDF format you choose. It holds only the model, never the metamodel, which is referred to by
its IRI. Any RDF tool can read it, and la-gram reads RDF that other tools wrote.

## Formats {#formats}

la-gram opens and saves models in six RDF formats. The format is chosen by the file's extension when a
file is opened, and by you when it is saved ([Files, import and export](../guide/files.md)).

| Format | Extension | Media type | Named graphs |
|---|---|---|---|
| Turtle | `.ttl` | `text/turtle` | no: one graph |
| **TriG** (the default) | `.trig` | `application/trig` | yes: a graph per layer |
| JSON-LD | `.jsonld` | `application/ld+json` | yes |
| N-Quads | `.nq` | `application/n-quads` | yes |
| N-Triples | `.nt` | `application/n-triples` | no |
| RDF/XML | `.rdf` | `application/rdf+xml` | no |

- **Default:** TriG. *File › Save* (++ctrl+s++) writes TriG, the model in its [graphs](#graphs), and
  [*Save to Git…*](../guide/git.md#save-to-git) proposes a `.trig` file; *File › Save as ▸* writes it in any of
  the six, Turtle among them.
- **The file name** is the model's name. The letters and digits of every script stay, and so do `.`, `_` and
  `-`. Each run of other characters, such as spaces, becomes a `-`: "Acme online shop" is saved as
  `Acme-online-shop.trig`, and "Онлайн магазин" as `Онлайн-магазин.trig`. A `-` or a `.` at the start or the end
  is left out. A picture of a diagram, a catalog's CSV file and the RDF of an element are named in the same way.
- **Turtle as la-gram writes it** has the same order, prefixes and layout every time, on any machine,
  so a text diff of two saves shows only what changed. The prefixes are the standard ones, then the
  metamodels' in order of their names (`am4:`, `am4mm:`, `am4vp:`), then the model's own (`m:`). `la-gram-git check` holds model files in Git to that form, and
  `la-gram-git fix` rewrites them into it ([la-gram-git](la-gram-git.md#fix)).
- **IRIs in the Linked.Archi layout**, as the converters write them — `{ns}element/{id}`, a shape
  `{view}#node-{id}` in its view's IRI, a part under its owner (a shape's `{view}#node-{id}-style`, an
  element's `{ns}element/{id}/name/…`) — are written in Turtle and TriG with the first of these that fits:
    1. a prefix per kind: the model's prefix and `e`, `r`, `v`, `f`, `d`, `doc`, `s` or `g`, for
       `element/`, `relationship/`, `view/`, `folder/`, `decision/`, `documentation/`, `stakeholder/`
       and `graph/`
       (`me:5`, and in TriG the graphs `mg:model`, `mg:semantic`, `mg:views`);
    2. a prefix per view, for a shape and its parts: the model's prefix, `v` and the first 8 hex characters
       of the SHA-256 of the view's IRI (`mve7282c35:node-5`, `mve7282c35:node-5-style`). What a local
       name cannot hold is escaped, a `/` as `\/`; a shape's name and its parts' have nothing to escape. A
       view keeps its prefix as other views come and go;
    3. relative to the model's namespace, which the file then names with `@base`
       (`<folder/Elements/item/5305a111ce38b42cb7c9>`, an item of a folder; `<view/SystemContext/node/5>`,
       a converter's older name for a shape);
    4. the whole IRI.

    A C4 model converted by `structurizr2linkedarchi`, given a fill colour in la-gram and saved:

    ```turtle
    @base <https://example.org/c4/bigbank/>.
    …
    @prefix me: <https://example.org/c4/bigbank/element/>.
    …
    @prefix mv: <https://example.org/c4/bigbank/view/>.
    @prefix mf: <https://example.org/c4/bigbank/folder/>.
    …
    @prefix mve7282c35: <https://example.org/c4/bigbank/view/Containers#>.
    …
    me:5 a c4:Container, arch:Element, arch:ModelConcept;
        dcterms:isPartOf mf:Elements;
    …
    <folder/Elements/item/5305a111ce38b42cb7c9> a <https://schema.org/ListItem>;
        <https://schema.org/item> me:5;
        <https://schema.org/position> 8.
    …
    mve7282c35:node-5 a arch-vis:ArchNode;
        arch-vis:archElement me:5;
        arch-vis:style mve7282c35:node-5-style;
        arch-vis:view mv:Containers.
    mve7282c35:node-5-style a arch-vis:Style;
        arch-vis:fillColor "#dae8fc".
    ```

    Where a loaded vocabulary already uses one of these prefixes for something else, it keeps it, and those
    IRIs are written by the next rule. The layout is meta's
    [IRI Minting](https://meta.linked.archi/docs/guide/iri-minting/) guide.
- **Comments** in a Turtle file are not kept: la-gram reads the triples and writes them anew.

The example model saved in each format, from the same session (`app.saveModel` in the built app):

```text
Acme-online-shop.ttl     text/turtle            9 287 characters
Acme-online-shop.trig    application/trig       9 431
Acme-online-shop.jsonld  application/ld+json   23 662
Acme-online-shop.nq      application/n-quads   41 987
Acme-online-shop.nt      application/n-triples 32 511
Acme-online-shop.rdf     application/rdf+xml   28 705
```

## Profiles {#profiles}

What part of the model a save writes.

| Profile | Writes | File name |
|---|---|---|
| **full** | the model, its views and their geometry: every box's place and size, every line's route | `<name>.<ext>` |
| no-geometry | the model and its views, without geometry: each view keeps the concepts it shows (`arch:inView`), only the coordinates go | `<name>.no-geometry.<ext>` |

- **Default:** full.
- *File › Save as › Turtle without diagram geometry* writes the no-geometry profile, in Turtle: the file to hand to a
  pipeline that reasons over the architecture and has no use for layout.
- **Opening a file without geometry** lays the diagram out in a grid, by type, six columns wide.

With the example model:

1. Open the example model, and choose *File › Save as › Turtle without diagram geometry*: the browser saves
   `Acme-online-shop.no-geometry.ttl`, which has `arch:inView` lines and no `arch-vis:ArchNode`.
2. Open that file with *File › Open…*: la-gram says *Opened Acme-online-shop.no-geometry.ttl: 112
   triples, 8 elements laid out.*

## Graphs {#graphs}

In a format that names graphs (TriG, N-Quads, JSON-LD), la-gram writes the model in four graphs, named in
the model's namespace `{ns}`:

| Graph | Holds |
|---|---|
| `{ns}graph/model` | the curated model: the `arch:Model` resource — its name, namespace and the metamodels it conforms to — the folders, their list entries and the folder each concept is in |
| `{ns}graph/semantic` | the elements, the relationships, the views and what each view shows |
| `{ns}graph/views` | the geometry: nodes, links and their bounds, which can be dropped on its own |
| `{ns}graph/provenance` | how the model came to be: every `prov:` statement, and what a PROV class types — la-gram's editing activities, la-gram itself and the people ([Last changed](../guide/properties.md#last-changed)), a converter's run and source, a derivation's activity — and what replaced what: `dcterms:replaces`, `dcterms:isReplacedBy`, and a former IRI's `owl:sameAs` |

- Turtle, N-Triples and RDF/XML cannot name graphs, so they hold the four together. `arch:inModel` on
  every concept keeps membership clear there.
- **On opening**, every statement goes into one graph, whichever graph it came in; the graphs are made
  again on saving. Each statement is put where the Linked.Archi converters put it, so a converted model
  opened and saved keeps every statement in its graph.

The example model in TriG, abridged to one resource in each graph:

```trig
@prefix arch: <https://meta.linked.archi/core#>.
@prefix arch-vis: <https://meta.linked.archi/core-vis#>.
@prefix skos: <http://www.w3.org/2004/02/skos/core#>.
@prefix xsd: <http://www.w3.org/2001/XMLSchema#>.
@prefix am4: <https://meta.linked.archi/archimate4/onto#>.
@prefix am4mm: <https://meta.linked.archi/archimate4/metamodel#>.
@prefix m: <https://example.org/acme/shop/>.
<https://example.org/acme/shop/graph/model> {
m:model a arch:Model;
    skos:prefLabel "Acme online shop"@en;
    arch:modelConformsToMetamodel am4mm:ArchiMate4
}
<https://example.org/acme/shop/graph/semantic> {
m:web-shop a am4:ApplicationComponent;
    skos:prefLabel "Web shop"@en;
    am4:qualifiedRealization m:web-shop-realizes-online-ordering;
    am4:realizes m:online-ordering;
    arch:inModel m:model;
    arch:inView m:view-service-realization.
}
<https://example.org/acme/shop/graph/views> {
m:node-web-shop a arch-vis:ArchNode;
    arch-vis:archElement m:web-shop;
    arch-vis:bounds-h "55"^^xsd:double;
    arch-vis:bounds-w "120"^^xsd:double;
    arch-vis:bounds-x "240"^^xsd:double;
    arch-vis:bounds-y "280"^^xsd:double;
    arch-vis:view m:view-service-realization.
}
```

## The vocabulary {#vocabulary}

The terms a model file uses, from the Linked.Archi core
([`arch:`](https://meta.linked.archi/core#) and [`arch-vis:`](https://meta.linked.archi/core-vis#)) and
from the metamodel (here ArchiMate 4.0, `am4:`):

| Term | On | Says |
|---|---|---|
| `arch:Model` | the model resource, `{ns}model` | this is a model |
| `arch:modelConformsToMetamodel` | the model | the metamodel it follows, by IRI |
| `vann:preferredNamespaceUri`, `vann:preferredNamespacePrefix` | the model | its namespace and prefix, when they are not the model IRI's own |
| `skos:prefLabel` | anything | its name, per language |
| `arch:inModel` | every element, relationship and view | which model it belongs to |
| `dcterms:created`, `dcterms:modified` | the model, an element, a relationship, a view | when it was made, and last changed, as `xsd:dateTime`; la-gram writes them as it is edited |
| `prov:wasGeneratedBy`, `prov:generatedAtTime` | the same | the editing activity that changed it last, and when: in the provenance graph |
| `prov:Activity`, `prov:startedAtTime`, `prov:endedAtTime`, `prov:wasAssociatedWith` | an editing activity, `{ns}provenance/edit-{uuid}` | one user's edits in one la-gram, from the first change after opening or saving to the save; la-gram at its version and the user |
| `prov:SoftwareAgent`, `schema:SoftwareApplication`, `schema:name`, `schema:softwareVersion` | `https://app.linked.archi/la-gram/v{version}` | la-gram at a version, its page |
| `prov:Person`, `schema:name`, `schema:email`, `schema:sameAs`, `schema:alternateName` | a user, `{ns}provenance/user-{digest}`, the digest of their Git account's page, else their address, else their name | who made the edits: their name and address, as *File › Settings… › You* says, and their Git account's page and username |
| `arch:View`, with `arch:Diagram`, `arch:Catalog` or `arch:Matrix` | a view | a view, and its kind |
| `arch:viewConformsToViewpoint` | a view | its viewpoint |
| `arch:inView` | a concept | a view that shows it |
| `arch:source`, `arch:target` | a relationship | its two ends |
| `arch:sourceMultiplicity`, `arch:targetMultiplicity`, or a language's subproperties of them (`am4:sourceMultiplicity`) | a relationship | how many may be at each end, as a plain string: `1`, `*`, `0..1`, `1..*` ([Multiplicity](../guide/canvas.md#multiplicity)) |
| `rdf:reifies` | a relationship | the plain triple it stands for, as an RDF 1.2 triple term |
| `arch-vis:ArchNode`, `arch-vis:Link` | geometry | a box in a diagram, a line in a diagram |
| `arch-vis:archElement`, `arch-vis:archRelationship` | a node, a link | what it draws |
| `arch-vis:bounds-x`, `-y`, `-w`, `-h` | a node | its place and size, as `xsd:double` |
| `arch-vis:zOrder` | a node | what it is drawn above: among the nodes in the same place, the higher above, as `xsd:integer`; none for 0 — and nodes with the same, in the order of their IRIs |
| `arch-vis:view` | a node, a link | the diagram it is in |
| `arch:prefVisNotation`, `arch:altVisNotation` | an element | its own picture for every presentation; one for a presentation, a `schema:ImageObject` with its `schema:contentUrl` and `arch:inPresentationContext` |
| `arch-vis:style` | a node, a link | its own look: one for every presentation, and one for each (`arch:inPresentationContext` on the style). Among its values, the pictures: `arch-vis:image` inside it, at `arch-vis:imagePosition`; `arch-vis:iconSymbol`, a picture in place of its glyph, as its figure (`arch-vis:IconCentric`) or its badge (`arch-vis:ShapeWithBadge`); `arch-vis:useElementPicture true`, its element's picture there instead |
| `arch-vis:StyleSet`, `arch-vis:usesStyleSet` | a style set, `{ns}styleset/{uuid}`; the model | a set of [named styles](../guide/appearance.md#styles) the model's diagrams share, named with `skos:prefLabel`; the model uses it |
| `arch-vis:inStyleSet` | a named style, `{set}/style/{uuid}`; its look for a presentation, `{style}/{hash}` | a style of the set, named, for every presentation; its look for one presentation another style of the set, with `arch:inPresentationContext` and `arch-vis:basedOn` the style |
| `arch-vis:basedOn` | a node's or a link's style | the named style, or its element's own look, it takes its values from where it sets none: for a presentation, that style's look for it first |
| `arch-vis:conceptStyle` | an element, a relationship | its [own look](../guide/appearance.md#element-look): `{concept}/style` for every presentation, `{concept}/style/{hash}` for one, drawn only on its placements based on it |

**Every relationship is written twice**: as the plain triple (`m:card-payment am4:serves m:web-shop`),
which any RDF tool can query, and as a relationship resource with its type, its ends and its own
properties. `rdf:reifies` links the two, and the element points to the resource
(`am4:qualifiedServing`). Two relationships of the same type between the same two elements stand for the
same plain triple, so the model has it once, for as long as one of them is there. Every IRI la-gram makes
is in the model's namespace, in the Linked.Archi layout —
`element/…`, `view/…`, a node `view/…#node-…` in its view — so the Turtle reads `me:…`, `mv:…`,
`mv3ef7da72:node-…`; a model saved before keeps its names (`m:element-…`, `m:node-…`) and is written as it
was. Opening a file keeps the two in step: a relationship
without `rdf:reifies` is given the triple its type's predicate names, and one whose triple names other ends
than its `arch:source` and `arch:target` is made to name its own, its predicate kept. A relationship whose
plain triple the file does not have is given it, unless it is a
[derived relationship](../guide/model-tree.md#derived-relationships).

**A custom property** — a name and a value no vocabulary declares ([Custom
properties](../guide/properties.md#custom-properties)) — is a `schema:PropertyValue` the concept has through
`schema:additionalProperty`, with its `schema:name` and `schema:value` as plain text. It is named under the
concept: `property/` and the first 20 hex characters of the SHA-256 of the concept's IRI, `property`, and the
pair's property ID, name, value and description, each written as its length, `:`, itself and `;` — an absent one as
`-;` — and after them, for a value in a language, its language tag in lower case, written the same way. That is the
name the Linked.Archi converters give it, so the same name and value on the same concept are one
resource whichever wrote them. A pair an [ArchiMate exchange file](../guide/files.md#import-archimate-exchange) gave
several values has a `schema:value` for each, a text in its language, and is named by the file's last. An amount in
a currency is a part of its pair: a `schema:MonetaryAmount` with its `schema:value` and `schema:currency`, named
`value/` under the pair and the first 20 hex characters of the SHA-256 of the pair's IRI, `value`, the amount and
the currency, written as above. A pair keeps its IRI when its value is edited or the property is
[renamed](../guide/properties.md#rename-a-custom-property), so it may no longer match what the pair says. A pair made
when a name and value are already taken by an edited one is named `property/` and a UUID instead.

**A link written only as a triple** is a relationship once the file is open. A tool or a hand-written file
may state `m:card-payment am4:serves m:web-shop` and nothing more; la-gram gives it the resource, of the most
general type whose predicate it is (`am4:Serving`), named `relationship/` and the first 20 hex characters of
the SHA-256 of the triple's three IRIs, space-separated — the name the Linked.Archi derivation rules give it,
so opening the file again, or in another window of a shared room, makes no second one. A resource made for a
triple before, named `relationship-` and 40 hex characters, keeps its name. A triple of the inverse a vocabulary declares of a drawn
predicate (`ap:taskOfActivity`, of `ap:hasTask`) is the same link read the other way: its resource, and its
drawn triple, run the drawn way. A triple between something that is no concept of the model, or of a predicate
two unrelated types share, is left as it is. The file changes on the next save.

The Serving from *Card payment* to *Web shop*, as la-gram writes it:

```turtle
@prefix arch: <https://meta.linked.archi/core#>.
@prefix rdf: <http://www.w3.org/1999/02/22-rdf-syntax-ns#>.
@prefix skos: <http://www.w3.org/2004/02/skos/core#>.
@prefix am4: <https://meta.linked.archi/archimate4/onto#>.
@prefix m: <https://example.org/acme/shop/>.
m:card-payment a am4:Service;
    skos:prefLabel "Card payment"@en;
    am4:qualifiedServing m:card-payment-serves-web-shop;
    am4:serves m:web-shop;
    arch:inModel m:model;
    arch:inView m:view-service-realization.
m:card-payment-serves-web-shop a am4:Serving;
    rdf:reifies <<(m:card-payment am4:serves m:web-shop)>>;
    arch:inModel m:model;
    arch:inView m:view-service-realization;
    arch:source m:card-payment;
    arch:target m:web-shop.
```

## RDF from other tools {#foreign-rdf}

A file with no `arch:Model` in it, written by another tool or by hand, opens too. la-gram adopts it:

- it makes a model resource in a new namespace under the [`base`](url-parameters.md#base), named after
  the file (`inventory.ttl` gives the model "inventory"), conforming to the metamodels loaded;
- it makes every element and view a member of the model (`arch:inModel`);
- it makes each link the file states only as a triple a relationship ([The vocabulary](#vocabulary));
- it gives the model a diagram view, *Default View*, when it has none;
- when no view has any geometry, it places every element in that view in a grid, by type, six columns
  wide, and draws the relationships among them;
- the triples it read stay as they are, and are saved with the model.

A file of two application components, from another tool:

```turtle
@prefix am4: <https://meta.linked.archi/archimate4/onto#>.
@prefix skos: <http://www.w3.org/2004/02/skos/core#>.
@prefix ex: <https://example.org/acme/inventory/>.
ex:web-shop a am4:ApplicationComponent; skos:prefLabel "Web shop"@en; am4:serves ex:warehouse.
ex:warehouse a am4:ApplicationComponent; skos:prefLabel "Warehouse"@en.
```

Opened as `inventory.ttl`, la-gram says *Opened inventory.ttl: 5 triples, 2 elements laid out.* Saved
again, the file has these new statements (the UUIDs, and the view's prefix, which is named after its IRI,
shortened to `…`):

```text
m:model a arch:Model;
    vann:preferredNamespacePrefix "m";
    vann:preferredNamespaceUri "https://example.org/archimate/…/";
    skos:prefLabel "inventory"@en;
    arch:modelConformsToMetamodel am4mm:ArchiMate4.
<https://example.org/acme/inventory/web-shop> … am4:qualifiedServing mr:e26428537a5663f1d196;
    arch:inModel m:model; arch:inView mv:….
mr:e26428537a5663f1d196 a am4:Serving;
    rdf:reifies <<(<https://example.org/acme/inventory/web-shop> am4:serves <https://example.org/acme/inventory/warehouse>)>>;
    arch:inModel m:model; arch:inView mv:…;
    arch:source <https://example.org/acme/inventory/web-shop>; arch:target <https://example.org/acme/inventory/warehouse>.
mv:… a arch:Diagram, arch:View; skos:prefLabel "Default View"@en; arch:inModel m:model.
mv…:node-… a arch-vis:ArchNode; arch-vis:archElement <https://example.org/acme/inventory/web-shop>; …
mv…:link-… a arch-vis:Link; arch-vis:archRelationship mr:e26428537a5663f1d196; …
```

The elements keep their own IRIs, and the `am4:serves` triple gets a relationship,
`mr:e26428537a5663f1d196`, drawn between the two.

## Older la-gram files {#older-models}

Files from earlier versions of la-gram and of the Linked.Archi core use terms that have since been
retired. la-gram rewrites them as it opens the file, and saves the current terms:

| Retired | Becomes |
|---|---|
| `arch:partOfModel` | `arch:inModel` |
| `arch:exposedInView` | `arch:inView` |
| `arch:conformsToMetamodel` | `arch:modelConformsToMetamodel` |
| `arch:relSource`, `arch:relTarget` | `arch:source`, `arch:target` |
| `arch:viewpoint` on a view | `arch:viewConformsToViewpoint` |
| `arch:contains` from a view to a concept | `arch:inModel` on the view |
| `arch:relPredicate` on a relationship | the relationship's class and the plain triple. A predicate no loaded metamodel defines leaves a generic `arch:QualifiedRelationship`, and la-gram says so |
| bounds and `arch-vis:view` on an element (la-gram 0.1 and earlier) | a node in each view it named, or in the first view |

The message after opening ends with *older vocabulary migrated* when anything was rewritten.

```turtle
@prefix arch: <https://meta.linked.archi/core#>.
@prefix am4: <https://meta.linked.archi/archimate4/onto#>.
@prefix skos: <http://www.w3.org/2004/02/skos/core#>.
@prefix ex: <https://example.org/acme/legacy/>.
ex:model a arch:Model; skos:prefLabel "Acme, an older file"@en;
    arch:conformsToMetamodel <https://meta.linked.archi/archimate4/metamodel#ArchiMate4>.
ex:web-shop a am4:ApplicationComponent; skos:prefLabel "Web shop"@en; arch:partOfModel ex:model.
```

Opened as `legacy.ttl`: *Opened legacy.ttl: 6 triples, 1 elements laid out, older vocabulary migrated.*
Saved again, it has `arch:modelConformsToMetamodel` and `arch:inModel` in place of the two retired terms.
