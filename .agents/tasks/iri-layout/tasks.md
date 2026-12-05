# The Linked.Archi IRI layout in la-gram — tasks

Requirements R1–R22 are in `requirements.md`; the design in `design.md`. The rules are meta's *IRI Minting*
guide and DD-41.

## Part 1 — Turtle (R1–R10) — done 2026-11-18

- [x] `sha256Hex` in `model-manager/short-hash.ts`
- [x] `rdf-engine/turtle-writer.ts`: `modelPrefixes`, `LayoutWriter`, `writeTurtle`, `usedPrefixes`
- [x] `ModelIO.write` and `N3TtlSerializer` through it; `fragmentTurtle` with the model it was copied from
- [x] n3 pinned to 2.13.12 in `package.json` and `packages/la-gram-git/package.json`
- [x] `turtle-writer.test.ts`: the order, the clash rules, `@base`, escaping, round trips with n3 and Oxigraph,
      the n3 version, the override reached for every position; `model-io.test.ts`: a model in the layout saved
      and read back; `short-hash.test.ts`: SHA-256 vectors and the guide's view prefixes
- [x] Read a written file with rdflib once, outside the suite: 1,443 triples, Turtle and TriG, read back the same
- [x] Finished as the conventions ask: Req 5.13, design decision 32, the change log, `README.md`,
      `docs-site/reference/file-formats.md`; typecheck, 2,666 unit tests, `npm run build`, `npm run docs:build`;
      `la-gram-git check` still passes `docs-site/examples` and the smoke model. The browser suite was not run:
      nothing drawn or clicked changed.

## Part 2 — Minting (R11–R14) — done 2026-11-18

- [x] `iri.ts`: `mintIri` `{kind}/{uuid}`; `mintShapeIri` in the view, flat in a view that holds a `#`;
      `partIri`, `isPartNamed`, `pathSegment`, `isPathNamespace`
- [x] `view-manager.ts`, `context-names.ts`, `element-pictures.ts`: parts joined under their owner
      (`-` in fragments since 2026-11-19, `/` for paths)
- [x] `relationship-manager.ts`: relationships in the model's namespace (`conceptNamespace`)
- [x] `archimate-importer.ts`: the converter's names, nodes and lines too, encoded as the converter encodes them
- [x] `namespaceProblem`: the namespace rule
- [x] `ModelIO.collectPrefixes`: the kind prefixes, so the SPARQL tab and the graph show `me:…`

## Part 3 — Reading (R15–R16) — done 2026-11-18

- [x] `ownStyle`, `ownStylesQuads` (`isOwnStyle`, exact), `clipboard.ts` `placementQuads` (`/` and `-`, a
      route's cells and points whatever their names): both forms
- [x] `rewritePoints`: a route's pattern kept, only what differs written; another form written anew
- [x] 2026-11-20: deleting a view also collects its placement styles and label expressions. The converter fixture
      was refreshed from `1e3e315`. See [Converted styles and routes](design.md#converted-styles-and-routes).
- [x] A moved name, a label expression, a name or a picture for a presentation context keep their names
- [x] `planNamespaceChange`: local parts kept
- [x] Tests: `iri-layout.test.ts`; the expected names updated in the suites that assert them; 2,686 unit and
      92 browser tests pass

## Part 4 — Git (R17–R20) — done 2026-11-18

- [x] `model-merge.ts`: `snapshotModel`, the alignment before merging (`moveLines`), `NamespaceConflict`,
      `MergeResult.moved`; the merge driver says what it moved (scenario S7)
- [x] `la-gram-git check`: `iri-conformance.ts` (`layoutReport`) and `check.ts`'s `layoutNotes`, advisory
- [x] Model settings: `MountedUi.addNamespaceCheck`; the Git module's *Model saved to Git*
- [x] The binding follows the model: `previousModelIri` on `model-loaded`, `GitBindings.move`, `movedFrom`
      (`checkSnapshot`, `advanced`, a commit drops it)
- [x] 2026-11-19: la-gram follows a namespace move made elsewhere on manual merges and asks before opening a
      moved model in History. Automatic pulls and commits leave namespace changes for a manual action.
- [x] Tests: *model-merge.test*, *iri-conformance.test*, *cli.test*, *git-merge.test*, *git-pull.test*,
      *git-history.test*, *git-module.test*, *model-namespace.test*, *git-merge.spec*
- [x] Finished as the conventions ask: Req 18.27–18.28, 20.2, 20.5; design decisions 34–35; the change log,
      the known limitations, the queued follow-up; `README.md`, the package's README; `docs-site/` (*Git
      storage*, *Models and views*, *History*, *Validation*, *la-gram-git command line*, *Writing the
      documentation*)

## Part 5 — Derived relationships (R21–R22) — done 2026-11-19

- [x] meta: `.scripts/generate-archimate-derivation-rules.py` mints `relationship/{digest}`, `{derivation}/activity`
      and `…/activity/association`; both rule files regenerated; the guides, DD-27, DD-28, DD-41, *IRI Minting*,
      the questions examples and the derivation diagrams' models with the names the rules now give
- [x] `short-hash.ts`: `keyDigest`, `sha1Hex` removed; `model-session.ts`: `relationship/{digest}`
- [x] `iri-conformance.ts`: the rules' former names legacy
- [x] Tests: *model-session.test* (the name RDF4J gives the triple), *short-hash.test*, *iri-conformance.test*;
      2,724 unit tests pass
- [x] Finished as the conventions ask: Req 4.22, 20.2; design decision 36; the change log, the known
      limitations; the package's README; `docs-site/` (*File formats*, *la-gram-git command line*)

## Finishing each part (`.agents/conventions.md`, *Finishing a change*)

- [x] `npm run typecheck`, `npm test` (2,723), the browser suite (93)
- [x] `.agents/specs/la-gram/requirements.md`, `design.md`, `tasks.md` (change log)
- [x] `docs-site/` pages
- [x] `npm run build`, `npm run docs:build`
