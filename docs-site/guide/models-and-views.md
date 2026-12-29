---
title: Models and views
description: One model and its views in la-gram, with new models, model settings, diagram, catalog and matrix views, viewpoints and presentations.
---
# Models and views

la-gram holds one model at a time, with any number of views of it: diagrams, catalogs and matrices. An
element is one resource wherever it appears; a view only presents it. Deleting from a view leaves the
model as it was, and deleting from the model takes the element out of every view.

## New model {#new-model}

*File › New model* replaces the open model with an empty one, after asking if it has unsaved changes
(*Start a new model* anyway?) or is shared in a collaboration room. Its dialog, *New model*, has two
fields:

| Field | Default | What it is |
|---|---|---|
| *Name* | **Untitled model** | the model's name, its `skos:prefLabel` |
| *Namespace* | **`{base}{notation}/{uuid}/`**, for example `https://example.org/archimate/e6d8f280-…/` | where every IRI of the model is minted; an `https:` or `http:` IRI with no `#` or `?`, spaces or `<>"{}|\^` characters |

`{base}` is `https://example.org/` unless [`?base=`](../reference/url-parameters.md) says otherwise,
`{notation}` comes from the first metamodel loaded (`archimate` for ArchiMate 3.2 and 4.0), and the
UUID is new each time. `example.org` is a placeholder: use your own domain to publish. The new model has
one diagram view, *Default View*, with no viewpoint.

1. Choose *File › New model*.
2. In *Name*, type "Acme online shop".
3. Choose *Create*.

