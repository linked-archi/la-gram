---
title: Appearance, labels and pictures
description: How to set how an element, a line or a figure looks in a view in la-gram — styles to share, an element's own look, its label, figure and picture — for every audience or one.
---
# Appearance, labels and pictures

Select an element, a relationship's line, a figure or a line from a note on the canvas, one or several,
and the Properties tab has four tabs for how it is drawn: *Appearance*, *Label*, *Figure* and *Image*.
What they set belongs to that placement alone, in that view: another placement of the same element keeps
its own. It is stored on the placement's own core-vis style, saved with the model, and undoable. A
[style](#styles) shares a look among placements, and an element can keep [a look of its own](#element-look).

Where a placement sets nothing, its notation's look is drawn: a notation may set the same for a type, and
a presentation context for everything shown in it.

## Appearance tab {#appearance-tab}

*Appearance* shows only what applies to what is selected: a box has a fill, a line has ends. Its first row,
*Style*, is the [named style](#styles) it is based on. Each field starts empty, meaning **the notation's**, or
the style's where it is based on one; a value set has a × beside it that takes it back, and *Reset all* takes
every one back.

<figure markdown="span">
  ![The Properties tab's Appearance tab for Web shop, for every presentation: Style None, with Save as style…, Save as Web shop’s look and Manage styles…; Fill colour #afffff with its code, Gradient None, Fill opacity 100 %, Line colour #000000, Line width Normal, Line opacity 100 %, Line style Solid, and Icon colour #000000.](../assets/screenshots/guide/appearance/appearance-tab.png)
  <figcaption>The Appearance tab of an element.</figcaption>
</figure>

1. Select "Web shop", and open *Properties › Appearance*.
2. Set *Fill colour* to a light green, and *Line width* to **Heavy**.
3. Choose *Reset all*: it is drawn as its notation says again.

## Colours {#colours}

Each colour — *Fill colour*, *Line colour*, *Icon colour*, *Font colour* — has a swatch, which opens the
colour picker, and beside it its code: what it is drawn with, `#rrggbb`, or `#rrggbbaa` when it is not
opaque. Type or paste a code there:

| Code | Example | Sets |
|---|---|---|
| a hex code, with or without its `#`, in either case | `#1a73e8`, `1A73E8`, `#17e` | the colour, its opacity kept |
| a hex code with its opacity | `#1a73e880`, `#17e8` | the colour and its opacity: 50 % for `80` |
| `rgb()` or `rgba()` | `rgb(26, 115, 232)`, `rgba(26, 115, 232, 0.5)` | the colour; with `rgba()`, its opacity too |

A code pasted is set at once; one typed, with ++enter++ or when you leave the box. A code that is no
colour, such as `#12`, marks the box red and sets nothing. The × after the code takes the colour back to
the notation's.

1. Select "Web shop", and open *Properties › Appearance*.
2. Paste `#ffd6e0` into the code beside *Fill colour*: the box is drawn pink.
3. Type `#ffd6e080` there, and press ++enter++: *Fill opacity* is 50 %.

## Styles {#styles}

A style is a look with a name, such as "Strategic" or "To retire", kept in the model for its diagrams to share.
A placement, a figure or a line given a style is drawn with its values wherever it sets none of its own, and
follows the style as it changes: change "Strategic" once, and everything given it, in every view, is drawn so.
A style has a look for every presentation and, where an audience sees it otherwise, a look for that
presentation, so each presentation has its complete set. Styles are kept in style sets, which the model uses;
they are saved with it, and changed in [*File › Settings… › Styles*](settings.md#styles-tab).

*Style*, the Appearance tab's first row, lists what the selected can be given:

| Choice | Draws the selected with |
|---|---|
| **None** | its own look over its notation's: the default |
| a style, under its style set's name | the style's look for the presentation chosen, then its look for every presentation, where its own look sets none |
| *‹name›’s look*, for the placements of one element | the element's [own look](#element-look), the same way |

Picking a style takes the selected's own values for what the style gives away, so that it shows; the × after
the list takes the style away. Beside it, what can be done with the look:

| Button | Does |
|---|---|
| *Save as style…* | makes the look shown a new style and gives it to the selected; asks for its *Name*, its *Style set* — one of the model's, or *A new set*, named in *New set* (**Standard styles** for the first) — and *What it is for* (optional) |
| *Detach* | keeps the look the selected have, as their own, in every presentation, no longer following the style |
| *Save as ‹name›’s look* | for the placements of one element, for every presentation: makes the look shown the [element's own](#element-look) |
| *Manage styles…* | opens [*File › Settings… › Styles*](settings.md#styles-tab), at the style the selected are based on, where styles are changed, given a look for each presentation, renamed and deleted |

With a presentation chosen, a style can be given for that presentation alone, as the bar over the tab says
([Per presentation](#per-presentation)). The format painter gives the style with the look it copies. A copy
pasted into another model, which does not use the style set, takes what the style gives instead, for every
presentation and for each ([Copy and paste](canvas.md#copy-and-paste)).

1. Select "Web shop", and set *Fill colour* to a light yellow.
2. Choose *Save as style…*, type "Strategic" as its *Name*, and choose *Save*: *Style* now says **Strategic**.
3. Select "Payments", and in *Style* choose **Strategic**: it is drawn light yellow too.
4. Choose *Manage styles…*, set *Fill colour* to orange, and choose *Apply*: "Web shop" and "Payments" are
   both drawn orange.

## An element's own look {#element-look}

An element or a relationship can keep a look of its own — a style of its own, model data, kept for its
placements to take, beside its notation's. It is never drawn by itself: a placement is drawn as its type until
it is given the look, in *Style*: *‹name›’s look*. *Save as ‹name›’s look*, in the Style row of one of its
placements, keeps the look shown as its own for every presentation and gives it to that placement.

*‹name›’s look*, at the foot of the Appearance tab — *Its own look* for one without a name — shows and changes
it. Select a placement on the canvas, and it is under the placement's look; pick the element in the model tree,
and the Appearance tab has it alone. It is **folded**, and its title says how many of its looks are given:

| Preview | Is | Default |
|---|---|---|
| *Every presentation* | the element's look for everyone | **none** |
| a presentation, such as *Executive / C-Level* | its look for that audience, drawn there before its look for every presentation; **faded** while it has none. The one chosen now is marked *(chosen)* | **none**: as for every presentation |

Click a preview to open that look under them, with the [Appearance tab's fields](#appearance-tab): what it
does not set is drawn as its notation has it — for a presentation, as its look for every presentation has it
first. *Same as every presentation* takes a presentation's look away. *Delete ‹name›’s look…* deletes it whole,
after asking: its placements given it keep the look they have, in every presentation. The element's looks are
deleted with it, and *Duplicate* in the model tree copies them.

1. Select "Web shop", and set *Fill colour* to a dark green.
2. Choose *Save as Web shop’s look*. Place "Web shop" again from the model tree: the new placement is drawn as
   an application component.
3. Select it, and in *Style* choose *Web shop’s look*: it is drawn dark green.
4. Open *Web shop’s look* at the foot of the tab, click **Executive / C-Level**, and set its *Fill colour* to
   red. In the toolbar's *Presentation*, choose **Executive / C-Level**: both placements given its look are
   drawn red.

## Fill {#fill}

| Field | Values | Default |
|---|---|---|
| *Fill colour* | a colour | **the notation's** |
| *Gradient* | **None**, Top, Left, Right, Bottom: the side the fill shades from | **None** |
| *Fill opacity* | a percentage | **the notation's** |

1. Select "Gift wrapping".
2. Set *Fill colour* to orange, *Gradient* to **Top**, and *Fill opacity* to 60 %.

## Line {#line}

The line of a box is its border; of a relationship or a line from a figure, the line itself.

| Field | Values | Default |
|---|---|---|
| *Line colour* | a colour | **the notation's** |
| *Line width* | **Normal** (1), Medium (2), Heavy (3) | **Normal** |
| *Line opacity* | a percentage | **the notation's** |
| *Line style* | Solid, Dashed, Dotted | **the notation's**; for a line from a figure, Dashed |

1. Select the line from "Payments" to "Card payment".
2. Set *Line colour* to red, and *Line width* to **Medium**.

## Line ends {#line-ends}

A line from a note, a group or a shape ([Lines from figures](canvas.md#lines-from-figures)) has an end
of its own at each side: *Start arrowhead* and *End arrowhead*. A relationship's ends are its notation's,
and not set here.

| Field | Values | Default |
|---|---|---|
| *Start arrowhead*, *End arrowhead* | None, Open arrow, Filled arrow, Hollow arrow, Half arrow, Hollow diamond, Filled diamond, Dot | **None** |

1. Select a line from a note.
2. Set *End arrowhead* to **Filled arrow**, and *Line style* to **Solid**.

## Text on a line {#text-on-a-line}

For a line, *Text position* is where its name or text sits along it: **Near its source**, **At its
middle** or **Near its target**. The default is the notation's, else its middle. Dragging the text moves
it off the line; *Move name back to its place* undoes that.

1. Switch *Relationship names* on above the canvas, and select a named relationship's line.
2. In *Text position*, choose **Near its target**.

## Icon colour {#icon-colour}

*Icon colour* sets the colour of the glyph an element is drawn with (ArchiMate's small icon in the top
right corner, or the lines of the whole figure when it is drawn as its icon, which is
[filled in](#figure-tab) with its fill colour). Default: **the notation's**.

1. Select "Customer".
2. Set *Icon colour* to blue: the actor glyph is drawn blue.

## Text in a box {#text-in-a-box}

| Field | Values | Default |
|---|---|---|
| *Text alignment* | Left, Centre, Right | **the notation's** |
| *Text position* | Top, Middle, Bottom; for an element drawn as its icon, *Under the icon* first | **the notation's**; for an element drawn as its icon, **Under the icon**, unless its notation draws the type as its icon and says another |

An element with something nested inside keeps its name at the top, above what is inside. An element drawn
as its icon has its name under the icon, outside its box, unless *Top*, *Middle* or *Bottom* puts it over
the icon ([Figure tab](#figure-tab)).

A hexagon and an ellipse are narrow at the top and at the bottom. There, *Top* and *Bottom* put a long name
as near to that edge as its lines fit inside the outline.

1. Select "Place order".
2. In *Text alignment*, choose Left; in *Text position*, Top.

## Font {#font}

| Field | Values | Default |
|---|---|---|
| *Font* | a name: Arial, Helvetica, Verdana, Tahoma, Trebuchet MS, Segoe UI, Lucida Grande, Georgia, Times New Roman, Courier New, or any other typed; a size; **B**, *I* and U for bold, italic and underline | **the notation's** |
| *Font colour* | a colour | **the notation's** |

The font's × takes name, size and style back at once. *Reset all*, under the fields, takes back every
value set in the tab. A name renamed in place is typed in its own font.

1. Select "Web shop".
2. In *Font*, choose Georgia, size 14, and **B**.
3. Choose *Reset all*.

## Format painter {#format-painter}

The format painter, 🖌 in the canvas toolbar, copies a look from one thing to others.

| State | The brush |
|---|---|
| **off** | the canvas selects as usual |
| pick | click what to copy the look of |
| paint | click each thing to give the look to, one undoable step each |

++esc++, or the brush again, puts it down. With a presentation chosen, it copies and gives the look for
that presentation. A [style](#styles) the look is given goes with it; an element's [own look](#element-look)
goes to that element's placements only, and to others as its colours. A [highlight](#highlight) is not a look:
the brush neither copies one nor takes one away.

1. Click 🖌 (*Format painter*) in the canvas toolbar.
2. Click "Web shop", whose look you set.
3. Click "Payments", then "Card payment": both take it.
4. Press ++esc++.

## Notation only {#notation-only}

*Notation only* — a box and a paint drop above the canvas, struck through while it is on — draws every element and relationship as
its notation does, leaving out the colours, fonts and lines set in the view, the styles they are given and
their own looks. It is **off** by default, remembered in this browser.
It changes nothing in the model. While it is on, the Appearance tab says so, and what you set there is
kept but not drawn. A [highlight](#highlight) is drawn over the notation while the annotations are shown. A model converted from Archi, or an ArchiMate Exchange file, keeps its diagrams'
colours and fonts: *Notation only* shows it as the notation draws it.

1. Click *Notation only*: the colours set on "Web shop" are not drawn.
2. Click it again: they are back.

## Figure tab {#figure-tab}

*Figure* draws an element in another of the figures its notation offers. Each is a preview to pick; the
notation's own is marked *(notation)*.

| Figure | Draws the element as |
|---|---|
| *Shape with icon* | its shape, with its icon as a badge (ArchiMate's box with the glyph in the corner) |
| *Icon* | its icon over its whole box, filled in with its fill colour, its name under it |
| *Shape only* | its shape, without the icon |
| the notation's alternatives | other figures the notation defines for the type, such as a banded box or a 3D box |

Picking the notation's takes the placement's own figure away. An element drawn with a picture in place of
the notation's glyph (the Image tab: its own picture as the figure or the badge, or its element's picture
as the badge) has none of these marked, and gets the glyph back when one is picked here.

Drawn as its icon, an element is its notation's glyph filled in as its box would be: what the glyph
encloses — an actor's head, an application component's body — takes its [fill](#fill), the notation's or
its own *Fill colour*, *Gradient* and *Fill opacity*. The glyph's lines take its
[*Icon colour*](#icon-colour). A picture in place of the glyph is drawn as it is.

The icon fills the element's whole box. The notation's glyph is drawn without the room it leaves around
its figure: an actor from the ends of its arms across, and from the top of its head down. Picking *Icon* — or drawing a picture as the figure from the Image tab — gives the box the
icon's proportions: the largest box in them that fits in the box it had, about its centre, as tall as it
was for an icon narrower than the box. A picture not loaded yet makes it the square that fits. The icon is
stretched to whatever shape the box is given after, so resizing the element resizes the icon with it; a
picture drawn as the figure is stretched so too. Picking one of the other figures gives the element its
default size again, and [*Default size*](canvas.md#sizes) makes an element drawn as its icon as tall as
its type's default box, in the icon's proportions. The figure and the size are one step to undo.

The glyph's lines keep their width however the icon is stretched or resized: each is as wide as in the
glyph drawn at its type's default height, and grows with the zoom alone. ArchiMate's glyphs draw every
outline as a line. What a glyph fills, such as a goal's centre, or an outline it draws as a filled shape, is
stretched with the rest.

Under the figures, *Text alignment* and *Text position*, the Appearance tab's own, say where its name goes:

| *Text position* | The name |
|---|---|
| **Under the icon** | under the box, outside it, on up to three lines, as wide as the box, or as a default box where the box is narrower; *Text alignment* sets it from the box's left edge, centred under it, or to its right edge |
| *Top*, *Middle*, *Bottom* | over the icon, inside the box: from its top, in its middle, at its bottom |

A name under the icon is not part of the element's box: a click on the name does not select the element,
and a view saved as a picture takes it in.

1. Select "Customer", and open *Properties › Figure*.
2. Pick *Icon*: "Customer" is drawn as the actor figure over all of its box, which keeps its height and
   is now about half as wide as it is tall, its head in the actor's yellow, its name under it.
3. Under the figures, in *Text position*, choose *Top*: the name is over the actor, at its top. Choose
   *Under the icon*: it is under it again.
4. In *Appearance*, set *Fill colour* to a light green: the head is green.
5. In *Figure*, pick *Shape with icon*: "Customer" is a box again, at its default size.

## Label tab {#label-tab}

*Label* says what an element's label says, in place of its name alone: a label expression, typed in its
box, with *Shows* under it, the label as the first selected element draws it. Empty, the label is the
element's name (`{name}`), or what its notation or the presentation says. What cannot be read is listed
under the box, and drawn as written so the mistake shows. *Back to the notation's* takes the expression
away; *What it can say* lists the placeholders.

With a presentation chosen in the toolbar, the expression is for that presentation alone, unless *The
same in every presentation* is ticked; with none chosen, it is for every presentation. Renaming in place
still renames the element.

1. Select "Web shop", and open *Properties › Label*.
2. Type the expression below, and click outside the box.
3. *Shows* reads "Web shop" and, under it, "Owner: Shop team".

```text title="Label expression"
{name}
Owner: {^am4:associatedWith/skos:prefLabel}
```

## Label expressions {#label-expressions}

A label expression is text, drawn as it is, but for its placeholders between braces. Each line of it is a
line of the label, and a line whose placeholders all come to nothing is left out, so a line can be there
only when the element has what it shows.

| Placeholder | Shows |
|---|---|
| `{name}` | the element's name for the presentation chosen (its *Names by presentation* name, else its own) |
| `{type}` | the name of its type |
| `{skos:prefLabel}` | its own name, whatever the presentation |
| `{prefix:local}` | the values of that property, by its prefixed name: a literal as it is, a resource by its name, several joined by commas, at most **20** (then "…") |
| `{<https://…>}` | the same, the property by its full IRI |
| `{a/b}` | a path: `b` of each value of `a` |
| `{^a}` | `a` followed backwards: what has the element as its value |
| `{{` and `}}` | a brace |

The prefixes are those of the loaded vocabularies and the model's own. The expression is saved on the
placement's style (`arch-vis:LabelExpression`).

```text title="Label expression"
{name}
«{type}»
```

```text title="Label expression"
{name}
Realizes: {am4:realizes}
Served by: {^am4:serves/skos:prefLabel}
```

```text title="Label expression"
{{{name}}}
{<https://meta.linked.archi/archimate4/onto#realizes>}
```

On "Web shop" in the example, the second reads "Web shop", "Realizes: Online ordering" and "Served by:
Card payment"; the third, "{Web shop}" and "Online ordering".

## Image tab {#image-tab}

*Image* puts a picture in an element or a figure.

| Field | Values | Default |
|---|---|---|
| *Address* | an `https://` URL, or a `data:image/…` URI | **none** |
| *Choose file…* | a picture file of up to **200 KB**, kept in the model as a `data:` URI; a larger one is refused, to be linked by its address instead | |
| *Draw it* | **inside the figure**; *as the figure, its name under it*: the picture in place of the whole figure; *in the badge, in place of its type's glyph*: the picture in the corner where the glyph is, the figure kept. For an element only | **inside the figure** |
| *Position* | where it is drawn inside the figure: Top left, Top centre, Top right, Middle left, Centre, Middle right, Bottom left, Bottom centre, Bottom right, Fill | **Top left** |
| *Use its element's own picture* | for an element with a picture of its own here and one of its element's: gives up its own, its element's then drawn where its own was ([below](#element-picture)) | |
| *Pictures in this model* | every picture an element or a figure of the model already has, as thumbnails: click one to give it to what is selected | |
| *Remove image* | takes the picture away | |
| *Pictures by presentation* | at the foot of the tab, **folded**: the element's own picture for every presentation and for each — model data, not the placement's ([below](#element-picture)). For an element only | |
| *Its picture by presentation* | at the foot of the tab, **folded**: a figure's picture for one presentation alone ([below](#figure-look)). For a figure only | |

At a corner, a side or the centre, the picture is drawn at its own size, made smaller to fit; *Fill*
fills the box. A [picture put on the diagram](canvas.md#pictures) is a shape with no fill and no outline that
its picture fills. Inside the figure, it is drawn over its fill and under its text and glyph. A picture given
by its address is linked, not copied into the model, and fetched where the view is drawn; the desktop app
draws `https:` and `data:` pictures only.

1. Select "Payments", and open *Properties › Image*.
2. In *Address*, paste an `https://` address of a logo.
3. In *Position*, choose **Centre**.

### An element's own picture {#element-picture}

An element may have a picture of its own, for every presentation and for each: model data, shown in every
view. It is given in *Pictures by presentation*, at the foot of the Image tab — of an element selected on
the canvas or picked in the model tree, which has an Image tab for it. *Pictures by presentation* shows
when the loaded metamodels define presentation contexts, and is **folded**: its title says how many of its
pictures are given (*Pictures by presentation 1 of 6 set*); click it to open it. It stays as you leave
it, from one element to the next, until la-gram is opened again.

| Field | Values | Default |
|---|---|---|
| *Every presentation* | its picture wherever no presentation's own is given: an `https://` address, or *Choose file…* (up to 200 KB) | **none** |
| a presentation, such as *Executive / C-Level* | its picture while that presentation is chosen; the one chosen now is marked *(chosen)* | **none**: its picture for every presentation |

A picture for an audience is an `arch:altVisNotation` to a `schema:ImageObject` with its address and its
presentation context; the picture for every presentation is the element's `arch:prefVisNotation`. Each of its placements draws its picture for the presentation chosen, else its picture for every
presentation, without anything set in the Image tab:

| The element drawn as | Its picture |
|---|---|
| a box (*Shape with icon*, *Shape only*) | inside the box, at the placement's *Position* (**Top left**); the badge keeps its type's glyph |
| its icon (*Icon*) | the icon itself, its name under it |

When the placement has no picture of its own, the Image tab's preview shows the element's, marked *Its
element's own picture*, and *Draw it* places it: **inside the figure**, *as the figure, its name under it*,
or *in the badge, in place of its type's glyph*. A badge or a figure drawn from the element's picture
follows it: give the element another picture, or choose another presentation, and the drawing shows that
one. A picture of the placement's own comes first, inside the box or as its icon.

1. Select "Web shop", open *Properties › Image*, and click *Pictures by presentation* at its foot to open
   it. Give **Executive / C-Level** an `https://` address of a picture.
2. In the toolbar's *Presentation*, choose **Executive / C-Level**: the picture is drawn inside "Web
   shop", at its top left, and the badge is still the application component's glyph.
3. In *Properties › Image*, under *Draw it*, choose *in the badge, in place of its type's glyph*: the
   picture takes the glyph's place in the corner.
4. Choose **Developer / Engineering**: "Web shop" has its glyph again, and no picture.

## Per presentation {#per-presentation}

With a presentation chosen in the toolbar's *Presentation*, the Appearance, Figure and Image tabs set the
look of an element's placement or a relationship's line for that presentation alone. A bar over them says
which: *For Executive / C-Level — the presentation chosen now*, with **The same in every presentation** to
tick, which the three tabs share. With none chosen, they say *For every presentation*, and set the look for
every one. A figure and a line from a note have [their look by presentation](#figure-look) at the foot of
the tab instead.

Set for every presentation while the one chosen has a look of its own, the Appearance tab says so: *For
Executive / C-Level, the presentation chosen, it has a look of its own*. What that look sets is drawn there
in place of the values in the tab; **Edit it** goes to it.

A look for one presentation is a style of the placement's for that presentation, drawn over its style for
every one. The format painter copies and gives the look for the presentation chosen, and the model tree
shows an element's own picture for it as the row's icon. A [style](#styles), and an element's
[own look](#element-look), have a look for each presentation too: a placement given one is drawn, in that
presentation, with that look first.

What a placement is drawn with, value by value, in the presentation chosen — the first that sets it:

1. its look for that presentation, then the style that look is given: the style's look for that
   presentation, then its look for every presentation;
2. its look for every presentation, then the style that look is given, the same way;
3. its notation's look.

1. In the toolbar's *Presentation*, choose **Executive / C-Level**.
2. Select "Web shop", and in *Image* give it a picture, *as the figure, its name under it*.
3. Choose **Developer / Engineering**: "Web shop" is drawn as before. Choose **Executive / C-Level**
   again: the picture is its figure.

### A figure's look by presentation {#figure-look}

A group, a note, a shape, a reference to a view and a line from a note are drawing, not the model's. Their
Appearance tab sets their look for every presentation, whichever is chosen, with no box to tick. Their look
for one presentation is at the foot of the tab, in **Its look by presentation**, folded as an element's
[own look](#element-look) is: a preview for every presentation and for each, the one chosen marked
*(chosen)*, one not given faded. Click one to set it underneath; **Same as every presentation** takes that
presentation's look away. Where the presentation chosen has a look of its own, the tab says so, and **Edit
it** opens it.

A figure's picture is the same: the Image tab gives its picture for every presentation, and **Its picture by
presentation**, at the foot of the tab, one for a presentation alone, drawn there in its place.

1. Choose **Executive / C-Level**, select a note, and set its *Fill colour* to yellow: it is yellow in every
   presentation.
2. Open *Its look by presentation*, click *Executive / C-Level*, and set its *Fill colour* to blue: the note
   is blue, and the tab says that executives have a look of their own.
3. Choose **Developer / Engineering**: the note is yellow.

## A highlight {#highlight}

A highlight is a look an [annotation overlay](canvas.md#highlights) lays over an element's box, a relationship's
line, a figure or a line from one, drawn only while the annotations are shown, the same in every presentation.
With one of the diagram's selected, the bar over the Appearance, Figure and Image tabs has **Highlight in
Annotations** — the overlay's name — ticked while it is highlighted. Tick it to highlight what is selected, as
*Highlight* in the right-click menu does; untick it to take the highlight away.

In a model with [several overlays](canvas.md#several-overlays), a list beside the box names the overlay, because each
one can highlight the same thing. It opens on the overlay whose highlight *Remove highlight* would take away: the one
that *Draw in* names, if it highlights what is selected, else the one on top. Choose another overlay in the list to
see, change, give or take away its highlight. If that overlay is hidden, it is shown.

While it is highlighted, the Appearance tab sets the highlight, and says *A highlight in Annotations*: each value
set is the highlight's, a field left empty is what it is drawn with under the highlight, and *Reset all* takes the
highlight away. A highlight sets no figure and no picture: the Figure and Image tabs say so. **Edit its own
look**, beside the box, sets the look under the highlight instead; **Edit the highlight** goes back. An annotation
has no such box: its own look is the overlay's.

A highlight may take one of the model's [styles](#styles), in its *Style* row: picked, the highlight is drawn in that style,
and follows it as it changes; a value set in the tab is drawn over it. *Save as style…* makes the highlight's look
a style of the model's, a yellow *Marker* say, for other highlights to take; *Detach* keeps the look and lets the
style go. A highlight takes a style of a style set, not an element's own look.

1. Select "Web shop", and in *Appearance* tick *Highlight in Annotations*: it turns pale red with a red outline.
2. Set *Line width* to **Heavy**: "Web shop" is drawn so while the annotations are shown.
3. Click *Edit its own look*, and set *Fill colour*: that is "Web shop"'s own, drawn under the highlight.
4. Click *Edit the highlight*, set *Fill colour* to yellow, and *Save as style…* as *Marker*. Select "Customer",
   tick *Highlight in Annotations*, and pick *Marker* in *Style*: both are marked alike.
5. Untick *Highlight in Annotations*: "Customer" is drawn in its own look.

## Several at once {#several-at-once}

With several selected, the Appearance, Label, Figure and Image tabs set the look of all of them, and say
so: *Changes apply to the 3 selected.* A change is one undoable step for all of them.

1. Select "Customer", then ++shift++-click "Shop team" and "Place order".
2. In *Appearance*, set *Fill colour*: the three change together.
