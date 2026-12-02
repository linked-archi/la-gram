# The Linked.Archi IRI layout in la-gram — design

## Part 1 — the Turtle writer

The kernel's `rdf-engine/turtle-writer.ts`, `writeTurtle(quads, options)`, writes Turtle and TriG for `ModelIO` (saving,
the RDF panel, a query's result) and for `N3TtlSerializer` (a copy as Turtle). Given the model a file is about,
its namespace and prefix:

1. **Prefixes derived.** `modelPrefixes` adds a prefix per kind (`{p}e:` … `{p}g:`) and a prefix per view, from
   the IRIs in the file: every IRI of the model with a `#` after the namespace is a shape or a part of one, and
   what precedes the `#` is its view. Views in IRI order, so that of two with one hash the first keeps it. A
   label a known prefix holds for another namespace, or a namespace a known prefix already names, is skipped.
2. **Each IRI encoded.** `LayoutWriter` is n3's `Writer` with its own `_encodeIriOrBlank`. It asks n3's first,
   which writes a prefixed name where some prefix leaves a plain local name — every vocabulary term, the kind
   prefixes, la-gram's flat names. Where n3 writes the IRI in full and it is in the model's namespace, it tries
   the view prefix, escaping the fragment as a local name (`\/` for each `/`, and the other characters Turtle
   escapes), then a reference relative to the namespace.
3. **`@base`**, when something was written relative, is put before the prefixes.

No `baseIRI` is given to n3, so n3 makes nothing relative itself: it would make an IRI relative before it looks
for a prefix (`<element/…>`, never `{p}e:…`), and would make IRIs of other models relative too
(`../other/element/x`).

A reference is written relative only when it resolves back to the IRI: not empty, not starting with `/`, no `:`
in its first segment (it would read as a scheme), and no `.` or `..` segment (they would be removed).

### Why an override

n3 2.13.12 cannot write a prefixed name with an escaped `/`, and its relative IRIs come before its prefixes.
la-gram's own Turtle writer would be the alternative: the grouping by subject, the literals and the triple
terms are n3's, and are what `la-gram-git check` compares byte for byte, so replacing them would change every
file. `_encodeIriOrBlank` is the one method n3 calls for every IRI it writes, subjects, predicates, objects,
graphs, datatypes and triple terms alike, and it is internal. `package.json` therefore pins n3 to the exact
version it was written against, and `turtle-writer.test.ts` fails when the installed version is another, so an
upgrade re-checks the override rather than breaking the files quietly.

### The hash

A view's prefix is named by SHA-256, as DD-41 says, so that a converter writing the same view gives the same
prefix. la-gram's `shortHash` is FNV-1a, so `sha256Hex` joins it in `model-manager/short-hash.ts`, synchronous
because a save does not wait.

## Converted styles and routes

The kernel retains the converter's names when it can edit an existing style or route in place. Small edits
then have small RDF diffs, and Git can report concurrent edits to the same point coordinate as a conflict.

- `ViewManager` updates a placement's own style at its existing IRI. `isPartNamed` checks the exact
  `style` part, with a key for a presentation context. Styles named elsewhere are copied to the placement's
  own style before editing, so a change to one placement leaves shared styles intact. A blank-node style
  used only by the placement is collected after replacement. Removing a placement or its view also removes
  the placement's own styles and label expressions. View deletion was qualified on 2026-11-20.
- `rewritePoints` recognizes route lists whose cells and points match the kernel's `partIri` layout under
  the link: `/points/{i}` with `/point/{i}` on a path or `-points-{i}` with `-point-{i}` in a fragment.
  It also recognizes the legacy `-points-{i}` with `-p{i}`. It writes the difference between two sets of quads. Moving a
  bend changes that point's coordinates. Insertion and deletion shift the later coordinates because the
  names are positional. The first edit rewrites blank-node routes and other unrecognized naming patterns
  using the current layout.
- The kernel's clipboard follows both `rdf:first` and `rdf:rest` for copied routes, including lists with
  blank cells or named points. Paste writes the whole route at the new placement, including the translated
  bendpoints. See the [copy/paste record](../copy-paste/README.md) for the placement copy contract.