The model's elements are minted in the namespace as `element/…`, its views as `view/…`, and a diagram's
nodes and lines in their view: `view/…#node-…`, `view/…#link-…`. A saved model writes them `me:…`, `mv:…`
and `mv3ef7da72:node-…` ([File formats and vocabulary](../reference/file-formats.md#formats)).

## Model settings {#model-settings}

The model's name in the toolbar, with a ● after it while there are unsaved changes, opens *Model
settings*; so do *File › Model settings…* and *Model settings…* on the model in the model tree.

| Field | Default | What it is |
|---|---|---|
| *Name* | the model's name | the model's name |
| *Namespace* | the model's namespace | where new IRIs are minted |
| *Prefix* | **`m`** | the prefix that stands for the namespace in Turtle (`m:model`), and begins the prefix of each kind (`me:` for elements, `mv:` for views): starts with a letter, then letters, digits, `-` and `_`; not one that already stands for another namespace, such as `am4` or `skos` |
| *Move the model's existing IRIs into the new namespace* | **on** | on, every IRI in the old namespace moves to the new one, keeping the rest of its name, those in the triple a relationship reifies (`rdf:reifies`) too; off, only IRIs minted from now on use it |

*Apply* makes the change, and a message says how many IRIs moved. Undo does not take back a move to another
namespace, nor anything that you did before the move. In a
collaboration room, moving the namespace asks first: it renames the IRIs for everyone in the room. For a
model saved to Git, it asks too, in *Model saved to Git*: the model stays bound to its file, and *Save to
Git* commits the move there ([Moving the model to another namespace](git.md#namespace)).

1. Click the model's name in the toolbar.
2. In *Namespace*, type `https://example.org/acme/models/shop/`; in *Prefix*, `shop`.
3. Leave the box that moves the existing IRIs ticked, and choose *Apply*.

Every IRI of the model now starts with `https://example.org/acme/models/shop/`, written `shop:…` in
Turtle.

### Git {#model-settings-git}

With [Git storage](git.md) on, *Model settings* has a *Git* part: where the model is kept, and the
account your edits are recorded under. Its fields can be selected and copied, not changed; *Apply* leaves
them as they are.

| Field | What it shows | Without it |
|---|---|---|
| *Address* | the file the model is bound to, on its branch, as the host's page has it: `https://gitlab.com/acme/architecture/-/blob/main/models/shop.ttl`. Its hint names the file and the commit it was last read or written at; [*Open from Git…*](git.md#open-from-git) opens the model from this address | **Not in Git**, until [*Save to Git…*](git.md#save-to-git) binds the model to a file |
| *Your Git account* | the account your token acts for on the model's Git host, its username and page, `ada · https://gitlab.com/ada`: the one recorded with your edits, unless *Record my Git account with my edits* is unticked in [*File › Settings… › You*](settings.md#you-tab) | **None yet**, until you open or save a model there with a token ([Who commits](git.md#who-commits)) |

1. Open a model from Git, or save one there.
2. Click the model's name in the toolbar.
3. Under *Git*, select the *Address*, copy it, and send it to a colleague: *Open from Git…* opens the same
   file from it.

### Annotations {#model-settings-annotations}

For a model that has [annotations](canvas.md#annotations), *Model settings* has an *Annotations* part, which lists the
model's overlays in the order they are drawn in, the one on top first. It is there while the *Annotations* module is on.
*Rename or delete…*, in ▾ beside the *Annotations* switch, opens the dialog at this list when the model has
[several overlays](canvas.md#several-overlays).

| In the row of an overlay | What it does |
|---|---|
| its name | renames the overlay. The name must not be empty, nor one that another overlay has; capitals make no difference |
| *8 annotations and 2 highlights in 3 diagrams* | says what the overlay holds, or *nothing yet* |
| × | marks the overlay to be deleted with everything in it. *Keep* takes the mark away |

Nothing changes until you choose *Apply*, which renames and deletes everything as one step to undo. If an overlay that
you delete holds something, la-gram asks first, in *Delete annotations*. If you choose *Cancel* there, the overlay stays,
and the new names are still given. The elements and the relationships of your diagrams are not touched.

In a [collaboration room](collaboration.md), la-gram deletes nothing while somebody else has something in one of these
overlays selected, and says who.

1. Click the model's name in the toolbar.
2. Under *Annotations*, change *Annotations* to "Board, 14 January".
3. Click × beside *Team workshop*, choose *Apply*, and then *Delete*.

If you also move the model to another namespace in the same *Apply*, you cannot undo the deletion.

### Definitions {#model-settings-definitions}

For a model that defines something for itself, *Model settings* ends with a *Definitions* part: the
[types the model keeps itself](metamodels.md#model-own-types), as its file declares them or as an
[ArchiMate exchange file's](files.md#where-definitions-show) were imported. Under its heading it says how
many there are, *4 profiles, 6 property definitions and 1 list of values*, and each kind has a table. They are
listed to read: nothing here makes, changes or removes one, and *Apply* leaves them as they are. A model
that defines nothing has no such part.

<figure markdown="span">
  ![The Definitions part of Model settings. Under its heading: What this model defines for itself and keeps in its file: 4 profiles, 6 property definitions and 1 list of values. Listed to read: nothing here changes them. Under Profiles (4): Costed, for Application Component or Node, with 2 concepts; Customer-facing, for Service, 3; Microservice, a kind of Application Component, 1; Seasonal, for any concept, 1. Under Property definitions (6): Available until, a date, of Seasonal, 1; Instances, a whole number, of Microservice, 1; Monthly cost, an amount of money, of Costed, 2; Owner, text, of no profile, 1; Priority, one of Priority, of Customer-facing, 3; Review date, a date, of no profile, 0. Under Lists of values (1): Priority, with High, Medium and Low.](../assets/screenshots/guide/models-and-views/definitions.png)
  <figcaption>Definitions, for the example with definitions of its own added.</figcaption>
</figure>

| Table | A row is | Its columns |
|---|---|---|
| *Profiles* | a profile | *Name*. *What it is*: *a kind of Application Component*, for a profile that is a kind of the language's types; *for Application Component or Node*, for one a concept has beside its type and the types it is for; *for any concept*, where it names none. *Concepts*: how many of the model's concepts have it |
| *Property definitions* | a property the model defines | *Name*. *Takes*: what a value of it is, such as *text*, *whole number*, *date* or *amount of money*, or *one of Priority* for a value from a list. *Of*: the profiles it is a property of, or *no profile*. *Concepts*: how many concepts have a value of it, the model itself among them where it has one |
| *Lists of values* | a list of values | *Name*. *Values*: its values, in the order the model lists them |

A profile that is a kind of several types is one row, as the import counts it. A table of more than about
six rows scrolls under its headings.

1. Import an ArchiMate exchange file that defines profiles
   ([Import an ArchiMate exchange file](files.md#import-archimate-exchange)).
2. Click the model's name in the toolbar.
3. Under *Definitions*, read in *Property definitions* which of the file's definitions no concept has a
   value of: the rows with 0 under *Concepts*.

## Open a view {#open-a-view}

Each view open has a tab over the canvas, which names it, a catalog or a matrix with its kind after it: *Who is
who (catalog)*. Click a tab to open it; × (*Close this tab*) or a middle-click closes it. The last tab has no ×. Each
tab keeps its view as you left it, with its zoom, scroll, selection, undo steps and [← → history](#back-and-forward).
Closing a tab forgets its undo steps and its ← → history, without asking; what you changed in it stays in the model.

Right-click a tab for its menu, which closes tabs of its place: *Close*, *Close the other tabs* or *Close the tabs to
the right*. When one of those it closes is open, or in use, the tab you right-clicked is opened and put in use first.
An entry with nothing to close is greyed out: *Close* on the last tab, the others of a tab alone in its place. In the
[desktop app](../getting-started/desktop.md#menu-bar), ++ctrl+tab++ and ++ctrl+shift+tab++ open the next and the
previous tab of the place in use, and ++ctrl+w++ (++cmd+w++) closes the tab in use; in a browser these keys stay the
browser's ([Keyboard and mouse](../reference/keyboard.md#views)).

＋ after the tabs (*Open a view*) lists the model's views by name, under *Diagrams*, *Catalogs* and *Matrices*; ● marks
those with a tab there. Type to find one, then click it, or reach it with ++up++ and ++down++ and press ++enter++: a view
with a tab there has its tab brought forward, and another opens in a new tab after the open one. ++esc++ closes the
list. It ends with *New diagram…*, *New catalog…* and *New matrix…* ([New view](#new-view)).

A view you name opens in its tab, or in a new one: double-clicked in the model tree, *Open* in its menu, or clicked
under *Appears in views* or *Referenced from* in the Properties tab. A view with a tab has that tab brought forward:
in the place you work in if it has one there, else the one you used last. A view without one opens in a new tab after
the tab in use, which keeps its view. A link you follow opens in the tab in use, in place of its view, which ← brings
back: a [view reference](canvas.md#view-references) on a diagram (a double-click, *Open view*, or *Open* in the
Properties tab), or an element or a relationship the view refines ([Zoom in](canvas.md#zoom-in)). *Open in a new
tab*, in the right-click menu of a view in the model tree and of a view reference, opens it in a new tab after the tab
in use, even when it has one.

A middle-click opens a view in a new tab behind the tab in use, which stays open and in use, even when the view has a
tab: its row in the model tree, a view reference on a diagram, or its link under *Appears in views* or *Referenced
from* in the Properties tab. Several middle-clicked in a row open after the tab in use in the order you clicked them,
and each is drawn as you first open its tab.

A concept you show — double-clicked in the model tree, a finding in the Validation tab, a query's result, a link in
the RDF panel or the Properties tab — is selected in the view in use when that view shows it. Else a tab whose
diagram shows it is put in use, looked for as a view's tab is; else the first diagram that shows it, by name, opens
in a new tab. The diagram scrolls to the concept when it is out of sight. In a diagram shown smaller than 25 %, the
concept is shown in the middle at 100 %.

A diagram opens with all of it in sight: in the middle, and never larger than 100 %. A diagram that has room at 100 %
opens with its shapes as far from the top left corner as they were placed. All of it stays in sight when a panel is
hidden, when the view is split or shown in [full screen](#full-screen), and when the window changes its size, until you
zoom, scroll or change the diagram. Selecting something does not end that. *Zoom to fit*, in the
[right-click menu](canvas.md#right-click-menu) of the empty canvas, shows all of the diagram again, and keeps it in
sight in the same way.

A diagram of 500 shapes and lines or more takes a moment to draw: a spinner and its name — *Opening
Landscape (2,941 shapes)…* — show until it is drawn, as it opens, and as its tab is first opened once a model's tabs
are [put back](#split-view).

1. Open the example model.
2. Click ＋ after the tab *How the shop serves its customers*, and choose "Who is who". The catalog opens in a tab
   of its own, after the diagram's.
3. Click the diagram's tab: the diagram is back, as you left it.
4. Middle-click "Who is who" in the model tree: a second tab *Who is who (catalog)* opens right after the diagram's,
   which stays open.
5. Right-click the diagram's tab, and choose *Close the other tabs*: the diagram's tab is the only one left.

## Back and forward {#back-and-forward}

← and → in the toolbar, or ++alt+left++ and ++alt+right++ (++option+left++ and ++option+right++ on a
Mac), go back to the views you came from in the tab in use, by the links you followed there: a view reference,
*Zoom in*. Each view comes back as you left it, with its zoom, scroll and selection. Each tab has its own history,
and ← → act on the tab in use; a new tab has nothing to go back to.
Pointing at ← says where it goes, *Back to How the shop serves its customers (Alt+←)*; with nowhere to
go, it is greyed out (*Back (no earlier view)*).

1. In the example, right-click "Who is who" in the model tree, and choose *Reference in the open view*.
2. Double-click the reference on the diagram: the catalog takes the diagram's place in its tab.
3. Click ←: the diagram comes back, as it was.
4. Click →: the catalog again.

## Several views at once {#split-view}

***Split***, the two-pane button after ← and →, opens the view you work in again in a place more, beside it or under
it: a diagram beside the diagram it details, a diagram beside its catalog, two parts of one large diagram. Each place
has its row of tabs, with ＋ after them and ⤢ at the row's right end ([Full screen](#full-screen)). *Split*'s menu:

| Entry | Does |
|---|---|
| *Side by side* | opens the view in use in a place on the right of the place in use, which gives it half its room |
| *One above the other* | the same, in a place under the place in use |
| *All tabs in one place* | moves every tab into the place of the tab in use, closing none; greyed out with one place |
| *Sync selection* | outlines, dashed, in the other tabs what is selected in the tab you work in: **on**, or off; remembered in this browser ([stored data](../reference/stored-data.md#split)) |

The button stays pressed while there is more than one place, and the menu ticks *Sync selection* while it is on. A
new place shows the same view; open another in it as any view is opened.

- **The tab in use** is the one you last clicked: it is blue, and, with more than one place, the view it shows is
  outlined. *Viewpoint*, ← and →, undo and redo, the keys, the canvas toolbar, the palette, the Properties tab, the RDF
  panel's *View* and search act on it. A link followed opens in it; a view named opens in its tab, the one in the
  place of the tab in use first, or in a new tab after it ([Open a view](#open-a-view)).
- **Closing the tab in use** puts in use the tab you used last in its place, or, with none left there, the one you
  used last.
- **Drag a tab** to move it: onto an edge of another place to put it beside, above or under that place, or onto the
  middle of a place or its tabs to make it a tab there. Tabs stay among the views: a panel does not go among them,
  and a tab does not go among the panels.
- **The dividers**: drag one to share the room; with a divider focused, ++left++ / ++right++ (++up++ / ++down++
  between places one above the other) move it by 5 % of its row, and a double-click shares the row's room equally.
- ***Open beside***, in the right-click menu of a view in the model tree and of a view reference on a diagram, opens
  that view in another place — of the other places, the one you used last: its tab there is put in use, or a new tab
  after that place's open tab, which keeps its view. With one place only, it opens a place more, on the right of the
  one you work in.
- **Every tab stays up to date**: an edit in any of them, in a panel, by a collaborator or from Git shows at once in
  the tabs open, and in a tab not open as you open it, with *Sync selection*'s outlines and the findings' marks; it
  keeps its zoom, scroll, selection and undo steps. Deleting a view closes its tabs, open or not; the last tab stays: deleted by you, the model's first diagram opens in it, a new
  *Default View* if it has none; deleted by a collaborator or from Git, another of its views opens, a diagram first,
  and none is made. With no view left, the tab is called *No view* and offers *New diagram…*, and it opens the first
  view that anybody makes. A checkpoint restored, a pull, a conflict's side chosen or *Open this version* that takes away
  the view you work in first puts in use a diagram it keeps, if it keeps one, so that undo takes it back; else your
  diagram's tab stays on its view, gone, until undo brings it back ([Restore](history.md#restore)). Opening another model closes the other tabs; opening again a model you had more
  than one tab of puts its tabs back as they were, each on its view, the tab you worked in in use: those open in their
  places are drawn, the others as you first open them. Your browser remembers the tabs of the last ten such models ([stored data](../reference/stored-data.md#split)).
- **Dragging onto another place** puts its open tab in use as the pointer reaches its diagram, and what you drag lands
  there: a palette entry, a figure from the canvas toolbar, a model-tree row — a catalog or a matrix in use too — and
  elements dragged out of another place's diagram. ++esc++ while dragging places nothing.
- **Elements dragged onto a place showing another view** are placed there as well, and stay where they were. One
  element, or one view reference, is placed as from the model tree, at the size it has, and
  [asks about its relationships](canvas.md#draw-relationships). Several are placed as
  [*Paste*](canvas.md#copy-and-paste) places them, where you let go: the same elements, the lines between them, and
  groups, notes and shapes as copies. Dragged onto a place showing the same view, or back onto their own, they move.

1. Open the example model, and choose *Split › Side by side*: "How the shop serves its customers" is in two places,
   the right one in use.
2. Click ＋ after the right place's tab, and choose "Who is who": the catalog opens there, in a tab after the
   diagram's; the left place still shows the diagram.
3. Click *Customer* in the left place: its tab is in use, and the catalog marks Customer's row.
4. Drag the tab *Who is who (catalog)* onto the bottom edge of the left place: the catalog lies under the diagram.
5. Choose *Split › All tabs in one place*: the three tabs are in one place. Close the catalog's tab and one of the
   diagram's with their ×: one tab again.
6. Choose *Split › Side by side*, then ＋ › *New diagram…* in the right place, and *OK* to its name and viewpoint: the
   new diagram opens, empty, in a tab there.
7. Drag "Payments" from the left place onto the right one: the right place's tab is in use, and "Payments" is placed
   there. The left place still shows it.
8. Click "Card payment" on the left, Shift-click "Web shop", and drag them onto the right place: both are placed
   there, with the *Serving* line between them.

### Full screen {#full-screen}

A place can fill the window, so that you work on its view with nothing else in sight: the panels and the other places
are hidden, and its tabs stay, to switch between its views.

| To | Do |
|---|---|
| fill the window with a place | double-click one of its tabs, or the empty part of its row; or click ⤢ at the row's right end |
| show every place, still full screen | click *⊞ All places*, at the right end of the place's row; there with more than one place |
| show one place alone again | double-click one of its tabs, or the empty part of its row |
| put everything back | click ⤡, press ++esc++, or double-click the place shown alone |

Everything comes back where it was, each place and panel at its size. A view you open while full screen is shown:
when its tab is in a place hidden, that place is shown alone instead. Showing or hiding a side panel puts everything
back too, and ++esc++ while you drag on the canvas cancels the drag only. Full screen is not remembered: la-gram
starts with the panels in sight.

1. Open the example model, and choose *Split › Side by side*.
2. Double-click the right place's tab: that place fills the window, and the panels and the left place are hidden.
3. Click *⊞ All places*: both places fill the window, side by side. Double-click the empty part of the left place's
   row: the left place alone.
4. Press ++esc++: the panels and both places are back, at their sizes.

## Referenced from {#referenced-from}

A view's Properties tab lists, under *Referenced from*, the views that hold a
[reference](canvas.md#view-references) to it, each a link that opens that view, or, middle-clicked, opens it in
a new tab behind the tab in use. A view no other view references has no such list.

1. In the example, right-click "Who is who" in the model tree, and choose *Reference in the open view*.
2. Double-click the reference on the diagram: the catalog opens.
3. Click "Who is who" in the model tree: its Properties tab lists "How the shop serves its customers"
   under *Referenced from*. Click it: the diagram opens again, in a new tab; the catalog keeps its own.

## New view {#new-view}

＋ after the tabs ends its list with *New diagram…*, *New catalog…* and *New matrix…*; the model's menu in the model
tree has the same three, *New diagram view*, *New catalog view* and *New matrix view*, and so do the *Views* group's
and a folder of views', which put the view in that folder
([New views and elements](model-tree.md#new-views-and-elements)):

| Entry | Makes |
|---|---|
| *New diagram…* | a diagram: elements drawn and connected |
| *New catalog…* | a catalog: a table of elements, one per type |
| *New matrix…* | a matrix: elements of two types, and the relationships between them |

Each asks for a *Name* (by default **New diagram**, **New catalog** or **New matrix**), then, when the
loaded metamodels have viewpoints, which viewpoint the view follows (see [Viewpoints](#viewpoints)). The new
view opens at once, in a new tab after the tab in use, which keeps its view; made from ＋, after that place's open
tab.

1. Choose ＋ › *New matrix…*.
2. Name it "Who serves what", and choose *OK*.
3. Choose **— none —** in the viewpoint list, and *OK*. The empty matrix opens in a tab of its own; add its elements
   as [Catalog and matrix views](catalog-and-matrix.md) says.

## Viewpoints {#viewpoints}

A viewpoint says what a view is for and which element types it shows. Each view has one or none. The
toolbar's *Viewpoint* selector sets the open view's; **— none —** is the default for a new diagram. When
a new view is made, a chooser offers **— none —** (*Every element type is offered*) or each viewpoint
with the number of element types it admits (*Service Realization Viewpoint — 15 element types*, in
ArchiMate 4.0). *Set viewpoint…*, in the canvas's right-click menu and the view's menu in the model tree,
changes it later.

What a viewpoint does to the view:

- The palette offers only the element types it names, and the relationships between them.
- Elements already on the view that it does not admit are **greyed**, never removed. The SPARQL tab's
  question *Which elements does their view's viewpoint not admit?* lists them.
- Its description shows in [*About ‹type›*](palette.md#about-type) while nothing is selected.

ArchiMate 4.0's shapes expect every view to declare a viewpoint: a view with none has a warning in the
Validation tab.

1. Open the example's diagram. Its viewpoint, in the toolbar, is **Service Realization Viewpoint**.
2. In *Viewpoint*, choose **Organization Viewpoint**. Everything but "Customer" and "Shop team" is
   greyed, and the palette offers the organization's types only.
3. Choose **Service Realization Viewpoint** again.

## Presentations {#presentations}

A presentation context is an audience: executives, developers, operations. When the loaded metamodels
define some, the toolbar has a *Presentation* selector: **Default notation**, then each context.
ArchiMate 4.0 has *Governance / Compliance*, *Operations / Infrastructure*, *Developer / Engineering*,
*Architect* and *Executive / C-Level*.

Choosing one draws the view for that audience: in its notation set, with the names, labels and pictures
given for it ([Appearance, labels and pictures](appearance.md#per-presentation), and *Names by
presentation* in [Properties](properties.md#names-by-presentation)). It changes how the model is drawn, not the
model. The choice lasts for the session: la-gram starts with **Default notation**.

1. In the example, choose *Presentation* › **Executive / C-Level**.
2. Give "Web shop" a name for executives in the Properties tab's *Names by presentation* (click it to
   open it), "Online shop".
   The diagram shows it at once.
3. Choose **Default notation**: "Web shop" again.

## Rename {#rename}

Every name can be changed from the model tree, the canvas or the Properties tab. The dialogs have one
field each:

| Dialog | From | Field |
|---|---|---|
| *Rename* | an element's or a relationship's *Rename…* in the model tree | *Name* |
| *Rename view* | *Rename…* on a view in the model tree, *Rename view…* on the canvas | *Name* |
| *Rename model* | *Rename model…* on the model in the model tree | *Model name* |

On the canvas, a double-click or ++f2++ renames in place instead ([Canvas](canvas.md#rename-in-place)).
Every rename is undoable.

1. Right-click "Who is who" in the model tree's *Views*, and choose *Rename…*.
2. Type "Who is who at Acme", and choose *OK*.

## Delete a view {#delete-a-view}

Deleting a view keeps what it shows: its elements and relationships stay in the model, and in every other
view. What the view drew goes with it: its boxes and lines, their routes, and the looks given to them in it
(colours, fonts, pictures, label expressions), for every presentation and for each. *Delete view (keeps its elements)* in the model tree, or *Delete view…* in the canvas's right-click
menu, asks first: *Delete the view "Who is who"? The elements and relationships it shows stay in the
model.* The [references to it](canvas.md#view-references) in other views go with it, and so do the
relationships with it, as an element's relationships go with the element; the question counts them: *3
references to it, in 2 other views, and 2 relationships with it are deleted with it.* A view reference's
*Delete view from model…* deletes its view the same way. Deleted while another diagram or a catalog is open, the
view is one step to undo there, which brings it back with its references and its relationships. When another view has
a tab, deleting the view in use first puts a tab of another view in use, as closing the tab in use does: the one you
used last in the same place, or, with none there, the one you used last anywhere. When that tab shows a diagram or a
catalog, the deletion is a step to undo there.

1. Right-click "Who is who" in the model tree, and choose *Delete view (keeps its elements)*.
2. Choose *Delete view* to confirm. "Customer" and "Shop team" are still under *Elements*.
3. Press ++ctrl+z++ (++cmd+z++ on a Mac): "Who is who" is back, as the diagram is still open.

## Duplicate a view {#duplicate-view}

*Duplicate view*, in the canvas's right-click menu, and *Duplicate* in the model tree make a copy of a
view: *How the shop serves its customers (copy)*, with the same elements and relationships placed the same
way, with their looks — given the same [styles](appearance.md#styles), which they go on following. The copy is
in the [folder](model-tree.md#folders) the view is in — in none when it is in none — and opens in a new tab after
the tab in use, shown in the model tree.

1. Right-click "How the shop serves its customers" in the model tree, and choose *Duplicate*.
2. "How the shop serves its customers (copy)" opens in a tab of its own, drawn as the view is, and its row is
   selected in the tree, under *Views*.
