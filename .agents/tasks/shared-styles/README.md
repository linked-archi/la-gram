# Named styles to share, and an element's own look

Asked for on 2026-12-04, with the colour codes: a standard set of styles, shared, and a colour of its own for one
element — a booking system, drawn blue as an application component, keeping another colour that its placements
take when asked — and the same per presentation context, as names and pictures are.

Three repositories, in order:

| Part | Where | Branch | State |
|---|---|---|---|
| core-vis 0.11, core-vis-shapes 0.7.0, DD-47, the guides | linked-archi-meta | `core-vis-0.11-styles` | merged and published |
| `basedOn`, style sets, concept looks, detaching, paste (KReq 4.16, KD-33); version `0.1.7` | kernel | `core-vis-0.11-styles` | released as `0.1.7` (2026-12-04) |
| the canvas, the Style row, *Settings › Styles*, an element's own look, the exporter (Req 3.38–3.41, key design decisions 83–86) | la-gram | `next-alpha-0.6.0` | done, on kernel `0.1.7` |

Decisions the maintainer confirmed: a placement's style is *based on* a named style or its element's own look
(linked, not copied); the element's look for every presentation is offered, not drawn; style sets are kept in
the model first. Detaching on delete and paste (key design decision 85) is for the maintainer to confirm.

Verified on 2026-12-04, after the review's changes, la-gram on the kernel's packed `0.1.7` (`npm install
--no-save`): typecheck; the unit tests, *kernel-package.test* failing only for the `0.1.6` pin; the browser suite,
*git-merge.spec*'s *automatic conflicts…* failing as it does at `b85289f` with kernel `0.1.6`; `npm run build`,
`npm run docs:build`. The kernel: typecheck and 1,012 tests. Meta: `.scripts/validate.sh --ci` (only the stale,
ignored `.out/` and `.pub/` provenance files fail their syntax check), the `core-vis-styles` preset's 16 results.

The maintainer's review of the first version (2026-12-04):

- [x] The element's look is no property: `arch-vis:conceptStyle` and `arch-vis:usesStyleSet` left out of the
  information and Properties tabs (`HIDDEN_FIELDS`).
- [x] *Looks by presentation* moved from the information tab to the foot of the Appearance tab, which a tree pick
  has too.
- [x] Proposed and confirmed the same day, then done: styles managed in *File › Settings… › Styles* (a grid, a row a
  style, a column a presentation), the Style row linking there with *Manage styles…* and no longer offering
  *Update*, *Rename…* or *Delete…*; a named style complete for each presentation (in RDF a style of its set, for
  the presentation, based on it); the element's own look one such style, drawn only on its placements given it —
  its look for one presentation is no longer drawn wherever it is shown. Meta's branch, the kernel's `0.1.7` and
  la-gram changed together (key design decisions 83–86).

Remaining:

- [x] Merge and publish meta's branch, so that the kernel's `npm run sync-assets -- --check --online` lists nothing
  (2026-12-04).
- [x] Release the kernel `0.1.7` (its `RELEASING.md`): published by the workflow on 2026-12-04, with provenance.
- [x] Pin `@linked.archi/kernel` `0.1.7` exactly in `package.json`, the packages' peers and the lockfile
  (`DEVELOPING.md` › *Bundled metamodels and icons*): a clean install, typecheck, 2,420 unit tests, the build and
  124 browser and Electron tests pass (2026-12-04).
- [x] Metamodel Studio on `0.1.7`: fixtures refreshed, its checks pass (2026-12-04).
- [ ] The workspace on `0.1.7`, with la-gram's canvas and session rebuilt on it.
- [ ] Recorded, not started: style sets published apart and read with the models that name them; a named style's
  label expression read through `basedOn` (*Queued next*).
