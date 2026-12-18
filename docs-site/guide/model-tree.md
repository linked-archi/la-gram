---
title: Model tree and folders
description: The model tree in la-gram, its groups and icons, filter and filter options, menus, the model's own folders, making views and elements in them, and moving concepts into them.
---
# Model tree and folders

The model tree, at first on the left, shows the whole model the way the store holds it, whatever the open view
draws: its views, its elements and its relationships. ☰ *Model* in the toolbar hides and shows it, and its tab,
*Model*, docks it elsewhere ([Docking](index.md#docking)). Its header —
[*Follow the selection*](#follow-the-selection) and [*Folders* | *Types*](#folders-or-types), after *Model* in a
narrow window — and the [filter](#filter) under it stay at the top while the rows scroll.

## Groups {#groups}

| Group | Holds |
|---|---|
| Views | every view, the open one in bold, a catalog or matrix with its kind |
| Elements | the elements, by type, each type with its count |
| Relationships | the relationships, by type, each written *Source → Target* |
| Unclassified | concepts whose types no loaded metamodel defines: an unloaded language's, or a file's own; shown only when there are some |
| Derived relationships | relationships a derivation rule concluded and the model does not state, under *Valid* and *Potential*; shown only when the model's file brings some (see [Derived relationships](#derived-relationships)) |

The groups and the types fold; a folded group keeps its count. *Relationships* and *Derived relationships*
start folded, and unfold while the [filter](#filter) keeps any of what they hold.

1. Open the example model. *Elements* lists **Application Component** (2), **Business Actor** (2),
   **Node** (1), **Process** (1) and **Service** (4).
2. Unfold *Relationships*: **Serving** lists "Card payment → Web shop", "Gift wrapping → Customer",
   "Hosting → Payments", "Hosting → Web shop" and "Online ordering → Place order".

## Row icons {#row-icons}

Each row shows what it is, as the canvas draws it for the *Presentation* chosen in the toolbar:

| Row | Icon |
|---|---|
| an element, an element type | its type's colour, with its glyph on it; a type without a glyph, its figure in its colours |
| an element with a picture of its own | its [picture](appearance.md#element-picture) for the presentation chosen |
| a relationship, a relationship type | its type's line and ends: dotted, dashed, an arrowhead, a diamond |
| a folder | a folder, open while unfolded |
| a view | a diagram, a catalog or a matrix |
| a concept of a type no loaded notation draws | ■ for an element, → for a relationship, ? for an unclassified concept |

1. Open the example model: "Payments" and "Web shop" are light blue, with the application component's
   glyph; "Customer" and "Shop team" yellow, with the actor's.
2. Unfold *Relationships*: **Serving** has an arrow, **Realization** a dotted line with a hollow
   triangle, **Assignment** a dot and an arrow.

## Follow the selection {#follow-the-selection}

*Follow the selection*, the crosshair in the tree's header, says whether the tree shows what you select
elsewhere:

| Value | Selecting on the canvas, in a catalog, or from the Graph or Validation tab |
|---|---|
| **On** (pressed) | marks the concept — each of them, when several are selected on the canvas — unfolds the folders around it, and scrolls to the first |
| *Off* | marks each row when it is in sight; nothing unfolds or scrolls |

**On** is the default; the choice is remembered in this browser
([stored data](../reference/stored-data.md#panel-choices)). Switched on, the tree shows at once what
is selected. Either way, *Show in model tree* on the canvas's right-click menu shows the concept in the
tree, and a folder, a view or an element made in the tree is shown there. A move never takes the tree
elsewhere: see [Move to folder](#move-to-folder).

1. Click the crosshair in the tree's header: it is no longer pressed.
2. Fold *Elements*, and click "Payments" on the diagram: the tree stays as it is.
3. Click the crosshair again: *Elements* unfolds, with "Payments" selected.
4. ++shift++-click "Customer" on the diagram: "Payments" and "Customer" are both selected in the tree, and
   right-clicking either there offers *Copy 2 elements*.

## Folders or types {#folders-or-types}

*Folders* | *Types*, in the tree's header, switches how the groups are laid out:

| Choice | Lays out |
|---|---|
| **Folders** | the model's own folders in each group, each folded; subfolders, then concepts, by name; then what no folder holds, by type |
| *Types* | by type only, the folders left out |

**Folders** is the default, remembered in this browser. A model without folders is shown by type, and
*Folders* is greyed out until it has one. A model imported from an ArchiMate exchange file
([its folders](files.md#folders)), or converted from Archi or another tool that keeps folders, opens in
its folders. To keep an Archi model's folders, export it from Archi with `--xmlexchange.exportFolders`
before importing or converting it: without that option, Archi's exchange file has none.

1. Open a model with folders.
2. Click *Types* in the tree's header: the same concepts, by type.
3. Click *Folders* to go back.

## Filter {#filter}

*Filter by name, type or IRI…*, under the header, keeps the rows that hold every word you type, in folded
folders too: each word in the row's name, in its type or the type or folder it is in, or in its IRI. In an
IRI a word is looked for in its last part, after the last `/` or `#` — `m:web-shop`'s is `web-shop` — so
that a word of the model's namespace does not find every concept; a word with `/`, `#` or `:` in it, an IRI
pasted, is looked for in the whole IRI. A type or a folder whose own name holds every word keeps all that
is in it. *Nothing matches.* says when nothing does. ++ctrl+f++ (++cmd+f++ on a Mac) in the tree puts the
cursor in it, and the diagram's [search](canvas.md#search) sets it with *N more in other views*.

The tree narrows once you stop typing for 0.3 seconds, so that a large model's tree is not filtered and
drawn again for every letter. ++enter++ narrows it at once, and emptying the box — or its × — shows the
whole tree at once.

1. Type "pay" in *Filter by name, type or IRI…*. Under *Elements*, the tree shows "Payments" and "Card
   payment" only.
2. Type "service pay": "Card payment" alone, the one service.
3. Type "serving hosting": under *Relationships*, the two Serving relationships from "Hosting".
4. Type "web-shop": "Web shop", and the five relationships whose IRI has it, such as
   `m:card-payment-serves-web-shop`.

### Filter options {#filter-options}

The funnel beside the box, *Filter options*, opens a panel beside the tree: where the words are looked
for, and conditions every concept shown meets. The tree stays in sight, and narrows as you choose. *Done*,
++esc++ or a click outside the tree closes the panel; the conditions stay.

<figure markdown="span">
  ![The model tree with Filter options open beside it: Look for the words in, with Names, Types and folders and IRIs ticked; Show only, with In no view ticked, then the model's types under Elements, Relationships and Views, each with its count; Properties with + Add a condition; Reset and Done. The tree shows Shop server, Hosting and their five relationships; under the filter box, the chip In no view and Clear, and the funnel's count, 1.](../assets/screenshots/guide/model-tree/filter-options.png)
  <figcaption>What no view holds: the Shop server, Hosting, and the relationships around them.</figcaption>
</figure>

| Part | Values |
|---|---|
| *Look for the words in* | *Names*, *Types and folders* and *IRIs*, **ticked**; *Definitions* and *Property values*, **unticked**. *Types and folders* is the concept's type, a view's kind, and the groups and folders it is in; *Property values*, its other properties' values, a link's by the name of what it links to. One stays ticked. The box's text names them, *Filter by name, type, IRI or definition…*, and the choice is remembered in this browser |
| *Show only* › *In no view* | **unticked**; ticked, the elements and relationships no view holds, those whose [*Appears in views*](properties.md#appears-in-views) lists none |
| *Show only* › *With findings* | **unticked**; ticked, what the [Validation tab](validation.md) has a finding for, of any severity, the model checks' once they have run |
| *Show only*, the types | the model's types, each with how many of its concepts are of it: element types under the palette's groups, then relationship types, *Diagram views*, *Catalog views* and *Matrix views*, and the types of unclassified concepts. **None ticked**: every type. A type ticked keeps its specializations too; a group's box ticks every type in it, and is half ticked while some are. A list of more than ten types has *Filter types…* over it |
| *Properties* | **none**; *+ Add a condition* adds one. Its property, at *Choose a property…*, is one the model's concepts have, named as the [Properties tab](properties.md#properties-tab) names it, with how many have it — *Name* and *Definition* always. Its test: **has a value**, *is* one of the values they have (with how many have it), *contains* the words typed, or *has no value*. × takes it away |
| *Reset* | takes every condition away, and looks for the words in names, types and folders, and IRIs again |

A concept is shown when it holds every word typed and meets every condition: one of the types ticked, in
no view, with findings, and each property condition. Each condition in force is a chip under the box —
*In no view*, *Application Component*, *Owner has no value* — with × to take it away, and *Clear* takes
them all; the funnel says how many. The conditions are the open model's: opening another clears them, and
so does the diagram's *N more in other views*, which shows in the tree what the search counted.

1. Click the funnel beside *Filter by name, type or IRI…*, and tick *In no view*: the tree keeps "Shop
   server", "Hosting", and the five relationships from them.
2. Tick **Service**, under *Common Domain*: "Hosting" alone, with the chips *In no view* and *Service*.
3. Choose *Clear*, then tick *With findings*: "Gift wrapping", "Hosting", "Payments" and "Web shop", what
   the Validation tab lists.

With a property:

1. Select "Web shop", and add *Owner* "Shop team" with [*+ Add property*](properties.md#properties-tab).
2. In *Filter options*, choose *Reset*, tick **Application Component**, then choose *+ Add a condition*,
   *Owner* and *has no value*: "Payments" alone, the component without an owner.
3. Choose *is* and **Shop team**: "Web shop".
4. Choose *Reset*, tick *Property values* under *Look for the words in*, and type "team" in the box: "Web
   shop", whose owner is the Shop team, "Shop team", and its two Association relationships.

## Select and open {#select-and-open}

| Gesture | On | Does |
|---|---|---|
| click | a row | selects it: on the canvas too, and in the Properties tab |
| ++ctrl++-click (++cmd++ on a Mac), ++shift++-click | rows | selects several |
| **double-click** | a view | opens it: its tab is brought forward, or it opens in a new tab ([Open a view](models-and-views.md#open-a-view)) |
| middle-click | a view | opens it in a new tab behind the tab in use, which stays open and in use, even when it has a tab |
| double-click | an element or a relationship | selects it on the canvas: in the view in use when it shows it, else in a tab whose diagram does, else in a new tab on the first diagram that does |
| double-click | the model | opens *Model settings* |

1. Double-click "Who is who" under *Views*: the catalog opens in a new tab.
2. Double-click "Gift wrapping" under *Elements*: the diagram's tab is brought forward, with "Gift wrapping" selected.
3. Middle-click "Who is who": another tab *Who is who (catalog)* opens after the diagram's, which stays in use.

## Placed marker {#placed-marker}

A dot after a row marks a concept the open diagram draws (*In the open view*, it says on hover): an
element, a relationship, or a view the diagram holds a [view reference](canvas.md#view-references) to.
Rows with no dot are in the model, but not drawn in this view, and can be dragged onto it. A view's row
dragged onto the diagram makes a view reference to that view where you let go; clicked, it selects the
references to it there. A catalog or a matrix
draws nothing, so with one open no row has the dot.

1. Open the example's diagram: every element and relationship has the dot.
2. Make a new diagram with ＋ › *New diagram*: no row has it.
3. Drag "Customer" from the tree onto the new diagram: its row has the dot again.

## Menus {#menus}

Right-click a row for its menu.

| On | Entries |
|---|---|
| the model | *Rename model…*, *Model settings…*, *New diagram view*, *New catalog view*, *New matrix view* |
| the *Views* group | *New diagram view*, *New catalog view*, *New matrix view*, *New folder…* |
| the *Elements* group | *New element…*, *New folder…* |
| the *Relationships* group | *New folder…* |
| a folder | of views: *New diagram view*, *New catalog view*, *New matrix view*; of elements: *New element…*; then *New folder…*, *Rename…*, *Move to folder…*, *Delete folder (keeps its contents)* |
| an element type, under *Elements* | *New ‹type›…*: *New Business Actor…* on **Business Actor** |
| a view | *Open*, *Open beside* ([Several views at once](models-and-views.md#split-view)), *Open in a new tab* ([Open a view](models-and-views.md#open-a-view)), *Select on canvas* (when the open diagram references it), *Reference in the open view* (while another view, a diagram, is open), *Rename…*, *Set viewpoint…*, *Duplicate*, *Move to folder…*, *Show history*, *Delete view (keeps its elements)* |
| an element | *Select on canvas* (when the open view shows it) or *Add to current view*, *Rename…*, *Copy*, *Duplicate*, *Move to folder…*, *Show history*, *Delete from model…* |
| a relationship | *Select on canvas* or *Add to current view*, *Confirm — state it in the model* (a potential derivation), *Show source*, *Show target*, *Rename…*, *Copy*, *Move to folder…*, *Show history*, *Delete from model…* |
| one of several selected, in the tree or on the canvas | *Copy 2 elements* (or relationships), and *Move 2 elements to folder…* when the model has folders |

*Show history* opens the History tab on the checkpoints and Git commits that changed the row's concept
([A concept's history](history.md#concept-history)); a derived relationship the model does not state has none.

*Copy* copies elements and relationships to paste into a diagram — with, from several elements, the
relationships between them — and la-gram says *Copied 2 elements: paste into a diagram to place them.*;
++ctrl+c++ (++cmd+c++) does the same for the rows selected. A derived relationship the model does not state
is not copied. See [Copy and paste](canvas.md#copy-and-paste). *Move to folder…* is offered once the model has a folder. *Add to current view* places the element on the
open diagram — asking first whether to draw its relationships with what the diagram shows ([Its
relationships](canvas.md#draw-relationships)) — and a relationship, when both its ends are there.
*Reference in the open view* makes a [view reference](canvas.md#view-references) to the view in the
middle of the open diagram. *Duplicate*: [below](#duplicate).

1. Open "Who is who", then right-click "Gift wrapping" under *Elements*.
2. Choose *Add to current view*: la-gram says *Open a diagram view to place it in.*, as a catalog is not
   one. Open the diagram and choose *Select on canvas* instead.

### Duplicate {#duplicate}

*Duplicate* makes another of a view or an element, named as it is with *(copy)* after it, in the
[folder](#folders) it is in — in none when it is in none.

| On | The copy |
|---|---|
| a view | draws everything the view draws, the same elements and relationships; it is opened and shown in the tree, as [Duplicate view](models-and-views.md#duplicate-view) |
| an element | is another element of the same type, with what the element says of itself: its definition, its properties and custom properties, its names and pictures for each presentation, each name with *(copy)* after it. Not its relationships, the views it is in, who made or changed it and when, or an identifier a source gave it (`dcterms:identifier`, `schema:identifier`, `owl:sameAs`). It is in no view: selected in the tree, and shown in the Properties tab, to be dragged onto a diagram. One step to undo |

1. Select "Web shop", and add *Owner* "Shop team" with [*+ Add property*](properties.md#properties-tab).
2. Right-click "Web shop" under *Elements*, and choose *Duplicate*: "Web shop (copy)" is selected, with
   *Owner* "Shop team" in its Properties tab, and its row has no dot: it is in no view.
3. Drag it onto the diagram: la-gram asks nothing, as the copy has no relationships.
4. Press ++ctrl+z++ (++cmd+z++) twice: the placement, then the copy, are gone.

## Folders {#folders}

A model's folders are its own, saved with it (`arch:Folder`), and each group has its own: a folder of
views holds views, a folder of elements holds elements.

| Entry | Dialog | Does |
|---|---|---|
| *New folder…*, on a group or in a folder | *New folder*, *Name* (**New folder**) | makes a folder there |
| *Rename…*, on a folder | *Rename folder*, *Name* | renames it |
| *Delete folder (keeps its contents)* | *Delete folder*: *What it holds stays in the model and moves to* the folder above, or *up to the top of its group* | deletes the folder only |

Every folder change is one undoable step.

1. Right-click *Elements*, and choose *New folder…*.
2. Name it "Applications", and choose *OK*.
3. Right-click "Applications", and choose *New folder…* again: "Payments platform", inside it.

## New views and elements {#new-views-and-elements}

Make a view or an element where it belongs: right-click its folder, or its group.

| Entry | On | Asks | Makes |
|---|---|---|---|
| *New diagram view*, *New catalog view*, *New matrix view* | *Views*, or a folder of views | *Name* (**New diagram**, **New catalog**, **New matrix**), then the *Viewpoint* (**— none —**), as [New view](models-and-views.md#new-view) does | the view, in the folder, and opens it |
| *New element…* | *Elements*, or a folder of elements | *New element*: the element types of the loaded metamodels, under the palette's groups, with *Filter…*; then *Name* (**the type's name**) | the element, in the folder, in no view |
| *New ‹type›…* | an element type's row | *Name* (**the type's name**) | the element, of that type, in no folder |

Made from a group, a view or an element is in no folder. A new element is selected in the tree, its
folder unfolded, and shown in the Properties tab: drag its row onto a diagram to draw it there. Making it
and filing it are one undoable step. The *Relationships* group makes nothing new: draw a relationship
between its two elements on a diagram.

1. Right-click "Applications" under *Elements*, and choose *New element…*.
2. Type "app comp" in *Filter…*, choose **Application Component**, and *OK*.
3. Name it "Fraud check", and choose *OK*: "Fraud check" is in "Applications", selected, with no dot.
4. Drag it onto the diagram.

## Move to folder {#move-to-folder}

*Move to folder…* files a view, an element, a relationship or a folder. Its dialog, *Move to folder*,
lists the group's folders, each with the folders it is in (*in Applications ▸ Payments platform*):

| Entry | Puts it |
|---|---|
| **— No folder —** | directly under the group, out of its folders |
| *Recent* | the last five folders you moved into, in this session, first |
| *All folders* | every folder of the group, by path |
| *— At the top of Elements —* | for a folder: at the top of its group |

A list of more than ten entries has *Filter…* over it, which keeps the entries whose name or path has
every word you type.

Several at once: select them in the tree (++ctrl++-, ++cmd++- or ++shift++-click), or on the canvas, and
right-click one: the menu has *Move 3 elements to folder…* alone. The tree stays where it is: the folder
they went into flashes, with its new count, and nothing unfolds, whether the tree follows the selection or
not. Unfold the folder to see them there.

1. Click "Payments", and ++shift++-click "Web shop", under *Elements*.
2. Right-click one of them, and choose *Move 2 elements to folder…*.
3. Choose "Payments platform", and *OK*.

### Dragging {#dragging}

Rows dragged onto a folder move into it, the selection with them; dragged onto a group, out of their
folders. A row you can drag shows the grab cursor: a view, an element, a relationship or a folder while
the tree shows *Folders*; an element or a view while a diagram is open, to [place it
there](#placed-marker). While you drag, a label by the pointer shows the row — *+2* for two more selected
that go with it — and what letting go does:

| Over | The label says | Letting go |
|---|---|---|
| a folder of the group | *Move into Applications* | moves the rows into the folder |
| the group | *Move out of its folders*; for a folder, *Move to the top of Elements* | moves them out of their folders |
| anything else in the tree | *Drop on a folder of Elements, or on the diagram* | does nothing |
| the diagram | (the diagram shows the element where it would go) | places the element, or a reference to the view |

The rows that take them are outlined, and the one under the pointer is filled. Resting on a folded
folder unfolds it, to go further in; near the top or the bottom of the tree, the tree scrolls. ++esc++
cancels a drag.

A drop leaves the tree as it was: the folder you dropped on stays folded and flashes, with its new count,
and a folder unfolded by resting on it folds again. Unfold the folder to see what moved. What is selected
on the diagram stays selected, and the tree does not go to it after the drop.

1. Drag "Card payment" onto "Applications": the label says *Move into Applications*.
2. Let go: "Applications" flashes, its count one more, and "Card payment" is in it.
3. Fold "Applications", and drag "Gift wrapping" onto it: it stays folded, and flashes.

## Derived relationships {#derived-relationships}

A derivation rule concludes relationships from others, as ArchiMate's derivation rules do. la-gram does
not run the rules; it shows what a model's file brings, under *Derived relationships*:

| Under | Is | On hover |
|---|---|---|
| *Valid* | a derivation that holds: its direct triple is asserted, though nobody stated it | *Derived (valid)*, and the rule |
| *Potential* | a proposition, not asserted until confirmed; its menu has *Confirm — state it in the model* | *Potential derivation, not confirmed*, and the rule |

A derived relationship has no *Rename…* or *Move to folder…*. Confirming a potential one asserts its
triple and the qualified predicate leading to it, and its membership of the model, in one undoable step:
it is then a relationship of the model, filed under *Relationships*, its certainty kept as the record of
the rule that proposed it.

1. Open a model whose file holds derivations, and unfold *Derived relationships › Potential*.
2. Right-click one, and choose *Confirm — state it in the model*.
3. It is now under *Relationships*, by its type.
