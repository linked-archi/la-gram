# Requirements: ArchiMate exchange — line ends, folders, export

In la-gram's specification: the line ends are Req 13.8 (AX-2–AX-5) and 13.9 (AX-7), done 2026-11-30; the folders
13.10, done 2026-12-01; the export 13.11–13.17, done 2026-12-01, with Req 13 renamed *Import, and the ArchiMate
exchange export*. The converter's documentation has AX-6.

## Line ends

**AX-1. Which lines.** Every connection in an exchange file between two nodes: elements, groups, notes, view
references. An end on another connection is placed as it is now: the route stops at the last bend, and the canvas
docks that end onto the line.

**AX-2. The reference point.** Each end has one:

- for a connection with bends, the bend next to that end;
- for one with none, on each axis, the middle of what the two nodes' bounds share there. Where they do not
  overlap on an axis, it is the middle of the gap between them.

The middle is halved as whole numbers are, toward zero.

**AX-3. The end.** On the node's bounds, by where its reference point lies:

| The reference point lies | The end |
|---|---|
| beside the node: within its top-to-bottom range, left or right of it | on the facing side, at the point's height: the line leaves horizontally |
| above or below it: within its left-to-right range | on the facing side, at the point's x: the line leaves vertically |
| diagonally off it | at the nearest corner |
| inside it | on each axis: the near side, or the middle where the point is at the centre |

A range includes its left or top edge and excludes its right or bottom edge. For a connection with no bends
between nodes that overlap on one axis, the result is one straight horizontal or vertical line through the middle
of the overlap.

**AX-4. Where no ends are written.** A connection with no bends between nodes whose bounds overlap on both axes
(one holds the other, or they overlap) is written as it is now: no route.

**AX-5. Written as the route.** The route is start, bends, end (`arch-vis:points`), whether la-gram imports the
file or the converter converts it. A file imported and the same file converted hold the same routes. Where only
one end is a node (AX-1), only that end is written.

**AX-6. The converter's option.** `--emit-line-ends`, on by default. `--no-emit-line-ends` writes the bends
only, as the converter did before.

**AX-7. Drawn.** A route's first or last point is drawn by where it lies:

- on its element's outline: the end, drawn where it is (as now);
- on its element's bounding box but off its outline (a cut or rounded corner, an ellipse, a junction): the end,
  drawn where its segment, carried on into the element, meets the outline, keeping the segment's direction;
- anywhere else, inside the element included: a bend (as now).

This applies to every stored route, whatever wrote it.

**AX-8. Views drawn in la-gram are unchanged.** la-gram writes a route's ends on the outline, so AX-7 draws them
as before. Its SVG and PNG exports of such a view are the same as before.

## Folders

**AX-9. What is imported.** The file's `<organizations>`: each item with a `<label>` is a folder named by its
first label, nested as in the file. Each item that names an element, a relationship or a view puts that concept
in the folder.

**AX-10. Written as the converter writes them.** For each folder:

- the folder is `{ns}folder/{path}`: the labels from the top folder down, each lower-cased with every run of
  other characters as `-`, joined with `--`;
- an `arch:Folder` with a `schema:name`, its path as `skos:notation`, and `dcterms:isPartOf` its parent folder,
  or the model at the top;
- one `schema:itemListElement` entry per member, `{folder}/item/{digest}`: its `schema:position` (from 1,
  subfolders first, then the members in file order) and its `schema:item`;
- each member's `dcterms:isPartOf` is its folder.

A member listed twice in one folder is listed once, at its first position. A file imported and the same file
converted hold the same folder triples.

**AX-11. Shown.** The model tree shows the folders as it shows a converted model's (Req 10.10).

## Export

**AX-12. Where.** *File › Export ArchiMate exchange…*, after *Import ArchiMate exchange…*, writes the model as an
ArchiMate Model Exchange File (3.x), named after the model (`{model}.xml`). In the browser it is a download, in
the desktop app a file. Available for a model that conforms to ArchiMate 3.2; for any other model it is greyed
out and says why (*Only an ArchiMate 3.2 model can be exported in the exchange format.*).

**AX-13. What it holds.** Everything the import reads (Req 13.1–13.9):

