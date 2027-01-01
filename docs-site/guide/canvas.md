---
title: Drawing on the canvas
description: How to place, connect, rename, nest, move, arrange and delete elements on la-gram's canvas, with the context pad, the right-click menu, figures, view references and undo.
---
# Drawing on the canvas

The canvas draws the open diagram view. What can be connected, and how, comes from the loaded
metamodels: connect, change type and append offer only what their relationship shapes permit (for
ArchiMate, its relationship tables; C4 and Backstage list their pairs the same way).

## Tools {#tools}

The canvas toolbar, above the diagram, starts with three tools. A tool lasts for one gesture, then the
canvas is back to selecting.

| Tool | Tooltip | Does |
|---|---|---|
| ↗ | *Connect — click a source element, then a target* | draws a relationship of the type the metamodel ranks first for the two, and opens *Change relationship type* on it when the two permit more than one specific type (no menu for a type chosen in the palette) |
| ⬚ | *Lasso select* | drag a rectangle round what to select |
| ✋ | *Pan the canvas* | drag to move the view; dragging the empty canvas does the same |

After them come the format painter (🖌, see [Appearance](appearance.md#format-painter)), *Arrange view…*
(three boxes in two rows joined by right-angled lines; see [Arrange view](#arrange-view)) with ▾ beside
it for the other ways to arrange, the quick actions that align, distribute, size, fit to text and route what is
selected (see [Tidy a diagram](#tidy-a-diagram)), *Line shape* (a bent line with ▾; see
[Line shape](#line-shape)), *Order* (two squares with ▾; see [Order](#order)), 🔍 ([Search](#search)), *Draw in*
(a pencil and a list: where what is drawn goes, the diagram or the annotations; see
[Making annotations](#making-annotations)), and three switches — four while the model has annotations — each a
picture named in its tooltip. A switch that is on is shown pressed, in blue.

| Switch | Picture | Does |
|---|---|---|
| *Relationship names* | "Tx" over a line between two ends | shows relationships' names on their lines ([Relationship names](#relationship-names)) |
| *Annotations* | a sticky note with a turned corner over a box; only while the model has annotations | shows or hides the notes, shapes, lines and highlights drawn over the diagram ([Annotations](#annotations)). In a model with several overlays, ▾ beside it shows and hides each ([Several overlays](#several-overlays)) |
| *Notation only* | a box and a paint drop, struck through while it is on | draws the notation without the look set in the view ([Notation only](appearance.md#notation-only)) |
| *Shapes* | a square, a circle and a triangle, with ▸ | opens the row of groups, notes, shapes and *Picture…*, and shows ▾ while it is open ([Shapes](#shapes)) |

### When it is narrow {#toolbar-narrow}

The canvas toolbar keeps to one row. When its buttons do not fit — a narrow window, side panels open, several views
side by side — it moves them into ▾ beside *Arrange view…*, under a heading each, after the dialogs, in this order:

| As it narrows | Into ▾ |
|---|---|
| first | *Align* and *Distribute*: the six align buttons and the two distribute buttons |
| then | *Size* — the match buttons, *Match size*'s *To the largest*, *To the smallest* and *To the median*, *Default size*, and *Fit to text* by its three ways — and *Grid and relationships*: *Align to grid* and *Arrange relationships* |
| then | *Line shape* and *Order*, each with its choices |

An entry in ▾ does what its button does, and is greyed out as the button is until enough is selected. The tools,
the format painter, *Arrange view…*, 🔍, *Draw in* and the switches stay in the row. Last, *Draw in* shows its
pencil alone, yellow while an overlay is chosen; click it for its list. Narrower still, the row wraps. Widening
puts the buttons back.

1. Make the window 1024 px wide, or open the RDF panel beside the model tree and the palette.
2. Click ▾ beside *Arrange view…*: under the dialogs, *Align* and *Distribute* list their buttons.
3. Select two elements, and choose *Align left* there: they line up, as the button does.

## The Linked.Archi mark {#linked-archi-mark}

At the bottom right of each diagram, Linked.Archi's mark with *linked.archi* beside it says that la-gram is part of
Linked.Archi. Click it to open https://linked.archi in a new tab; from the desktop app, it opens in your browser.
It lies over the diagram and is not part of it: *File › Export view* leaves it out of the SVG and the PNG, saved or
copied. A catalog or a matrix has none, and with [several views at once](models-and-views.md#split-view) each diagram
has its own. If you build on la-gram, please keep it ([Licence](../index.md#licence)).

1. Point at *linked.archi* at the diagram's bottom right: it says *la-gram is part of Linked.Archi — linked.archi
   opens in a new tab*.
2. Choose *File › Export view › Save as SVG…*, and open the file: the diagram, without the mark.

1. Click ⬚ in the canvas toolbar.
2. Drag a rectangle round "Customer" and "Place order": both are selected.

## Placing elements {#placing-elements}

Elements come from the palette or the model tree:

- **From the palette**, drag an element type onto the canvas, or click it, then click the canvas where
  it goes. The new element is named after its type.
- **From the model tree**, drag an element's row onto the canvas, or choose *Add to current view* in its
  right-click menu. It is placed (again, if the view already shows it).

With [several views at once](models-and-views.md#split-view), drag onto the diagram of any place: its tab is put in
use as the pointer reaches it, and the element lands there. Elements dragged from one place onto another are placed
there too.

A relationship type in the palette is placed the same way: click it, then click the source, then the
target.

1. In the palette, click **Business Actor**, then click the canvas: a Business Actor is placed.
2. From the model tree, drag "Card payment" onto an empty part of the canvas: it is placed a second
   time.

### Its relationships {#draw-relationships}

An element placed from the model tree, when the model relates it to what the view shows, asks *Draw
relationships* once it is placed, and lists them, each with its type and its ends — the first ten, then
*and 3 more*. A relationship ending on one of them, and drawn with it, is in the list too.

| Choice | Does |
|---|---|
| *Draw all 2*, or *Draw it* for one, or ++enter++ | draws them; the placement and its lines are one step to undo |
| *Draw none*, or *Don't draw* for one, or ++esc++ | leaves the element placed, with no lines |

Under the list, the question says where to draw them later: *Later: Draw relationships… on its right-click menu
draws those you choose* ([Draw them later](#draw-relationships-later)).

An element the view already shows, dragged onto it again, asks the same about its relationships with what
the view shows, whether its other placements draw them or not — *"Card payment" has 2 relationships with
what this view shows. Draw them to this placement too?* — and draws them to the one just placed. A
relationship drawn at another placement is then drawn at both. A view's row dragged onto the diagram — a
[view reference](#view-references) — asks the same
about the view's relationships. *Append element*'s *Existing relationships* tab asks nothing: it draws the
relationship you click ([Append](#append)). A relationship with an element the new one is dropped inside is
left to the [nesting](#nesting).

1. Make a new diagram with ＋ › *New diagram*, and drag "Payments" and "Web shop" from the model tree onto
   it.
2. Drag "Card payment" onto it: *"Card payment" has 2 relationships with what this view shows. Draw them
   too?*, with *Realization: Payments → Card payment* and *Serving: Card payment → Web shop*.
3. Choose *Draw all 2*: both lines are drawn. Press ++ctrl+z++ (++cmd+z++): "Card payment" and its two
   lines go together.
4. Drag "Card payment" onto it again, and choose *Draw none*. Drag it onto the diagram once more: asked
   about the two again, *Draw all 2* draws them to the second "Card payment".

### Draw them later {#draw-relationships-later}

*Draw relationships…* in the right-click menu draws relationships the view does not draw yet — those declined
when an element was placed, or added to the model since — choosing which. It lists the same relationships
the question on placing would: those with what the view shows, with no line in the view and not shown by a
[nesting](#nesting), then those ending on one of them.

| Right-click | Lists |
|---|---|
| an element, or a [view reference](#view-references) | its relationships with what the view shows that the view does not draw; there only while it has some. An element placed more than once lists what is not drawn to the placement right-clicked, as placing it again asks |
| one of several elements selected | the relationships of every one selected, each once |
| the empty canvas | every relationship between what the view shows that the view does not draw |

The *Draw relationships* dialog lists them under their types, *Serving (2)*, each by its ends, *Card payment →
Web shop*. *All* and *None* beside a type tick or untick its relationships.

| Choice | Does |
|---|---|
| a relationship's tick box | drawn when ticked: **ticked** at first |
| *Draw*, or ++enter++ | draws those ticked as one step to undo, and says how many: *Drew 2 relationships.* At least one must be ticked |
| *Cancel*, or ++esc++ | draws nothing |

A relationship ending on one left unticked is not drawn: its end has no line. With nothing to draw, the empty
canvas's entry says *This view draws every relationship between what it shows.*

1. Drag "Card payment" from the model tree onto a diagram showing "Payments" and "Web shop", and choose
   *Draw none*.
2. Right-click "Card payment" and choose *Draw relationships…*: *Realization (1)* lists *Payments → Card
   payment*, and *Serving (1)* lists *Card payment → Web shop*, both ticked.
3. Untick *Payments → Card payment*, and choose *Draw*: the Serving line is drawn. Press ++ctrl+z++ (++cmd+z++):
   it goes, and "Card payment" stays.

## Rename in place {#rename-in-place}

**Double-click** an element's box, or select it and press ++f2++, and type its name: ++enter++ keeps
it, ++esc++ drops it, and undo brings the old one back. A relationship is named the same way on its line:
double-click the line, or its name. A relationship's name emptied is removed. A name is typed in its own
font, where it is drawn. A [view reference](#view-references) opens its view when double-clicked: press
++f2++ to rename the view.

A name is drawn on as many lines as its box holds, and at least three. When it is longer, the last line
shown ends in "…": make the box taller, or [fit it to its text](#fit-to-text). In a parallelogram, a
hexagon, an octagon and an ellipse, the lines stay inside the outline. In a circle and a diamond, a long
name can run over it.

1. Double-click "Gift wrapping".
2. Type "Gift wrap service", and press ++enter++.
3. Press ++ctrl+z++ (++cmd+z++ on a Mac): the old name is back.

## Connecting {#connecting}

Select an element: its context pad, beside it, has *Connect*. Drag from it to the target, or click it and
then the target. A blue preview line follows the pointer across empty canvas, including when you move
away from a target. It meets the target's outline when hovered; completing the connection or pressing
++esc++ removes the preview. Only the targets the metamodel permits accept the line, and the relationship
drawn is the type it ranks first for the two; *Change relationship type* changes it after. Between two the
model already relates, nothing is drawn yet: la-gram asks first ([Reuse a relationship](#reuse-a-relationship)).
A relationship type chosen in the palette first is drawn instead, when permitted. A line that is not permitted
is refused, and the message says which types are: *Realization is not permitted from Application Component to
Application Component. Permitted: Aggregation, …*

No line goes from an element to itself, nor to another placement of the same element: the element does not
take it, and let go on another placement, la-gram says *A relationship cannot go from an element to itself.*
Moving a line's end there is refused too, without a message. So is moving it onto another line of the same
relationship, or onto a line that ends on one.

<figure markdown="span">
  ![Web shop selected on the canvas, with its context pad beside it: delete from view, delete from model, connect, and append.](../assets/screenshots/guide/canvas/context-pad.png)
  <figcaption>An element's context pad.</figcaption>
</figure>

| Pad entry | For |
|---|---|
| *Delete from view* | an element, a relationship or a view reference: takes it off this view |
| *Delete from model (all views)* | an element or a relationship: see [Delete](#delete) |
| *Delete view from model…* | a view reference: deletes its view, as the model tree does |
| *Connect* | an element or a view reference: draws a relationship from it |
| *Append element* | an element: a new or related element, connected to it |
| *Change relationship type: Serving* | a relationship: the types permitted between its ends |
| *Zoom in* | an element or a relationship a view refines: opens the view, or lists them ([Zoom in](#zoom-in)) |
| *Draw a line to…* | a group, a note or a shape: a line that is no relationship |
| *Open view* | a view reference: opens the view it references |
| *Connect these two…* | two elements selected, or an element and a view reference |

1. Select "Payments".
2. Drag from *Connect* in its pad to "Online ordering". A Realization is drawn — the type ArchiMate 4.0
   ranks first from an Application Component to a Service — and *Change relationship type* opens on it:
   every type the two permit, best first: Realization, Serving, Assignment, Triggering, Flow, Association, Directed Association.
3. **Escape** keeps the Realization; choose **Serving** to make it one. The line and the type picked
   are one step: ++ctrl+z++ (++cmd+z++) takes the line away. Later, select the line and choose
   *Change relationship type* in its pad. To draw a Serving at once, click **Serving** in the
   palette first: then no menu opens.

### The order of the types {#relationship-order}

The types a pair permits come in three groups, and within each in the metamodel's order of proposal:

| Group | Note in the menu | Example (ArchiMate 4.0) |
|---|---|---|
| what the relationship tables let you draw directly | — | Process → Process: **Triggering**, Flow, Composition, Aggregation |
| what they permit only as the conclusion of a derivation | *only by derivation* | Application Component → Process: **Assignment** |
| Association and Directed Association | *always permitted* | last — except to a Meaning or a Value, where Association comes first |

Between two concepts that no loaded metamodel relates — an element of one metamodel and an element of
another, two of a metamodel that defines no relationship types, or an element and a
[view](#view-references) — la-gram offers the core's own relationship types, each *always permitted*:
**Association**, which has no direction, then *Depends On*, *Has Part* and *Refines*. Where a loaded
metamodel permits anything between the two, they are not offered, and they are not in the palette.

A language's own relationship types relate its own elements. Between a C4 container and an EDGY
capability neither C4's *Uses* nor EDGY's *Link* is offered: the core's are, and *Change relationship
type* on a line drawn between them before offers the core's too. An extension's link that may end at any
concept, such as a decision's *Modifies*, is offered there instead of the core's. A relationship type
its metamodel marks abstract, such as EDGY's *Enterprise Relationship*, is never offered: its kinds are.
*Depends On* is drawn dashed, from the concept that needs the other to the one it needs; *Has Part*
from the whole to its part; *Refines* from the more concrete concept to the one it refines. Each has an
open arrowhead at its target, and nesting may draw *Has Part* or *Refines* instead
([Nesting](#nesting)).

!!! example "Connecting an ArchiMate element and an ATAM risk"

    With ArchiMate 4.0 and ATAM loaded, drag the Connect handle from the Application Component
    "Billing" to the Architectural Risk "Latency under load": the line is an **Association**, and its
    menu offers *Depends On*, *Has Part* and *Refines* too.

A relationship type whose metamodel publishes no notation — a decision's *Modifies*, a process's
*Precedes*, an evaluation's *Identified Risk* — is drawn as a solid line with an open arrowhead at
its target. The core's Association is a plain line.

The order of proposal is the metamodel's, published with it: an order for every pair, and orders for
kinds of element that come before it. ArchiMate 4.0's and 3.2's are the same:

| From | To | First |
|---|---|---|
| a behaviour element | a behaviour element | Triggering, Flow, then Composition, Aggregation |
| a process, function or interaction | a service | Realization |
| an actor, role, collaboration, component, node, device, system software, equipment or facility | a service | Realization, then Serving, Assignment |
| a capability, value stream or course of action | one of those | Realization, then Serving |
| a capability | a capability | Composition |
| a collaboration | an actor, role, component, node… | Aggregation |
| a motivation element | a motivation element | Realization, then Influence |
| any other element | a Meaning or a Value | Association |
| a grouping, location, product or plateau | any element | Aggregation |
| anything else | | the strongest first: Composition, Aggregation, Assignment, Realization, Serving, Access, Influence, Triggering, Flow, Specialization |

*drawn in the metamodel* marks a type the specification's metamodel figures draw between the two
elements; it does not change the order. From an interface to a service the tables let you draw an
Assignment directly, so it comes before what only a derivation gives: an Application Interface to a
Service, **Assignment**. In ArchiMate 3.2, across layers, the tables permit Triggering
and Flow between behaviour elements only as derived, so the Realization they permit directly comes
first: an Application Process to a Business Process, **Realization**.

## Append {#append}

*Append element*, in the context pad, opens a menu of what can follow the element, in two tabs:

| Tab | Lists |
|---|---|
| *New element* | the element types a relationship from it may reach, by domain, each with its relationships (*choose: Assignment / Serving / Flow / Triggering*) or the one it would be (*via Influence*): first the element's own type, then its own domain, then the others in the palette's order; within a domain, the types most like it first — after a process, a function, a service, an event, then a role |
| *Existing relationships (N)* | what the element is already related to in the model, to bring into this view |

A new element is placed beside it, connected. When several relationships fit, la-gram asks *Which
relationship?*.

1. Select "Web shop", and choose *Append element* in its pad.
2. Under **Application Domain**, choose **Data Object**.
3. Choose **Access** when asked *Which relationship?*. A Data Object is placed, with the access drawn to
   it.

## Change relationship type {#change-relationship-type}

A selected relationship's pad has *Change relationship type:* and its type (*Change relationship type:
Serving*, say), which opens *Change relationship type*: the types the metamodel permits between its two
ends, each saying why it is allowed. The right-click menu's *Change relationship type…* does the same.
The relationship keeps its identity, its name and its placements.

1. Select the line from "Card payment" to "Web shop".
2. Choose *Change relationship type* in its pad, and pick **Flow**.

## Connect these two {#connect-these-two}

With two elements selected, the pad offers *Connect these two…*, which lists the relationships allowed
between them in both directions (*Customer → Gift wrapping*, then *Gift wrapping → Customer*), each
saying why it is allowed: *always permitted*, *only by derivation* (the relationship tables permit it as
the conclusion of a derivation, not drawn directly), or *drawn in the metamodel* (the language's metamodel
figures draw it). Each direction is in the [order of the types](#relationship-order). Two placements of the
same element have no *Connect these two…*.

1. Click "Customer", then ++shift++-click "Online ordering".
2. Choose *Connect these two…* in the pad.
3. Under "Customer → Online ordering", pick **Association**.

## Lines from figures {#lines-from-figures}

A group, a note or a shape (see [Shapes](#shapes)) has *Draw a line to…* in its pad. The line it draws,
dashed, stands for no relationship: a note's to what it is about, an element, a view reference or a
relationship's line. Click the line, or drag either end of a line from a note onto one, and it ends there, where
it meets it, and follows it as it moves; it never ends on another note's line. Its Appearance tab makes it solid or
dotted and puts an arrowhead, a diamond or a dot at either end
([Line ends](appearance.md#line-ends)). Double-click it to write on it: the text sits at its middle, and
can be dragged elsewhere.

1. Open *Shapes*, and click and place a **Note** beside "Gift wrapping". Double-click it and type
   "Realized by nothing on purpose".
2. Choose *Draw a line to…* in the note's pad, and click "Gift wrapping".
3. Choose *Draw a line to…* again, and click the middle of a relationship's line: the second line ends on it.

## Nesting {#nesting}

Drop or move an element onto another to draw it inside. The drop asks *Which relationship?* the nesting
stands for: those the notation lets nesting draw and the metamodel permits (composition, aggregation,
assignment…), or **None** (*Only drawn inside: no relationship in the model*). Dropped into another
placement of itself, an element asks nothing. The container grows to hold what is inside, keeps its name at
the top, and moves with it.

While nested, no line runs between the element and its container: the nesting shows it. Moved out, the
relationships the view showed are drawn as lines again. Relationships' lines and names are drawn above
every element, nested ones included.

A [view reference](#view-references) dropped into an element's box asks too: **Has Part**, the element
having the view as a part (*Payments → Who is who*), **Refines**, the view refining the element (*Who is
who → Payments*), or **None**. Nesting may draw the core's Has Part with the part inside the whole, and
its Refines with the refining concept inside, so an element dropped into one that no loaded metamodel
relates it to is offered both as well. Dropped into a group or a shape, nothing is asked.

1. Drag "Web shop" onto "Payments"' empty corner, and drop it.
2. Choose **None** when asked *Which relationship?*. "Web shop" is drawn inside "Payments", with no new
   relationship in the model.
3. Undo to take it out again.

## Reuse a relationship {#reuse-a-relationship}

A relationship of a type you chose — clicked in the palette first, picked in *Connect these two…*, or picked
in the menu below — that the model already has between the two, in the same direction, but this view does
not show between them, asks first: *The model already has this relationship*.

| Choice | Does |
|---|---|
| *Use “Its name”*, or *Use the existing Serving* | draws the relationship the model has: one relationship, in both views |
| *New Serving* | makes another relationship of this type between the two |
| ++esc++ | draws nothing |

*Connect* with no type chosen — from the pad, or the toolbar's — between two the model already relates, by
any type and either way, draws nothing yet, and asks in one menu, *The model already relates these two*.
Type to narrow it down.

<figure markdown="span">
  ![Card payment's Connect let go on Web shop: the menu The model already relates these two, with Use the existing Serving under In the model, then Serving, Triggering, Flow and Association under New: Card payment → Web shop.](../assets/screenshots/guide/canvas/connect-existing-or-new.png)
  <figcaption>What the model has between the two, then every type they permit.</figcaption>
</figure>

| Section | Lists |
|---|---|
| *In the model* | each relationship the model has between the two that this view does not draw between them, with its direction (*Card payment → Web shop*): picked, it is drawn here, its own way |
| *New: Card payment → Web shop* | every type the two permit, best first, as *Change relationship type* lists them: picked, a new relationship of that type — asked about first, as above, when the model already has one of that type between them |

++esc++ draws nothing. Between two the model does not relate, the type it ranks first is drawn and *Change
relationship type* opens on it ([Connecting](#connecting)). Each choice is one step to undo.

1. Select the line from "Card payment" to "Web shop", and press ++delete++: it is off the view, still
   in the model.
2. In the palette, click **Serving**, then "Card payment", then "Web shop".
3. Choose *Use the existing* Serving: the model still has one Serving between them, drawn again.
4. Delete the line from the view again. Select "Card payment", and drag from *Connect* in its pad to
   "Web shop": *The model already relates these two* opens, with *Use the existing Serving* under *In the
   model*, and every type under *New: Card payment → Web shop*.
5. Pick **Serving** under *New*: asked again, choose *Use the existing Serving*. The model still has one
   Serving between them, drawn again.

## Relationship names {#relationship-names}

The *Relationship names* switch ("Tx" over a line between two ends) shows each named relationship's name on its line, at its middle, or near
its source or its target where the line's Appearance tab (or its notation) puts it. It is **off** by
default, remembered in this browser. A relationship without a name shows nothing.

Drag a name to move it: the view keeps where it is, as an `arch-vis:LabelNode`, and it follows its line as
the line moves. Right-click › *Move name back to its place* undoes that. All undoable.

1. Double-click the line from "Web shop" to "Online ordering", type "serves online", and press
   ++enter++.
2. Switch *Relationship names* on: the name is drawn at the line's middle.
3. Drag the name up, out of the way.

## Multiplicity {#multiplicity}

A relationship's multiplicity — how many may be at each end — is drawn by each end of its line that has one,
as the model writes it: `1`, `*` (any number), `0..1`, `1..*`. It sits along the line just clear of the end's
marker, above the line, or to its right where the line runs straight up or down, in the line's colour. It is
drawn whether *Relationship names* is on or not, and faded with a derived line.

| Value | Means |
|---|---|
| `n` | exactly n |
| `*` | any number, none included |
| `n..m` | from n to m |
| `n..*` | n or more |

Give it in the property panel: on an ArchiMate 4.0 relationship, *Source Multiplicity* and *Target
Multiplicity* (`am4:sourceMultiplicity`, `am4:targetMultiplicity`) are under *Suggested for ‹type›*
([Properties](properties.md#suggested)); on a UML association, UML's; on a relationship of a language that defines
none, the core's (`arch:sourceMultiplicity`, `arch:targetMultiplicity`). The source multiplicity is the one at the
source end: on a line from A to B, how many A one B may be related to. Validation reports a value written
otherwise, an `n..m` whose m is less than n, two values at one end, and, in ArchiMate 4.0, a `0`, an `n..n` and a
multiplicity at an end connected to a junction ([Validation](validation.md)).

1. Select the line from "Web shop" to "Online ordering".
2. In the Properties tab, open *Suggested for Realization*, type `1` for *Source Multiplicity* and `1..*` for
   *Target Multiplicity*, and press ++enter++ after each: `1` is drawn by "Web shop", `1..*` by "Online
   ordering".

## Shapes {#shapes}

The *Shapes* switch (a square, a circle and a triangle) opens a second row of figures, drawn with no model
element behind them. It is
**closed** by default, remembered in this browser.

| Figure | Drawn as |
|---|---|
| Group | a box with its name in a tab, holding what is put in it |
| Note | a sticky note |
| Highlighter | a rectangle 160 × 28, translucent yellow, with no outline: what is under it shows through, marked ([Highlights](#highlights)) |
| Picture… | not dragged: it opens a file chooser, and the pictures chosen are put in sight ([Pictures](#pictures)) |
| Rectangle, Rounded rectangle, Ellipse, Circle, Diamond, Hexagon, Octagon, Parallelogram | that shape |

Drag one onto the diagram, or click it and place it. Figures are renamed, moved, resized and deleted as
elements are; selected, the Properties tab gives their text, and their look in the Appearance tab. Unlike an
element's name, a figure's text can be emptied — in its *Text*, or on the canvas with ++f2++ — and then
nothing is drawn.
A figure that sets no colours of its own is drawn neutral: a group light grey, a shape white, **a note
yellow**. An ArchiMate Exchange file's groups, notes and the lines from them import as these.

1. Click *Shapes* above the canvas.
2. Drag **Rounded rectangle** onto the diagram, double-click it and type "Checkout".

## Pictures {#pictures}

A logo, a screenshot or a photograph goes onto a diagram as it is, in one of three ways:

| Way | Where it goes |
|---|---|
| **Drop** picture files on the diagram | where you let go; the diagram is outlined in blue while it takes them |
| **Paste** a picture: ++ctrl+v++ / ++cmd+v++ | where the pointer is, else in sight |
| ***Picture…*** in the [Shapes](#shapes) row, after the highlighter: choose one file or several | in sight |

Each is a rectangle with no fill and no outline, its picture filling it: a shape like any other, its picture
in the [Image tab](appearance.md#image-tab) with *Position* **Fill**. It is placed at the picture's own size,
**no more than 320 on its longer side**, its proportions kept. Several go side by side. They are put in front of
what they land on, and selected, and one undo takes them all back. While *Draw in* names an overlay, they are
annotations ([Making annotations](#making-annotations)).

- **Kept in the model.** The picture is saved in the model, as *Choose file…* in the Image tab keeps one. A file
  over **200 KB** is first made smaller, a step at a time, until it fits, and la-gram says so: as a PNG where
  that fits, else as a JPEG, where what was transparent turns white. A JPEG stays a JPEG.
- **Left out.** A file that is not a picture, one the browser cannot show, or one too large to make small
  enough is left out, and la-gram says which and why.
- **Any other drop** is uploaded, as before: a folder, or files that are not all pictures
  ([Upload](metamodels.md#upload)). So are pictures dropped anywhere but an open diagram. What you copied in
  la-gram pastes as before.
- **Resized**, a picture is stretched to fill its new box.

1. Take a screenshot of part of your screen, to the clipboard.
2. Point at an empty place on the diagram, and press ++ctrl+v++ / ++cmd+v++: the screenshot is drawn there,
   selected.
3. Press ++ctrl+z++ / ++cmd+z++: it is gone again.

## Annotations {#annotations}

Annotations are what is drawn over a diagram to present it — notes, groups, shapes, the lines from them — and
highlights: a look laid over an element or a line of the diagram, such as a red line. They belong to one of the
model's *overlays* (`arch-vis:Overlay`, core-vis 0.13), not to the diagram: the view shows the same elements and
relationships with them or without them. A model has none unless someone annotates it. *Annotations* is one of
la-gram's modules, **on** by default. While the module is [switched off](#switching-annotations-off), la-gram
draws no annotations and offers nothing for making them.

la-gram draws them above everything of the diagram, wherever they are put — a note over an element, a shape over
a line — and their lines above them. A highlight is drawn over the element's or the line's own look
([Appearance](appearance.md)), in every presentation ([Highlights](#highlights)). A note's line may end on a
relationship's line ([Lines from figures](#lines-from-figures)), or, in a model another tool wrote, on another
note's line.

While the model has annotations, the canvas toolbar has the *Annotations* switch. It is **on** by default,
remembered in this browser, and shows or hides every annotation and highlight in every open view. Hidden, an
annotation is not on the canvas: it is not selected, not found by [Search](#search) and not counted by *Zoom to
fit*. The model keeps it, and hiding it changes nothing of the diagram. *Export view as SVG*, *Export view as PNG*
and the copies to the clipboard draw what the canvas shows: with the annotations while they are shown, without
them while they are hidden, and say which ([Export view as SVG or PNG](files.md#export-svg-png),
[A view in Confluence](files.md#confluence)). *Export ArchiMate exchange…* writes them as part of the diagram, the
format having nothing to draw over one, and leaves the highlights out
([Export ArchiMate exchange](files.md#export-archimate-exchange)).

A site that [rdf2docs](https://github.com/linked-archi/rdf2docs) 0.5.0 or later makes of the model opens each
view without its annotations, unless the site is made with `--show-annotations`. Above the diagram, a view's
page has a tick box for each overlay, with which a reader shows or hides that overlay
([Annotation layers](https://github.com/linked-archi/rdf2docs/blob/main/docs/02-output-format.md#annotation-layers)).

- **Nesting.** An annotation goes into a group of its own overlay, or onto the diagram. Nothing of the diagram
  goes into an annotation, and no annotation into an element or a group of the diagram. Dragged, each takes no
  notice of the other: an annotation let go over a group of the diagram is drawn above the group, not put in it,
  and an element let go under a note goes into the group under both.
- **Arranging.** [*Arrange view*](#arrange-view) and [*Arrange relationships*](#arrange-relationships) move and
  route the diagram alone, whether annotations are shown or not: an annotation stays where it is, and is in no
  line's way. A line from one to an element that moved is drawn straight.
- **An annotation whose overlay is missing.** A merge without
  [la-gram's merge driver](../reference/la-gram-git.md#init-merge-driver), or another tool, can leave an annotation
  or a highlight whose overlay is not in the model any more. la-gram draws it while the *Annotations* switch is on,
  so that you can repair it. For a note, a group or a shape, choose *Move to ‹name›* or *Make part of the diagram*.
  For a highlight, choose *Remove highlight*.

1. Open the [core-vis overlay example](https://meta.linked.archi/examples/overlay-example.ttl) in la-gram:
   `https://app.linked.archi/la-gram/?model=https://meta.linked.archi/examples/overlay-example.ttl`.
2. In *Landscape*, the board's notes, the group *Options* and a yellow highlighter over Ledger are drawn above the
   diagram; Billing has the board's *To retire* look, pink with a red outline, and the line from Ledger to Billing
   is red and heavier.
3. Click *Annotations* above the canvas: the diagram is left as it is without them — Billing in its own blue,
   Ledger, the line between them, and the diagram's own note, *Nightly, by file.*, with its line to that line.

### Several overlays {#several-overlays}

A model can have several overlays, for example one for the board and one for a team workshop. la-gram makes the
first overlay itself, with the first annotation. For another one, choose *New…*, the last entry of *Draw in*, and give
it a name ([Making annotations](#making-annotations)).

With two overlays or more, there is a ▾ beside the *Annotations* switch. It lists the overlays, with a tick for each
one that is shown:

| You do this | What is shown |
|---|---|
| Clear a tick | that overlay is hidden, and the others stay as they are |
| Clear the last tick | nothing, and the switch is off. Press the switch to show that overlay again |
| Tick an overlay while none is shown | that overlay alone |
| Press the switch while it is on | nothing |
| Press the switch while it is off | the overlays that were shown before. If there are none, all of them |

The list stays open while you change the ticks. Press ++esc++ or click elsewhere to close it. Your choice holds for
every open view. This browser remembers it, and the model does not change, so your collaborators choose for
themselves.

*Rename or delete…*, at the end of the list, opens the overlays in
[*Model settings*](models-and-views.md#model-settings-annotations). The page that a workspace opens for editing has no
*Model settings*, so the list ends with the ticks there.

- **Order.** The list is in order of name (`skos:prefLabel`), and the overlay at the top of the list is drawn on top.
  *Sprint 2* comes before *Sprint 10*. Each overlay is like a sheet of its own: all its notes, shapes and lines are
  above those of the overlays below it, and [*Bring to front*](#order) moves an annotation within its own overlay
  only. If two overlays highlight the same element, you see the colours of the upper one. Hide it to see the colours
  of the other. To change the order, rename an overlay: *1 Board* comes before *2 Workshop*.
- **What you add is always shown.** If you choose a hidden overlay in *Draw in*, or paste or move a note into a hidden
  overlay, la-gram ticks that overlay. If you clear the tick of the overlay that you draw into, *Draw in* goes back
  to *Diagram*.
- **Exports and copies** draw the overlays that are shown, and name them
  ([Export view as SVG or PNG](files.md#export-svg-png)).

1. In a model with annotations, choose *New…* in *Draw in*. Type "Team workshop", and choose *Create*.
2. Draw a note. It is in *Team workshop*, which *Draw in* names now.
3. Click ▾ beside the *Annotations* switch, and clear the tick of *Team workshop*: its note is hidden, and the other
   annotations are still drawn.
4. Press the *Annotations* switch twice: everything is hidden, and then the other annotations are shown again.
5. Right-click one of them, and choose *Move to Team workshop*. la-gram ticks *Team workshop* again, because the note is
   in it now.

### Making annotations {#making-annotations}

*Draw in*, a pencil and a list on the canvas toolbar, says where what is drawn goes: **Diagram**, or one of the
model's overlays — *Annotations* in a model that has none yet. *New…* makes another overlay. Every model opens on
*Diagram*; the choice is not remembered. While an overlay is chosen, the list is yellow, and a group, a note or a shape from the
[Shapes](#shapes) row, and a [line from one of them](#lines-from-figures), are annotations, drawn above the
diagram.

- **The first annotation makes the overlay**, named *Annotations*, in the same step: undo takes both away. A model
  nobody annotates has none.
- **New…** asks for a name and makes an overlay with it at once, as one step to undo. *Draw in* then names that
  overlay. The name must be one that no other overlay of the model has; capitals make no difference. An overlay can stay
  empty until you need it.
- **An element or a relationship** added while an overlay is chosen is part of the diagram, as ever.
- **A line from an annotation** is an annotation whatever is chosen, as is a line to one. No line joins
  annotations of two overlays.
- **Choosing an overlay shows it**, if it was hidden; hiding it, with the *Annotations* switch or with its tick,
  goes back to *Diagram*.
- **Into the annotations and out.** A group's, a note's or a shape's right-click menu has *Make an annotation*,
  or, for an annotation, *Make part of the diagram*: it goes with what is inside it and the lines from it, in one
  step. A group holding an element or a view reference stays part of the diagram, and la-gram says why. If the
  annotations are hidden, making one shows them. With several overlays, the entry says which: *Make an annotation
  in Board*. That is the overlay *Draw in* names, else the first one that is shown.
- **To another overlay.** In a model with several overlays, an annotation's right-click menu has *Move
  to ‹name›* for each of the others, or *Move to…* with a list if there are four or more. The annotation goes with what
  is inside it and the lines from it, in one step. With several selected, all of them go. If a line joins one of them to
  an annotation that is not selected, all of them stay, and la-gram says why: select that one as well, or delete the line.
- **Properties** says what it is: *Note · annotation*. In a model with several overlays, it says which one as well:
  *Note · annotation in Team workshop*.
- **Copy and paste.** An annotation pasted into the model it was copied from is an annotation of the same
  overlay, in any view. If that overlay is hidden, it is shown. Pasted into another model, or while the
  *Annotations* module is [off](#switching-annotations-off), it is part of the diagram. A line that was hidden
  when you copied its two ends never becomes part of the diagram ([Copy and paste](#copy-and-paste)).

1. In a model with no annotations, choose *Annotations* in *Draw in* above the canvas.
2. Click *Shapes*, and drag **Note** onto an element of the diagram. Double-click it and type "Ask about cost".
3. The *Annotations* switch is on the toolbar now. Click it: the note is hidden, and *Draw in* is back on
   *Diagram*.

### Highlights {#highlights}

A **highlight** marks an element's box, a relationship's line, a group, a note, a shape or a line from one of
them, while the annotations are shown: a look laid over its own, value by value, the same in every presentation.
Select one or several, and choose *Highlight* in the right-click menu or on the pad (a red box): a box gets a
pale red fill and a red outline, a line turns red and heavier — 3, or one more than it is drawn with. Once it is
highlighted, the same place has *Remove highlight*. With several overlays, each can highlight the same thing, and both
entries name the overlay that they act on: *Highlight in Board*, *Remove highlight in Board*.

- **Where it goes.** Into the overlay *Draw in* names, else the first one that is shown — or *Annotations*, made with
  it in the same step: undo takes both away. While *Draw in* is on *Diagram*, *Highlight* is not offered for what an
  overlay that is shown highlights already. To highlight it in another overlay as well, choose that one in *Draw in*.
- **Shown first.** If the annotations are hidden, highlighting shows them: a highlight is drawn only while they
  are.
- **Its look**, in the Properties tab's *Appearance*: *Highlight in Annotations* is ticked while it is
  highlighted, and every colour, line and font there is the highlight's ([A highlight](appearance.md#highlight)).
  Tick the box to highlight, untick it to take the highlight away; *Edit its own look* for the look under it. With
  several overlays, a list beside the box says whose highlight it is. A highlight may take one of the model's styles,
  in *Style*: highlights of different kinds, one style each.
- **What has none.** An annotation: its own look is the overlay's already. With several selected, those
  highlighted already keep theirs.
- **Remove highlight** takes away the highlight of one overlay: the one that *Draw in* names, if it highlights what is
  selected, else the one on top, whose colours you see. The highlight of the next overlay is then drawn, and the entry
  names that one. An overlay hidden keeps its own.
- **Notation only** draws the notation with the highlights over it; the format painter gives a look and never a
  highlight, and what it paints keeps its own ([Format painter](appearance.md#format-painter)).

The **highlighter**, in the [Shapes](#shapes) row after the note, marks text: a rectangle with a translucent
yellow fill and no outline. Let go over a name, a line of a note or a part of the diagram, it marks what is under
it without changing it; resize it to fit. It goes where *Draw in* says, as every figure does.

1. Right-click an element of the diagram and choose *Highlight*: it turns pale red with a red outline.
2. In *Properties › Appearance*, *Highlight in Annotations* is ticked: set *Fill colour* to yellow.
3. Click *Annotations* above the canvas: the element is drawn in its own colours again. Click it again: the
   highlight is back.

### Switching annotations off {#switching-annotations-off}

*Annotations* is one of la-gram's modules ([Modules tab](settings.md#modules-tab)). It is **on** by default. While
the module is off, la-gram draws every diagram without annotations and offers nothing for making them:

- **No annotation and no highlight is drawn**, in any open view, even if the *Annotations* switch was left on. The
  model is not changed: a model saved while the module is off still has its annotations. When the module is
  switched on again, the annotations are drawn again, shown or hidden as the *Annotations* switch was left.
- **Nothing for annotations is offered.** The canvas toolbar has neither *Draw in* nor the *Annotations* switch.
  The [Shapes](#shapes) row has no highlighter, so *Picture…* comes after the note. The pad and the right-click
  menu have no *Highlight*, *Remove highlight*, *Make an annotation*, *Move to ‹name›* or *Make part of the diagram*, and the
  Appearance tab has no *Highlight in ‹name›*. Everything you draw becomes part of the diagram. So does every
  note, group, shape and line you paste: one that was copied as an annotation while annotations were on is pasted
  as part of the diagram. The one exception is a line that was hidden when you copied its two ends: it does not
  become part of the diagram ([Copy and paste](#copy-and-paste)). A note, a group or a shape that was an
  annotation is still drawn in front of what it lay over, except lines, which la-gram draws over every shape of
  the diagram ([Order](#order)). A highlight over what you paste into the model it was copied from stays a
  highlight: the model keeps it, and it is drawn when the module is on again.
- **A notice tells you that a model has annotations.** la-gram shows it once for each model: when the model opens,
  when you switch the module off, or when a collaborator adds the model's first annotation. It reads *This model
  has annotations, but they are not drawn because the Annotations module is off. To see them, switch on
  Annotations in File › Settings… › Modules.*
- **Pictures of a view show the diagram alone.** *Export view as SVG*, *Export view as PNG* and the copies to the
  clipboard leave the annotations out and say nothing about them. *Export ArchiMate exchange…* still writes the
  model's annotations, because it writes the model and not the drawing on the canvas.

| To switch annotations off | It lasts |
|---|---|
| Untick *Annotations* in *File › Settings…* › *Modules* | in this browser, until you tick it again |
| Add `?annotations=off` to the address ([`<module-id>=off`](../reference/url-parameters.md#module-off)) | for this visit |
| Set `modules.annotations` in the deployment's configuration ([`modules`](../reference/configuration.md#modules)) | for everyone. With `off`, each user can switch annotations on again. With `unavailable`, nobody can, and la-gram shows no notice about a model's annotations |

1. Open the [core-vis overlay example](https://meta.linked.archi/examples/overlay-example.ttl) in la-gram:
   `https://app.linked.archi/la-gram/?model=https://meta.linked.archi/examples/overlay-example.ttl`.
2. Choose *File › Settings…*, and *Modules*. Untick *Annotations*, and choose *Apply*. la-gram says "Annotations
   is off." and shows the notice about the model's annotations. *Landscape* is now drawn as the diagram alone, and
   the canvas toolbar has neither *Draw in* nor the *Annotations* switch.
3. Choose *File › Settings…* and *Modules* again. Tick *Annotations*, and choose *Apply*. The board's notes and
   highlights are drawn again.

## View references {#view-references}

A **view reference** is a view's placement on another diagram, as an element's box is the element's: an
index view's entry for each view it lists, or a box inside an element's for the view that details it. It
is drawn as a blue-grey box with a small view in its top left, and shows the name of the view it opens.

| To | Do |
|---|---|
| make one | drag a view's row from the model tree onto the diagram; or right-click the row and choose *Reference in the open view*, which puts it in the middle of what you see |
| put it inside an element, a group or a shape | let go of the row over it, or drag the reference into it; in an element's box, choose what that stands for: **Has Part**, **Refines** or **None** |
| open the view it references | double-click it, or choose *Open view* on its pad or in its right-click menu, or *Open* in the Properties tab: the view opens in the tab in use, and ++alt+left++ comes back ([Back and forward](models-and-views.md#back-and-forward)) |
| open it in a new tab | choose *Open in a new tab* in its right-click menu; or middle-click it, which opens it behind the tab in use, the diagram staying open and in use ([Open a view](models-and-views.md#open-a-view)) |
| rename the view | press ++f2++, or choose *Rename* in its right-click menu: every reference to the view shows the new name |
| give it text of its own | type in *Text* in the Properties tab; empty it to show no text at all, and choose × beside *Text* to show the view's name again |
| point it at another view | choose *Change…* under *Opens* in the Properties tab, and pick the view |
| relate its view to an element | choose *Connect* in its pad and click the element, or draw a line from the element to it |
| delete its view | choose *Delete view from model…* in its pad or its right-click menu |

A new reference is 120 × 55, selected, and one step to undo. Only a diagram takes one: with a catalog or a
matrix open, nothing is made, and the open view's own row makes nothing on its own diagram — let go there,
la-gram says *This is the open view: drag it onto another view's diagram to reference it.* A reference
follows the view's name: renamed in the tree, in the Properties tab, on a reference or by a collaborator,
every reference to it shows the new name, unless it has text of its own. It is moved, resized, coloured,
given a picture and deleted from the view as a note is. Nothing goes inside a reference.

A line drawn to or from a reference is a relationship with its view: of the type the loaded metamodels
rank first between the two — ArchiMate relates no view, so the core's **Association**, then
*Depends On*, *Has Part* and *Refines* ([Connecting](#connecting)) — written in the model and drawn
between the two boxes. A type picked in the palette is drawn when the two permit it. Made, a reference draws its view's relationships
to what the diagram shows, as a placed element does; pointed at another view, it loses the lines of the
old view's relationships. A line from a note, a group or a shape to a reference is no relationship.

The view it opens is presented in the view holding it (`arch:inView`), from its first reference there to
its last. Deleting the view deletes the references to it and the relationships with it
([Delete a view](models-and-views.md#delete-a-view)); taken off the view, a reference leaves its view and
its relationships in the model. Pasted into a model without that view, a reference becomes a note with
its text, and its view's relationships are left out. One whose view is not in the model opens nothing,
and says *The view this reference opens is not in the model.*; validation reports it too. An ArchiMate
Exchange file's references to its views, and a converted model's, are view references.

Selected, a reference selects its view: the Properties tab shows the view — its *View information*,
*Properties*, *Analysis* (its relationships) and *Appears in views* — and the model tree its row. Under
the view's information come the reference's own *Text* — the view's name, greyed, while it has none of
its own — and *Opens*, the name of the view it opens, with two buttons:

| Button | Does |
|---|---|
| *Open* | opens the view it references, as a double-click does |
| *Change…* | lists the model's other diagrams, catalogs and matrices, by kind, to search by name; the one picked becomes the view it opens, one step to undo, its text of its own kept |

1. Right-click *Who is who* in the model tree, and choose *Reference in the open view*: a box named "Who is
   who" is drawn in the middle of the diagram, selected, and the Properties tab shows the catalog.
2. Double-click it: the catalog *Who is who* opens. Press ++alt+left++ to come back.
3. Drag the *Who is who* row from the tree onto "Payments"' empty corner, and let go: another reference to
   it is drawn inside "Payments", and la-gram asks *Which relationship?*.
4. Choose **Refines**: the catalog refines "Payments", shown by the nesting.
5. Middle-click that reference: the catalog opens in a new tab behind, and the diagram stays open.

### Zoom in {#zoom-in}

An element or a relationship a view refines — `arch:refines`, as *Refines* writes it, or
`arch:refinedInto`, as another tool may — has *Zoom in* in its pad, whether or not a reference to the
view is drawn: it opens the view, or, refined by several, lists them by name, and the one picked opens.
Its right-click menu has *Zoom in: Who is who* for each. ++alt+left++ comes back.

1. After the steps above, select "Payments".
2. Choose *Zoom in* in its pad: *Who is who* opens.
3. Press ++alt+left++: back to the diagram.

## Move, resize and bend {#move-resize-bend}

Drag an element to move it, with its lines; a selection moves together. Drag a selected element's corner
handles to resize it. Drag a line's segment to add a bendpoint, and a bendpoint to move it. A move snaps
to line up with the elements around it. A straight line stays aimed at the two elements' centres; a line
of right angles — as *Arrange view* draws them — keeps its right angles: the bend next to the moved
element follows it, and where it would end up inside an element, the line is routed again at right
angles. A straight line *Arrange view* drew between elements one above the other stays straight while
they stay in line, and turns a right angle when one moves aside.

To reconnect a relationship, select its line and drag one of the line's ends onto another element. The
relationship then connects that element in the model. The line you dragged is aimed at the point where you let
go. The relationship's other lines, on this diagram and on others, follow: they end at that element too, and keep
their bends. A line of right angles keeps its right angles, as when an element moves, and a straight line is
aimed at the two elements' centres again. A diagram that does not show the element you dragged the end onto
loses the relationship's line.

The relationship keeps its type, so an end goes only onto an element that the metamodel permits this type for. Let
go on another element, the end stays where it was, and a message says which types are permitted there. An Access
from an Application Component to a Data Object, dragged onto a Role: *Access is not permitted from Application
Component to Role. Permitted: Assignment, Serving, Triggering, Flow, Association, Directed Association.* To connect
that element, [change the relationship's type](#change-relationship-type) first, or draw a new relationship. A
relationship that the metamodel does not permit between the ends it has now, such as one that a file brought, can
still be moved wherever any relationship is permitted, so that you can put it right.

A line under the pointer is shown by a light band along it, and a selected line by a blue one, with its handles:
its ends, its bendpoints and the middle of each segment. The band follows the line, diagonal or bent, and never
boxes it in. A line marked for another reason shows the same band in that colour: another line of a relationship
selected ([Placed twice](#placed-twice)), a [search](#search) match, or a line selected in another tab or by a
collaborator.

1. Drag "Gift wrapping" a little to the right: its line follows.
2. Select it and drag its bottom right handle to make it wider.
3. Drag the middle of its line to "Customer" sideways: the line bends.

## Arrange view {#arrange-view}

*Arrange view…*, on the canvas toolbar or in the empty canvas's right-click menu, lays the open diagram
out: its elements in rows, in the direction its relationships lead, each at its present size and each
nested element inside its parent; its relationships routed at right angles, as [*Arrange
relationships*](#arrange-relationships) routes them — from the middle of a side, bending clear of the
elements — in a diagram of up to 500 elements. A relationship ending on
another relationship keeps its line docked to that one. With elements selected, it can arrange only
those, with what is nested in them, keeping them where their top left was. [Annotations](#annotations) stay where
they are. It is one step to undo and one change for collaborators, and it says what it did: *Arranged 8 elements
and 8 relationships.*

| Field | Does | Values |
|---|---|---|
| *Arrange* | what is laid out; shown when elements are selected | **The selected element, and what is in it** (*The 2 selected, and what is in them* for two), *The whole view* |
| *Direction* | the way relationships lead, from their source to their target. An Association, which has no direction in ArchiMate, does not decide which of its ends comes first | **Down**, *Right*, *Up*, *Left* |
| *Spacing* | the room between elements side by side, and between rows | *Compact* (30 px, 50 px), **Normal** (50 px, 80 px), *Roomy* (80 px, 120 px) |
| *Group by band* | keeps elements in the bands their metamodel orders, in the direction chosen (with *Down*, the first band at the top). Shown when a loaded metamodel orders bands | **on** |

The bands are the groups a metamodel's manifest lists for its diagrams (`arch:diagramGroupOrder`):

| Language | Bands, in order |
|---|---|
| ArchiMate 4.0 | Motivation, Strategy, Business, Application, Technology, Implementation and Migration |
| ArchiMate 3.2 | Motivation, Strategy, Business, Application, Technology (its physical elements included), Implementation and Migration |

An element of no band — in ArchiMate 4.0, a Common Domain element such as a process, a service or a
role, or a grouping — goes into the band most of what it holds is in, else the band most of what it is
related to is in; on a tie, the upper. The choices are remembered in this browser
([Stored data](../reference/stored-data.md#panel-choices)). The same diagram arranged twice with the same
choices is placed the same, to the pixel.

1. Click *Arrange view…* in the canvas toolbar.
2. Leave *Down*, *Normal* and *Group by band*, and choose *Arrange*: Customer and Shop team, business
   actors, are above Payments, an application component, and the lines run at right angles.
3. Press ++ctrl+z++ (++cmd+z++): the diagram is back as it was.

!!! note "Large diagrams"
    The layout runs in the background, and la-gram keeps responding while it runs: on an Apple M4 Pro in
    Chrome, a diagram of 100 elements is arranged in under half a second, 500 elements with 1 000
    relationships in about 3 seconds, 2 000 with 4 000 in about 7. Routing the lines and drawing the
    result pause the canvas for about a second and a half at 500 elements, and 2 seconds at 2 000. Above
    500 elements, the lines are routed by the layout itself, which may dock them nearer a corner and bend
    them nearer the elements: [*Arrange relationships*](#arrange-relationships) routes them afterwards. Above 2 000 elements, or when the
    layout fails or takes more than 10 seconds, the elements are placed in a grid instead, and the
    message says why: *Arranged 2100 elements; too many elements for the layered layout: placed in a
    grid.*

In a diagram in which no relationship joins two elements, the elements are placed in rows, about as wide for
their height as a screen. With *Group by band*, each band starts a new row. With *Right* or *Left* the elements are
placed in columns.

A diagram that is opened [without positions](files.md#no-positions), and one made with [*Render as new
view*](sparql.md#render-as-new-view), are laid out the same way, with the choices last made here.

## Tidy a diagram {#tidy-a-diagram}

To tidy a diagram without laying it out again, la-gram offers seven more ways to arrange it, each one
step to undo:

- **Arrange relationships:** the lines are routed again at right angles, around the elements in their
  way. The elements stay where they are.
- **Line shape:** the selected lines are made straight, routed at right angles, or bent once.
- **Order:** the selected elements and shapes are drawn in front of, or behind, the ones they overlap.
- **Align and distribute:** the selected elements are lined up, or spaced with equal gaps.
- **Align to grid:** each element's top-left corner moves to the nearest grid line.
- **Sizes:** the selected elements are made the same size, or each is reset to its default size.
- **Fit to text:** each selected element is made big enough to show all of its name.

The dialogs open from ▾ beside *Arrange view…* in the canvas toolbar, and from the empty canvas's
right-click menu. The quick actions, buttons in the canvas toolbar after ▾, act at once on what is
selected, using what the dialogs last chose:

| Button | Does | Needs |
|---|---|---|
| *Align left*, *Align centre*, *Align right* | moves the selected elements' left edges to the leftmost, their centres to the selection's centre, or their right edges to the rightmost | 2 selected |
| *Align top*, *Align middle*, *Align bottom* | the same, up and down | 2 selected |
| *Distribute horizontally*, *Distribute vertically* | makes the gaps between neighbours equal; the first and the last stay where they are | 3 selected |
| *Match width*, *Match height*, *Match size* | makes them as wide, as high, or both, as what was last picked from ▾ beside *Match size* or in *Sizes…* (**the largest** at first) | 2 selected |
| *Default size* | each its default size | — (the whole view when nothing is selected) |
| *Fit to text* | each the size that shows all of its text, changing what was last picked from ▾ beside it or in *Sizes…* (**width and height** at first) | — (the whole view when nothing is selected) |
| *Align to grid* | to the grid *Align to grid…* last chose (**20 px**, across and down, at first) | — (the whole view when nothing is selected) |
| *Arrange relationships* | routes the selected lines and the selected elements' lines again | — (every line of the view when nothing is selected) |
| *Line shape* | opens the menu of [line shapes](#line-shape) for the selected lines | 1 line selected |

A button whose selection is too small is greyed out. Its tooltip says the size or grid it uses. What is
inside a selected element moves with it. In a room, a button changes nothing while somebody else has
selected one of the elements or lines that it would change, and la-gram says who
([Presence and locks](collaboration.md#presence-and-locks)).

▾ beside *Match size* picks what the three match buttons match to. Its menu marks the one they use, each
with a picture of three boxes, small to large, the one matched to filled. Picking one resizes nothing: it
is what *Match width*, *Match height* and *Match size* use from then on, as *Make them* in
[*Sizes…*](#sizes) is, and la-gram says so: *Match width, Match height and Match size now match to the
smallest.*

| Entry | Matches to |
|---|---|
| **To the largest** | the widest, the highest, or both, of the selected |
| *To the smallest* | the narrowest, the lowest, or both |
| *To the median* | the median of the selected — of an even number, the mean of the middle two |

1. Make "Shop team" larger by dragging a corner, then select it and "Customer".
2. Choose ▾ beside *Match size* › *To the smallest*: nothing moves, and the buttons' tooltips say *to the
   smallest*.
3. Choose *Match size*: "Shop team" is made the size of "Customer". Press ++ctrl+z++ (++cmd+z++) to undo.

### Arrange relationships… {#arrange-relationships}

The lines are routed again at right angles, around the elements and shapes in their way, keeping a
margin; the elements stay where they are. Each line has as few bends as the elements in its way allow. It
leaves and reaches an element at the middle of a side, or, between two elements facing each other, runs
straight, from the middle of the smaller one. Where it bends, it bends clear of the elements, in the middle of the gap it runs through, and
it takes a longer way round rather than cross other lines, though not an extra bend for one or two
crossings, and never loops out and back where it could run on. The lines on one side of an element dock
so that none crosses another as it leaves — one turning up docks above the straight lines it would
cross, and beside one that ends before it turns — as near the middle as that allows: not crossing comes
first, and no two lines leave from one point. Lines sharing a gap run side by side. A line between
elements that overlap, or between an element and something inside it, keeps its route. la-gram says
how many lines it routed: *Arranged 2 relationships.*

When only some lines are routed, the view's other lines stay where they are, and the routed ones go
around them as around lines already routed: crossing as few as they can, leaving an element beside
them rather than on top of them, and running beside them where they share a gap.

[Annotations](#annotations) are not in a line's way. *Every relationship of the view* routes the diagram's lines;
a line from an annotation is routed only when it is selected, or what it ends on is.

| Field | Does | Values |
|---|---|---|
| *Arrange* | which lines; shown when elements or lines are selected | **The relationships of the selected element** (*of the 2 selected* for two; *The selected line* when only a line is selected), *Every relationship of the view* |

1. Select nothing, and choose ▾ › *Arrange relationships…* in the canvas toolbar.
2. Choose *Arrange*: the lines run around the elements; the elements have not moved.

### Line shape {#line-shape}

*Line shape* gives the selected lines a shape, as one step to undo. Select a line, then choose the
*Line shape* button after *Arrange relationships* in the canvas toolbar, or right-click the line. The
menu shows each shape with a picture of it:

| Shape | The line |
|---|---|
| *Straight* | has no bends: it runs from the centre of one element towards the centre of the other, ending on their outlines, as a new line does |
| *Right angles* | is routed as [*Arrange relationships*](#arrange-relationships) routes it: at right angles, around the elements in its way. The view's other lines stay where they are, and the line goes around them |
| *Horizontal first* | bends once: it leaves its source from the side facing the target, at the middle, and enters the target from above or below, at the middle |
| *Vertical first* | bends once: it leaves its source from the top or the bottom, at the middle, and enters the target from the side, at the middle |

*Horizontal first* and *Vertical first* bend at the corner of the two elements' centres, and do not go
around other elements: *Right angles* does. Where that corner would be inside one of the two, because
they are side by side or one above the other, the line runs straight between their facing sides.

With several lines selected, each gets the shape; right-clicking one of them keeps the others
selected. la-gram says what it did: *Shaped 2 lines.*, or *The line is shaped so already.* A line
ending on another line or on its own element keeps its route; so does a line between elements that
overlap, or between an element and something inside it, except with *Straight*. la-gram says how many
it left: *Shaped 1 line; 1 left as it is.* In a room, no line gets the shape while somebody else has
selected one of the lines that it would change
([Presence and locks](collaboration.md#presence-and-locks)).

The shape is the line's route, as if its bends had been dragged there: moving an element afterwards
moves the line as described in [Move, resize and bend](#move-resize-bend). A line of right angles keeps
them.

1. Move "Gift wrapping" below and to the right of "Customer".
2. Select its line to "Customer", and choose *Line shape* › *Vertical first* in the canvas toolbar: the
   line leaves "Gift wrapping" upwards, and turns into the side of "Customer".
3. Right-click the line and choose *Straight*: the bend is gone.

### Order {#order}

Where elements and shapes overlap, *Order* says which is drawn on top: a shape behind the elements it frames, a
note in front of what it covers. Select one or more, then choose *Order* in the canvas toolbar, right-click one
of them, or press the keys:

| Choose | Keys (Windows and Linux / macOS) | The selected |
|---|---|---|
| *Bring to front* | ++ctrl+shift+bracket-right++ / ++shift+cmd+bracket-right++ | above everything beside them; several keep their order among themselves |
| *Bring forward* | ++ctrl+bracket-right++ / ++cmd+bracket-right++ | above the next one each overlaps, and no further |
| *Send backward* | ++ctrl+bracket-left++ / ++cmd+bracket-left++ | below the next one each overlaps |
| *Send to back* | ++ctrl+shift+bracket-left++ / ++shift+cmd+bracket-left++ | below everything beside them |

"Beside them" means in the same place: the diagram itself, or the inside of the same element or group.
Whatever is inside something is always drawn in front of it, and lines are always drawn over shapes. What is
inside a selected element moves with it. In a room, the order of none of them changes while somebody else has
one of them selected too ([Presence and locks](collaboration.md#presence-and-locks)).
When nothing changes, la-gram says why: *Already in front.*, or *Nothing it overlaps is drawn above it.*

The order is saved with the view, so it is the same after you open the model again, in a collaborator's
window, and in any tool that reads it. Moving a shape keeps its place in the order: it does not come to the
front. Something new — placed from the palette or the model tree, appended, pasted or duplicated — goes in
front of what it lands on, and so does something you move into, or out of, an element or a group. Each change
is one step to undo.

1. Place a *Grouping* from the palette over "Customer" and "Place order": it is drawn in front of them.
2. With the grouping selected, choose *Order* › *Send to back*: the two elements are drawn over it.
3. Press ++ctrl+z++ (++cmd+z++): the grouping is in front again.

### Align to grid… {#align-to-grid}

Each element's top-left corner moves to the nearest line of the grid. What is inside an element is
aligned from where moving the element put it.

| Field | Does | Values |
|---|---|---|
| *Arrange* | what is aligned; shown when elements are selected | **The selected element** (*The 2 selected* for two), *The whole view* |
| *Grid* | the distance between grid lines | *10 px*, **20 px**, *40 px* |
| *Align* | which way | **Across and down (x and y)**, *Across only (x)*, *Down only (y)* |

1. Drag "Customer" a little to the right; it stays selected.
2. Choose ▾ › *Align to grid…*, leave *The selected element*, *20 px* and *Across and down*, and choose
   *Align*: *Aligned 1 element to the 20 px grid.*
3. Choose ▾ › *Align to grid…* again with *Grid* *40 px*: the *Align to grid* button now uses 40 px.

### Sizes… {#sizes}

The selected elements are made the same width, height or both, or each its default size, or each fitted
to its text; each keeps its centre, and an element that holds others is never made smaller than what it
holds. With nothing selected, *Each its default size* and *Each fit to its text* are possible, and they
act on every element of the view.

| Field | Does | Values |
|---|---|---|
| *Make them* | the size they take | **The largest**, *The smallest*, *The median* (of an even number, the mean of the middle two), *Each its default size* — an element its type's (drawn as its icon, as tall as that, in the icon's proportions), a group, note or shape its kind's — *Each fit to its text* ([Fit to text](#fit-to-text)) |
| *Change* | which dimension; the default size sets both | **Width and height**, *Width*, *Height* |

1. Select "Customer" and "Shop team", and choose ▾ › *Sizes…*.
2. Choose *Make them* *The median*, and *Resize*. The *Match* buttons now match to the median.
3. Choose ▾ › *Sizes…* again, *Make them* *Each fit to its text* and *Change* *Height*, and *Resize*. The
   [*Fit to text*](#fit-to-text) button now changes the height only.

### Fit to text {#fit-to-text}

*Fit to text* makes an element big enough to show all of its name, or a group, note or shape all of its
text. Right-click it and choose one of three entries, or choose the *Fit to text* button in the canvas
toolbar or one of the same three from ▾ beside it, or *Each fit to its text* in [*Sizes…*](#sizes):

| Entry | Changes | Does |
|---|---|---|
| *Fit to text* | the width and the height | grows the element from its default size, keeping the default's proportions, until the text shows; then makes it no taller than the text needs |
| *Fit width to text* | the width | keeps the height, and takes the least width that shows the text |
| *Fit height to text* | the height | keeps the width, and takes the least height that shows the text |

The *Fit to text* button changes what was last picked from ▾ beside it, or under *Change* for *Each fit to its
text* in *Sizes…*: **Width and height** at first. Its tooltip says which, its picture shows it, and ▾'s menu marks
it.

- It acts on the selected elements — the one right-clicked, or every one selected with it — or, from the
  button or *Sizes…* with nothing selected, on every element of the view.
- An element is never made smaller than its default size, so fitting an element with a short name makes
  it its default size again. Each keeps its centre, and an element that holds others is never made
  smaller than what it holds.
- An element with no text, and a junction, whose name is drawn under it, stay as they are. So does an
  element whose text does not fit along what is changed: the name of an element holding others is on two
  lines at its top, and the name of an element drawn as its icon is on three lines under it — unless a
  text position puts it over the icon — so their height alone does not fit them. la-gram says how many it fitted, and which it left as they are and why:
  *Fitted 2 elements to their text.*, *It fits its text already.*, *1 element left as it is: its height
  alone does not show all of its text — fit its width, or both.*
- It is one step to undo. A box is fitted when you ask: renaming an element keeps its size.

1. Double-click "Gift wrapping", type "Gift wrapping and a personal card for every order placed before
   noon", and press ++enter++: the name ends in "…".
2. Right-click it, and choose *Fit height to text*: the box grows taller, as wide as it was, and shows all
   of the name.
3. Press ++ctrl+z++ (++cmd+z++ on a Mac), and choose *Fit to text* instead: the box grows wider and
   taller.
4. Press ++ctrl+z++ again, select "Gift wrapping", and choose ▾ › *Fit width to text* beside the *Fit to text*
   button in the canvas toolbar: the box grows wider, as high as it was. The button now fits the width.

The choices of *Align to grid…* and *Sizes…* are remembered in this browser
([Stored data](../reference/stored-data.md#panel-choices)).

!!! note "Large diagrams"
    *Arrange relationships* works out the routes before it draws them, and the canvas pauses meanwhile:
    on an Apple M4 Pro, under a tenth of a second for 200 lines, up to 2 seconds for 1 000, and about 4
    seconds for 4 000.

## Search {#search}

++ctrl+f++ (++cmd+f++ on a Mac), or 🔍 in the canvas toolbar, opens a find bar over the diagram's top
right. Type to search the open diagram: elements and relationships by their names and by their types'
names, and notes, groups, shapes and view references by their text. Case does not matter, and the text
may be anywhere in a name: "pay" finds "Payments" and "Card payment", and "application component" finds
every application component.

Every match is outlined in orange. The current one has the stronger outline: it is selected, so the
Properties tab shows it, and scrolled into view. A diagram that still
[shows all of it](models-and-views.md#open-a-view) moves only when the find bar covers the match. In a
diagram shown smaller than 25 %, the match is shown in the middle at 100 %. The matches go from top to
bottom, and left to right across a row.

| In the find bar | Does |
|---|---|
| *3 of 7* | the current match, and how many there are; *No matches* when none |
| ↓ or ++enter++ | the next match; after the last, the first |
| ↑ or ++shift+enter++ | the previous match |
| *Select all* | selects every match, to move, align or style them together; the bar stays open |
| *4 more in other views* | shown when the model has elements or relationships that match but are not in this view: opens the [model tree](model-tree.md#filter), filtered by the same text, its [conditions](model-tree.md#filter-options) cleared |
| × or ++esc++ | closes the bar; the outlines go, the selection stays |

The search follows the diagram: after an edit, an undo, a collaborator's change or another view, it
searches again and keeps the current match while it still matches. Opened again, the bar holds its last
text. ++ctrl+f++ in the model tree focuses its filter instead, and in the RDF panel opens
[its own search](rdf-panel.md#search); with a catalog or a matrix open, the browser's find works as usual.

1. Click the empty canvas, and press ++ctrl+f++ (++cmd+f++).
2. Type "pay": "Card payment" is selected, *1 of 2*.
3. Press ++enter++: "Payments", below it, is selected, *2 of 2*.
4. Choose *Select all*, then press ++esc++: both stay selected.

## Placed twice {#placed-twice}

As ArchiMate allows, an element can be placed more than once on a view: drag it from the model tree onto
a view that already shows it. Each placement moves, nests and is deleted on its own, and lines join the
placements they were drawn between; a relationship can be drawn again from another placement.

Clicking one placement selects that one alone. The element's other placements are **outlined in blue**, solid
and lightly tinted, so you can see where else the view shows it; they are not selected, and what you do to the
selection leaves them as they are. The same goes for a relationship drawn more than once — its other lines are
drawn in blue — and for a view with more than one [reference](#view-references). The outline goes with the
selection. *Select on canvas* in the model tree selects every placement.

Dragging an end of a line onto another element is different: it reconnects the relationship, so the
relationship's other lines follow ([Move, resize and bend](#move-resize-bend)).

1. Drag "Customer" from the model tree onto the diagram, apart from the one there.
2. Click either: it is selected, and the other is outlined in blue.
3. Right-click "Customer" in the model tree and choose *Select on canvas*: both are selected.

## Copy and paste {#copy-and-paste}

Copy what is selected on a diagram — elements, groups, notes and shapes, with what is nested in them and
the lines between them — and paste it into this view, another view, or another model. A line goes with
its two ends: a relationship with only one end selected is not copied.

| Keys (Windows and Linux / macOS) | Right-click menu | Does |
|---|---|---|
| ++ctrl+c++ / ++cmd+c++ | *Copy* | copies the selection |
| ++ctrl+x++ / ++cmd+x++ | *Cut* | copies it, then deletes it from the view; the model keeps it |
| ++ctrl+v++ / ++cmd+v++ | *Paste* | pastes by where it goes (below) |
| ++ctrl+shift+v++ / ++shift+cmd+v++ | *Paste as copies* | always makes new elements and relationships |
| ++ctrl+alt+v++ / ++alt+cmd+v++ | *Paste as references* | always places the same elements again |
| ++ctrl+d++ / ++cmd+d++ | *Duplicate* | pastes the selection as copies into this view, 20 px right and down; the clipboard keeps what it held |

A picture on the clipboard, a screenshot say, is [put on the diagram](#pictures) where the pointer is.

*Paste* decides by where it goes:

| Pasted into | Is |
|---|---|
| another view of the model it was copied from | **the same elements and relationships, placed again**: nothing new in the model |
| the view it was copied from | **copies**: new elements and relationships |
| another model | **copies**, always — *Paste as references* says so and makes copies |

- **A copy** is a new element or relationship of the same type, with the original's names, in every
  language, and its definition. Its other properties are left out, and la-gram says how many. What
  identifies the original, an identifier a source gave it, and the record of its edits are the original's
  alone: a copy has neither, and they are not counted. In the model it was copied from, a copy goes into
  the original's folder.
- **A reference** is the element itself, placed again: pasted into the view it came from, the element is
  placed a second time ([Placed twice](#placed-twice)). One deleted from the model since it was copied is
  pasted as a copy, and la-gram says so.
- **Where:** at the pointer when it is over the diagram; otherwise where it was copied from, 20 px right
  and down, and 20 px further for each paste of the same copy. Lines keep their bends and moved names,
  and nesting is kept.
- **Annotations** ([Annotations](#annotations)): pasted into the model they were copied from, in any view,
  they are annotations of the same overlay, whatever *Draw in* says. Pasted into another model, or once
  their overlay is deleted, they are part of the diagram, and no overlay is made. While the *Annotations*
  module is off, the notes, groups, shapes and lines among them are pasted as part of the diagram
  ([Switching annotations off](#switching-annotations-off)).
- **Hidden lines**: a line that is an annotation is copied with its two ends even while it is hidden. A line that
  was hidden when it was copied never becomes part of the diagram. Pasted into the model it was copied from, it is
  an annotation of the same overlay, and it is drawn once that overlay is shown. Pasted into another model, or
  once its overlay is deleted, it is left out.
- **Looks:** each keeps its look and the [style](appearance.md#styles) it is given. Into another model that
  does not use the style's set, or as a copy of an element whose [own look](appearance.md#element-look) it was
  given, it takes what the style gives as its own instead — for every presentation and for each — and is drawn
  as before.
- **Into another model**, la-gram asks about elements of types the model's metamodels do not define:
  *Paste them, unclassified* or *Leave them out*. A relationship the model's rules do not permit between
  its two ends is left out. What was left out is said.
- **What was pasted is selected**, and la-gram says what it did: *Pasted 2 new elements and 1 new
  relationship; 1 property left out.* or *Placed 2 elements and 1 relationship again.* One paste is one
  step to undo.
- **Another window**: ++ctrl+v++ (++cmd+v++) pastes what another la-gram window copied. *Paste as
  copies*, *Paste as references*, *Duplicate* and the menu's *Paste* paste what this window copied last,
  or last pasted.
- **A text editor**: pasting there gives the copy as Turtle.
- **From the model tree**: *Copy* in a row's right-click menu, or ++ctrl+c++ (++cmd+c++) with rows
  selected, copies elements and relationships without their places; pasted into a diagram, they go in
  rows of six at each type's own size ([Model tree › Menus](model-tree.md#menus)).

1. Drag a rectangle round "Customer" and "Place order", and press ++ctrl+c++ (++cmd+c++).
2. Open another diagram view, point at an empty part of it, and press ++ctrl+v++ (++cmd+v++): the same
   two elements are placed there, and la-gram says *Placed 2 elements … again*.
3. Press ++ctrl+d++ (++cmd+d++): two new elements, copies of them, appear beside them.
4. Undo: the copies are gone.

## Delete {#delete}

| From | Does |
|---|---|
| *Delete from view*, or ++delete++ / ++backspace++ | takes the selection off this view; the model keeps it |
| *Delete from model (all views)* in the pad, *Delete from model…* in the right-click menu | removes it from the model and from every view |

Deleting from the model asks first, in *Delete element from model* (or *Delete relationship from model*):
*"Web shop" will be removed from the model and from every view it appears in*, with the views listed and,
for an element, *— and every relationship connected to it*. *Delete from model* confirms. Both are
undoable from the canvas. A group, a note or a shape has *Delete* only: it is in no model. A view
reference has *Delete from view*, and *Delete view from model…*, which deletes its view as the model tree
does ([Delete a view](models-and-views.md#delete-a-view)).

1. Select "Gift wrapping", and choose *Delete from model (all views)* in its pad.
2. Read the views it is in, and choose *Delete from model*.
3. Undo: it is back, with its relationship.

## Undo and redo {#undo-redo}

↶ and ↷ in the toolbar, or the keys, undo and redo what was done on the canvas, in the Properties tab and
in the model tree: placements, moves, model-level deletes, property edits, folder changes, an *Arrange
view…*. A line drawn with *Connect* and the type then picked from the menu it opened are one step.

=== "Windows and Linux"

    | Keys | Does |
    |---|---|
    | ++ctrl+z++ | undo |
    | ++ctrl+y++ or ++ctrl+shift+z++ | redo |

=== "macOS"

    | Keys | Does |
    |---|---|
    | ++cmd+z++ | undo |
    | ++cmd+y++ or ++shift+cmd+z++ | redo |

The toolbar's tooltips say *Undo (Ctrl+Z)* and *Redo (Ctrl+Y)* on every platform; on a Mac the keys are
++cmd+z++ and ++cmd+y++.

What undo does not cover:

- The undo history belongs to the **view's tab**: it is kept while you work in other tabs, starts again when another
  view opens in that tab, and is forgotten when the tab closes.
- Changes that you did not make in that tab are not on it: a collaborator's edit, and an opened or imported file.
- What has been changed again since, in another tab or by a collaborator, keeps its newer value. For example, if you
  rename an element here and then again in another tab, undo here leaves the second name. If you delete the element
  in the other tab instead, undo here does not bring it back.
  [Undo after a change from elsewhere](#undo-after-others) says what else stays.

To try it:

1. Move "Customer".
2. Press ++ctrl+z++ (++cmd+z++): it is back where it was.
3. Press ++ctrl+y++ (++cmd+y++): moved again.

### Undo after a change from elsewhere {#undo-after-others}

When another tab or a collaborator has changed the same things since your step, undo takes back what still fits
and leaves the rest as it is. Redo does the same.

- **Some things are taken back whole, or not at all:** a node's position and size, a line's two ends with its bend
  points, the two elements that a relationship connects with its type, and a look. If any part of one has been
  changed since, all of it stays. For example, if you move "Customer" to the right and a collaborator then moves it
  down, undo here leaves it where the collaborator put it. A relationship that you reconnected stays as you
  connected it when a collaborator has since bent its line, or drawn it on another diagram.
- **What you made stays while something else uses it.** Undoing a new element or a new relationship that you drew
  takes it out of the model, with what has been added to it since, such as a definition or a look, and redo brings
  all of it back. It stays in the model if a collaborator has since placed it on another diagram, drawn a
  relationship from or to it, or drawn something inside its box, and la-gram says so: *“Business Actor” was kept,
  because something else uses it by now.* Its box still leaves your diagram, unless a line of theirs ends at the box
  or something of theirs is drawn inside it. An element or a relationship that the model had already only leaves
  the diagram.
- **Nothing comes back for what is gone.** If you take "Customer" off the diagram and a collaborator then deletes
  it from the model, undo here does not bring its box back. A line stays away in the same way when its relationship
  is gone, when one of the two shapes that it was drawn between is gone, or when its relationship connects other
  elements by now. A box that was drawn inside another comes back outside it when that one is gone.
- **A deletion that you redo deletes what has been added since.** If you undo *Delete from model…* for "Customer",
  a collaborator draws a relationship from it, and you then redo, the new relationship goes with "Customer", as it
  would with *Delete from model…* itself.

To try it:

1. In the palette, click **Business Actor**, then click an empty part of the canvas: a Business Actor is placed.
2. Choose ＋ › *New diagram…*, and *OK* to its name and viewpoint: the new diagram opens in a tab of its own. Drag
   "Business Actor" from the model tree onto it.
3. Click the tab *How the shop serves its customers*, and press ++ctrl+z++ (++cmd+z++): the box leaves that
   diagram. "Business Actor" stays in the model tree and on the new diagram, and la-gram says *“Business Actor” was
   kept, because something else uses it by now.*

## Right-click menu {#right-click-menu}

Right-click on the canvas for what applies to what is under the pointer.

| On | Entries |
|---|---|
| an element | *Rename* (F2), *Change type…*, *Cut*, *Copy*, *Paste*, *Paste as copies*, *Paste as references* (once something is copied), *Duplicate*, *Highlight* or *Remove highlight* ([Highlights](#highlights)), *Append…*, *Draw relationships…* (while the view does not draw some of its relationships with what it shows: [Draw them later](#draw-relationships-later)), *Fit to text*, *Fit width to text*, *Fit height to text* ([Fit to text](#fit-to-text)), *Bring to front*, *Bring forward*, *Send backward*, *Send to back* ([Order](#order)), *Zoom in: …* (for each view refining it), *Move to folder…* (when the model has folders), *Properties*, *Show in model tree*, *Show history*, *Show relationship graph*, *Ask about this element…*, *Copy IRI*, *Delete from view*, *Delete from model…* |
| a relationship | *Rename* (F2), *Move name back to its place* (when its name was moved), *Change relationship type…*, *Paste*, *Paste as copies*, *Paste as references* (once something is copied), *Highlight* or *Remove highlight*, *Straight*, *Right angles*, *Horizontal first*, *Vertical first* ([Line shape](#line-shape)), *Zoom in: …* (for each view refining it), *Move to folder…*, *Properties*, *Show in model tree*, *Show history* (not for a derived relationship the model does not state), *Show source*, *Show target*, *Copy IRI*, *Delete from view*, *Delete from model…* |
| a [line from a figure](#lines-from-figures) | *Highlight* or *Remove highlight* (one of the diagram's), *Straight*, *Right angles*, *Horizontal first*, *Vertical first* ([Line shape](#line-shape)), *Properties*, *Copy IRI*, *Delete from view* |
| a group, a note or a shape | *Cut*, *Copy*, the three pastes (once something is copied), *Duplicate*, *Make an annotation*, or *Move to ‹name›* (with several overlays) and *Make part of the diagram* ([Making annotations](#making-annotations)), *Highlight* or *Remove highlight* (one of the diagram's), the three [Fit to text](#fit-to-text) entries (when it has text), the four [Order](#order) entries, *Properties*, *Copy IRI*, *Delete from view* |
| a view reference | *Open view*, *Open beside* ([Several views at once](models-and-views.md#split-view)), *Open in a new tab* ([Open a view](models-and-views.md#open-a-view)), *Rename* (F2: the view's name), *Cut*, *Copy*, the three pastes (once something is copied), *Duplicate*, *Draw relationships…* (as for an element), the three [Fit to text](#fit-to-text) entries, the four [Order](#order) entries, *Properties*, *Show in model tree*, *Show history* and *Copy IRI* — the view's — *Delete from view*, *Delete view from model…* ([View references](#view-references)) |
| the empty canvas (the open view) | *Rename view…*, *Set viewpoint…*, *Duplicate view*, *Arrange view…*, *Arrange relationships…*, *Align to grid…*, *Sizes…*, *Draw relationships…* ([Draw them later](#draw-relationships-later)), *Paste*, *Paste as copies*, *Paste as references* (once something is copied), *Select all*, *Zoom to fit*, *View properties*, *Show in model tree*, *Show history*, *Copy IRI*, *Copy view as PNG*, *Copy view as SVG*, *Export view as SVG*, *Export view as PNG*, *Delete view…* |
| one of several selected | elements: *Cut*, *Copy*, the three pastes (once something is copied), *Duplicate*, *Move 2 elements to folder…* when the model has folders, *Draw relationships…* (while the view does not draw some of theirs), the three [Fit to text](#fit-to-text) entries and the four [Order](#order) entries, for every one selected; groups, notes and shapes: the same, but for the folder, and *Make annotations*, *Move to ‹name›* or *Make part of the diagram*; and, whatever is selected, *Highlight* or *Remove highlight* for all of it; relationships: the three pastes (once something is copied), *Move 2 relationships to folder…* when the model has folders, and the four line shapes, for every selected line; lines from figures: the four line shapes |

What the entries do beyond the canvas:

| Entry | Does |
|---|---|
| *Properties*, *View properties* | selects it and opens the Properties tab |
| *Show in model tree* | shows the model tree, and the row, unfolded |
| *Show history* | opens the History tab on the checkpoints and Git commits that changed it: a shape's history is its element's, and the open view's has its shapes' changes ([A concept's history](history.md#concept-history)) |
| *Show relationship graph* | opens the Graph tab with it at the centre |
| *Ask about this element…* | opens the SPARQL tab's Questions menu with the questions about it |
| *Copy IRI* | copies its IRI, and says *IRI copied* |
| *Show source*, *Show target* | selects the relationship's end, opening a view that shows it if this one does not |
| *Zoom in: …* | opens the view that refines it ([Zoom in](#zoom-in)); ++alt+left++ comes back |
| *Delete view from model…* | on a view reference: deletes its view, as [Delete a view](models-and-views.md#delete-a-view) |
| *Zoom to fit* | shows all of the diagram, in the middle and never larger than 100 %, and keeps it in sight until you zoom, scroll or change it ([Open a view](models-and-views.md#open-a-view)) |
| *Copy view as PNG*, *Copy view as SVG* | puts the diagram on the clipboard, to paste into a document, a slide or a drawing, as [File › Export view › Copy as PNG](files.md#copy-view) |
| *Export view as SVG*, *Export view as PNG* | as [File › Export view](files.md#export-svg-png) |

1. Right-click "Gift wrapping", and choose *Ask about this element…*.
2. The SPARQL tab opens, with the questions about "Gift wrapping".
