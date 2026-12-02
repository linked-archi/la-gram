---
inclusion: auto
description: Project conventions, architecture principles, and development workflow for la-gram, the RDF-first diagram-js architecture modeller.
---

# la-gram — Project Conventions

## What This Is

An RDF-first architecture modeller for Linked.Archi metamodels: diagram-js canvas,
Oxigraph store, SHACL validation, Yjs/Hocuspocus collaboration, browser and
Electron. The la-gram requirements and design in `.agents/specs/la-gram/` describe
the application. The broader modelling tool specification is in `docs/`.

## Architecture Principles

1. **The store is the model of record.** Every representation — canvas, tree,
   panels, files, the collaboration document — is a projection of the RDF store.
   Nothing is kept in the canvas that the store does not hold.
2. **The metamodel is data, not code.** Palette, relationship rules, notation,
   viewpoints and validation come from loaded metamodel documents. No
   language-specific logic.
3. **SHACL is the validation contract.** Shapes decide — what is offered as well
   as what validation reports; `domainIncludes`/`rangeIncludes` are hints, used
   only where no shape covers a relationship type.
4. **Use the published vocabulary exactly.** Core and core-vis define `arch:inModel`,
   `arch:inView`, `arch:modelConformsToMetamodel`, `arch:viewConformsToViewpoint`,
   the `arch:source` and `arch:target` of a qualified relationship, and
   `arch-vis:ArchNode` and `arch-vis:Link`. A relationship resource reifies its
   unqualified triple with `rdf:reifies`. Loading migrates retired terms.
5. **CRDT is runtime truth for a shared room; RDF is truth at rest.** The Y.Doc
   carries the model's triples, not canvas state.
6. **Undo is an inverse diff.** A canvas gesture's model change runs once inside a
   recorded `rdf.store.change`; undo/redo replay the diff, never the logic.

## Tech Stack

- **Canvas:** diagram-js 14 + custom RDF modules (renderer, rules, modeling, pad, menus)
- **UI:** Lit 3 web components, CodeMirror 6
- **RDF:** Oxigraph 0.5 (WASM/native), n3, rdf-validate-shacl
- **Collaboration:** Yjs 13 + Hocuspocus 4
- **Build/test:** webpack 5, TypeScript 5 (strict), Vitest (+ jsdom), Playwright
- **Desktop:** Electron

## Code Conventions

- Model data lives in the store's **default graph**; each metamodel document in a
  named graph keyed by its ontology IRI. Never write model data to a named graph
  at runtime; never read "all quads" when you mean the model (`modelQuads`).
- IRIs are minted with `@linked.archi/kernel/rdf-engine/iri.js` in the layout every Linked.Archi tool
  shares (DD-41): `{ns}{kind}/{uuid}`, a node or a line in its view's IRI
  (`{view}#node-{uuid}`), a part under its owner (`partIri`: `{node}-style` after
  a `#`, `{element}/name/{hash}` elsewhere); never counters. Names minted before
  keep theirs (`{ns}element-{uuid}`, `{ns}node-{uuid}-style`) and are read either
  way (`isPartNamed`); never rename a part. Mint through the
  managers, which look the namespace up (`@linked.archi/kernel/model-manager/model-namespace.js`);
  never hard-code a base.
- Use language tags for labels and other text where the Linked.Archi shapes
  expect language-tagged strings.
- RDF terms for the model layer come from `@linked.archi/kernel/model-manager/vocabulary.js` (`IRI`,
  `T`, `triple`, `langLiteral`…); do not re-declare predicate constants.
- Every removal a user can undo has a `collect…` twin returning exactly the quads
  it removes.
- Canvas-side model changes go through commands (`rdf.element.create`,
  `rdf.relationship.*`, `rdf.store.change`, `rdf.model.delete`); store-side
  changes reach the canvas through `syncFromStore()` and never the command stack.
- Panels emit events; `mount-ui` and the App execute them. Panels do not write the store.
- What relationships are permitted is `RelationshipManager.getValidRelationships`'s answer
  (relationship shapes first, `domainIncludes`/`rangeIncludes` hints only where no shape
  covers); never decide validity from the hints elsewhere.
