# ArchiMate 4 exchange (draft): import and export, a test feature

Implemented on 2026-12-09, as a test feature, off by default: the module *ArchiMate 4 exchange (draft)*. It follows
the draft ArchiMate 4 exchange format, which is work in progress, and changes as the draft does.

## The draft is not public

The draft ArchiMate 4 exchange format is work in progress and not published. Notes, code comments, fixtures,
examples and documentation call it *the draft ArchiMate 4 exchange format* (*the ArchiMate 4 draft* for short), and
say nothing of where it comes from or who maintains it. No copy of its schemas or its samples is kept in the
repository: the fixture is made up (`src/__tests__/fixtures/archimate4-roundtrip.xml`, a parcel delivery model). The
draft's namespace is in the code, as a file is recognised by it.

## Goal

la-gram imports and exports ArchiMate 4 models in the draft format, reusing the ArchiMate 3.x exchange import and
export (`.agents/tasks/archimate-exchange/`): one import and one export for both versions, the differences between
them in one table.

## What was decided

Decision taken on 2026-12-09, as the maintainer asked:

1. **One code for both versions** (AX4-1). `src/import-export/exchange-versions.ts` holds what differs: the
   namespace, the schema location, the ontology, metamodel and viewpoints mapped to, the element types in the
   format's order, the types the ontology spells differently, and whether the version has the draft's additions.
   The import's parser, `applyExchangeModel`, `readExchangeModel` and `writeArchiMateExchange` take a version; 3.x
   is the default, so every caller and every 3.x file works as before.
2. **A test feature** (AX4-2): a switchable module, `archimate4-exchange`, *ArchiMate 4 exchange (draft)*, off
   by default. Off, a draft file is not imported and an ArchiMate 4 model's export is greyed out, each saying how
   to switch it on.
3. **The draft's additions are read only from a draft file** (AX4-4): a 3.x file in which the same attribute
   or element appears reads as before. Whether 3.x files should give the strength of an influence (`modifier`)
   and their connections' `sourceAttachment`/`targetAttachment` too is left for later.
4. **No schema location** in an exported draft file: the draft's schemas have no fixed published place.
5. **Profiles and specializations are not imported** (AX4-12): how a concept's profile is held in RDF is a
   decision for core, not for la-gram. The import counts the profiles assigned and says so.

## Requirements

- **AX4-1 — One code for both versions.** The exchange import and export read and write both versions through the
  same code; a 3.x file imports, and an ArchiMate 3.2 model exports, as before.
- **AX4-2 — A module, off by default.** *File › Settings… › Modules*, *ArchiMate 4 exchange (draft)*. Off: a
  draft file's import fails with *The ArchiMate 4 exchange format is a draft, read and written as a test feature:
  switch on “ArchiMate 4 exchange (draft)” in File › Settings… › Modules.*, and *Export ArchiMate exchange…* is
  greyed out for an ArchiMate 4 model with the same words. On: a model of neither metamodel is greyed out with
  *Only an ArchiMate 3.2 or ArchiMate 4 model can be exported in the exchange format.*
- **AX4-3 — Types.** Each of ArchiMate 4's 44 element types and 11 relationship types is the class of its name in
  the ArchiMate 4 ontology (`Process` → `am4:Process`); `AndJunction` and `OrJunction` are `am4:AndJunction` and
  `am4:OrJunction`. A model imported conforms to ArchiMate 4, which is loaded first.
- **AX4-4 — The version from the namespace.** A file's root element's namespace says which version it is; a file
  in neither namespace is read as 3.x, as before.
- **AX4-5 — Multiplicities.** A relationship's `sourceMultiplicity` and `targetMultiplicity` are
  `am4:sourceMultiplicity` and `am4:targetMultiplicity`, plain literals, as written. Exported: those of the form
  `*`, `n`, `n..m` or `n..*`; any other is left out and counted (*Left out: 2 multiplicities the format cannot
  hold.*).
- **AX4-6 — The strength of an influence.** An influence's `modifier` is `am4:influenceStrength`, and back.
- **AX4-7 — Box or icon.** An element node's `notation="icon"` draws it as its icon (its look's `renderingMode`
  `IconCentric`); `box`, or none, as a box. Exported: `notation="icon"` for a node drawn as its icon, nothing
  otherwise.
