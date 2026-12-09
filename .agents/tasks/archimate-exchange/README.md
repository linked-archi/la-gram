# ArchiMate exchange: line ends, folders, and export

Line ends were implemented on 2026-11-30. Folder import and export were implemented on 2026-12-01.
[Opening an export in Archi](tasks.md#acceptance-by-hand) still needs a manual check.
On 2026-12-09 the import and export were given an influence's strength (`modifier`) and a line's ends where the
file gives them (`sourceAttachment`, `targetAttachment`): AX-21 and AX-22.

## Goal

Three parts, in this order:

1. **Line ends.** A diagram read from an ArchiMate exchange file, whether imported in la-gram or converted by
   the Linked.Archi converter, draws each line where the file's author saw it. The bends were already right. The
   ends were not: a line left its element aimed at the element's centre, often slanted, where the author saw it
   leave straight across or straight up or down.
2. **Folders.** The import brings the file's folders (its `<organizations>`), as the converter does.
3. **Export.** la-gram writes a model as an ArchiMate exchange file: everything the import reads, tested by
   reading it back.

## Why the line ends differ

An exchange file gives a line's bends, never its ends. The tool that wrote the file works the ends out when it
draws. Archi writes most of the files read here, and by default its *orthogonal anchors* setting is on (along with
rounded bends and line jumps). Neither its own `.archimate` file nor the exchange file records that setting. With
it on, an end is placed by its neighbouring point: the nearest bend, or for a line with no bends, the middle of
what the two elements' bounds share (requirements, AX-2 and AX-3).

Before this work, the import and converter produced different routes:

- the converter writes the bends only;
- la-gram's import writes ends aimed from the centre (`clipToRect`, `archimate-importer.ts`), and none for a line
  with no bends;
- the canvas aims a missing end at the centre (`drawnRoute`, `diagram-canvas.ts`).

On 2026-11-29, the orthogonal rule was checked on an Archi model kept outside the repository. All 33 lines on
the measured diagram matched Archi's picture, including straight lines between overlapping elements and a line
that ends on an element's corner.

## What was decided

Decision confirmed on 2026-11-30:

1. **The ends go into the data when it is imported or converted, rather than being computed when the line is
   drawn.** The route is written as start, bends, end. core-vis already reads a route's first and last points
   as its ends (`arch-vis:points`), so no new term is needed. Views drawn in la-gram stay as they are, because
   their routes already hold their ends. The canvas and its SVG and PNG exports use the stored route.
2. **The converter does it by default:** `--emit-line-ends`, turned off with `--no-emit-line-ends`, which writes
   the bends only, as before. That keeps the earlier output available for comparison.
3. **Folders are imported as the converter writes them**, so a file imported and the same file converted hold
   the same folders, as they already hold the same properties (Req 13.7).
4. **The export is complete and tested:** everything the import reads, checked by reading it back.
5. **Point names stay positional** (`{link}-point-{i}`, `{link}-points-{i}`), as the kernel's shared IRI layout
   names them. A re-conversion therefore numbers every route's points anew, two more per line.
6. [Rounded bends and line jumps](../line-curves-and-jumps/README.md) are a separate task.

## Costs accepted

- **Larger diffs.** A re-converted model has two more points per line, and the point names shift by one: a diff
  on nearly every line. Regenerated data (la-gram's converted test data, sample models) is changed apart from the
  code, so that it can be committed on its own.
- **Editing follows la-gram's rules.** Once in la-gram, a line is edited by la-gram's own rules. A right-angled
  route stays right-angled when an element moves (Req 4.6). Another route's ends are moved from where they are,
  not placed by the rule again.

## Not in this task

- **rdf2docs** reading a route's stored ends as ends. Until it does, an end on an octagon's cut corner gets a
  spur a few pixels long. That work belongs to its own repository, after this task.
- **core-vis wording.** `arch-vis:points` says a route's ends lie "on their nodes' outlines". An end on the
  bounding box, at a cut or rounded corner, strictly does not. The wording could be widened to "outline or
  bounding box": a meta change, then a kernel release.
- **Exporting a model of another metamodel.** The export covers ArchiMate 3.2 models only.

## Files

- [Requirements](requirements.md) for what la-gram and the converter do (AX-n).
- [Design](design.md) for the implementation and decisions (AX-DD-n).
- [Implementation record](tasks.md) for verification and remaining checks.
