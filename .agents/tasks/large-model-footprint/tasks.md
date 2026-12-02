# Tasks: large models

Recorded 2026-12-02. Done the same day, not yet published or released: parts A, B1, B2, B5 and C1, tried in la-gram
on the kernel packed from its checkout. The rest are not started. `LM-n` is in `requirements.md`, `LM-DD-n` and the
part letters in `design.md`.

Parts A, B and C can go side by side. D needs A and B; F only runs if D's measurement misses LM-7.

## 0. Baseline

- [ ] `scripts/bench.mjs` takes exchange files and reports the renderer's peak resident memory, the longest hold of
      the UI thread and the validation's timing (C4, LM-9).
- [ ] Measure the client's files and generated models of 100 000 and 300 000 triples, with nesting once B4 has it.
      The numbers go here; the files stay out of the repository.
- [ ] Confirm or revise LM-2, LM-5 and LM-7 in `requirements.md` from the numbers.
- Measured so far in the desktop build (`npm run electron`'s `dist/electron`) with `.agents/local/measure-electron.mjs`
  (2026-12-02):
  - Electron prints `vaInitialize failed: unknown libva error` at start. That is Chromium probing hardware video
    decoding, which la-gram does not use.
  - Renderer memory varies by about 0.3 GiB from run to run.

  | File | Kernel | Model in | UI held up to | Findings after | Renderer peak, after |
  |---|---|--:|--:|--:|--:|
  | the client's TriG (527 724 triples), *Open…* | part A's rules | 1.9 s | 3.8 s | 51.3 s (3 218) | 4.75, 4.23 GiB |
  | the same | + B1, B2, B5, C1, rules as now | 1.9 s | 2.1 s | 26.9 s (3 218) | 3.4–3.7, 2.3–2.9 GiB |
  | the large exchange file, *Import ArchiMate exchange…* | part A's rules | 14.3 s | 12.0 s | 42.7 s (3 013) | 3.99, 3.22 GiB |
  | the same | + B1, B2, B5, C1, rules as now | 5.6 s | 5.1 s | 26.6 s (3 013) | 2.7–3.0, 2.4–2.5 GiB |
  | the converter's Turtle of it (330 518 triples), *Open…* | part A's rules | 11.5 s | 1.7 s | 24.2 s (764) | 2.48 GiB |

  - Validating the TriG model in the worker takes 20 s: SHACL 7 s, SPARQL-based rules 12.5 s. Oxigraph on the page is
    never given the model (`store.behind` stays true).

## A. meta (`linked-archi-meta`; its part in `.agents/tasks/large-model-footprint/` there)

- [x] `NestedNodeShape`, core-vis-shapes 0.6.1: the join inside each branch (2026-12-02).
  - 112 s → 21 ms on the large model.
  - `examples/diagram-nesting-example.ttl` and the `core-vis-nesting` profile cover a node in another view's node, a
    node in itself and a cycle of two. Two levels of nesting in two views are not reported.
  - The published rule reports the same 4 (LM-1).
- [x] `SinglePointOfFailureShape`, 3.2 and 4.0: the service's providers counted (2026-12-02).
  - Reordering the patterns alone was tried first. On the client's TriG it took 0.35 s and then 11 s for the same
    query in the same store. The counted form is a steady 0.3 s with the same finding.
  - On a generated 4.0 model, 517 → 62 ms.
  - The principles examples' expected results cover one provider, two, and one through behaviour (LM-1).
  - The published rule crashes Node with a segmentation fault on the client's TriG, so it was compared with the
    reordered form there instead.
- [x] The history notes, and *A SPARQL-based rule starts from `$this`* in `doc/guide/validation.md`, with the profile
      and the example in its tables (2026-12-02).
- [x] Checked with RDF4J 6.1 on JDK 25 (2026-12-02), the counted rule included:
  - `--syntax` on the five files;
  - `--shacl core-vis`, `core-vis-nesting`, `archimate-principles` (26), `archimate4-principles` (24);
  - `--shapes-documents`, `--registration`, `--references`;
  - `--ci`: 25 profiles, 0 errors. Its 6 syntax errors are WIDOCO output in the untracked `.out/` and `.pub/`.
- [x] Checked with Oxigraph against the published rules (`.agents/local/verify-rules.mjs`, `spof-variants.mjs`). All
      46 rules take 12.6 s in Node on the large model, with the same 2 524 results (`time-all-rules.mjs`).
- [x] `.scripts/copy-ttl-sources.sh` skips every hidden top-level directory (2026-12-02).
  - A checkout's ignored build output in `.out/` and `.pub/` declared the same namespaces as the sources and replaced
    them, so the kernel's `sync-assets --meta` took core 0.3.2's ontology and three others.
  - A clean checkout, as CI's, copies the same files as before.
- [x] Tried in la-gram before publishing, as `DEVELOPING.md` › *Trying a change before it is published* says
      (2026-12-02). Validation of the large exchange file dropped from 120 s to 20 s; the UI's hold and the memory did
      not change until part B.
- [ ] Committed and published on meta.linked.archi.

## B. The kernel (`kernel/.agents/tasks/large-model-footprint/tasks.md`)

- [ ] B4: `--nesting`, and the budget test, failing on the registry's assets (LM-3).
- [ ] B3: slow rules in the report (LM-4).
- [x] B1 and B2: the worker's copy in one native load and freed, and a large change applied as a reload (LM-2, LM-7;
      KReq 6.6, KD-29; 2026-12-02) — *validation-engine.test*.
