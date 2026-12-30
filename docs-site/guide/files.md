---
title: Files, import and export
description: How la-gram opens and saves model files in six RDF formats, saves without diagram geometry, imports and exports ArchiMate Exchange files, and exports a view as SVG, PNG or CSV.
---
# Files, import and export

A model is a file of RDF: TriG by default, or any of five other formats. la-gram does not save on its
own; the *File* menu opens and saves, imports and exports an ArchiMate Exchange file, exports the open
diagram as a picture, to a file or to the clipboard, and saves the open catalog as a CSV file. A CSV file is imported
into a catalog with the button above its tables ([Import a CSV file](catalog-and-matrix.md#import-csv)). In the
browser, a file opens from your computer and saves as a download. What is in the file, its graphs and its vocabulary, is in
[File formats and vocabulary](../reference/file-formats.md).

## The File menu {#file-menu}

The *File* menu is in sections, each entry with its icon:

| Section | Entries |
|---|---|
| opening | *New model*, *Open…* (++ctrl+o++), *Import ArchiMate exchange…*, *Export ArchiMate exchange…* ([below](#export-archimate-exchange)) |
| saving | *Save* (++ctrl+s++, TriG), *Save as ▸* with each format, *Git ▸* with Git storage's entries ([Git](git.md#file-menu)) |
| the open view | *Export view ▸*: *Save as SVG…* and *Save as PNG…* for a diagram ([below](#export-svg-png)), *Save as CSV…* for a catalog ([Export as CSV](catalog-and-matrix.md#export-csv)), *Copy as PNG*, *Copy as SVG* |
| settings | *Model settings…*, *Settings…* |

A submenu (▸) opens when the pointer is over its entry, or on a click; with the keyboard, ++arrow-right++
or ++enter++ opens it at its first entry and ++arrow-left++ or ++esc++ closes it. On a Mac the keys are
++cmd+o++ and ++cmd+s++ ([Keyboard and mouse](../reference/keyboard.md#files)).

1. Open *File*, and point at *Save as*: the six formats, then *Turtle without diagram geometry*.
2. Point at *Export view*: the open diagram to a file or to the clipboard, and the open catalog to a CSV file.

## Open {#open}

*File › Open…* opens a model file: `.ttl`, `.trig`, `.jsonld`, `.nq`, `.nt` or `.rdf`. It replaces the
open model, after asking ([Unsaved changes](#unsaved-changes)), and says what it did: *Opened
shop.ttl: 223 triples.*, with what it laid out when the file [gives no positions](#no-positions), and whether an
older vocabulary was migrated. The metamodels loaded are those the file declares
(`arch:modelConformsToMetamodel`): the others are unloaded, and those not loaded yet are loaded — an ArchiMate 3.2
model opened after an ArchiMate 4.0 one has 3.2's palette alone. Metamodels the file declares that could not be
loaded are named (*Could not load: …*), and the model goes on declaring them, in the file you save too. A file that declares none keeps the metamodels loaded. While a large file opens, a spinner says so (*Opening shop.trig…*); it shows only
when opening takes more than a moment. Importing an ArchiMate exchange file shows it too.

A file of RDF that is not a la-gram model is opened too: la-gram adopts its model resource, its
membership and a view.

1. Choose *File › Open…*, or press ++ctrl+o++.
2. Choose [shop.ttl](../examples/shop.ttl), saved from this site. The diagram opens.

### A model without positions {#no-positions}

Some files do not say where the shapes of a diagram are, for example a model converted from PlantUML. la-gram lays
such a diagram out as the model opens, as [*Arrange view*](canvas.md#arrange-view) does, with the choices last made there:

- Each diagram in which no shape has a position is laid out: *Opened shop.trig: 725 triples, 3 diagrams laid
  out.* A shape whose size the file does not give gets the default size of its notation. A diagram in which one shape has
  a position stays as it is. [Annotations](canvas.md#annotations) stay where they are.
- When no view has a shape, every element is placed on the first diagram, with the relationships between them:
  *Opened Acme-online-shop.no-geometry.ttl: 153 triples, 8 elements laid out.*

This is part of opening the model: there is nothing to undo, and the model does not count as changed. The positions are
in the file once you save the model. Until then, they are worked out again each time the file is opened.

For a model opened [from Git](git.md), the *Git* tab counts the new positions as local changes, because the file in Git
does not have them. If [auto-commit](git.md#auto-commit) is on for that file, it commits them, also when you change nothing else.

The diagrams of a model have 10 seconds together. Those that are not laid out by then are placed in a grid, and so is a
diagram that is too large to lay out. The message says how many, and why.

A diagram without positions that comes into the open model later, for example with
[*Update from main…*](git.md), is not laid out. Use [*Arrange view…*](canvas.md#arrange-view) on it.

## Save {#save}

*File › Save*, or ++ctrl+s++ (++cmd+s++ on a Mac), saves the model as **TriG**, named after the model:
`Acme-online-shop.trig`. In the browser it is a download, where the browser saves them. Saved, the ● after
the model's name goes, and the title's •. TriG keeps the model in its [graphs](../reference/file-formats.md#graphs):
the model resource and its folders, its semantics — elements, relationships, views — the diagram geometry,
which a pipeline can drop on its own, and who changed what and when ([Last changed](properties.md#last-changed)),
as the Linked.Archi converters write them.
The example model, abridged:

```trig
@prefix arch: <https://meta.linked.archi/core#>.
@prefix arch-vis: <https://meta.linked.archi/core-vis#>.
@prefix am4: <https://meta.linked.archi/archimate4/onto#>.
@prefix am4mm: <https://meta.linked.archi/archimate4/metamodel#>.
@prefix skos: <http://www.w3.org/2004/02/skos/core#>.
@prefix m: <https://example.org/acme/shop/>.
@prefix mg: <https://example.org/acme/shop/graph/>.

mg:model {
m:model a arch:Model;
    skos:prefLabel "Acme online shop"@en;
    arch:modelConformsToMetamodel am4mm:ArchiMate4
}
mg:semantic {
m:web-shop a am4:ApplicationComponent;
    skos:prefLabel "Web shop"@en;
    am4:qualifiedRealization m:web-shop-realizes-online-ordering;
    am4:realizes m:online-ordering;
    arch:inModel m:model;
    arch:inView m:view-service-realization.
}
mg:views {
m:link-card-payment-serves-web-shop a arch-vis:Link;
    arch-vis:archRelationship m:card-payment-serves-web-shop;
    arch-vis:source m:node-card-payment;
    arch-vis:target m:node-web-shop;
    arch-vis:view m:view-service-realization.
}
```

A field you are typing in when you press ++ctrl+s++ is left first, so what it holds is saved too.

1. Change the model, and press ++ctrl+s++.
2. `Acme-online-shop.trig` is in your downloads, and the title loses its •.

## Save as {#save-as}

*File › Save as ▸* saves in another format, the extension after each entry:

| Entry | File |
|---|---|
| *Turtle* | `.ttl`: one graph, the four together; `arch:inModel` on every concept keeps membership clear |
| *TriG (graph per layer)* | `.trig`, as *Save* writes it |
| *JSON-LD* | `.jsonld`, with the graphs |
| *N-Quads* | `.nq`, with the graphs |
| *N-Triples* | `.nt` |
| *RDF/XML* | `.rdf` |
| *Turtle without diagram geometry* | `.no-geometry.ttl` ([below](#save-without-geometry)) |

Each opens again with *File › Open…*.

1. Choose *File › Save as › N-Triples*.
2. `Acme-online-shop.nt` has one statement a line:

```text
<https://example.org/acme/shop/web-shop> <http://www.w3.org/2004/02/skos/core#prefLabel> "Web shop"@en .
```

## Save without diagram geometry {#save-without-geometry}

*File › Save as › Turtle without diagram geometry* saves Turtle without the diagram geometry, the
`arch-vis:` nodes, links, bounds and routes: `Acme-online-shop.no-geometry.ttl`. The views stay, as views
with their members (`arch:inView`); only the coordinates go. It is the file to hand to a pipeline that
reasons over the architecture and has no use for layout. Opened again, its diagrams are laid out afresh:
*Opened Acme-online-shop.no-geometry.ttl: 153 triples, 8 elements laid out.*

1. Choose *File › Save as › Turtle without diagram geometry*.
2. Open the file in a text editor: no `arch-vis:ArchNode`.

## Import ArchiMate exchange {#import-archimate-exchange}

*File › Import ArchiMate exchange…* reads an ArchiMate Model Exchange File (`.xml`), the format every
ArchiMate tool writes, Archi, BiZZdesign and Sparx among them. It is a 3.x format, so it is read as
**ArchiMate 3.2**, which la-gram bundles for this, and replaces the open model after asking. A file in the draft
ArchiMate 4 exchange format is read as an ArchiMate 4 model while
[*ArchiMate 4 exchange (draft)*](settings.md#modules-tab) is switched on, as it is at first; with it off, la-gram
says *The ArchiMate 4 exchange format is a draft, read and written as a test feature: switch on “ArchiMate 4 exchange
(draft)” in File › Settings… › Modules.*

| In the exchange file | In la-gram |
|---|---|
| elements and relationships | ArchiMate 3.2 elements and relationships (an access's read or write kind, a directed association); a relationship type spelt with *Relationship* after it, `ServingRelationship`, as the type |
| a type named as ArchiMate 2.1 named it | the 3.2 type, as the ArchiMate converter reads it: `InfrastructureService`, `InfrastructureFunction` and `InfrastructureInterface` the technology ones, `Network` a communication network, `CommunicationPath` a path, `Junction` an and-junction, `UsedBy` serving, `Realisation` and `Specialisation` realization and specialization |
| an influence's strength (`modifier="++"`) | its *Influence Strength* in the Properties tab, `++` (`am:influenceStrength`), as the ArchiMate converter writes it |
| the `identifier` of the model, an element, a relationship, a view, a folder, a node and a connection | kept as the file gives it (`dcterms:identifier`), and written back when the model is exported. An element's, a relationship's and a view's is its *Identifier* in the Properties tab |
| names, documentation | names, definitions, each in its language: the first in each. A text that names no language is in the model's: its first name's, else English. An element or a view with no name has none: such a view is listed by its identifier, and its tab is titled *Untitled view* |
| the model's `version`, and its `<metadata>` in Dublin Core's elements (`<dc:title>`, `<dc:creator>`) | kept on the model as written: its version (`owl:versionInfo`), and each element as the property of its name (`dc:title`), in its language where it says one |
| properties of the model, its elements, relationships and views | [custom properties](properties.md#custom-properties), as the ArchiMate converter writes them: the same property in a file imported and the same file converted is one resource, and two of one name are two values. A property with several `<value>`s — a text in each language, or several values — keeps each, a value in the language the file gives it (`xml:lang`) |
| an amount with its unit: the `unit` and `value` fields of a value, in a property whose definition is a `currency` | the amount in that currency (a `schema:MonetaryAmount`): *450.50* with *EUR* beside it in the [Properties tab](properties.md#custom-properties) |
| property definitions | kept with the model, whether a property names one or not: its identifier, names, documentation, type and default value |
| diagrams, their viewpoints | diagram views, with ArchiMate 3.2's viewpoint of the name the file gives (*Application Cooperation*). A name the format lists and ArchiMate 3.2 has no viewpoint of — *Application Platform*, *Goal Contribution* and *Principles*, or one of ArchiMate 2.1's, such as *Introductory* — is a [viewpoint of the model's own](#own-viewpoints), with that name and nothing else; any other name is none |
| the viewpoints the file defines (`<viewpoints>`), and a view's reference to one (`viewpointRef`) | viewpoints of the model's own, each under its identifier with its names, its documentation, what it is for (`<viewpointPurpose>`) and the element and relationship types it allows; the view conforms to the one it refers to ([a model's own viewpoints](#own-viewpoints)) |
| nodes, nested ones | placements, nested |
| connections and their bendpoints | lines, through their bends, each end where the file gives it (`<sourceAttachment>`, `<targetAttachment>`), else where the file's tool drew it ([line ends](#line-ends)) |
| styles | each placement's look: fill and line colours, line width, font. A fill colour written straight in a node, with no `<style>` around it, as some tools write a file in ArchiMate 2.1's form, is the placement's fill too |
| a node drawn as its icon (`notation="icon"`), a text's alignment (`<labelAlignment>`), where a relationship's name was moved to (`<labelPosition>`) | the placement drawn as its icon, its text aligned and placed as the file says, the line's name where the file puts it: what the draft ArchiMate 4 exchange format adds to a view, which some 3.x files hold too |
| groups and notes, and the lines from them | groups, notes and lines from figures, a line's label what it says: its first label, in its language |
| a note that holds other nodes (a `Label` with `<node>`s in it) | a group: in the format only a group or an element holds nodes, as on the canvas |
| a reference to another view (a `Label` with a `viewRef`) | a [view reference](canvas.md#view-references) to that view; a note when the file has no such view |
| the views of a file in ArchiMate 2.1's form: each `<view>` straight in `<views>`, named by its `<label>`s, its nodes and connections naming what they show in lower case, `elementref` and `relationshipref` | diagram views as any other, each named by its labels in their languages, with its placements and its lines, as the ArchiMate converter reads them. An [export](#export-archimate-exchange) writes them as a 3.x file has them |
| a node of such a view that names no element: nothing says what it is, as `xsi:type` does in a 3.x file | a group where it is marked one (`type="group"`) or holds other nodes; else a note |
| folders (`<organizations>`) | the [model's folders](model-tree.md#folders), nested, each element, relationship and view in its folder, as the ArchiMate converter writes them ([folders](#folders)) |

It says what it imported (*Imported … elements, … relationships, … views, … folders.*, the folders when the
file has them), and names the types it skipped (*Skipped unknown types: …*): types the ArchiMate 3.2
ontology does not define are reported, not invented. What the model does not keep of the file it says too, as a
warning (*Not kept: …*), and, apart from it, what it keeps and an export writes another way than the file did
(*Kept, but exported differently: …*): [what is not kept](#not-kept) lists both. These messages stay in the bottom
right corner until you close each with its ×; several stack, the newest last, and scroll once they take two fifths of
the window's height ([Messages](index.md#messages)). So does why a file could not be imported: *Not an ArchiMate
exchange file (root element &lt;notes&gt;)*.

A file's profiles are imported as [types the model keeps itself](metamodels.md#model-own-types), from a 3.x file
as from one in the draft ArchiMate 4 exchange format, and counted: *Imported 45 elements, 19 relationships, 2
views, 2 folders, 4 profiles.*

| A profile | In la-gram |
|---|---|
| a specialization of an element type | a kind of that type: in the [palette](palette.md) where its type is, drawn as its type with its name above the element's, «Online order» above *Handle order* |
| a specialization of a relationship type | a kind of that relationship, offered wherever its type is, its line drawn as its type's |
| any other profile | a class an element or a relationship is of beside its type; the concept is drawn and listed as its type |
| a property of a profile | a property of what has the profile, in the [Properties tab](properties.md#properties-tab) with the values it takes: a date, a number, one of the values listed |
| a type that lists its values | the values a property of that type takes |
| a type with fields (a structure) | not imported: a property of it is text, a value of it its fields as one text |

What it did not make of them it says, such as *Not imported: 1 structure (a value of it is kept as text) and 2
assignments of a specialization to a concept of a type it is not for.* A property whose value is not what its
profile takes stays a [custom property](properties.md#custom-properties): *Kept as custom properties: 3 properties
whose value is not what their profile takes.* So does a property of a profile that has several `<value>`s, or an
amount with its currency, so that an export writes it as the file has it.

#### Where a file's definitions show {#where-definitions-show}

[*Model settings*](models-and-views.md#model-settings-definitions) lists a model's profiles, property definitions
and lists of values, to read. Each also shows where it is used; all are kept with the model, and an export writes
them back.

| The file defines | Where it shows |
|---|---|
| a profile that is a specialization | in the [palette](palette.md), and above the name of each element of it on a diagram |
| any other profile | on a concept that has it: in the [information tab](properties.md#information-tab), a *Profile* row under its *Type*, which names the profile and cannot be changed. A concept with two profiles has two rows |
| a property definition of a profile | in [*Properties*](properties.md#properties-tab), for a concept that has the profile: with its value, or in *+ Add property* while it has none |
| any other property definition | as the name of each [custom property](properties.md#custom-properties) that names it, and by its name in *+ Add property* for every concept, whether one has it or not. A custom property added under its name is a value of it, and an export writes it under that definition ([A property the model defines](properties.md#model-defined-properties)) |
| a type that lists its values | as the choices of a property of that type |

The [*SPARQL Query* tab](sparql.md) lists them too, with whatever else a query asks of them. The model's profiles,
with how many concepts have each:

```sparql
PREFIX owl: <http://www.w3.org/2002/07/owl#>
PREFIX skos: <http://www.w3.org/2004/02/skos/core#>

SELECT ?profile ?name (COUNT(?concept) AS ?concepts) WHERE {
  ?profile a owl:Class ; skos:prefLabel ?name .
  FILTER(lang(?name) = "en")
  OPTIONAL { ?concept a ?profile }
}
GROUP BY ?profile ?name
ORDER BY ?name
```

Its property definitions, each with its name, the profile it belongs to and the type its values take, where it
has them:

```sparql
PREFIX rdf: <http://www.w3.org/1999/02/22-rdf-syntax-ns#>
PREFIX rdfs: <http://www.w3.org/2000/01/rdf-schema#>
PREFIX owl: <http://www.w3.org/2002/07/owl#>
PREFIX skos: <http://www.w3.org/2004/02/skos/core#>
PREFIX arch: <https://meta.linked.archi/core#>

SELECT DISTINCT ?property ?name ?profile ?takes WHERE {
  VALUES ?kind { rdf:Property owl:DatatypeProperty owl:ObjectProperty }
  ?property a ?kind .
  OPTIONAL { ?property skos:prefLabel ?name . FILTER(lang(?name) = "en") }
  OPTIONAL { ?property arch:domainIncludes ?profile }
  OPTIONAL { ?property rdfs:range ?takes }
}
ORDER BY ?profile ?name
```

And its lists of values, a row for each value:

```sparql
PREFIX skos: <http://www.w3.org/2004/02/skos/core#>

SELECT ?list ?value ?name WHERE {
  ?value skos:inScheme ?list ; skos:prefLabel ?name .
  FILTER(lang(?name) = "en")
}
ORDER BY ?list ?name
```

Each asks for the English names: change `"en"` for a file that names its definitions in another language.

### What is not kept {#not-kept}

A model keeps what its file holds, so that the model [exported](#export-archimate-exchange) at once
[holds it again](#imported-and-exported). Where the two differ, the import says so after what it imported, in two
messages:

- *Not kept:*, a warning: what the model does not hold, or holds less of than the file says.
- *Kept, but exported differently:*, a note: what the model keeps whole and an export writes another way than the
  file did ([below](#exported-differently)). Nothing of it is lost.

Each part says what of the file it is and, in brackets, what the model made of it, or why. A file whose note has
two labels imports with *Not kept: 1 label where a group, a note or a line has several (its first is kept).*
Several parts are listed, each on a line of its own, in the order of the tables below. A file that lists two
elements outside any folder, and whose view names the viewpoint *Application Co-operation*, imports with:

```text
Kept, but exported differently:
• 2 elements, relationships or views listed outside any folder (they are in no folder, and an export lists only what a folder holds)
• the spelling of 1 viewpoint name (written as the format lists it)
```

**Not imported.** What the model has nothing of comes first. An element or a relationship of a type ArchiMate 3.2
does not define is not imported either, and is named in *Skipped unknown types: …*

| The message says | Of the file | The model keeps |
|---|---|---|
| *1 element that says no type (not imported)*, and the same of a relationship | an `<element>` or a `<relationship>` with no `xsi:type` | nothing |
| *1 relationship to or from what was not imported (not imported)* | a relationship whose source or target was not imported | nothing |
| *the file’s catalogs and matrices, views that are not diagrams (not imported)* | `<catalogs>` and `<matrices>` in `<views>` | nothing |
| *2 placements in a view of what was not imported* | a `<node>` that places an element not imported | nothing |
| *1 line in a view of or to what was not imported* | a `<connection>` of a relationship not imported, or to a node not drawn | nothing |
| *1 reference to a view the file does not have* | a note's `viewRef` that names no view of the file | the note |
| *1 reference to a view on a shape that is no note (only a note opens a view)* | a `viewRef` on an element's placement or on a group | the shape |

**Folders** ([folders](#folders)):

| The message says | Of the file | The model keeps |
|---|---|---|
| *3 folder entries for what was not imported* | an `<item identifierRef="…">` that names what was not imported | nothing |
| *the identifiers of 2 folder entries (only a folder keeps one)* | `<item identifier="…" identifierRef="…">`: the identifier of an item that names an element, a relationship or a view | the item, without it |
| *the documentation of 1 folder (no place for it)* | a folder's `<documentation>` | the folder |

**Properties and texts:**

| The message says | Of the file | The model keeps |
|---|---|---|
| *the names of 3 properties, which ArchiMate 2.1’s property definitions give and la-gram does not read (each is kept without a name)* | `<property identifierref="…">`, which names a definition in `<propertydefs>`, as a file in ArchiMate 2.1's form has it | each property's values, without a name |
| *the property definitions in ArchiMate 2.1’s form, which la-gram does not read (no property names one)* | `<propertydefs>` that no property names | nothing |
| *3 labels where a group, a note or a line has several (its first is kept)* | their `<label>`s beyond the first | the first |
| *1 label on an element’s placement or a relationship’s line (drawn with its own name)* | a `<label>` of a node that places an element, or of a connection that draws a relationship | none: both are drawn with the name of what they show |
| *1 label of an element, a relationship or a view beside its name (the name is kept)* | a `<label>` of an `<element>`, a `<relationship>` or a `<view>` that has a `<name>` | the name; one with no `<name>` is named by its labels |
| *2 names beyond the first in one language (the first is kept)*, and the same of documentation and labels | a second `<name>`, `<documentation>` or `<label>` in one language | the first |
| *the documentation of 1 shape in a view (no place for it)*, and the same of a line | a `<node>`'s or a `<connection>`'s `<documentation>` | the shape, the line |
| *the language of 2 values of a profile’s text attribute (kept as text in no language)* | the `xml:lang` of a value of a profile's property that takes text | the text |
| *the fields of 1 value of no structure the file defines (kept as one text)* | a value written as `<field>`s that is neither an amount with its unit nor of a structure the file defines | its fields as one text: `steel, 54` |
| *the unit of 1 value (the value is kept)* | a value's `unit` | the value |
| *the type of 1 property definition, which the file does not define (read as text)* | a `type` that is neither one of the format's nor a type the file defines | the definition, as text |
| *1 reference to a stereotype (the format defines none to refer to)* | a `stereotypeRef` | nothing |
| *2 multiplicities of a relationship in an ArchiMate 3.x file (ArchiMate 3.2 has none)* | a relationship's `sourceMultiplicity` and `targetMultiplicity`, which the draft ArchiMate 4 exchange format adds, in a 3.x file | nothing |

**Viewpoints** ([a model's own viewpoints](#own-viewpoints)):

| The message says | Of the file | The model keeps |
|---|---|---|
| *1 viewpoint the file defines with no identifier of its own (no view can refer to it)* | a `<viewpoint>` with no `identifier`, or with another's | nothing |
| *2 types a viewpoint allows that the metamodel does not have* | an `<allowedElementType>` or `<allowedRelationshipType>` whose `type` ArchiMate 3.2 does not have | the viewpoint, without them |
| *1 purpose of a viewpoint that the format does not list* | a word of `<viewpointPurpose>` other than *Designing*, *Deciding* and *Informing* | the viewpoint's other purposes |
| *what the viewpoints the file defines say beyond their names, documentation, purpose and allowed types: 2 concerns with their stakeholders, 1 description of content, 1 modelling note, the properties of 1 viewpoint* | `<concern>`, `<viewpointContent>`, `<modelingNote>` and `<properties>` in a `<viewpoint>` | the viewpoint, without them |
| *the reference of 1 view to a viewpoint the file does not define* | `<view viewpointRef="…">` that names no viewpoint of the file | the view, with the viewpoint it names, if any |
| *1 viewpoint name that is neither the metamodel’s nor in the format’s list (its view has no viewpoint)* | `<view viewpoint="…">`, a name that is neither a viewpoint of ArchiMate 3.2 nor one the format lists, in its 3.x form or in ArchiMate 2.1's | the view, with no viewpoint |
| *1 viewpoint name beside a reference to a viewpoint (a view conforms to the one it refers to)* | a view's `viewpoint` beside its `viewpointRef` | the view, conforming to the viewpoint it refers to |

**The model's metadata:**

| The message says | Of the file | The model keeps |
|---|---|---|
| *the model’s metadata, which holds none of Dublin Core’s elements (only those are kept)* | `<metadata>` that holds elements, none of them Dublin Core's. One that holds no element, such as one that names a schema and nothing else, says nothing of the model, and no message mentions it | nothing |
| *the grouping of the model’s metadata by schema (its Dublin Core elements are kept)* | a `<schemaInfo>` around the metadata of one schema | the Dublin Core elements in it: an export writes them straight in `<metadata>` |
| *the name of the metadata’s schema (an export writes Dublin Core)*, and the same of its version | a `<schema>` other than *Dublin Core*, a `<schemaversion>` other than *1.1* | nothing |
| *1 element of the metadata that is not Dublin Core’s: reviewed (only Dublin Core’s are kept)* | an element of another vocabulary in `<metadata>`, named | nothing |

**A look:**

| The message says | Of the file | The model keeps |
|---|---|---|
| *1 line width of 0 or not a whole number (drawn at the usual width)* | `<style lineWidth="0">`, `lineWidth="1.5"`: a look's is a whole number, 1 or more | the look, with no line width |
| *1 fill colour written straight in a shape that has another (the one in its style, else its first, is kept)* | a `<fillColor>` straight in a `<node>` whose `<style>` gives one, or a second one straight in it | the shape's other fill |

**What la-gram has no place for** comes last: each element and attribute it reads nothing of, by its name and
where it is, the first eight, then *and 2 others*. The model keeps nothing of them. A file with an `<extensions>`
element in its model, and a `strength` attribute on two relationships, imports with *Not kept: what la-gram has no
place for: &lt;extensions&gt; in the model, the attribute strength on 2 relationships.*

A namespace's declaration and the place of a schema (`xsi:schemaLocation`) are not counted: they say nothing of
the model. Nor is a text that says nothing, `<name xml:lang="en"/>`, as a file writes what has no name.

#### Kept, but exported differently {#exported-differently}

What the model keeps whole, and an export writes another way than the file did: read again, the export gives the
same model. It is a note, not a warning, and it stays until you close it, as *Not kept* does.

**Folders** ([folders](#folders)): each thing is kept once, where the file has it.

| The message says | Of the file | The model keeps |
|---|---|---|
| *2 folders named as another beside them (kept as one with the first of their name)* | a folder with the name of another in the same folder | one folder, holding what both hold |
| *7 elements, relationships or views listed outside any folder (they are in no folder, and an export lists only what a folder holds)* | an `<item identifierRef="…">` straight in `<organizations>`, or inside one that is | what it names, in no folder, as the file has it: an export does not list it |
| *4 elements, relationships or views listed under another (they are in the folder that one is in, where an export lists them)* | an `<item identifierRef="…">` inside an item that names an element, a relationship or a view, in a folder | what it names, in the folder the other is in, after it: an export lists it there, beside the other |
| *1 folder listed under an element, a relationship or a view (kept beside that one, where an export writes it)* | an `<item>` that names nothing inside an item that names something | the folder, with what it holds, in the folder the other is in, or at the top where the other is in none |
| *1 element, relationship or view listed twice in a folder (listed once)* | a folder's second item that names the same | it, listed once |

**What is said twice** is kept once:

| The message says | Of the file | The model keeps |
|---|---|---|
| *2 values that a property says twice (each is kept once)* | a `<value>` that says what another `<value>` of its property says: the same text in the same language | one of them |
| *1 property that says what another of its concept says (the two are kept as one)* | a second `<property>` of the same definition and name whose last value is the first's, on one element, relationship or view, or on the model | one property, with the values of both |
| *1 Dublin Core element of the metadata said twice (kept once)* | two `<dc:creator>`s with the same text | one of them |

**What the format says another way** the model holds as the format would say it, and an export writes so:

| The message says | Of the file | The model keeps |
|---|---|---|
| *the file’s namespace, which is not the format’s (read as an ArchiMate 3.x file, and exported as one)* | `<model xmlns="…">` in a namespace that is not the format's, as a file in ArchiMate 2.1's form is | the model, whole: an export is a 3.x file, in the format's namespace |
| *the spelling of 1 viewpoint name and 2 relationship types (written as the format lists them)* | `viewpoint="Application Co-operation"`, `xsi:type="ServingRelationship"` | the viewpoint and the type: an export writes `Application Cooperation` and `Serving` |
| *the spelling of 4 element types and 3 relationship types (written as the format lists them)* | a type named as ArchiMate 2.1 named it, `xsi:type="InfrastructureService"`, `xsi:type="UsedBy"`, on a concept or in a profile's `<assignableType>` | the type: an export writes `TechnologyService` and `Serving` |
| *the spelling of 3 types a viewpoint allows (written as the format lists them)* | `<allowedElementType type="BUSINESS_ACTOR"/>`, `<allowedRelationshipType type="ServingRelationship"/>`, `<allowedRelationshipType type="UsedBy"/>` in a viewpoint the file defines | the types: an export writes `BusinessActor` and `Serving` |
| *1 definition with no name (an export names it)* | a property, profile or type definition whose `<name>` is empty | no name: an export names it after its identifier |
| *1 specialization that names no type (an export names the types of what it is assigned to)* | a profile definition that says `specialization="true"` and no `<assignableType>`, assigned to an element or a relationship | a kind of the type of each concept it is on: an export names those types |
| *3 fill colours written straight in a shape, outside its style (an export writes each in the style)* | a `<fillColor>` straight in a `<node>`, with no `<style>` around it, as some tools write a file in ArchiMate 2.1's form | the shape's fill: an export writes it in the node's `<style>` |
| *1 line end given off what the line joins (kept as a bend)* | a `<sourceAttachment>` or `<targetAttachment>` more than 3 units off its element, or off the line it ends on | the point, as a bend: the line ends on its element |
| *the place of 1 view that has something left of or above the origin (an export moves it whole)* | an `x` or a `y` below zero | the places as given: an export moves the view right and down |
| *1 note that holds other nodes (read as a group)* | a `Label` node with nodes in it, which the format's schemas do not allow | a group holding them: an export writes a `Container` |
| *3 numbers of a place or a size that are not whole (written rounded)* | `y="86.5"`, a font's `size="9.5"` | a place as given, a font's size rounded: an export writes whole numbers |

A model opens on a view. A file that has none, or whose views place nothing, has its elements laid out on one,
which the file does not hold and an export of the model does: *Imported 2 elements, 1 relationships, 0 views. The
file has no view: its 2 elements are laid out on one made for the model, which an export holds.*

!!! note
    Spaces around an attribute's value are not kept, and not counted: `modifier="++ "` is `++`.

### Folders {#folders}

Each folder of the file is a folder of the model, in the folder it is in, with a name for each of its labels in
that label's language (the first in each language). The first label that says something names the folder's path;
the model tree shows a folder's English name where it has one, else its name in no language, else another, and
renaming a folder there leaves it that one name. The model tree shows the folders under *Views*, *Elements* and
*Relationships*, by what each holds. They are written as `archimate2linkedarchi` writes them, so the same file
imported and converted holds the same folders, under the same names:

| In the exchange file | In la-gram |
|---|---|
| a folder *Actors & Roles* in *Business* | the folder `folder/business--actors-roles` in the model's namespace: its labels from the top folder down, joined with `--`, each in lower case and with one `-` for each run of characters that are not letters or digits. The letters of every script stay: *Kunden & Märkte* gives `kunden-märkte` |
| an element listed twice in one folder | listed once |
| an element listed in two folders | in both |
| two folders of one name side by side | one folder, holding what both hold, with the first identifier either gives |
| a folder's own identifier (`<item identifier="…">`) | kept, beside the path that names the folder |
| a folder whose labels say nothing, `<label xml:lang="en"></label>`, or that has none | a folder with no name, holding what it holds: `folder/untitled`, the second beside it `folder/untitled-2`, and one in *Business* `folder/business--untitled` |
| an element listed under another element, `<item identifierRef="…">` inside one | in the folder the other is in, listed after it; in no folder where the other is at the top, outside any folder |
| a folder listed under an element | a folder of the folder that element is in, holding what it holds; a folder at the top where the element is in none |
| an element of a type the ontology does not define | not imported, so in no folder |

For example, an Archi model exported with its folders imports with *Business*, *Application*, *Relations*
and *Views*, each holding what it held in Archi. A label in another script names the folder's path as well: a
folder *Πελάτες* is `folder/πελάτες`, and stays apart from the folder *Προϊόντα* beside it.

Some tools write their folders with no name: every label empty, or no label at all. Such a folder is imported
with what it holds and no name, and its path is its place among the folders with no name beside it. The model
tree shows it as *Untitled*, the second beside it as *Untitled 2*; rename it there to give it a name. An export
writes it with no label, as the file had it, so that the file imported again has the same folders.

Some tools list an element's parts under it: an item that names an element holds items that name others. Only
a folder holds anything in la-gram, so what such an item lists is read as listed beside it, however deep: a
*Rack server* listed under the *Cluster* in *Technology* is in *Technology*, after the *Cluster*. The import
says how many it read so, under [*Kept, but exported differently*](#exported-differently), since an export
lists them in the folder, not under one another.

1. Choose *File › Import ArchiMate exchange…* and pick a file exported with its folders.
2. In the model tree, click *Folders*: the file's folders are in *Elements*, *Relationships* and *Views*.

### A model's own viewpoints {#own-viewpoints}

A file may define viewpoints of its own, beside the ones ArchiMate has. Each is kept as a viewpoint of the model,
`viewpoint/{identifier}` in the model's namespace, and a view that refers to one conforms to it:

| In the file | In the model |
|---|---|
| `<viewpoint identifier="vp-fleet">` | the viewpoint, which keeps the identifier |
| its `<name>`s and `<documentation>`s | its names and its documentation, each in its language |
| `<viewpointPurpose>Designing Informing</viewpointPurpose>` | what it is for: *Designing*, *Deciding*, *Informing*, as ArchiMate's own viewpoints say it |
| `<allowedElementType type="Equipment"/>`, `<allowedRelationshipType type="Composition"/>` | the types it allows |
| `<view viewpointRef="vp-fleet">` | the view conforms to it |
| `<view viewpoint="Principles">`, a name the format lists and ArchiMate 3.2 has no viewpoint of | the view conforms to a viewpoint of the model's own, `viewpoint/PrinciplesViewpoint`, that has that name and says nothing else |
| `<view viewpoint="Introductory">`, a viewpoint of ArchiMate 2.1 that ArchiMate 3.2 does not have | the same: `viewpoint/IntroductoryViewpoint`, named *Introductory* |

Each is in the toolbar's viewpoint list, beside ArchiMate's: under its name, the English one where it has one,
and one with no name under the end of its address (*vp bare* for `viewpoint/vp-bare`). A view of one is held to
the types it allows, as a view of one of ArchiMate's is ([Viewpoints](models-and-views.md#viewpoints)): the
palette offers the element types it names, with the types that specialize them, and the relationship types it
names, or every relationship type where it names none. One that names no element type leaves a view every type.
An export writes each back as the file had it.

The names the format lists that ArchiMate 3.2 has no viewpoint of are its own *Application Platform*, *Goal
Contribution* and *Principles*, which are ArchiMate 3.0's, and ArchiMate 2.1's *Introductory*, *Actor
Co-operation*, *Business Function*, *Business Process*, *Application Behavior*, *Infrastructure*, *Infrastructure
Usage* and *Landscape Map*, as a file in ArchiMate 2.1's form names them. None is read as a viewpoint ArchiMate
3.2 has: a view that names *Infrastructure* conforms to the model's own *Infrastructure*, not to ArchiMate's
*Technology*. Such a viewpoint allows a view every type, as it names none. The ArchiMate converter keeps each the
same way, under the same address. In a file of the draft ArchiMate 4 exchange format they are *Goal Contribution*
and *Principles*, which ArchiMate 4 has no viewpoint of, and the same names of ArchiMate 2.1, should a file name
one.

The model tree shows the model's concepts, not viewpoints: a model's own viewpoints, like ArchiMate's, are in
the toolbar's viewpoint list.

### Line ends {#line-ends}

An exchange file gives a line's bends, and seldom where it meets its elements: the tool that wrote the file works
that out when it draws. Where the file gives an end — a connection's `<sourceAttachment>` or `<targetAttachment>` —
the line ends there. An end the file gives inside its element is the point the line is aimed at: the line is drawn
from where it meets the element's outline. `<sourceAttachment x="360" y="37"/>`, the centre of an element 120 × 55
at 300, 10, has the line leave that element's side; the model keeps the point as the file gives it, and an export
writes it back. Otherwise the import places each end by where the line's next point is, and keeps it with the
line:

| Where the line's next point is | Where the line meets the element |
|---|---|
| beside the element, within its height | its facing side, level with the point: the line leaves straight across |
| above or below it, within its width | its facing side, in line with the point: the line leaves straight up or down |
| off a corner | that corner |

The next point is the bend next to that end. For a line with no bends, it is the middle of what the two elements
share: two elements side by side are joined by one straight line through the middle of the height they share.
A line between an element and another inside it has no ends placed, and runs from centre to centre.

For example, a line from *Payments* to *Ledger* with one bend below *Payments* and level with *Ledger* leaves
*Payments* straight down to the bend, then runs straight across into *Ledger*'s side.

A model converted with `archimate2linkedarchi` has its ends placed the same way, so the file opened either way
draws the same lines. At a cut or rounded corner, or on a round shape, the end is drawn where the line, kept in
its direction, meets the shape.

1. Export the model from Archi in the Open Exchange format, as an `.xml` file.
2. In la-gram, choose *File › Import ArchiMate exchange…*, and choose the `.xml` file.
3. The model opens in ArchiMate 3.2, its diagrams as they were drawn, with their colours.

## Export ArchiMate exchange {#export-archimate-exchange}

*File › Export ArchiMate exchange…* saves the model as an ArchiMate Model Exchange File, named after the model:
`Acme-online-shop.xml`. It is there for an **ArchiMate 3.2** model, the version the format is written for, and,
while [*ArchiMate 4 exchange (draft)*](settings.md#modules-tab) is switched on, as it is at first, for an ArchiMate 4
model, written in the draft ArchiMate 4 exchange format. A model of a metamodel of your own built on one of them is
exported as a model of that one: a metamodel one of whose documents imports its ontology or its metamodel, such as
`owl:imports <https://meta.linked.archi/archimate3/onto#>`. For example, a model of an `acme` metamodel
[uploaded](metamodels.md#upload) whose `onto.ttl` imports ArchiMate 3.2's ontology and declares *Microservice* under
*Application Component* is exported as an ArchiMate 3.2 model, its microservices as `ApplicationComponent`s of the
profile *Microservice*.
Otherwise it is greyed out, and pointing at it says why: for a model of another metamodel, *Only a model of
ArchiMate 3.2 or ArchiMate 4, or of a metamodel built on one, can be exported in the exchange format.* With the
module switched off it says, for an ArchiMate 4 model, *The ArchiMate 4 exchange format is a draft, read and written
as a test feature: switch on “ArchiMate 4 exchange (draft)” in File › Settings… › Modules.*, and for a model of
another metamodel, *Only a model of ArchiMate 3.2, or of a metamodel built on it, can be exported in the exchange
format.* In the browser the file is a download.

The [types the model keeps itself](metamodels.md#model-own-types) are written too, as profiles, in a 3.x file as
in the draft ArchiMate 4 exchange format: each kind of an ArchiMate type and each class an element or a
relationship is of beside its type, with their properties and each concept's values of them. So are the types of
a metamodel of your own that specialize an ArchiMate type, and the property definitions and the lists of values
the model keeps. A file imported with profiles is exported with them.

A 3.x file names the format's published schema, of 3.1, and is valid against it. One with metadata names Dublin
Core's schema beside it, which declares the elements the metadata is written in:

```xml
<model xmlns="http://www.opengroup.org/xsd/archimate/3.0/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xsi:schemaLocation="http://www.opengroup.org/xsd/archimate/3.0/ http://www.opengroup.org/xsd/archimate/3.1/archimate3_Diagram.xsd" identifier="id-shop">
```

!!! note
    Profiles, type definitions and default values are written in a 3.x file as the draft ArchiMate 4 exchange
    format writes them, and so are a placement drawn as its icon, a text's alignment and a relationship's name
    moved along its line. The published schemas do not declare them, nor a value written as fields, as an amount
    with its currency is. A file that has one of them names no schema: a tool that checks a file against the 3.1
    schema may not accept it.

The file holds everything the import reads, so the import reads it back as the same model:

| In la-gram | In the exchange file |
|---|---|
| the model, its names, definitions and custom properties | the `<model>`, its `identifier` the one it was imported with, else the end of its IRI, its `<name>`s, `<documentation>` and `<properties>` |
| the model's version (`owl:versionInfo`), and what it says of itself in Dublin Core's elements (`dc:title`, `dc:creator`) | its `version`, and its `<metadata>`: `<schema>Dublin Core</schema>`, `<schemaversion>1.1</schemaversion>` and an element for each, in Dublin Core's order |
| elements and relationships | `<element>`s and `<relationship>`s: an access with its kind (`accessType`, *Write* too), a directed association with `isDirected`, an influence with its strength (`modifier`), junctions as `AndJunction` and `OrJunction`; one of a type that specializes an ArchiMate type, from a metamodel of your own or the model's own, as the most specific ArchiMate type it specializes, with that type as its profile: a *Microservice* that specializes *Application Component* as an `ApplicationComponent` of the profile *Microservice* |
| names and definitions | a `<name>` and a `<documentation>` for each language; an element or a view with no name is written with an empty one, `<name></name>`, as the format asks every element but a junction, and every view, for a name |
| custom properties | `<property>`s, each naming a property definition: one for each property identifier, or for each name where a property has none. Each holds a `<value>` for every value it was imported with, a value in its language (`xml:lang`) where the model says it in one; an amount in a currency is written in a `unit` and a `value` field, and a definition made for it is a `currency` |
| the property definitions and the lists of values the model keeps | `<propertyDefinition>`s, whether a property names one or not, each with its type and default value, and `<typeDefinition>`s |
| the model's folders | `<organizations>`, nested, each with a `<label>` for each of its names, in that name's language (one a language, the one its path is named by first), and the `identifier` it keeps, listing its folders, then what it holds in its order. A folder with no name has no label; at the top, where folders have no order, it comes after those with a name, in its order among those without |
| diagram views, their viewpoints | `<view>`s, with the viewpoint's name in the format (*Application Cooperation*), or a reference to a viewpoint the model defines (`viewpointRef`) |
| the model's own viewpoints | `<viewpoints>`, before the diagrams: each a `<viewpoint>` under the identifier it keeps, else the last part of its IRI, with its names, its documentation, its `<viewpointPurpose>` and an `<allowedElementType>` or `<allowedRelationshipType>` for each type it allows. One that has a name the format lists and says nothing else is written as that name on its views ([a model's own viewpoints](#own-viewpoints)) |
| placements, groups, notes, view references | `<node>`s, nested as drawn, those that overlap in drawing order, in whole units |
| lines, a line from a note with what it says | `<connection>`s with their bends; an end only where the bends do not give it — where the import, reading the file without it, would [place it](#line-ends) elsewhere — as a `<sourceAttachment>` or `<targetAttachment>` |
| each placement's, figure's and line's look, as it is drawn for every presentation — a [style](appearance.md#styles) it is given included | its `<style>`: line and fill colours (a line's fill only where the line itself is given one), opacity as a percentage, line width, font |
| an element drawn as its icon, a text's alignment or position where either is set, a relationship's name moved along its line | `notation="icon"` on the `<node>`, a `<labelAlignment>` in its `<style>`, a `<labelPosition>` in the `<connection>`, as the draft ArchiMate 4 exchange format writes them |
| [annotations](canvas.md#annotations): the groups, notes and lines drawn over a diagram | `<node>`s and `<connection>`s, as the groups, notes and lines they are, part of the diagram: the format has nothing to draw over one. Imported again, they are part of the diagram |

Each element, relationship, view, placement and line keeps its identifier, so a file imported and exported has
its own. The model, an element, a relationship, a view, a folder, a placement and a line is written with the
identifier its file gave it, its *Identifier*; a folder that keeps none is written without one. Whatever else keeps
no identifier — an element made or a placement drawn in la-gram, or a copy, which does not take the original's — is
written with the end of its IRI, with `id-` first where that does not start as an XML identifier must:
`id-3f2a9c…`. Where two would be written with one identifier, the second gets `-2` after it. What the format cannot
hold is left out:

| Left out | Why |
|---|---|
| elements and relationships of types ArchiMate 3.2 does not have, and the relationships, placements and lines that need them | the format has no type for them |
| shapes, figures drawn as a core-vis shape | the format draws none |
| catalog and matrix views | the format has diagrams only |
| a viewpoint of another metamodel that ArchiMate 3.2 does not have | the format names its own |
| what a viewpoint of the model's own says beyond its names, its documentation, what it is for and the types it allows — its concerns, the kinds of view it is for — and a type or a purpose the format does not list | an export does not write them |
| how many may be at a relationship's ends (its multiplicities) | the format has no place for them |
| the currency of an amount, in a file of the draft ArchiMate 4 exchange format | the format has no place for it: the amount is written alone, and the export says *Left out: the currency of 1 amount, which the format has no place for.* |
| highlights, an annotation's look laid over an element or a line | the format has one look for each node and line: the diagram's own is written |

Other parts of a look — a gradient, a picture, a look for one presentation — are not written, nor are the model's
styles and an element's own look themselves: a placement given one is written with its values. Nor is the *Text
alignment* of an element drawn as its icon with its name under it: a `<labelAlignment>` says where a text goes
across and down at once, and any place down would put the name over the icon. Imported again, its name is under the
icon, with the default alignment. A view reference to a catalog or a matrix is written as a note with its text. A
diagram drawn left of or above its origin is moved right and down, whole: the format's coordinates are not negative.

While a large model is written, a spinner says so (*Exporting Shop…*). It says what it exported, *Exported 120
elements, 340 relationships and 12 views to shop.xml.*, with the annotations written as part of their diagrams,
*3 annotations written as part of the diagram they are drawn over.*, and the message goes by itself. When something was left
out, it says what, such as *Left out: 3 elements of types the exchange format does not have.*, each part on a line
of its own where there are several, and the message stays in the bottom right corner until you close it with its ×.

### A file imported and exported {#imported-and-exported}

A file imported and exported at once holds what the file held: each element, with its attributes and its text,
in whatever order — but for what the import said: [what it did not keep](#not-kept), and
[what it kept and an export writes another way](#exported-differently). Once you change the model, the
export follows the model. Where the format says one thing in two ways, la-gram writes one of them, and the two
count as the same:

| In the file | In the export |
|---|---|
| a number, `450.50` | the same number, however it is written: `450.5` |
| true as `1` | `true` |
| a language's code in capitals, `en-GB` | in lower case, `en-gb` |
| `isDirected="false"`, `specialization="false"` | left out |
| an access with no `accessType` | `accessType="Write"`, the format's default |
| a colour's `a="100"`, a font's `style="plain"` | left out: a colour is opaque and a font plain without them |
| a diagram with no `xsi:type` | `xsi:type="Diagram"` |
| an end, `<sourceAttachment>`, where the line's bends put it anyway | left out ([line ends](#line-ends)) |
| a text with no `xml:lang` | `xml:lang`, the model's language |
| a text that says nothing, `<name xml:lang="en"/>` | left out; an element's or a view's name is written, empty: `<name></name>` |
| an element or a view with no `<name>` | `<name></name>`, which says the same |
| the schema a file names (`xsi:schemaLocation`) | the published 3.1 schema, and Dublin Core's at `dublincore.org` where the model has metadata; or none for a file with what the format's schema does not declare: profiles, an amount with its currency, or what the draft ArchiMate 4 exchange format adds to a view |
| metadata in Dublin Core's elements with no `<schema>` or `<schemaversion>` | written with them: *Dublin Core*, *1.1* |
| `notation="box"` | left out: a placement is drawn as a box without it |
| `xml:lang` on a value that is a number, a date, true or false, or one of a list, and on an amount with its unit | left out: such a value has no language |

For example, a model imported from an Archi exchange file and exported again holds the same elements,
relationships, folders and diagrams, under the identifiers Archi gave them; its lines have no
`<sourceAttachment>` or `<targetAttachment>`, as their ends are where their bends put them. A line whose end you
moved along its element's side in la-gram is written with that end.

1. Open an ArchiMate 3.2 model, or import one with *File › Import ArchiMate exchange…*.
2. Choose *File › Export ArchiMate exchange…*: `Shop.xml` is saved, and la-gram says what it holds.
3. Choose *File › Import ArchiMate exchange…* and that file: the same model opens.

## Export view as SVG or PNG {#export-svg-png}

*File › Export view › Save as SVG…* and *Save as PNG…*, also *Export view as SVG* and *Export view as PNG*
in the empty canvas's right-click menu, save the open diagram as a picture, named after the view:
`How-the-shop-serves-its-customers.svg`.

| | SVG | PNG |
|---|---|---|
| what | the diagram, **cropped** to what is drawn | the same, as pixels |
| size | as drawn | twice as drawn, so it is sharp on a high-density screen, in a document or a slide; made smaller when it would be over **16 384 px** a side or 120 million pixels |
| glyphs and pictures | in the file, so it shows them wherever it is opened | in the file |
| a picture its site does not let la-gram read (no CORS) | linked, and named in a message | left out, and named in a message |

The picture is the diagram as the canvas draws it: with its [annotations](canvas.md#annotations) while they are
shown, without them while they are hidden. For a view that has any, la-gram says which: *Exported the view as PNG,
with its annotations.* or *Exported the view as PNG, without its annotations, which are hidden.* To have both
pictures, export twice, once with the *Annotations* switch off. In a model with
[several overlays](canvas.md#several-overlays), la-gram names those that have something in the view: *Exported the
view as PNG, with the annotations "Board", without "Team workshop", which is hidden.* While the *Annotations* module is off
([Switching annotations off](canvas.md#switching-annotations-off)), the picture shows the diagram alone, and
la-gram says nothing about annotations.

Only a diagram is saved as a picture: with a catalog, a matrix or no view open, la-gram says *Open a diagram view to
export it.* A catalog is saved as a CSV file instead ([Export as CSV](catalog-and-matrix.md#export-csv)).

1. Open "How the shop serves its customers".
2. Choose *File › Export view › Save as PNG…*. `How-the-shop-serves-its-customers.png` is saved, at
   twice the size drawn.

## Copy view to the clipboard {#copy-view}

*File › Export view › Copy as PNG* and *Copy as SVG*, also *Copy view as PNG* and *Copy view as SVG* in the
empty canvas's right-click menu, put the open diagram on the clipboard, drawn as the export draws it, to
paste straight into a document, a slide, a chat or a drawing. la-gram says *Copied the view as PNG: paste
it where you want it.* — for a view that has [annotations](canvas.md#annotations), which way: *Copied the view
as PNG, with its annotations: paste it where you want it.* While the *Annotations* module is off
([Switching annotations off](canvas.md#switching-annotations-off)), the copy shows the diagram alone, and la-gram
says nothing about annotations.

| | *Copy as PNG* | *Copy as SVG* |
|---|---|---|
| on the clipboard | a picture (`image/png`), twice as drawn | the drawing as vector (`image/svg+xml`) where the browser writes it, and its SVG markup as text |
| pastes into | anything that takes a pasted picture: documents, slides, chats, image editors | drawing tools that read SVG; a text editor gets the markup |
| glyphs and pictures | in the picture; one la-gram cannot read is left out, and named | in the markup; one la-gram cannot read is linked, and named |

The browser asks nothing for this: the click is the permission. A browser that cannot put a picture on the
clipboard says so (*This browser cannot put a picture on the clipboard: export the view as PNG
instead.*). Only a diagram copies: with a catalog, a matrix or no view open, la-gram says *Open a diagram
view to copy it.*

1. Open "How the shop serves its customers", and right-click the empty canvas.
2. Choose *Copy view as PNG*, then paste into a document: the diagram is there, as a picture.

## A view in Confluence {#confluence}

la-gram has no connection to Confluence: a view goes onto a page as a picture, copied or exported. The picture is
what the canvas shows, so show or hide the [annotations](canvas.md#annotations) first, with the *Annotations*
switch; la-gram says which it drew.

- **Copied**: *Copy view as PNG* ([Copy view to the clipboard](#copy-view)), then paste into the page while you
  edit it. The picture is then part of the page.
- **Exported**: *Save as PNG…* or *Save as SVG…* ([Export view as SVG or PNG](#export-svg-png)), then insert the
  file into the page, or attach it. An SVG stays sharp at any size.
- **The diagram alone, and with its notes**: copy or export twice, once with the annotations hidden.

A picture does not follow the model: once the diagram changes, copy or export it again. A page that draws a view
live from the model is not something la-gram offers.

1. Open the [core-vis overlay example](https://meta.linked.archi/examples/overlay-example.ttl) in la-gram:
   `https://app.linked.archi/la-gram/?model=https://meta.linked.archi/examples/overlay-example.ttl`.
2. In *Landscape*, right-click the empty canvas and choose *Copy view as PNG*: la-gram says *Copied the view as
   PNG, with its annotations: paste it where you want it.*
3. Edit the Confluence page, and paste: the diagram is there with the board's notes.
4. Click *Annotations* above the canvas, copy the view again and paste it below: the diagram alone.

## Unsaved changes {#unsaved-changes}

*File › New model*, *Open…* and *Import ArchiMate exchange…* replace the open model. With changes not
saved, each asks first, in *Unsaved changes*: *The model has unsaved changes. Open another model anyway?*
Its button says what it will do: *Start a new model*, *Open another model* or *Import*; *Cancel* keeps
the model. In a collaboration room, *Shared model* asks instead
([Collaboration](collaboration.md#replacing-a-shared-model)).

Closing the browser tab with changes not saved asks too, in the browser's own words. The desktop app asks
in its own dialog ([Desktop app](../getting-started/desktop.md#unsaved-changes)). In a collaboration room,
the room keeps the model, and closing asks only while the room may lose changes of yours
([Collaboration](collaboration.md#closing)).

1. Change the model, then choose *File › Open…*.
2. *Unsaved changes* asks: choose *Cancel*, then *File › Save*, then *File › Open…* again.
