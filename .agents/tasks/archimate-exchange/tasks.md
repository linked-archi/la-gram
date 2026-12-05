# Tasks: ArchiMate exchange — line ends, folders, export

Line ends, folder import and export are implemented. The [manual acceptance checks](#acceptance-by-hand)
and [follow-ups](#later) record what remains.

## Part 1: line ends — done 2026-11-30

- [x] `line-ends.ts`: `overlapReference`, `overlapsBoth`, `endOnBounds`, `lineEnds`, `routeWithEnds` (AX-2–AX-4) —
      *line-ends.test* (16): horizontal and vertical exits, the four corners, straight lines on either axis, a
      diagonal straight line, a bend inside the node, the edges of a range, halving toward zero, overlapping and
      nested nodes, an end on a line.
- [x] `archimate-importer.ts`: `routeWithEnds` instead of `clipToRect`; a connection with no bends gets its two
      ends; a connection to a connection keeps that end as before (AX-5) — *archimate-importer.test*
- [x] `diagram-canvas.ts`: `drawnRoute` carries an end on the bounding box along its segment to the outline
      (`ontoOutline`, AX-7); `onBoundsEdge` shared with `onOutline` — *connection-docking.test* (*a stored route*:
      an octagon's cut, its corner, an ellipse, a rounded corner, a two-point route; each fails without it; *a bend
      inside its shape* still passes)
- [x] Browser suite: the converter's output of the shared file opened, each line drawn from its stored ends —
      *workbench.spec* (*lines from an ArchiMate exchange file*)
- [x] Converter (`linked-archi-converters`):
      - `rdf/LineEnds.kt`, with *line-ends.test*'s cases — *LineEndsTest* (16);
      - `LinkedArchiEmitter` writes start, bends, end;
      - `--emit-line-ends`, negatable, default on; `ConverterConfig.emitLineEnds` (AX-6);
      - *ArchiMateLineEndsTest*: the shared file's routes, and `--no-emit-line-ends`'s; *ArchiMatePartIriTest*
        updated (indexes count the start);
      - `docs/converters/archimate.md`: the option, and *Diagram geometry*'s route;
      - `CHANGELOG.md`.
- [x] Parity: `converter-archimate/src/test/resources/line-ends.xml`, one case of each, neutral names. In la-gram
      as `src/__tests__/fixtures/converters/archimate-line-ends.xml` with its conversion (`archimate-line-ends.trig`,
      the converters at `9d98a11` and this change); la-gram's import of it holds the converter's routes —
      *archimate-importer.test* (*gives each connection the route the converter gives it*).
- [x] Regenerated data: none needed. `archimate-payment-platform.trig` draws no diagram; `archimate-figures.trig` is
      older output, kept as it is to test reading it. Sample models, when next regenerated, get the new routes.
- [x] Finish: `README.md`'s *Files* bullet; Req 13.8–13.9; design (*A stored route*, *An exchange file's line
      ends*, key design decision 63); the change log, a known limitation, *Queued next*; docs-site *Files, import
      and export* (*Line ends*); `npm run typecheck`, `npm test` (133 files, 2 267 tests), `npm run build`,
      `npm run test:browser` (108), `npm run docs:build` — 2026-11-30.
- [x] Acceptance on the real Archi model (outside the repository): converted, and imported directly, the measured
      diagram's 33 lines hold the routes that lie on Archi's own picture of it — both 33 of 33.

Not checked: the converters' documentation build (`mkdocs build --strict`) — the `mermaid2` plugin is not installed
here.

## Part 2: folders — done 2026-12-01

- [x] Kernel: `folderEntryIri(folder, member)` in `model-manager/folders.ts`, equal to the converters'
      `PartIri.listItem` — tested against two entries the converter wrote (the kernel's *folder-entries.test.ts*;
      KReq 4.15, KD-26). Kernel `0.1.5` repacked (`1f36746c…`), installed in la-gram and Metamodel Studio with
      their lockfiles and archives; the workspace by its message.
- [x] `parseArchiMateExchange` reads `<organizations>` as the converter's `ExchangeParser.parseFolders` does;
      `applyExchangeModel` writes the folders as its `LinkedArchiEmitter` does (AX-9, AX-10) —
      *archimate-importer.test*:
      - nesting, three deep;
      - a member listed twice;
      - a member in two folders;
      - views and relationships in folders;
      - a folder with no members;
      - two folders of one name side by side;
      - an element of a type the ontology lacks, its position kept;
      - an item with an empty label, and one with none;
      - ArchiMate 2.1's `organization` and `identifierref`.
- [x] Parity: `fixtures/converters/archimate-folders.xml`, one case of each, converted by the converter at
      `4ab17e9` (`--base https://example.org/la/ --model-id folders`); la-gram's import holds its 167 folder
      statements but for the 5 about the element it does not import — *archimate-importer.test*. The model trees
      of the file imported and of its conversion opened, the same but for that element — *exchange-folders.test*
      (the import needs the DOM's XML parser, which *converter-models.test*'s environment lacks).
- [x] Finish:
      - Req 13.10, key design decision 72, known limitation 6, Queued next (*Folders named in other scripts*);
      - `README.md`; docs-site: the import table's folders row, *Folders* under *Import ArchiMate exchange*, and the
        model tree's *Folders or types*;
      - the change log;
      - build.

Where it stopped (2026-12-01): part 2 done. The converter's choices are kept, odd ones too (key design decision
72): folders named only in other scripts collide, recorded for the converter first.

