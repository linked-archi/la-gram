---
title: Catalog and matrix views
description: Catalog views, tables of elements, and matrix views, grids of relationships, in la-gram, and how to add the elements they show.
---
# Catalog and matrix views

Besides diagrams, a view can be a catalog or a matrix ([New view](models-and-views.md#new-view)). Either
presents the elements it is given, as a diagram does: an element is a member of the view
(`arch:inView`), and removing it from the view leaves it in the model. They have no canvas toolbar, and
open from ＋ after the tabs or the model tree like any view ([Open a view](models-and-views.md#open-a-view)).

## Catalog {#catalog}

A catalog lists its elements in **one table per type**, with a column for each property they have, as the
Properties tab lists them: the name (`prefLabel`) and the definition first, then the rest by name. A
[custom property](properties.md#custom-properties) has a column of its own, headed by its name as the
Properties tab names it, *Cost center (EUR)*, and one without a name is *Unnamed property*. Structural links
such as `arch:inModel`, the provenance of edits, and what a relationship states from its source
(`serves`, `qualifiedServing`), which a [matrix](#matrix) shows, are left out. A cell shows **every value**
its element has; one in a language other than English is marked with it (*Winkel* `nl`), and an amount
with its currency (*450.50* `EUR`).

| To | Do |
|---|---|
| edit a value | double-click its cell, type, then ++enter++ or a click elsewhere to keep it, ++esc++ to drop it |
| take an element out of the catalog | ✕ at the end of its row: the element stays in the model |
| select an element | click its row: it is selected in the Properties tab and the model tree |
| undo a change made in the catalog | ++ctrl+z++ (++cmd+z++ on a Mac) or ↶ in the toolbar, with its tab in use; ++ctrl+y++ or ↷ redoes it ([Undo](#catalog-undo)) |

A cell is edited in place when it holds **one value that is not a link**, or none in a column whose values
are all written alike. Only that value is replaced, and it keeps its language and its datatype: an integer
stays an integer. Text its datatype does not admit, such as *twelve* for an integer, is not written: the
catalog says why, and ++enter++ leaves the cell open to correct it. Nothing is written when the text is
unchanged, or emptied: a value is removed in the Properties tab. A cell with **several values**, a name in
two languages among them, or with a **link** to another resource is changed in the Properties tab;
double-clicked, the catalog says so.

A cell stays open until you leave it, also while you work in another window. Until then, the table stays as it
is, even if somebody else in the room changes the model. It shows what has changed once the cell is closed. If
somebody has changed the same value in the meantime, the same rules apply as in the Properties tab
([Changes while you type](collaboration.md#while-you-type)).

A custom property's value is replaced as the Properties tab replaces it: as text, in its language, and an
amount keeps its currency. In an empty cell of its column, the value typed is a custom property of that name
added to the element, written as the column's values are: in their language, or an amount in their
currency. Where they differ, or have a datatype, the catalog says to add one in the Properties tab.

### Undo {#catalog-undo}

Each change made in a catalog is **one step to undo in its tab**, as a diagram's are in its own: a cell
edited, the elements of a type added with *Add*, an element taken out with ✕, and an edit in the Properties
tab or the model tree made while the catalog is in use. Like a diagram's, the steps stay while you work in
other tabs, start again when another view opens in the tab, and go when it closes
([Undo does not undo it](../troubleshooting.md#undo)). A cell you leave by clicking in another tab is still
a step of the catalog's tab. While you type in a cell, ++ctrl+z++ undoes your typing, not the catalog's last
step.

A change of the whole model made with a catalog in use, such as a checkpoint restored or a pull, is not a
step: it cannot be undone there, and the catalog's steps before it go ([Restore](history.md#restore)). A
matrix keeps no steps, except a deletion from the model.

The example's catalog, "Who is who", presents the two business actors. In the file, that is all it takes:

```turtle
@prefix arch: <https://meta.linked.archi/core#> .
@prefix am4vp: <https://meta.linked.archi/archimate4/viewpoints#> .
@prefix skos: <http://www.w3.org/2004/02/skos/core#> .
@prefix m: <https://example.org/acme/shop/> .

m:view-who-is-who a arch:Catalog, arch:View ;
    skos:prefLabel "Who is who"@en ;
    arch:inModel m:model ;
    arch:viewConformsToViewpoint am4vp:OrganizationViewpoint .

m:customer arch:inView m:view-who-is-who .
m:shop-team arch:inView m:view-who-is-who .
```

1. Click ＋ after the tabs, and choose "Who is who": the catalog opens in a tab of its own.
2. Double-click "Shop team" in the *prefLabel* column, type "Shop operations", and press ++enter++.
3. Press ++ctrl+z++ (++cmd+z++ on a Mac): "Shop team" is back.

## Matrix {#matrix}

A matrix shows the relationships between two sets of its elements. *Rows* and *Columns*, above the grid,
pick each axis's element type, or **All elements**; a cell shows the relationship between its row and its
column, if the model has one, and names it on hover. When the view opens, they default to its **two most
common types**; a new matrix, empty when it is made, starts at *All elements* until a choice is made or it
is opened again. The choice is remembered for each view in this browser.

1. Make a matrix with ＋ › *New matrix*, and add the services and the application components to it (see
   below).
2. In *Rows*, choose **Application Component**; in *Columns*, **Service**.
3. The cells "Web shop" × "Online ordering" and "Payments" × "Card payment" show their Realization.

## Adding elements {#adding-elements}

Both views have **Add**, with *elements of a type…*: the model's element types not yet all in the view,
each with how many it would add (*Service (3)*). Choosing one adds every element of that type to the
view. Its label, to a screen reader, is *Add the elements of a type*. A new catalog or matrix says *This
catalog lists no elements yet. Add the elements of a type.* until it has some.

1. Open the new matrix.
2. In *Add*, choose **Service (3)**, then **Application Component (2)**.
3. The matrix has its rows and columns.
