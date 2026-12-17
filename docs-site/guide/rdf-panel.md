---
title: The RDF panel
description: The RDF panel in la-gram, which shows the live model as Turtle or another RDF format, with or without diagram geometry and provenance, for the view, the selection or the model.
---
# The RDF panel

{ } *RDF*, in the toolbar, shows the RDF panel, with the model as RDF, live: written as *Save* would write it,
by the same serializer, so what you read here is what goes into a file or into Git. At first it is at the right
edge of the workspace, and hidden ([`?rdf=1`](../reference/url-parameters.md) shows it at the start); like any
panel, it can be docked elsewhere or floated ([Docking](index.md#docking)), and la-gram keeps it where you leave it,
shown or hidden. It does no work while it is hidden.

The selected concepts' statements are highlighted, and the first is scrolled into view. Click a block of
statements to select its subject.

<figure markdown="span">
  ![The RDF panel: on its header's first row the format Turtle, geometry and provenance ticked, search, Copy and close, and on its second Download; the scope View, the view's name, 8 elements, 8 relationships and 199 triples; then the Turtle, its prefixes first.](../assets/screenshots/guide/rdf-panel/rdf-panel.png)
  <figcaption>The RDF panel showing the example's diagram view as Turtle.</figcaption>
</figure>

Its tab, *RDF*, has ⤢ and ⧉ at the right end of its row ([Tabs](index.md#bottom-tabs)). The header keeps × at
the right end of its first row; the controls before it take a second row, or a third, when the panel is narrower
than they are. In a narrow window, where the panel lies over the workspace
([Side panels](index.md#narrow-side-panels)), the header has *RDF* and ⤢ too, at the first row's two ends.

## Format {#format}

The format selector, at the left of the panel's header, picks how the RDF is written:

| Format | Writes |
|---|---|
| **Turtle** (the default) | the model in one graph |
| TriG (graph per layer) | four graphs: the model resource, its semantics (elements, relationships, views), its diagram geometry and its provenance |
| JSON-LD | JSON-LD, with the graphs |
| N-Quads | one statement per line, with its graph |
| N-Triples | one statement per line |
| RDF/XML | RDF/XML |

The format is this panel's own, for the session: it starts as Turtle each time, whatever *File › Save
as* last wrote.

1. Click { } *RDF* in the toolbar.
2. Choose **N-Triples** in the panel's format selector: one statement a line.

## Geometry {#geometry}

*geometry*, ticked by default, includes the diagram geometry: the `arch-vis:` nodes, links, bounds and
routes of the views. Unticked, the panel shows the model's semantics alone, as *File › Save as › Turtle
without diagram geometry* writes it. It is this panel's own setting, for the session.

1. Tick off *geometry*.
2. The `arch-vis:ArchNode` and `arch-vis:Link` blocks go; the elements and relationships stay.

## Provenance {#provenance}

*provenance*, ticked by default, includes how the model came to be: the `prov:` statements — which editing
activity last changed each concept, and when ([Last changed](properties.md#last-changed)) — the
activities, la-gram and the people, and a converted model's conversion run. Unticked, they are left out of
the panel and of what *Download* writes; *Created* and *Modified* stay with each concept. It is this
panel's own setting, for the session.

1. Change an element, and open the RDF panel on *Model*.
2. Tick off *provenance*: the `mg:provenance` graph, in TriG, and every `prov:` statement go.

## Scope {#scope}

*What to show*, under the header, chooses what is written. The choice is remembered in this browser.

| *What to show* | Writes |
|---|---|
| **View** (the default) | the open view: the view, the concepts it shows, and its diagram |
| Selection | the selected concepts, and how the open view draws them |
| Model | the whole model, exactly as *Save* writes it |

Beside it, the counts: the view's name, its elements, relationships and triples (*8 elements, 8
relationships, 199 triples* for the example's diagram); for the model, its views too.

1. Choose **Selection** in *What to show*.
2. Click "Gift wrapping" on the canvas: the panel writes what the model says of it, and its placement.

## Search {#search}

🔍, in the panel's header, or ++ctrl+f++ (++cmd+f++ on a Mac) in the panel, opens a find bar under the
header. Type to search the text the panel shows: every match is highlighted in yellow, and the current
one in orange, scrolled into view.

| In the find bar | Does |
|---|---|
| *Aa* | matches case: off at first, so "order" finds "Order" too |
| *1 of 12* | the current match, and how many there are; *No matches* when none |
| ↓ or ++enter++ | the next match; after the last, the first |
| ↑ or ++shift+enter++ | the previous match |
| × or ++esc++ | closes the bar and its highlights |

It searches the text as written, in the format chosen: `skos:prefLabel` finds the names in Turtle, not in
RDF/XML, where they are written otherwise. When the text changes — the model, *What to show*, the format,
*geometry* or *provenance* — it is searched again. A whole model [too large to show](#large-models) is not
searched: the bar says *Too large to show, so not searched*.

1. With *What to show* at **View**, press 🔍 and type `prefLabel`.
2. Each element's name is highlighted; press ++enter++ to go from one to the next.

## Copy and download {#copy-and-download}

| Button | Does |
|---|---|
| 🔍 | opens the [search](#search) of the panel's text, and closes it |
| *Copy* | copies what the panel shows to the clipboard; it says *Copied* |
| *Download* | saves it as a file: for *Model*, as *Save* does, in the panel's format, without geometry when *geometry* is off; for *View* and *Selection*, what the panel shows |
| ⤢ / ⤡ | in a narrow window, maximizes the panel over the workspace, and restores it (or ++esc++); otherwise those at the right end of its row of tabs do |
| × | hides the panel, as { } *RDF* does |

1. With *What to show* at **Model** and the format **TriG (graph per layer)**, choose *Download*.
2. The model is saved as `Acme-online-shop.trig`.

## Large models {#large-models}

A view or a selection is small enough to show and highlight on any model; a whole model may not be. Past
1.5 million characters, the panel shows the model's size instead of its text, and does not write it
again on every change:

!!! example "A large model, at *Model*"

    *The whole model is 2.4 MB of Turtle — too large to show here. Copy or download it, or show the open
    view or the selection.*, for a model of 2.4 million characters as Turtle; the size and the format
    are the model's.

*Copy* and *Download* still work: they write the model as it is at that moment.
