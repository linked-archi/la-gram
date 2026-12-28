---
title: Metamodels
description: Which metamodels la-gram loads, from where, and how to add, switch, unload, load by IRI or upload one as files or a folder, and see what was loaded.
---
# Metamodels

A metamodel is the language la-gram models in: its element and relationship types, how they are drawn,
which relationships are permitted, its viewpoints, its checks. la-gram reads all of it from data, as
published on [meta.linked.archi](https://meta.linked.archi/), so a language la-gram has never seen works
the same as ArchiMate. ArchiMate 4.0 is loaded when la-gram starts; the *Metamodels* menu changes that.

<figure markdown="span">
  ![The Metamodels menu open: under Loaded, a tick before ArchiMate 4.0 Metamodel with unload beside it; under it the catalogue's sections — Modelling languages ArchiMate 3.2, ArchiMate 4.0 marked loaded, C4 Model, EDGY 23 and UML 2.5.1, each with switch to and add; Frameworks from ADMIT to UAF 1.2; Extensions, Architecture Decisions, Architecture Processes and Reference Architecture — and at the bottom Choose which to show… with 15 hidden.](../assets/screenshots/guide/metamodels/metamodels-menu.png)
  <figcaption>The Metamodels menu: what is loaded, then the catalogue by section.</figcaption>
</figure>

## Unload {#unload}

Under *Loaded*, each loaded metamodel has a ✓ and *unload*. Clicking it unloads that metamodel, with
every document it loaded — those its manifest names and those they import — except the core's and any
that another loaded metamodel uses: its types leave the palette. The model
is kept as it is: elements of the unloaded language stay, and show under *Unclassified* in the model tree
until a metamodel that knows them is loaded again.

1. Open *Metamodels*.
2. Click ✓ **ArchiMate 4.0 Metamodel** under *Loaded*. It is unloaded, and the palette empties.

Opening a model does this for you: the metamodels it declares are loaded, and the others unloaded
([Open](files.md#open)).

## Add or switch {#add-or-switch}

Under *Loaded*, the catalogue's metamodels by section: *Core*, *Modelling languages*, *Frameworks* and
*Extensions*. Each entry offers two things:

| Choice | Does |
|---|---|
| the entry itself (**add**) | loads it alongside what is loaded: the palette offers both languages |
| *switch to* | replaces the loaded metamodels with this one |

A loaded entry says *loaded* and cannot be chosen again. Loading says what it loaded, and how many parts
could not be loaded (see [Loaded assets](#loaded-assets)).

The model declares the metamodels you add, and no longer those you unload or switch from
(`arch:modelConformsToMetamodel`), so [opening](files.md#open) its file loads the right ones again. A metamodel that
the model declares and la-gram could not load stays declared, unless you switch to another one.

1. Open *Metamodels*.
2. Click **Architecture Decisions**: it is loaded beside ArchiMate 4.0, and the palette has its *Decision Record*
   and *Forces*.
3. To model in C4 alone instead, click *switch to* on **C4 Model**.

A metamodel can also be loaded as la-gram starts, with
[`?metamodel=`](../reference/url-parameters.md):

```text
https://app.linked.archi/la-gram/?metamodel=https://meta.linked.archi/basic/metamodel%23Basic
```

## Load by IRI {#load-by-iri}

*Load by IRI…* loads any metamodel, listed in the catalogue or not, by its IRI. Its dialog, *Load
metamodel*, asks for the *IRI of an arch:Metamodel (or its manifest)*, and starts at
**`https://meta.linked.archi/`**. It is fetched as [Sources](#sources) says, and added to what is loaded.

1. Choose *Metamodels › Load by IRI…*.
2. Type the IRI, and choose *OK*:

```text
https://meta.linked.archi/c4/metamodel#C4Model
```

In a URL parameter the `#` is written `%23`; in the dialog, as it is.

## Upload {#upload}

*Upload metamodel or asset files…* opens *Upload metamodel or asset files*, which takes files from your
computer, or a folder: drop them on it, or choose them with *Choose files…* or *Choose folder…*. Files or a
folder dropped anywhere on la-gram's window are uploaded the same way, without the dialog, except pictures
alone dropped on an open diagram, which are [put on it](canvas.md#pictures): drop icons beside the diagram, or
on the dialog. A folder is read with its subfolders.

| File | What la-gram does with it |
|---|---|
| `.ttl`, `.trig`, `.jsonld`, `.json`, `.rdf`, `.owl`, `.nt`, `.nq` | reads it as RDF |
| `.svg`, `.png`, `.jpg`, `.jpeg`, `.gif`, `.webp` | keeps it, for the [icons](#upload-icons) |
| any other, and a hidden file or folder (`.git`, `.DS_Store`) | leaves it out |

Your metamodel's IRIs need not resolve anywhere. Every file of an upload is registered before anything is
loaded, so the order of the files does not matter, and each is found by every IRI it can be referred to by:

1. what it says it is: its `owl:Ontology`, `owl:versionIRI`, `skos:ConceptScheme` and `arch:Metamodel`
   IRIs, each with or without a trailing `#` or `/` — a manifest's `<https://acme.example/ea/onto#>` finds
   the file that says `<https://acme.example/ea/onto> a owl:Ontology`;
2. failing that, the document such an IRI is in, up to and including its `#`, as a manifest names a part
   of the metamodel by an individual in it — a manifest's
   `arch:presentationContextScheme <https://acme.example/ea/contexts#AcmeContexts>` finds the file that says
   `<https://acme.example/ea/contexts#AcmeContexts> a skos:ConceptScheme`;
3. failing that, an IRI it gives a type — a notation set it declares;
4. failing that, the namespace of such an IRI.

The last two count only under the upload's own namespaces, never under `https://meta.linked.archi/`. A
document is loaded into the graph its file's own IRI names. Uploaded files are asked before any other
[source](#sources), so a file stands in for the published one of the same IRI. Two files of one upload that
say they are the same IRI are reported, and the first by path is used; a later upload stands in for an
earlier one.

### What is loaded {#upload-loaded}

| The upload | la-gram |
|---|---|
| declares an `arch:Metamodel` | loads each it declares beside those loaded; one already loaded is loaded again from the new files, where it stands among them. The files no manifest reaches are not loaded |
| declares none | adds each file for the metamodels that name it, such as a notation or shapes file of your own — except a model, which it leaves to [*File › Open…*](files.md#open) |

A part a manifest names that is under the manifest's namespace — its IRI up to the last `/`,
`https://acme.example/ea/` for `https://acme.example/ea/metamodel#Acme` — and that the upload does not
have is not fetched: it is *unavailable*, *Not among the uploaded files*, at once. The bundle is still
asked. This holds when the upload brings another of the manifest's documents; a manifest uploaded alone
has its parts from the usual sources, and so does one under `https://meta.linked.archi/`.

One message says what the upload did: the metamodels loaded and from how many files, then what was not
used, unavailable, could not be read, is a model, or was left out.

1. Put your metamodel in a folder, `acme`:

    ```text
    acme/
    ├── metamodel.ttl   <https://acme.example/ea/metamodel#Acme>, which names the ontology <https://acme.example/ea/onto#>
    ├── onto.ttl        <https://acme.example/ea/onto>, the type Actor, its icon <https://acme.example/ea/icons/actor.svg>
    └── icons/
        └── actor.svg
    ```

2. Choose *Metamodels › Upload metamodel or asset files…*, then *Choose folder…*, and choose `acme`.
3. la-gram says *Loaded Acme Metamodel from 2 files.*, and the palette offers Actor with its icon.

### Icons {#upload-icons}

An icon whose IRI is under an uploaded file's namespace is drawn from the uploaded image at the matching
path: the file's IRI and its path in the upload are matched from the end, and what is left of each stands
for the other. `<https://acme.example/ea/onto>` in `acme/onto.ttl` makes `https://acme.example/ea/` the
folder `acme/`, so the icon `https://acme.example/ea/icons/actor.svg` is `acme/icons/actor.svg`. Failing
that, the one uploaded image of the icon's file name is drawn. The icon is drawn so on the canvas, in the
palette, the menus and the model tree, and an exported [SVG or PNG](files.md#export-svg-png) carries it.

### Kept {#upload-kept}

Uploaded files are kept in this browser, and taken again when la-gram starts, before any metamodel is
loaded: [`?metamodel=`](../reference/url-parameters.md) may name an uploaded metamodel, and a model that
conforms to one opens with it. The *Metamodels* menu lists the uploaded metamodels under *Uploaded*, each
with *switch to* and add, as the catalogue's are.

*Forget uploaded files…*, offered while anything is uploaded, asks first (*Forget uploaded files*), then
removes them all from this browser. What is loaded stays loaded until it is unloaded or la-gram is
reloaded.

1. Choose *Metamodels › Forget uploaded files…*.
2. Choose *Forget*. la-gram says *The uploaded files are forgotten.*

!!! note "Kept in this browser only"

    Another browser, and the other members of a [collaboration room](collaboration.md), do not have the
    files you uploaded.

## Loaded assets {#loaded-assets}

*Show loaded assets…* opens *Loaded semantic assets*: for each loaded metamodel, every document its
manifest names, with what became of it, its role, its IRI, where it came from and its triples. A
metamodel that is [incomplete](palette.md#incomplete) has a line for each thing it leaves out first,
with the types concerned by name:

```text
■ ATAM Metamodel
   ⚠ Incomplete: it names no classification (arch:conceptClassification): its 8 element types are listed under “Other”: ATAM Evaluation, Architectural Risk, Non-Risk, …
   loaded         manifest https://meta.linked.archi/atam/metamodel# (remote) · 30 triples
   …
```

| Outcome | Means |
|---|---|
| `loaded` | read and loaded |
| `not-bundled` | not in the bundle, and not fetched (offline) |
| `unavailable` | could not be fetched |
| `skipped` | not read on purpose: a role la-gram does not use (see [Manifest](#manifest)) |
| `error` | fetched, but could not be read |

A document read from an uploaded file says so, with the file. Every uploaded file is listed last, under
*Uploaded*, with the IRI it stands for:

```text
■ Acme Metamodel
   loaded         manifest https://acme.example/ea/metamodel# (uploaded: acme/metamodel.ttl) · 4 triples
   loaded         ontology https://acme.example/ea/onto (uploaded: acme/onto.ttl) · 4 triples
…
■ Uploaded
   acme/metamodel.ttl → https://acme.example/ea/metamodel#
   acme/onto.ttl → https://acme.example/ea/onto
```

1. Choose *Metamodels › Show loaded assets…*.
2. Read the list, as it is for ArchiMate 4.0 started with `?assets=offline`:

```text
■ ArchiMate 4.0 Metamodel
   loaded         manifest https://meta.linked.archi/archimate4/metamodel# (bundled) · 45 triples
   loaded         ontology https://meta.linked.archi/archimate4/onto# (bundled) · 987 triples
   loaded         taxonomy https://meta.linked.archi/archimate4/tax# (bundled) · 415 triples
   loaded         notation https://meta.linked.archi/archimate4/notation# (bundled) · 826 triples
   …
   skipped        derivationRules https://meta.linked.archi/archimate4/derivation#
```

## Choose which to show {#choose-which-to-show}

The menu offers, at first, ArchiMate 4.0 and 3.2, C4 Model, EDGY 23 and UML 2.5.1; ADMIT, ATAM, DoDAF 2.02, EA on a Page, TOGAF and UAF 1.2; and the Architecture Decisions, Architecture Processes and Reference Architecture extensions. The catalogue's others — Basic, BPMN, Zachman and the rest — are hidden until you ask for
them, and so is one the catalogue gains later; *Choose which to show…* says how many are hidden (*15 hidden*).
An installation can offer others ([configuration](../reference/configuration.md#metamodels)).

*Choose which to show…* opens [*File › Settings… › Metamodels*](settings.md#metamodels-tab), where each
catalogue entry has a checkbox, ticked when the menu offers it. Tick one to add it to the menu, untick one
to leave it out. A loaded metamodel is listed anyway, and *Load by IRI…* still reaches any.

1. Choose *Metamodels › Choose which to show…*.
2. Under *Modelling languages*, tick **Basic**, then *Apply*. The menu offers Basic.
3. Under *Frameworks*, choose *None*, then *Apply*. The menu lists no frameworks.

## Sources {#sources}

Every document a metamodel needs is looked for in up to three places, in an order the `assets` URL
parameter sets. A file uploaded with *Upload metamodel or asset files…* always comes first, and the
network is not asked for a part of an uploaded metamodel that the upload lacks ([What is
loaded](#upload-loaded)).

| `assets` | Order | When |
|---|---|---|
| **`bundled-first`** (the default in a browser) | uploaded → bundled → remote | the bundle wins; meta.linked.archi covers what is not bundled. Fast, the same every time |
| `remote-first` | uploaded → remote → bundled | the published version wins; the bundle covers an outage |
| `offline` | uploaded → bundled | nothing is fetched, the catalogue included |

The default is `bundled-first` (a comment in the source code says `remote-first`; the code starts
`bundled-first`). The desktop app starts the same way.

```text
https://app.linked.archi/la-gram/?assets=remote-first
```

## Remote fetch {#remote-fetch}

A document that is fetched is asked for at its IRI (without the fragment) with one exact type,
`Accept: text/turtle`: meta.linked.archi answers a list of types with quality values with a 404. A fetch
that takes more than **10 seconds** is given up, and the document is *unavailable*.

!!! example "What la-gram asks meta.linked.archi for"

    Loading C4 from the catalogue fetches its manifest with:

    ```http
    GET /c4/metamodel HTTP/1.1
    Host: meta.linked.archi
    Accept: text/turtle
    ```

## Bundled {#bundled}

la-gram ships, in `assets/`, a snapshot of what meta.linked.archi serves for:

- **ArchiMate 4.0**, the default language;
- **ArchiMate 3.2**, which the ArchiMate Exchange [import](files.md#import-archimate-exchange) and
  [export](files.md#export-archimate-exchange) need, the exchange format being a 3.x one;
- **Basic**, the generic language, whose Connection relates any two of its elements;
- **Architecture Decisions**, the extension for decision records — issues, decisions, options and the
  forces on them — to add beside a language;
- **Architecture Processes**, the extension for the architecture practice's own processes — a process, its
  activities and tasks, milestones, deliverables and roles, and what it governs — to add beside a language;
- the core vocabularies: core, core-vis, the core shapes and the core questions;
- their icons and the relationship-end markers;
- the catalogue, `assets/catalog.ttl`.

*About la-gram* names the snapshot (*Bundled metamodels: snapshot e4882df07d49*, say). A bundled icon's
published address, `https://meta.linked.archi/archimate4/icons/…`, is drawn from the app's own copy,
`assets/archimate4/icons/…?v=<digest>`, so it works offline; the `?v=` changes with the file, so a new
snapshot is never served from a cache. Other languages' icons come from meta.linked.archi.

```text
https://meta.linked.archi/archimate4/icons/business-actor.svg
assets/archimate4/icons/business-actor.svg?v=<digest>
```

## Catalogue {#catalogue}

What the menu offers is meta.linked.archi's catalogue, a DCAT catalogue of its semantic assets: each
metamodel by its `skos:prefLabel`, in the section its `dcat:theme` names (`core`, `languages`,
`frameworks` or `extensions`). Metamodels in other sections, such as the examples, are not offered, and
still load by IRI.

la-gram starts with the bundled copy, so the menu is complete offline, and, unless `assets=offline`,
replaces it with the published one, `https://meta.linked.archi/catalog`, when it arrives. A metamodel
meta.linked.archi publishes is then in the menu without a new la-gram. A published catalogue that cannot
be read, or lists no metamodels, leaves the bundled one.

What the menu reads of C4's entry, from the bundled `assets/catalog.ttl` (the menu drops the
" Metamodel" its label ends in):

```turtle
@prefix arch: <https://meta.linked.archi/core#> .
@prefix dcat: <http://www.w3.org/ns/dcat#> .
@prefix foaf: <http://xmlns.com/foaf/0.1/> .
@prefix skos: <http://www.w3.org/2004/02/skos/core#> .

<https://meta.linked.archi/c4/metamodel> a dcat:Dataset ;
    dcat:theme <https://meta.linked.archi/catalog#languages> ;
    foaf:primaryTopic <https://meta.linked.archi/c4/metamodel#C4Model> .

<https://meta.linked.archi/c4/metamodel#C4Model> a arch:Metamodel ;
    skos:prefLabel "C4 Model Metamodel"@en .

<https://meta.linked.archi/catalog#languages> a skos:Concept ;
    skos:notation "languages" .
```

## Manifest {#manifest}

A metamodel's manifest names its parts. la-gram follows these roles:

| Manifest property | Role |
|---|---|
| `arch:modelConcepts` | the ontology: element and relationship types |
| `arch:conceptClassification` | the taxonomy: how the palette groups the types |
| `arch:notationSet`, `arch:usesNotationSet` | how each type is drawn |
| `arch:formalRules`, `arch:architectureViewpointsRestrictions` | SHACL shapes: the relationship rules and the checks |
| `arch:architectureViewpoints`, `arch:viewpointLibrary` | the viewpoints |
| `arch:presentationContextScheme` | the presentation contexts (audiences) |
| `arch:referenceData` | the values a property may take |
| `arch:hasQuestionSet` | the model questions of the SPARQL tab |

These it records as *skipped*, on purpose: `derivationRules` (they need a SHACL-AF engine),
`referenceModels`, `hasDeliverableTemplate` and `basedOnFramework`, which feed document generation.

```turtle
@prefix arch: <https://meta.linked.archi/core#> .

<https://example.org/acme/metamodel#AcmeLanguage>
    a arch:Metamodel ;
    arch:modelConcepts <https://example.org/acme/onto#> ;
    arch:conceptClassification <https://example.org/acme/tax#> ;
    arch:notationSet <https://example.org/acme/notation#> ;
    arch:formalRules <https://example.org/acme/shapes#> .
```

## Notation lookup {#notation-lookup}

How an element or a relationship is drawn, its shape, colours and icon, is looked for in this order, the
first found winning. The active set is the notation set the presentation chosen names
(`arch:usesNotationSet`), else the first metamodel's `arch:notationSet`.

1. A description of the type in the active set.
2. A description of it in the other loaded metamodels' default sets, in the order they were loaded.
3. The type's own `arch:prefVisNotation`.
4. The nearest superclass that has a description, nearest first: for each, the active set, then the
   others. The walk stops at `arch:Element` and `arch:QualifiedRelationship`.
5. la-gram's built-in look: for an element, a rectangle with a white fill and a black line; for a
   relationship, a solid black line.

What is published for the type itself beats anything inherited, so a generic set cannot flatten another
language's notation: with Basic loaded beside ArchiMate 4.0, ArchiMate's Composition keeps its filled
diamond (step 2). An extension's subclass of `am4:BusinessActor` that says nothing of its look is drawn as
a Business Actor (step 4).

A description may be based on another (`arch-vis:basedOn`): it is then drawn with the other's values
wherever it sets none — its shape, colours, icon and size, and the other's labels after its own. In a
presentation whose notation set describes the other's type, it takes them from that description. So a
kind of Application Component that differs only by a label is described in two statements, what it is
based on and the label, and looks as an Application Component does in each presentation.

## Types a model keeps itself {#model-own-types}

A model's file may declare types of its own beside its concepts, for what only that model uses: a kind
of one of the language's types, such as a microservice, a kind of Application Component; a class an
element or a relationship is of beside its type; properties for either, with a SHACL shape for their
values; a description of how a kind is drawn. la-gram reads them as it reads a loaded metamodel's. An
ArchiMate exchange file's profiles are [imported](files.md#import-archimate-exchange) as such types, and
[exported](files.md#export-archimate-exchange) as profiles again.
[*Model settings*](models-and-views.md#model-settings-definitions) lists the profiles, the property
definitions and the lists of values a model keeps.

| The model declares | la-gram |
|---|---|
| a class under an element type | offers it in the [palette](palette.md#incomplete), in the group the model places it in (the group's `skos:narrower`, or the class's `skos:broader`), else under **Other**; permits it the relationships its type is permitted; offers it in a viewpoint that names its type |
| a class under a relationship type, with its plain form (`arch:unqualifiedForm`) | offers it wherever its type is offered |
| a property for one of its classes (`arch:domainIncludes`) | offers it in [*Add a property…*](properties.md#properties-tab) for a concept of that class |
| a SHACL shape for one of its classes | [validates](validation.md#what-is-checked) against it; in the Properties tab, a value of the property has the shape's datatype, a choice of the values it lists, and is marked when one is required |
| a description of a kind, based on its type's | draws the kind as its type in each presentation, with what the description adds |

A class an element or a relationship is of beside its type is no palette entry, and is never taken for
its type: the concept is drawn as its type, listed under it in the [model tree](model-tree.md) and in a
[catalog or a matrix](catalog-and-matrix.md), and named by it in [*Properties*](properties.md), in
[*History*](history.md#compare) and by [`la-gram-git`](../reference/la-gram-git.md).
[Changing its type](properties.md#change-type) replaces the type and keeps the class. In the
[information tab](properties.md#information-tab), a class the model declares under no type of a loaded
metamodel has a row of its own under *Type*, named *Profile*.

What the model says of a shape a loaded metamodel publishes is not read: a model adds rules of its own,
and cannot switch off or weaken a metamodel's.

!!! example "A kind of Application Component, with a property of its own"

    ```turtle
    @prefix owl:      <http://www.w3.org/2002/07/owl#> .
    @prefix rdfs:     <http://www.w3.org/2000/01/rdf-schema#> .
    @prefix skos:     <http://www.w3.org/2004/02/skos/core#> .
    @prefix sh:       <http://www.w3.org/ns/shacl#> .
    @prefix xsd:      <http://www.w3.org/2001/XMLSchema#> .
    @prefix arch:     <https://meta.linked.archi/core#> .
    @prefix arch-vis: <https://meta.linked.archi/core-vis#> .
    @prefix am4:      <https://meta.linked.archi/archimate4/onto#> .
    @prefix am4not:   <https://meta.linked.archi/archimate4/notation#> .
    @prefix x:        <https://example.org/shop/kinds#> .

    x:Microservice a owl:Class ;
        rdfs:subClassOf am4:ApplicationComponent ;
        skos:prefLabel "Microservice"@en .

    x:replicas a owl:DatatypeProperty ;
        skos:prefLabel "Replicas"@en ;
        arch:domainIncludes x:Microservice ;
        rdfs:range xsd:integer .

    x:MicroserviceShape a sh:NodeShape ;
        sh:targetClass x:Microservice ;
        sh:property x:MicroserviceShape-replicas .
    x:MicroserviceShape-replicas sh:path x:replicas ;
        sh:datatype xsd:integer ;
        sh:maxCount 1 .

    x:MicroserviceNotation a arch-vis:VisualNotation ;
        arch-vis:notationFor x:Microservice ;
        arch-vis:inNotationSet am4not:ArchiMate40StandardNotation ;
        arch-vis:basedOn am4not:ApplicationComponentNotation ;
        arch-vis:labelExpression x:MicroserviceLabel .
    x:MicroserviceLabel a arch-vis:LabelExpression ;
        arch-vis:expression "«{type}» {name}" .
    ```

    A model with these statements, and "Tracking" typed `x:Microservice` with `x:replicas "many"`, lists
    *Microservice* under **Other** in the palette, draws Tracking as an Application Component labelled
    «Microservice» Tracking, and reports *"Tracking" has wrong datatype for "replicas" (expected by
    MicroserviceShape-replicas).*

They are the model's data, saved with it: the classes, properties and shapes with its concepts, a
description with its views. The example gives each part of its shape an IRI and none a blank node:
la-gram makes no blank nodes, and a Git merge cannot match those a file brings
([Before a save](git.md#before-a-save)). Types that many models use are a metamodel of their own,
[uploaded](#upload) as any other.
