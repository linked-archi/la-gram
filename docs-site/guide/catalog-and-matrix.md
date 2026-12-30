---
title: Catalog and matrix views
description: Catalog views, tables of elements, and matrix views, grids of relationships, in la-gram, how to add the elements they show, and how to save a catalog as a CSV file.
---
# Catalog and matrix views

Besides diagrams, a view can be a catalog or a matrix ([New view](models-and-views.md#new-view)). Either
presents the elements it is given, as a diagram does: an element is a member of the view
(`arch:inView`), and removing it from the view leaves it in the model. They have no canvas toolbar, and
open from ＋ after the tabs or the model tree like any view ([Open a view](models-and-views.md#open-a-view)).

## Catalog {#catalog}

A catalog lists its elements in **one table per type**, with a column for each property they have: *Name* and
*Definition* first, then the others in alphabetical order ([Column headings](#headings)). Structural links
such as `arch:inModel`, the provenance of edits, and what a relationship states from its source
(`serves`, `qualifiedServing`), which a [matrix](#matrix) shows, are left out. A cell shows **every value**
its element has; one in a language other than English is marked with it (*Winkel* `nl`), and an amount
with its currency (*450.50* `EUR`). A value that is chosen from a list, such as an approval state, is shown by its
name, *Proposed*.

| To | Do |
|---|---|
| edit a value | double-click its cell, type, then ++enter++ or a click elsewhere to keep it, ++esc++ to drop it |
| take an element out of the catalog | ✕ at the end of its row: the element stays in the model |
| select an element | click its row: it is selected in the Properties tab and the model tree |
| undo a change made in the catalog | ++ctrl+z++ (++cmd+z++ on a Mac) or ↶ in the toolbar, with its tab in use; ++ctrl+y++ or ↷ redoes it ([Undo](#catalog-undo)) |
| save the catalog for a spreadsheet | *Export CSV…* above the tables ([Export as CSV](#export-csv)) |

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

### Column headings {#headings}

A column is headed by the name that its property has in the Properties tab. Hold the pointer over a heading to see the
property's IRI, or over a value from a list to see the IRI of that value. A property has the same heading in all the
tables of a catalog, and a heading stands for one property:

| Property | Heading |
|---|---|
| a property of a vocabulary | its name: *Name*, *Definition*, *Approval state* |
| a property of a vocabulary whose name another column has too | its prefixed name: `schema:description` beside `dcterms:description` |
| a [custom property](properties.md#custom-properties) | its name: *Cost center (EUR)* |
| a custom property without a name | *Unnamed property* |
| a custom property that is called *IRI*, *Type*, *Name*, *Definition* or *Identifier* | its name with an addition: *Name (custom property)*. *Name* alone is always the element's own name |

A custom property gets the same addition if its name could be read as another column. *Name [nl]* is such a name,
because a [CSV file](#export-csv) has the Dutch names under that heading. `dcterms:type` is another, if the catalog has a
column for that property.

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
2. Double-click "Shop team" in the *Name* column, type "Shop operations", and press ++enter++.
3. Press ++ctrl+z++ (++cmd+z++ on a Mac): "Shop team" is back.

### Export as CSV {#export-csv}

*Export CSV…*, above the tables, saves the catalog as a CSV file, which spreadsheet programs open. *File › Export view ›
Save as CSV…* does the same for the catalog in use. The file is named after the catalog, `Who-is-who.csv`. It holds
**one table** for all the types, with a row for each element, in the catalog's order:

| Column | Holds |
|---|---|
| *IRI* | the element's IRI, which tells the element from others with the same name |
| *Type* | the element's type, as the palette names it |
| *Name*, *Definition*, and the catalog's other columns under their [headings](#headings) | the values in English and those without a language. The cell is empty where the element has none |
| *Name [nl]*, *Licence cost [EUR]* | the values in another language, or the amounts in a currency: each language and each currency has a column of its own beside the property's. If all the names are Dutch, the file has *Name [nl]* and no *Name* |

- **Several values** are in one cell, each on a line of its own.
- **A value from a list**, such as an approval state, is written by its name. Any other link is written as its IRI.
- **The text is UTF-8** and starts with a byte order mark, by which Excel recognizes accented letters and other
  scripts.

*Export CSV* first says how many elements the file will have, and asks for one thing:

| Field | Choose |
|---|---|
| *Separator* | the character between two cells of a row: *Comma (,)*, *Semicolon (;)* or *Tab*. Excel expects the separator of your computer's regional settings, which is a semicolon in most of Europe and a comma elsewhere. la-gram proposes the one you chose last in this browser. The first time, it proposes the **semicolon** if the browser's language writes numbers with a decimal comma, else the **comma** |

If the file opens in a single column, export it again with the other separator
([A CSV file opens in a single column](../troubleshooting.md#csv-single-column)).

!!! note "An apostrophe before texts that look like formulas"

    A spreadsheet program runs a cell that starts with `=`, `+`, `-` or `@` as a formula, and a model can come from
    somebody else. la-gram therefore writes an apostrophe in front of such a text, `'=SUM(A1)`, so that it stays text.
    A number with a sign, such as `-5`, is written as it is.

With a diagram, a matrix or no view open, *Save as CSV…* says *Open a catalog to save it as CSV.*, and with an empty
catalog *This catalog lists no elements yet, so there is nothing to save.*

1. Open "Who is who", and click *Export CSV…*.
2. Choose the *Separator* that your spreadsheet program expects, and click *Export*. With a comma, `Who-is-who.csv`
   holds:

    ```text
    IRI,Type,Name
    https://example.org/acme/shop/customer,Business Actor,Customer
    https://example.org/acme/shop/shop-team,Business Actor,Shop team
    ```

3. Open the file in the spreadsheet program: the two business actors are in two rows.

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