- No blank nodes in model data: geometry uses IRI-named list cells.
- Comments explain *why* and name the spec or design decision (DD-n) behind a choice.

## Where to work

`DEVELOPING.md` describes the [layers](../DEVELOPING.md#layers) and their entry
points. `src/config.ts`, `src/modules.ts` and `src/settings.ts` handle deployment
configuration, switchable modules and personal settings. `packages/` contains
the package entry points and metadata, `ci/` holds the CLI templates, and
`scripts/` holds development, build and documentation helpers.

The kernel package owns shared model logic and the bundled metamodels and icons.
la-gram keeps its app-dependent kernel tests in `src/__tests__/kernel/` and its
Playwright tests in `tests/browser/`.

## Running

- `npm ci` installs the locked dependencies with Node.js 22 or later.
- `npm run dev` builds and serves on http://localhost:8080 with Python 3.
- `npm run collab` — collaboration server on ws://localhost:1234 (then open `?room=name`)
- `npm test` / `npm run typecheck` / `npm run test:browser:build`
- `npm run docs:setup` prepares the documentation environment with Python 3.11 or later.

## Workflow

- Specs are living documents, not gates: a change and the documents that describe
  it go in together.
- Model logic and bundled semantic assets are maintained in `linked-archi-kernel` (https://github.com/linked-archi/kernel). Fix and test them there,
  then publish the kernel and pin its version in la-gram and the workspace (`DEVELOPING.md` › *Updating the snapshot*). Never edit `node_modules` or maintain
  a parallel copy here. The kernel-migration task records package integration and its reasons.
- Use `.agents/tasks/<name>/` to hand off a piece of work. Record the goal,
  decisions, verification and remaining steps. Use separate requirements, design
  and checklist files when the work needs that detail. As work lands, update the
  active specifications and keep the details a future maintainer needs.
  Put temporary artifacts in `.agents/local/`.

### Finishing a change

A change is finished when each of these says what la-gram does now:

1. **Tests.** `npm run typecheck` and `npm test`; for anything drawn on the canvas
   or clicked in a panel, the browser suite too (`npm run test:browser:build`). A
   fixed bug gets a test that fails without the fix.
2. **`README.md`**, kept lean: a line in *What it does* for a new area of la-gram, linking its documentation
   page — the detail goes to the documentation site. What is for whoever builds, releases or hosts la-gram
   goes to `DEVELOPING.md`, `RELEASING.md` or `HOSTING.md`, never to the site.
3. **`.agents/specs/la-gram/requirements.md`**: its acceptance criteria, numbered
   (Req n.m), as requirements: what la-gram does, never "as another tool does".
4. **`.agents/specs/la-gram/design.md`**: how it works; a choice made for a reason
   as a numbered key design decision.
5. **`.agents/specs/la-gram/tasks.md`**: the `- [x]` lines under their task, with
   `(Req n.m)` and the test files; an entry at the top of the change log — what it
   does and why, the test files in italics; the known limitations; findings not
   started as `- [ ]` "recorded (date), not started" under *Queued next*.
6. **The documentation site, `docs-site/`**: the pages that describe the feature,
   written as it works now — no comparison with what it did before — and as
   *Writing the documentation* says (`DEVELOPING.md`): UI
   labels exactly as la-gram shows them, each option with its values, its default
   in bold and an example. A new page goes into `mkdocs.yml`'s `nav`.
7. **Bundled assets**, when meta changes: take the kernel release that has them — its exact version in
   `package.json` and the packages' peers, with the lockfile (`DEVELOPING.md` › *Bundled metamodels and icons*).
8. **Build.** `npm run build`, then `npm run docs:build` — strict, a warning fails
   it — after the app's build, which empties `dist/web/`, where the site is built.

## Key References

- Requirements & behaviour: `#[[file:.agents/specs/la-gram/requirements.md]]`
- Design: `#[[file:.agents/specs/la-gram/design.md]]`
- Tasks and change log: `.agents/specs/la-gram/tasks.md` (read when finishing a change)
- Writing the documentation: `DEVELOPING.md` › *Writing the documentation* (read when writing a page)
- Broader tool spec (reference, not all applicable): `#[[file:docs/linked-archi-tool-spec.md]]`