An ArchiMate import uses the converter's view-fragment layout. If an Exchange identifier looks like a
named part of another placement, la-gram mints a UUID to avoid a collision. For the RDF layout and reasons
behind the delimiter, see [key design decision 33](../../specs/la-gram/design.md#key-design-decisions).

## Part 4 — Git

### The merge follows a namespace change (R17, scenario S7)

Merged as they are, a model moved to another namespace on one side and edited on the other read as "every
concept deleted on one side, and changed on the other": DD-41's one scenario that broke every layout.
`mergeSnapshots` (`model-manager/model-merge.ts`) therefore looks at the model first, after its quick answers
(a side unchanged, both sides the same):

1. `snapshotModel` reads each version's `arch:Model` and its namespace: `vann:preferredNamespaceUri`, else the
   namespace derived from the model's IRI, as `readModelNamespace` derives it.
2. A side whose model has another IRI than base's moved it: a move makes it `{to}model`. A namespace set without
   moving the IRIs (*Move the model's existing IRIs* off) keeps the model's IRI and changes only where new IRIs
   are minted; its statement merges as any other value. Neither side moved it: the merge goes on as before.
3. One side moved it: base and the other side are moved after it (`moveLines`): each IRI that starts with the old
   namespace gets the new one, its local part as it is, inside triple terms too, and the model gets the moving
   side's IRI. An IRI the moving side still has is left as it is: la-gram's own move leaves a vocabulary's terms
   alone (`planNamespaceChange`). The model's `vann:preferredNamespaceUri` lines become the moving side's.
4. Both moved it alike: base is moved. Each to its own: `NamespaceConflict`, which the merge driver reports as
   a file it could not merge.
5. The moved versions are merged as any others, and the result says so (`moved`), for the driver to tell.

Rewriting goes through quads (`quadsOfSnapshot`, `snapshotOf`), so a moved line is the canonical line a
snapshot of the moved model would have. It runs only when a move is found: finding one reads two lines per
model, and every version is read once.

### In la-gram (R19, R20)

- **The warning.** `MountedUi.addNamespaceCheck` lets a module ask before Model settings moves the IRIs. The Git
  module asks when the model is bound to a file, naming it. The check runs after the room's own question.
- **The binding follows the model.** The binding is kept by model IRI, so a move would leave the model unbound,
  and its next *Save to Git* would ask where to and replace the file. `ModelSession` now says which model a move
  renamed (`model-loaded`'s `previousModelIri`, also when following a collaborator's move), and the Git module
  moves the binding with it, noting the IRI the bound file still has the model under (`movedFrom`). Pull and
  the checks accept that IRI in the file, until a commit from here writes the moved model.
- **A move made elsewhere, followed** (2026-11-19). The other side moved the model: the merged model has
  another IRI than the open one. `mergeHere` returns it as `followed` for a merge someone asked for, and
  refuses it for an automatic one; a version with another model IRI in the same namespace, or one not
  named `{namespace}model`, is another model, refused either way (`anotherModel`). Applying the result goes
  through `MergeSupport.replace`, which has the session follow (`ModelSession.resync({ moved: true })`):
  `model-loaded` with `previousModelIri` moves the binding, the History tab and the canvas read the new
  IRI. The flows re-read the IRI after applying and keep the binding under it with `keptAs`, which notes
  the IRI the bound file still has until a commit from here. *Open this version* asks a second time,
  *Open and move*. Observing a version (`checkSnapshot`) accepts a moved model at the branch's head; the
  base must still be the open model's file.

### The conformance check (R18)

`model-manager/iri-conformance.ts`, `layoutReport(quads)`: the file's own triples, as parsed, not the opened
model, which adds a default view and a layout. Each IRI of the model's namespace (and the model's own) goes into
the first category that applies: a character a path segment cannot hold; more than one `#`; a shape (a subject
with `arch-vis:view`, excluding labels) outside `{view}#node-{id}` or `{view}#link-{id}`; a part (the object of
`arch-vis:style`, `label`, `labelExpression`, `points` and the route's cells and points, `skosxl:altLabel`,
`arch:prefVisNotation`, `arch:altVisNotation`, `schema:itemListElement`, with one owner) not under its owner;
otherwise a local part outside `model`, `graph/…` or `{kind}/{id}`. An existing part joined the other way or
an earlier form such as `{kind}-…`, a converter's `{ns}view/{v}/node/{id}` or the derivation rules'
`derivation-…` is counted as legacy. `la-gram-git check` writes the categories as notes, with a few examples
each, relative to the namespace.

## Part 5 — Derived relationships

### One name in la-gram and in meta's rules (R21)

A relationship la-gram makes for a bare triple (`ModelSession.ensureRelationshipResources`) and the one meta's
ArchiMate derivation rules make for it (`:QualifyRelationships`) must have one IRI, or a file opened in
la-gram and run through the rules has the relationship twice. Both now mint `{ns}relationship/{digest}`, with
the digest DD-41 and the converters' `IriSegment.digest` use, the first 20 hex characters of the SHA-256
(`keyDigest` in `short-hash.ts`), of the triple's IRIs joined by spaces. The rules' derivations move with them:
a derivation is `{ns}relationship/{digest}` of the rule's name and the two premises' IRIs, a qualified
relationship of its relationship's class, and its derivation activity and the activity's association are parts
of it, `{derivation}/activity` and `{derivation}/activity/association`. RDF4J running the rules names
`<urn:bare:a> am4:serves <urn:bare:b>` `relationship/2fcfd79e430870899c4e`, as `keyDigest` does
(*model-session.test*).

- **Not `PartIri.encode`'s key.** The converters prefix each part of a key with its length. The rules build the
  key in SPARQL, where `STRLEN` counts characters, and la-gram in JavaScript, where `.length` counts UTF-16
  code units, so the two would build different keys for an IRI outside the Basic Multilingual Plane. No IRI
  holds a space, so IRIs joined by spaces are unambiguous, and the key the rules had is kept.
- **Not SHA-1.** It is not DD-41's digest, and the names change once anyway. `sha1Hex` is gone.
- **Nothing renamed.** A resource made before keeps `relationship-{sha1}`, and the rules' derivations
  `derivation-{sha1}`, `derivation-activity-{sha1}` and its `-association`. Both la-gram and the rules look
  for a resource that is there, whatever its name, before they make one, so a model holding the old names
  gets no second resource.

### The check (R22)

`iri-conformance.ts`'s legacy forms take the rules' former names, `derivation-…`, which were reported as
outside the layout. `relationship-{sha1}` was legacy already, as la-gram's `{kind}-{id}`; the new names are
`{kind}/{id}` and parts under it, in the layout.