- **AX4-8 — Text alignment.** A style's `<labelAlignment horizontal vertical>` is its look's text alignment
  (`left`, `center`, `right`) and position (`top`, `middle`, `bottom`). Exported where either is set, the other
  as la-gram draws it: an element's name centred in the middle, a group's or a note's at the top left.
- **AX4-9 — A relationship's name moved along its line.** A connection's `<labelPosition>` (a box) is where its
  name is drawn (`ViewManager.setLinkLabel`), and back.
- **AX4-10 — A line's ends.** A connection's `<sourceAttachment>` and `<targetAttachment>` are its route's first and
  last points, in place of those worked out from its bends (Req 13.8). Exported: a route's ends, where it has them.
- **AX4-11 — Viewpoints.** A view's `viewpoint` is ArchiMate 4's viewpoint of that name (`Process Cooperation` →
  `archimate4/viewpoints#ProcessCooperationViewpoint`); a name ArchiMate 4 has no viewpoint of gives none.
- **AX4-12 — Profiles, not imported.** `<profileDefinitions>`, `<typeDefinitions>` and a concept's `<profiles>` are
  not imported; the import warns *Skipped 2 profiles assigned to concepts: profiles and specializations are not
  imported yet.*
- **AX4-13 — Export.** An ArchiMate 4 model exports in the draft format: its namespace and no schema location,
  everything a 3.x export writes (Req 13.13–13.16) in the draft's order of types, and what AX4-5 to AX4-10 add,
  each in its place in the draft's order of an element's children.
- **AX4-14 — Read back.** A draft file imported, exported and imported again holds the same triples as after the
  first import, and is exported again as the same file.

## Where it is

| What | Where |
|---|---|
| The version table | `src/import-export/exchange-versions.ts` |
| The import (parse, apply) | `src/import-export/archimate-importer.ts` — `parseArchiMateExchange`, `applyExchangeModel` |
| A route with given ends | `src/import-export/line-ends.ts` — `routeWithEnds(…, given)` |
| The export (read, write) | `src/import-export/archimate-exporter.ts` — `readExchangeModel`, `writeArchiMateExchange` |
| The gate | `src/app.ts` — `setArchimate4Exchange`, `archimateExportProblem`, `importArchiMate`; the module in `src/index.ts` |
| The profiles warning | `src/ui/mount-ui.ts` |

## Verification

- *archimate4-exchange.test* — the version from the namespace, the viewpoints, the multiplicity form, each mapping
  on import, a 3.x file reading none of the additions, the export's namespace and additions, the order of types,
  multiplicities left out, a 3.x export writing none of the additions, the same triples read back and the same
  file exported again.
- *exchange-archimate4.test* — the module: off, a draft file is not imported and the export is greyed out; on,
  both work.
- *workbench.test*, *workbench.spec* — the greyed-out export's words for an ArchiMate 4 model.
- By hand (2026-12-09): the fixture and an export of it checked with `xmllint --schema` against the draft's
  schemas, kept outside the repository. Both validate but for two points the draft's schemas do not yet accept: a
  multiplicity `n..*`, and `<profiles>` on an element.

## Remaining

- [ ] **Profiles and specializations** — how a concept's profile and its type definition are held in RDF: a
  decision for core (cross-repository), then imported and exported here.
- [ ] **The converter reads the draft** — `archimate2linkedarchi` reads 3.x files only; a draft file imported and
  the same file converted should hold the same triples (cross-repository: to be agreed first).
- [ ] **Multiplicity labels' positions** — a connection's `sourceMultiplicityLabel` and `targetMultiplicityLabel`
  are neither read nor written: la-gram does not yet draw a relationship's multiplicities.
- [ ] **3.x files' `modifier` and attachments** — read only from draft files (decision 3).
- [ ] **The documentation site** — the module is not described there yet: whether a public page describes a draft
  feature is to be decided.
- [ ] **Following the draft** — each new version of the draft: its types, viewpoints and additions in
  `exchange-versions.ts`, the fixture, and a check by hand against its schemas.
