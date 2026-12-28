# Working on la-gram

| Path | Holds |
|---|---|
| `README.md` | the front page: what la-gram is, where to try it and read about it |
| `DEVELOPING.md` | building and testing la-gram, its bundled assets, and how the documentation site is written and built (*Writing the documentation*) |
| `RELEASING.md`, `HOSTING.md` | releasing la-gram and its packages; hosting the web app and the collaboration server |
| `docs-site/` | the documentation site's source |
| `docs/` | the broader Linked.Archi tool specification and the Git collaboration specification |
| `src/**/__tests__/`, `tests/browser/` | the tests, which are its executable specification (Vitest, Playwright) |

## Principles and conventions

- **The store is the model of record.** The canvas, the tree, the panels, files and the
  collaboration document are projections of the RDF store. Nothing is kept in the canvas that the
  store does not hold.
- **The metamodel is data, not code.** Palette, relationship rules, notation, viewpoints and
  validation come from the loaded metamodel documents. No logic for one modelling language.
- **SHACL is the validation contract.** Shapes decide what is offered as well as what validation
  reports. `domainIncludes` and `rangeIncludes` are hints, used only where no shape covers a
  relationship type; what is permitted is `RelationshipManager.getValidRelationships`'s answer.
- **The published vocabulary is used exactly.** RDF terms come from the kernel's
  `model-manager/vocabulary.js`; don't declare predicate constants again.
- **CRDT is runtime truth for a shared room; RDF is truth at rest.** The Y.Doc carries the model's
  triples, not canvas state.
- **Undo is an inverse diff.** A canvas gesture's model change runs once inside a recorded
  `rdf.store.change`; undo and redo replay the diff, never the logic. What another tab or another
  person has changed since keeps its newer value: a box's bounds, a line's ends with its route, a
  relationship's connection and a look are each taken back whole or not at all. What the step created
  goes with everything said about it since, unless something else refers to it by now, and nothing
  comes back that would name something that is gone (`recorded-change.ts`, `undo-units.ts`). Every
  removal that can be undone has a `collect…` twin returning exactly the quads it removes.
- **Model data** lives in the store's default graph, with no blank nodes; each metamodel document
  is in a named graph. The classes a model declares for itself, with their properties, shapes and
  notation, are model data too. Read the model with `modelQuads`, never all quads. IRIs are minted through
  the managers, in the shared Linked.Archi layout; never counters, never a hard-coded base, and a
  part is never renamed. Labels are language-tagged.
- **Canvas and panels.** Canvas-side model changes go through commands; store-side changes reach
  the canvas through `syncFromStore()`, never the command stack. Panels emit events, which
  `mount-ui` and the App execute; panels do not write the store.
- **The kernel** (`@linked.archi/kernel`) owns the shared model logic and the bundled metamodels
  and icons. Fix and test them there, publish, and pin the version here. Never edit `node_modules`
  or keep a parallel copy.
- **Comments** say why, and name the requirement (Req n.m) or design decision (DD-n) behind a
  choice.
- **No working notes.** Don't add `.agents/`, `.kiro/`, `todo/`, plan or proposal files.
  `.agents/local/` is ignored by Git and holds scratch only.

## Finishing a change

1. **Tests.** `npm run typecheck` and `npm test`; for anything drawn on the canvas or clicked in a
   panel, the browser suite too (`npm run test:browser:build`). A fixed bug gets a test that fails
   without the fix.
2. **`README.md`**, kept lean. Detail for people who use la-gram goes to the documentation site;
   what is for whoever builds, releases or hosts it goes to `DEVELOPING.md`, `RELEASING.md` or
   `HOSTING.md`.
3. **The documentation site**, `docs-site/`: the pages that describe the feature, written as
   [Writing the documentation](DEVELOPING.md#writing-the-documentation) says.
4. **Bundled assets**, when the metamodels change: the kernel release that has them, pinned
   exactly ([Bundled metamodels and icons](DEVELOPING.md#bundled-metamodels-and-icons)).
5. **Build.** `npm run build`, then `npm run docs:build`, which is strict: a warning fails it.