- the model's names, documentation and properties;
- elements and relationships with:
  - their names (each language la-gram holds), documentation and properties;
  - relationships to relationships;
  - an access's kind as its `accessType`, *Write* too: the 3.0 schema defaults an absent one to *Write*, the 3.1 to
    *Access*;
  - a directed association as `isDirected="true"`;
  - junctions as `AndJunction` and `OrJunction`;
- one property definition per property identifier, or per name where a property has none;
- the folders, as `<organizations>`;
- the views, with:
  - their viewpoints and properties;
  - their nodes, nested as drawn, in drawing order (Req 22.11), with absolute bounds in whole units: elements,
    groups (`Container`), notes (`Label`), view references (`Label` with a `viewRef`);
  - their connections (`Relationship`, or `Line` for one standing for no relationship, with what it says as its
    `<label>`), with their bendpoints;
  - each node's and connection's style: fill and line colours with their alpha, line width, font.

**AX-14. Bendpoints, not ends.** A connection's bendpoints are its route without its ends: a first or last point
inside or on its node's bounds, within 3 units — or, where the line ends on another line, on that line's route — is
an end and is left out. A route la-gram drew therefore exports the bends the
modeller placed, and a file imported and exported keeps its own bendpoints.

**AX-15. Identifiers.** Each element, relationship, view, node and connection is identified by the last part of
its IRI — a node's and a line's without `node-` or `link-` — where that is a valid XML identifier, so an imported
file exports with its own identifiers. Otherwise `id-` comes before that part, and `_` stands for each character an
identifier cannot hold. Every identifier is unique in the file: one taken gets `-2`, `-3`… The concepts and views take
theirs first.

**AX-16. Left out, and said.** What the format cannot hold is left out and counted in the message: concepts of
types ArchiMate 3.2 does not have, the relationships that end on them, and lines or placements that need them;
shapes; catalog and matrix views; a viewpoint ArchiMate 3.2 does not have; a concept's specialization, the concept
written as the most specific ArchiMate 3.2 type above its class (since 2026-12-09:
`.agents/tasks/archimate4-exchange/profiles.md`, gap X1). Other parts of a look are not written
(a gradient, text alignment, a picture, a moved relationship name, a look per presentation). A view drawn left of or
above its origin is moved, whole: the schema's coordinates are not negative.

**AX-17. Said.** *Exported 120 elements, 340 relationships and 12 views to shop.xml.* When something was left
out, the counts follow: *Left out: 3 elements of types the exchange format does not have.*

**AX-18. Read back.**

- A file imported, exported and imported again holds the same triples as after the first import.
- The exported file holds the same model as the original: every element, relationship, property, folder, view,
  node, bendpoint and style, under its own identifiers.
- A model made in la-gram, exported and imported, has the same concepts, folders, views and look. Its IRIs are
  then minted from the identifiers (AX-15), and it is exported again as the same file.
- Where the import kept a place for what it left out (AX-10), a folder's positions close up: the file has no such
  element.

**AX-19. What the import reads for the export.** Every `<name>` and `<documentation>` of the model, a concept and a
view, each in its own language — the first in each; the model's documentation and properties; a view's
documentation; a `Line`'s `<label>`; a relationship type spelt with *Relationship* after it, as that type.

**AX-20. Viewpoints by the format's names.** A view's `viewpoint` is ArchiMate 3.2's viewpoint of that name, as the
converter resolves it (its letters and digits, any case, *Viewpoint* after them or not); the export writes the
format's name back. A name 3.2 has no viewpoint of gives none.

**AX-21. An influence's strength.** A relationship's `modifier` (3.0 and 3.1: an influence's strength, `+`, `++`,
`-`, `--` or any text) is `am:influenceStrength` on it, plain text, trimmed, as the converter writes it; exported back
as `modifier`. Added 2026-12-09.

**AX-22. A line's ends where the file gives them.** A connection's `<sourceAttachment>` and `<targetAttachment>`
(3.1) are its route's first and last points, in place of those AX-2 and AX-3 work out from its bends. The export
writes a route's end as an attachment where it is not the end its bends give — where the import, reading the file
without it, would put another — so a file imported, exported and imported again keeps its ends (AX-18), and a file
whose ends its bends give is written as before. Added 2026-12-09.
