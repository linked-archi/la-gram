# Design: ArchiMate exchange — line ends, folders, export

## How it runs

### Line ends

- **`src/import-export/line-ends.ts`** (new, pure):
  - `endReference(source, target, bends, end)`: AX-2's point for one end.
  - `endOnBounds(box, reference)`: AX-3.
  - `lineEnds(source, target, bends)`: both ends, or none for one AX-4 leaves alone.
  - Boxes are `{ x, y, w, h }` in whole units, as the importer parses them.
- **The importer** (`archimate-importer.ts`) calls `lineEnds` where `clipToRect` stood, for a relationship's
  connection and for one standing for no relationship. A connection with no bends now gets a route too: start,
  end. `clipToRect` goes.
- **The converter** (`converter-archimate`, `rdf/LineEnds.kt`): the same three functions, tested with the same
  cases.
  - `LinkedArchiEmitter` writes the route as start, bends, end through `PartIri.routePoint` and
    `PartIri.routeCell`, so the indexes now count the start.
  - `ConverterConfig.emitLineEnds` is set by `ConvertCommand`'s `--emit-line-ends`: a negatable option whose
    default is `true`, as `--include-views` is.
  - `ExchangeParser` already has the absolute bounds of every node.
- **The canvas** (`diagram-canvas.ts`): `drawnRoute` sorts a stored route's first and last points three ways
  (AX-7).
  - A point on the outline (`onOutline`, as now) is kept.
  - A point on the bounding box (within 3 units of a side, within its range) but off the outline is docked along
    its segment: the segment from its neighbour is carried on through the point by the box's diagonal, and cut at
    its first crossing of the outline (`outlineCrossings`, `straight-docking.ts`).
  - Any other point is a bend, docked from the centre as now.
  - The docked point is the end's reference (`original`), so a later move re-docks from the outline.

### Folders

- **`parseArchiMateExchange`** reads `<organizations>` into `folders: ExchangeFolder[]`, each with its path id,
  name, subfolders and member identifiers. It reads them as the converter's `ExchangeParser.parseFolders` does:
  an item with an `identifierRef` is a member, an item with a `<label>` is a folder, and the path is made of the
  labels, slugged and joined with `--`.
- **`applyExchangeModel`** writes them once the concepts and views are written, so every member has its IRI:
  - each folder's triples (AX-10);
  - the list entries named by the kernel's `folderEntryIri(folder, member)`;
  - each member's `dcterms:isPartOf`.
- **The kernel** gains `folderEntryIri` in `model-manager/folders.ts`. It is `partIri(folder, 'item', keyDigest(key))`,
  where the key is the owner, `item` and the member, encoded as `customPropertyIri` encodes its key: the
  converters' `PartIri.listItem`.

### Export

- **`src/import-export/archimate-exporter.ts`**, two steps that mirror the import's:
  1. `readExchangeModel(store, modelIri, { views })` reads the store into the import's own `ExchangeModel`, which
     gained `identifier`, `names` and `documentations` (each language), the model's `properties`, a view's texts, a
     connection's `label` and `propertyDefinitions`. Concepts: what is `arch:inModel` the model, by the ArchiMate 3.2
     class it has; a relationship once both its ends are written, in passes. Diagrams: the view manager's `getNodes`
     and `getLinks`. Folders: `readFolders`, each listing by `schema:position`. What AX-16 leaves out is counted in
     its report.
  2. `writeArchiMateExchange(model)` writes the XML as a string, escaped, with
     `xmlns="http://www.opengroup.org/xsd/archimate/3.0/"` and the 3.1 diagram schema's location, as Archi writes
     it, its parts in the schema's order. No DOM is needed, so it runs alike in the browser, in Electron and in
     Vitest.
- **Types**, the import's mapping reversed:
  - a class's local name is its `xsi:type`;
  - `Junction_And` and `Junction_Or` become `AndJunction` and `OrJunction`;
  - a kind of access is `Access` with its `accessType`, `Write` included;
  - `DirectedAssociation` is `Association` with `isDirected="true"`;
  - a class under one of those, a specialization (`ex:Microservice` under `ApplicationComponent`), is the most
    specific of them above it — under `Contract`, a `Contract` — and the specialization is counted (`exchangeClassOf`
    over the kernel's `typeClosure`; since 2026-12-09, la-gram's key design decision 97);
  - a viewpoint in `archimate3/viewpoints#` is the format's name the converter's table gives it (AX-20).
- **Styles**: `parseExchangeStyle` reversed, in the schema's order (`lineColor`, `fillColor`, `font`). Each colour is
  `r`, `g`, `b`, and `a` as a percentage where it is not opaque.
- **Bendpoints**: the stored route with its first and last points dropped where they lie inside or on their node's
  bounds, within 3 units, or on the route of the line an end is on (AX-14).