## Part 3: export — done 2026-12-01

- [x] `archimate-exporter.ts`: `readExchangeModel`, `writeArchiMateExchange` (AX-13–AX-17) —
      *archimate-exporter.test*, a case for each item of AX-13, and:
      - bendpoints without ends: a route drawn in la-gram, one with no ends, one ending on another line;
      - identifiers that are not XML identifiers (`id-3f2a9c`, `id-a_b`), and three that would clash (`x`, `x-2`, `x-3`);
      - what is left out — another metamodel's element, a relationship to it, its placement and line, core's
        *Depends On*, a shape, a catalog, a matrix, an ArchiMate 4.0 viewpoint — and the message's counts;
      - a view left of or above its origin, moved;
      - a name for an element with none; text escaped, characters XML has no place for left out;
      - the parts in the schema's order, the namespace and the schema's location.
- [x] Read back (AX-18) — *archimate-exchange-roundtrip.test*:
      - `fixtures/archimate-roundtrip.xml` (new: one of each, valid against the 3.1 schema), `archimate-line-ends.xml`,
        `archimate-payment-platform.xml`, imported, exported and imported again: the same statements (503, 304, 232);
      - `archimate-folders.xml`: the same, but two positions (the element left out; the two *Misc* folders);
      - the exported structure against the original's;
      - a model made in la-gram — names in two languages, custom properties, folders, a group, nested placements,
        two overlapping, a note, a line from it with its text, a reference, looks — exported, imported, exported:
        the same structure and the same file;
      - the converter's `archimate-payment-platform.trig`, `archimate-folders.trig` and `archimate-line-ends.trig`,
        the same.
- [x] The import reads what the export writes (AX-19): names and documentation in each language, the model's
      documentation and properties, a view's documentation, a `Line`'s label, `…Relationship` types; viewpoints by
      the converter's table (AX-20, a bug: the app's lookup never matched) — *archimate-importer.test*,
      *workbench.test*.
- [x] `mount-ui.ts` and the File menu: *Export ArchiMate exchange…*, greyed out with its title for another
      metamodel, the loader, the message (AX-12, AX-17) — *workbench.test*.
- [x] Browser suite: the entry greyed out, an import exported from the File menu as a download, the download
      imported: the same nodes and routes — *workbench.spec*.
- [x] Finish: `README.md`; Req 13 renamed, 13.11–13.17, 11.12–11.13; design (*The ArchiMate exchange export*, key
      design decision 73); the change log, the checklist, known limitations 6 and 22, Queued next (*An export opened
      in Archi*, *The converter reads what the import now reads*); docs-site: *Export ArchiMate exchange* in *Files,
      import and export*, the File menu row and the import table, and three pages linking it; build.

The exported test files passed manual validation against the Open Group's 3.1 schema. Repeat with
`xmllint --noout --nonet --schema archimate3_Diagram.xsd exported.xml` from a local copy of the schema
including its dependencies and `xml.xsd` for `xml:lang`.

Where it stopped (2026-12-01): part 3 done. Left: opening an export in Archi, by hand (below), and what the
converter does not read yet (la-gram's Queued next).

## Acceptance, by hand

On a real Archi model, kept outside the repository:

- [x] Converted, and imported directly: on a diagram whose lines were measured, every line lies on Archi's (33 of
      33, 2026-11-30; Part 1).
- [ ] A view drawn in la-gram: its SVG export is the same before and after Part 1 (covered by the unit and browser
      suites passing unchanged; not checked by hand).
- [ ] The model exported (Part 3) and opened in Archi: its elements, relationships, folders and diagrams as they
      were. Not started (2026-12-01): la-gram's Queued next, *An export opened in Archi*.

## Later

- [ ] An ArchiMate 4.0 model exported in the exchange format, for 0.7 (decision confirmed on 2026-12-05): the six generic types (Process, Function,
      Event, Service, Role, Collaboration) given a 3.x layer, the rest by name. Recorded (2026-12-01), not started;
      la-gram's Queued next has the analysis and the recommended rule.

- [ ] rdf2docs reads a route's stored ends as ends. Recorded (2026-11-30), not started.
- [ ] core-vis: widen `arch-vis:points` so an end may lie on the bounding box, not only on the outline. Recorded
      (2026-11-30), not started.
- [ ] [Rounded bends and line jumps](../line-curves-and-jumps/README.md). Recorded 2026-11-30.
