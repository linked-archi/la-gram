---
title: Palette and About ‹type›
description: The palette of element and relationship types in la-gram, its search, grouping and viewpoint filter, and the About panel that explains a type.
---
# Palette and About ‹type›

The palette, at first on the right, lists the types the loaded metamodels define: relationship types first,
then element types in the groups the metamodel's taxonomy gives them. Drag a type onto the canvas, or click it
and then the canvas ([Placing elements](canvas.md#placing-elements)). ▦ *Palette* in the toolbar hides and shows
it, and its tab, *Palette*, docks it elsewhere ([Docking](index.md#docking)). *About ‹type›*, under the model
tree, says what a type is.

## Search {#search}

*Search types*, at the top of the palette, keeps the types whose name or prefixed name has what you
type: "actor" finds Business Actor, and "am4:Serv" finds Service and Serving. ✕ clears it. Abstract
types are never offered.

1. Click *Search types* and type "realiz".
2. The palette shows **Realization** among the relationships, and the element types whose names have
   it.

## Group by {#group-by}

When the metamodel classifies its types in more than one way, *Group by* picks the one the palette is
grouped by: ArchiMate 4.0 has **Domain** and **Aspect**, ArchiMate 3.2 **Layer** and **Aspect**.
The default is the one the metamodel names first for its
palette, by domain or by layer; a metamodel that names none groups by the first by name. With one way,
there is no *Group by*. The choice lasts while la-gram is open.

1. In *Group by*, choose **Aspect**.
2. The element types are grouped by aspect: structure first — its active and passive structure sections among
   them — then behaviour, and so on.

## Sections {#sections}

The palette's sections, each with its count:

1. *Relationships*, first, and **folded** — click its header to open it; a search opens it too. Every
   relationship type, grouped by category where the metamodel classifies them — for ArchiMate,
   **Structural Relationship**, **Dependency Relationship**, **Dynamic Relationship** and **Other
   Relationship**, in that order, each folding by its header. Within a
   category the types come strongest first, as the metamodel orders them — **Composition**,
   **Aggregation**, **Assignment**, **Realization** — where it gives an order, else by name. A kind of
   relationship, such as **Read Access**, comes just after the relationship it is a kind of.
2. The element groups, in the order the metamodel gives them: for ArchiMate 4.0 by domain, **Common
   Domain**, **Business Domain**, **Application Domain**, **Technology Domain**, **Strategy Domain**,
   **Motivation Domain** and **Implementation and Migration Domain**; for ArchiMate 3.2 by layer, the
   layers, then **Motivation** and **Composite**, whose elements are in no layer. A metamodel that gives
   no order has its groups by name.
3. **Junction**, last: the junctions, which are in no domain, layer or aspect — the metamodel classifies
   them on their own, so they keep this section whatever *Group by* says. A type the metamodel
   classifies nowhere is in *Other*.

Within a section, the types follow the order the metamodel gives the section's group, where it gives
one — ArchiMate 4.0's **Common Domain**: Process, Function, Service, Event, Role, Collaboration, Path,
Grouping, Location. Elsewhere they follow the metamodel's other way of grouping, where it names one: in
an ArchiMate 3.2 layer or an ArchiMate 4.0 domain, structure (active and passive), then behaviour, then
composite — each by name.

| Section | Begins with |
|---|---|
| **Common Domain** (4.0) | Process, Function, Service, Event, then Role, Collaboration, Path |
| **Business Domain** (4.0) | Business Actor, Business Interface, Business Object, Product |
| **Business Layer** (3.2) | Business Actor, Business Collaboration, Business Interface, Business Object, Business Role, Contract, Representation, then the behaviour |

Each section folds by its header. A search opens every section, so that nothing found is hidden.

## Icons {#icons}

Each type in the palette shows the icon its metamodel's notation publishes: ArchiMate's element symbols,
Basic's relationship lines. A type whose notation publishes none, or whose icon does not load, shows what
the canvas draws for it instead:

- **An element type**: its figure — the shape, in the fill and line colours an element of that type gets
  on the canvas. A LeanIX **Application** shows a green rounded rectangle.
- **A relationship type**: its line — the line style and colour, with the ends it is drawn with. ArchiMate's
  **Serving** shows a solid line with an open arrowhead.

The menus that offer types — the "+" menu, *Change type* and *Connect these two…* — show the same icons.

## Viewpoint filter {#viewpoint-filter}

With a viewpoint set on the open view, the palette offers only the element types it names, and the
relationship types it names. A viewpoint that names element types and no relationship types, as
ArchiMate 4.0's do, offers every relationship type: which one fits a pair is for the connect rules to
decide. A viewpoint that names no types offers none. Elements already on the view are not affected:
those outside the viewpoint are greyed ([Viewpoints](models-and-views.md#viewpoints)).

1. In the toolbar's *Viewpoint*, choose **Organization Viewpoint**.
2. The palette offers the types of an organization view only: actors, roles, collaborations and their
   kin.
3. Choose **— none —**: every type is back.

## No classification {#no-classification}

A metamodel whose manifest names no taxonomy (`arch:conceptClassification`), or whose taxonomy did not
load, still works: the palette lists every element class of its ontology, grouped by a guess from its
name, and says so:

!!! example "The notice at the top of the palette"

    *No classification loaded — types grouped by name.* Pointing at it says why: the metamodel names no
    classification, or it did not load.

[Show loaded assets…](metamodels.md#loaded-assets) says which of the two it is.

## An incomplete metamodel {#incomplete}

Every element type a loaded ontology defines is offered. One that no classification names is listed in
a section **Other**, after the others: the types of a metamodel that names no classification, loaded
beside one that does, and the types a metamodel's own classification leaves out. Relationship types in
no category are under *Other* in *Relationships* in the same way. A kind of element type that the open
model [declares itself](metamodels.md#model-own-types) is offered too, under **Other** unless the model
places it in a group.

A notice at the top of the palette says, for each loaded metamodel, what it leaves out:

| The notice says | Means |
|---|---|
| *it defines no element or relationship types: its documents hold 10 concepts and no classes, so nothing of it can be drawn* | the metamodel is a classification or a set of viewpoints: it adds nothing to the palette |
| *it defines no element or relationship types: none of its 24 classes is a subclass of arch:Element or arch:QualifiedRelationship, so nothing of it can be drawn* | its ontology has classes, but none la-gram can place on a diagram |
| *it names no classification (arch:conceptClassification): its 8 element types are listed under “Other”* | its manifest names no taxonomy; with no other metamodel loaded the types are *grouped by a guess from their names* instead |
| *its classification names 36 of its 53 element types: the other 17 are listed under “Other”* | its taxonomy leaves some of its element types out |
| *its classification names none of its 1 element type: it is grouped by a guess from its name* | its taxonomy is loaded, and lists none of its types |
| *18 of its 19 relationship types are in no category, and listed under “Other”* | its taxonomy puts some relationship types in categories and not these |

A metamodel's types are those of the documents its manifest names as its concepts
(`arch:modelConcepts`) and of what they import. A document that only its shapes or mappings import —
another version's ontology — is loaded for validation, and its types are not offered.

!!! example "The notice, with ATAM loaded beside ArchiMate 4.0"

    **ATAM** is incomplete: it names no classification (arch:conceptClassification): its 8 element types
    are listed under “Other”. *Details…*

Pointing at the notice names the types; *Details…* opens
[Show loaded assets…](metamodels.md#loaded-assets), which lists them under the metamodel. **✕** closes
the notice. It stays closed in this browser for as long as it would say the same, and comes back when
what the metamodel leaves out changes; *Show loaded assets…* goes on saying it.

## About ‹type› {#about-type}

Under the model tree, *About ‹type›* says what the loaded ontology and taxonomy say about a type: the
selected element's or relationship's type, or, for a view, its viewpoint. **Point at** a palette entry,
and it shows that type instead.

| Section | Says |
|---|---|
| the heading | the type's name and prefixed name (`am4:ApplicationComponent`), its other names (*Also: Application, Software Component*) and its definition |
| *Guidance* | how the specification says to use it |
| *In models* | facts for modelling with it; for a viewpoint, what it shows, for whom, its concerns and its purpose |
| *Classification* | where the taxonomy files it, and the other types in its group |
| *Specializes* | its superclasses |
| *Changes* | the changes the ontology records for it |
| *Source* | the specification's section, linked |

Each section folds by its title, and the choice is remembered in this browser: *Guidance*, *In models*
and *Classification* start open, *Specializes* and *Changes* folded. The whole panel folds to its header,
and resizes by its **top edge**, both remembered.

1. Point at **Application Component** in the palette.
2. "About Application Component" shows its definition and *Guidance*.
3. Click the panel's header to fold it; click it again to unfold it.