- **Folders**: from `readFolders`, each folder's subfolders, then its members, by `schema:position`, then by name. A
  concept in no folder is not listed.
- **Property definitions**: one per property identifier and name; a property with no identifier gets `propid-1`,
  `propid-2`… — the identifiers properties have claimed first. Type `string`.
- **The menu**: `mount-ui`'s `export-archimate` and the File menu entry, greyed out with `archimateExportProblem` as
  its title. The file is saved as *Save as* saves it, through the platform's file access (`saveFile`).
- **The import** gained what the export writes (AX-19): `langTexts` reads each name and documentation, `writeTexts`
  writes them in their languages over what the managers wrote; `exchangeViewpointIri` replaced the app's lookup by
  label, which never matched (AX-20).

## Key design decisions

**AX-DD-1. Ends in the data, not placed when drawing.** The rule is applied once, by what reads the exchange
file (the importer, the converter), and its result is stored as the route's ends. The other way was a core-vis
term marking a view, plus the rule in every reader that draws: la-gram, rdf2docs, anything to come. That would
have meant a new term through meta and the kernel, the rule implemented in each reader, and la-gram keeping ends
on the rule through every gesture in a marked view. It was rejected because la-gram's own views hold routes with
no ends too (*Arrange view* writes empty routes; a relationship drawn when an element is added has none), so
without a marker the canvas cannot tell which views to apply it to.

**AX-DD-2. The rule on the bounding box; la-gram's canvas finishes at the outline.** The converter does not know
the outline la-gram draws for each element. The bounding box is what the file's author's tool placed ends on.
The canvas then carries an end on the bounding box to the outline it draws, keeping its direction (AX-7).

**AX-DD-3. An end on the bounding box is an end.** Taken for a bend, it would be docked from the centre, giving
a short spur at the corner. Only points on the box's sides count: a bend inside an element stays a bend (the
test *a bend inside its shape, off the outline, is still a bend*).

**AX-DD-4. Folders as the converter names them, the entry's name in the kernel.** The same file imported and
converted gives the same triples, so a model can move between the two ways in and merge. The entry's IRI is
model naming, so it is the kernel's, next to `customPropertyIri`, which follows the same converter rule.

**AX-DD-5. Ends recognised by bounds on export.** The export reads every view from the store, not the open
canvas, so it has no outlines. Whatever wrote an end put it inside or on its node's bounds; a bend lies outside
them.

**AX-DD-6. One structure both ways.** Import and export share `ExchangeModel`. A read-back is then tested where
it is plainest: structure against structure, then triples against triples.

**AX-DD-7. Identifiers from IRIs.** The importer keeps each identifier in the IRI it mints (`{ns}element/{id}`,
`{view}#node-{id}`), so the export reads it back. A file imported and exported keeps its identifiers, and a model
exported again keeps them from one export to the next.

**AX-DD-8. Tested by reading back, checked in Archi by hand.** The Open Group's XML schemas are not in any of the
repositories, and their terms of use would need checking before adding them. The tests read every exported file
back (AX-18). Opening an exported file in Archi is a manual acceptance step.

**AX-DD-9. The export lives beside the import, in la-gram.** The import is la-gram's (`src/import-export/`), and
the export is its mirror. Moving both to the kernel, for other tools to use, is a later choice.

**AX-DD-10. The same file from the same model.** Nodes that overlap are written in drawing order, which the import
keeps as their zOrders; everything else — other nodes, lines, elements of a type and a name, views of a name — by the
identifier written, which the import keeps in the IRI. A model exported, imported and exported again is therefore the
same file, whatever IRIs la-gram had minted. Ordering by IRI was not: `{view}#node-3f2a…` becomes
`{view}#node-id-3f2a…`, which sorts elsewhere.

**AX-DD-11. An access's kind always written.** The 3.0 schema defaults an absent `accessType` to *Write*, the 3.1 to
*Access*; the import reads an absent one as *Write*, as Archi does. Written, it reads the same everywhere.

**AX-DD-12. Left out, not written as something near it.** A shape is not written as a group, nor a catalog as an
empty diagram: the file says what the model has, and the message says what it does not. A reference to a catalog or a
matrix is written as a note with its text, since the box and what it says are the format's.

**AX-DD-13. The import reads what the export writes, before the converter does.** Names in each language, the model's
documentation and properties, a line's label: without them, a model made in la-gram would not read back whole. The
converter keeps a concept's last name and reads none of the others; a file holding them, imported and converted,
differs there until it does (la-gram's Queued next). Files with one name a concept, as Archi writes them, read alike.

**AX-DD-14. Checked against the schema by hand.** The Open Group's 3.1 schemas are in the workspace (the ArchiMate
case study's supporting files), not in la-gram's repository, whose terms they would have to meet (AX-DD-8): every file
the tests write was validated with `xmllint` once, and `fixtures/archimate-roundtrip.xml` is valid too.