- [x] B5: the model given to Oxigraph when SPARQL asks, `inBulk`, and the question sets listed through
      `queryMetamodels` (LM-6; KReq 1.7, KD-28; 2026-12-02) — *rdf-store.test*, *observable-store.property.test*.
  - Not done, not needed so far: term checks remembered, and `giveInBackground()`.
- [ ] Assets synced from meta once A is published, and B4's test passing.
- [x] Specs: KReq 1.7 and 6.6, KD-28 and KD-29, and the change log. KReq 6.7 and KD-30 come with B3.

## C. la-gram

- [x] C1: the import as one change, in bulk, and `knownClass` remembered (LM-5, LM-DD-5, key design decision 75;
      2026-12-02).
  - `adopt` runs after the batch, so that its events find the model tree's index told of the import.
  - The test: one change for the file's statements, and none of them written to Oxigraph until SPARQL asks, which
    then sees them all — *exchange-import-store.test*. It fails without the batch (51 changes) and without the bulk
    scope (311 quads written).
- [ ] C2: the lost window (LM-8, LM-DD-6, key design decision 76).
  - `src/platform/renderer-gone.ts` — *renderer-gone.test*.
  - *electron.spec*: `dialog.showMessageBox` stubbed in the main process, `forcefullyCrashRenderer()`, then the stub
    asked with the reason, and *Reload* showing an empty workbench.
  - Measure when Electron 44 fires `unresponsive` on Linux. If under 15 s, a test holds the thread past it with the
    delay shortened through the environment; otherwise it is a manual check, recorded here.
- [ ] C3: the console note names the slow rules (LM-4) — *app.test*.
- [ ] C5: only if the first SPARQL query's wait (about 2 s on the TriG model) matters. The SPARQL tab, the Graph tab
      and the model checks call `giveInBackground()` when opened (LM-6) — *mount-ui.test*.
- Qualified on the trial kernel (2026-12-02): typecheck, 2 360 unit tests, `npm run build`, and 111 of 113 browser
  tests. The two failures are a narrow-window timing flake, which passes alone, and the Git test *automatic conflicts
  leave the active tab alone…*, which fails the same on the registry's kernel.

## D. Release, pin, measure

- [ ] Kernel `0.1.6` released (the kernel's `RELEASING.md`). la-gram pins it exactly, with the lockfile and the
      packages' peers. The workspace and Metamodel Studio install it and run their conformance checks.
- [ ] `npm run typecheck`, `npm test`, `npm run test:browser:build`, `npm run build`, then `npm run docs:build`.
- [ ] Measure again, as in 0: LM-2, LM-5, LM-6 and LM-7. The numbers go here, against the baseline.

## E. Documents (la-gram)

- [ ] `requirements.md`: Req 6.14 (LM-4), 6.15 (LM-2), 13.18 (LM-5) and 15.18 (LM-8).
- [x] `design.md`: key design decision 75 (2026-12-02). Key design decision 76 comes with C2; the validation worker's
      and the store's sections are updated when the kernel is released.
- [ ] `tasks.md`:
  - [x] the change log (2026-12-02);
  - [ ] this work under a task of its own after Task 22, with its tests;
  - [ ] under *Queued next*: *A local recovery copy after a crash*, recorded (2026-12-02), not started.
- [ ] `docs-site/troubleshooting.md`: *A large model closes the tab or the window* (`{#large-model-memory}`).
  - The memory a model of that size needs, as measured in D.
  - Why Linux closes the largest renderer when memory runs out.
  - What helps: save or make a checkpoint first, close other large programs, swap or zram.
  - The desktop dialog.
- [ ] `docs-site/reference/desktop.md`: the two dialogs, their buttons and what each does.

## F. Spike, only if D misses LM-7

- [ ] SHACL over the worker's Oxigraph store through a `DatasetCore` adapter, with the n3 copy dropped. Measure
      SHACL's time and the renderer's memory on the large model.
- [ ] Taken if SHACL takes at most twice as long (18 s) and the renderer stays under 2.0 GiB. Otherwise, why not is
      recorded here.
