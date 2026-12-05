# Tasks: large models

Recorded 2026-12-02. Done 2026-12-02 and 2026-12-03, not yet published or released: parts 0, A, B, C (but C5, not
needed), E and F, tried in la-gram on the kernel packed from its checkout. Left: D's desktop measurement and
release. `LM-n` is in `requirements.md`, `LM-DD-n` and the part letters in `design.md`.

Parts A, B and C can go side by side. D needs A and B; F only runs if D's measurement misses LM-7.

## 0. Baseline

- [x] `scripts/bench.mjs` takes exchange files and reports the renderer's peak resident memory, the longest hold of
      the UI thread and the validation's timing (C4, LM-9; 2026-12-03).
- [x] Measure the client's files and generated models of 100 000 and 300 000 triples, with nesting (2026-12-03).
      The files stay out of the repository.
- [x] Confirm or revise LM-2, LM-5 and LM-7 in `requirements.md` from the numbers (2026-12-03): LM-2 and LM-5 are
      met; LM-7 is revised.
- Measured in Chrome with `npm run bench` (models only, `npm run build:web` on the trial kernel: parts A–C, the
  yield, Oxigraph 0.5.13; 2026-12-03). *Held* is the longest gap between two ticks of a 50 ms timer.

  | Model | Open | Longest task, held | Findings after | Validated in the worker: all (SHACL, SPARQL) | Renderer peak: opening, in all; after |
  |---|--:|--:|--:|--:|--:|
  | generated, 100 000 triples, nesting 0.5 (113 242) | 2.9 s | 0.9, 1.0 s | 8.2 s (789) | 5.1 s (3.5, 1.5 s) | 1.2, 1.2; 0.8 GiB |
  | generated, 300 000 triples, nesting 0.5 (339 691) | 4.2 s | 2.3, 2.6 s | 21.6 s (2 404) | 16.1 s (10.4, 5.4 s) | 1.9, 2.2; 1.3 GiB |
  | the client's TriG (527 724), opened | 6.2 s | 2.0, 2.2 s | 25.5 s (3 218) | 16.9 s (7.3, 9.1 s) | 3.6, 3.8; 1.8 GiB |
  | the large exchange file (365 126), imported | 6.1 s | 3.1, 4.6 s | 23.4 s (3 013) | 15.0 s (8.7, 5.9 s) | 2.9, 3.1; 1.5 GiB |

  - The 100 000-triple row is from the run before the yield and Oxigraph 0.5.13 (2026-12-02).
  - The import holds the page 5.6 s in all, 3.1 s at most in one task. Before the yield, it was 6.2 s and 5.1 s.
  - Before the changes, in Chrome, the import held the page 14 s and its findings came after 146 s; the renderer
    peaked at 3.27 GiB.
- Measured in the desktop build (`npm run electron`'s `dist/electron`) with `.agents/local/measure-electron.mjs`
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
  | the client's TriG, *Open…* (2026-12-03, twice) | + the yield, the terms remembered, Oxigraph 0.5.13 | 2.1 s | 2.2 s | 23.6 s (3 218) | 3.36–3.37, 3.1 GiB |
  | the large exchange file, *Import…* (2026-12-03, twice) | the same | 5.2 s | 3.3–4.7 s | 22.9 s (3 013) | 2.5–2.8, 2.3–2.4 GiB |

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
- [x] `TechnologyServingBusinessDirectlyShape`, 4.0: what makes the served element the business's is tested in a
      `FILTER EXISTS` (2026-12-02, after B4 found it).
  - 18 s → 0.2 s on the generated 300 000-triple model with nesting, with the same 70 results. The 3.2 rule has no
    union and takes 0.2 s.
  - Moving the join into each branch, as for `NestedNodeShape`, made it slower: 44 s.
  - The 4.0 principles example gains the one branch it did not cover: a function a business actor performs itself.
    The published rule reports it too (LM-1).
  - Not yet committed in meta.
- [x] The history notes, and *A SPARQL-based rule starts from `$this`* in `doc/guide/validation.md`, with the profile
      and the example in its tables (2026-12-02).
- [x] Checked with RDF4J 6.1 on JDK 25 (2026-12-02), the counted rule and the third rule included:
  - `--syntax` on the five files and the 4.0 principles example;
  - `--shacl core-vis`, `core-vis-nesting`, `archimate-principles` (26), `archimate4-principles` (25), `archimate4`;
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
- [x] Committed and pushed to meta's `main` (`5eb8e32`, 2026-12-02), all but the third rule.
- [ ] Published on meta.linked.archi. At 20:25 that day the kernel's `sync-assets --check` still found the site's
      `core-vis-shapes.ttl` and both principle-shapes files different.

## B. The kernel (`kernel/.agents/tasks/large-model-footprint/tasks.md`)

- [x] B4: `--nesting`, and the budget test, failing on the registry's assets (LM-3; 2026-12-02) —
      *bench-sparql-rules.test* in the kernel, *bench-model.test* here.
  - On `0.1.5`'s assets, 4.0's `NestedNodeShape` takes 269 s, and 3.2's `SinglePointOfFailureShape` crashes the
    test's worker.
  - It found a third slow rule, 4.0's `TechnologyServingBusinessDirectlyShape`, at 20 s (part A).
- [x] B3: slow rules in the report's timing, 500 ms or more (LM-4; KReq 6.7, KD-30; 2026-12-02) —
      *sparql-constraints.test*, *validation-engine.test*.
- [x] B1 and B2: the worker's copy in one native load and freed, and a large change applied as a reload (LM-2, LM-7;
      KReq 6.6, KD-29; 2026-12-02) — *validation-engine.test*.
- [x] B5: the model given to Oxigraph when SPARQL asks, `inBulk`, and the question sets listed through
      `queryMetamodels` (LM-6; KReq 1.7, KD-28; 2026-12-02) — *rdf-store.test*, *observable-store.property.test*.
  - Term checks remembered (2026-12-03, the kernel's KD-31): `check` took 0.75 s of the import's longest task.
  - Not done, not needed so far: `giveInBackground()`.
- [x] Oxigraph 0.5.13 in the kernel, where it was 0.5.11 (2026-12-03, KD-31). 0.5.11 corrupted its memory now and
      then under heavy use: segmentation faults in Node, and one crashed renderer in Chrome while it validated the
      generated 300 000-triple model. la-gram and la-gram-git declare `^0.5.13` with it: one copy.
- [x] B4's test passes on the assets synced from meta's working copy (2026-12-02).
- [ ] Assets synced from the site once A is published: `sync-assets --check` shows the same bytes.
- [x] Specs: KReq 1.7, 6.6 and 6.7, KD-28, KD-29 and KD-30, and the change log.

## C. la-gram

- [x] C1: the import as one change, in bulk, and `knownClass` remembered (LM-5, LM-DD-5, key design decision 75;
      2026-12-02).
  - `adopt` runs after the batch, so that its events find the model tree's index told of the import.
  - The test: one change for the file's statements, and none of them written to Oxigraph until SPARQL asks, which
    then sees them all — *exchange-import-store.test*. It fails without the batch (51 changes) and without the bulk
    scope (311 quads written).
- [x] C1 follow-up: the import starts in a task after the one that loaded ArchiMate 3.2 (LM-5; 2026-12-03).
  - Profiled in Chrome (`.agents/local/profile-open.mjs … import`), the longest task was 5.5 s: the metamodel's end
    (1.1 s: the palette, the relationship table), then the import's batch (2.4 s, `check` 0.75 s of it) and `adopt`.
  - The test: a task queued as the metamodel loads runs before the import writes — *exchange-import-store.test*. It
    fails without the yield.
- [x] C2: the lost window (LM-8, LM-DD-6, key design decision 76; 2026-12-03).
  - `src/platform/renderer-gone.ts`: the dialogs' words and `RendererWatch`, without Electron — *renderer-gone.test*,
    eight tests, the timing on fake timers.
  - `electron-main.ts` hands the window to it.
  - *electron.spec*: `dialog.showMessageBox` stubbed in the main process, the renderer stopped — `SIGKILL` on Linux,
    as the system stops it when memory runs out, `forcefullyCrashRenderer()` elsewhere — then the stub asked with
    the reason, the log line, and *Reload* starting la-gram again without the model.
  - Checked by hand: Electron 44 on Linux did not fire `unresponsive` for a page held 60 s, with or without input
    sent by `webContents.sendInputEvent` (`.agents/local/unresponsive-timing.mjs`). No test drives the *Wait* or
    *Reload* box; *renderer-gone.test* covers its timing.
- [x] C4: `scripts/bench.mjs` takes exchange files, imported with *File › Import ArchiMate exchange…*, and
      `--nesting`; it reports the longest hold of the UI thread, the worker's timing with its slowest rules, and the
      renderer's peak resident memory (LM-9; 2026-12-03). `DEVELOPING.md` › `npm run bench`.
- [x] C3: the console note names the slow rules, by local name, slowest first (LM-4; 2026-12-02) —
      *create-app.test*.
- [ ] C5: only if the first SPARQL query's wait (about 2 s on the TriG model) matters. The SPARQL tab, the Graph tab
      and the model checks call `giveInBackground()` when opened (LM-6) — *mount-ui.test*.
- [x] C6: validation, a module (Req 6.16, key design decision 77; 2026-12-03), asked for after the desktop app
      crashed on the client's model. On unless switched off — *File › Settings… › Modules*, `?validation=off`, a
      deployment's `modules.validation`. Off: no worker, nothing copied, kept or run for validation, the Validation
      tab says so, with *Switch on*.
  - Measured in Chrome on the client's TriG (`.agents/local/measure-validation-off.mjs`, twice each):

    | Validation | Model in | Renderer at its peak | 5 s after |
    |---|---|---|---|
    | on | 6.8–6.9 s, findings after 26–32 s (3 218) | 3 613–3 787 MiB | 1 975–2 371 MiB |
    | off | 5.7 s | 1 759 MiB | 759–771 MiB |
  - *create-app.test* (off, on, off again; switched off while due), *modules.test* (`moduleChosen`),
    *mount-ui.test*, *validation-panel.test*, *workbench.spec* (Settings › Modules, *Switch on*, `?validation=off`).
  - 2 376 unit tests; 110 of 112 browser tests without *electron.spec*, the same two known failures.
- [x] C7: a large model, not validated by itself (Req 6.17, key design decision 78; 2026-12-03), asked for with C6.
      Past *Settings › Validation › Validate by itself, models up to* (200 000 triples by default), a model that opens,
      is imported or grows past it is held before any of it is encoded for validation; the tab says how large it is,
      with *Validate anyway* and *Limit…*.
  - The client's TriG in Chrome, as la-gram now opens it: held, the renderer at 1 762 MiB at most and 745 MiB after,
    as with validation off.
  - *create-app.test* (held as it opens, none of it given to validation; validated anyway, held again; a smaller
    model; no limit), *mount-ui.test*, *validation-panel.test*, *workbench.spec* (held, *Validate anyway*, *Limit…*,
    any size kept).
  - 2 379 unit tests; the module browser tests (10) and *electron.spec* (3) on the desktop build made again with C6
    and C7.
- Qualified on the trial kernel (2026-12-03, Oxigraph 0.5.13): typecheck, 2 371 unit tests, `npm run build:web`,
  and 109 of 111 browser tests without *electron.spec*. The two failures are known: the About test reads the icon
  before it is decoded now and then (it passed two of three times alone), and the Git test *automatic conflicts
  leave the active tab alone…* fails the same on the registry's kernel.

## D. Release, pin, measure

- [x] Kernel `0.1.6` packed and pinned (2026-12-03). la-gram pins it exactly, with the lockfile and the packages'
      peers; the lockfile names the registry's archive and its integrity. The workspace and Metamodel Studio install
      the same archive, and their checks pass (the kernel's `specs/kernel/tasks.md`).
- [x] Pinned (2026-12-03): `npm ci --offline` from the archive, typecheck, 2 371 unit tests, `npm run build`, the
      browser suite (110 of 111 without *electron.spec*, the Git test failing as on `0.1.5`), *electron.spec*'s three,
      `npm run docs:build`.
- [ ] Kernel `0.1.6` published (the kernel's `RELEASING.md`): `npm ci` finds it on the registry only then.
- [x] On the trial kernel (2026-12-03): `npm run typecheck`, `npm test` (2 371), `npm run build:web`, the browser
      suite without *electron.spec* (109 of 111, the two known failures), `npm run docs:build` (strict, clean).
- [x] `npm run build:electron` and *electron.spec*: three tests, the renderer killed with `SIGKILL` included
      (2026-12-03).
- [x] Measured again in Chrome, as in 0 (2026-12-03): LM-2 and LM-5 met, LM-7 revised. LM-6: the TriG opened, Oxigraph
      on the page is given the model only when SPARQL asks (*rdf-store.test*).
- [x] Measured again in the desktop build, with `.agents/local/measure-electron.mjs` (2026-12-03; the last rows of
      0's desktop table). Validation in the worker: 16.4 s for the TriG (SHACL 7.0 s, the rules 8.9 s), 14.7 s for the
      exchange file (8.6 s, 5.7 s). Oxigraph on the page is never given the model.

## E. Documents (la-gram)

- [x] `requirements.md`: Req 6.14 (LM-4), 6.15 (LM-2, LM-3), 13.18 (LM-5) and 15.18 (LM-8) (2026-12-03).
- [x] `design.md`: key design decisions 75 (2026-12-02) and 76 (2026-12-03), the benchmark's row in *Running*. The
      store's section and the validation worker's (*Off the UI thread*) describe kernel `0.1.6` (2026-12-03).
- [x] `tasks.md` (2026-12-03):
  - [x] the change log, 2026-12-02 and 2026-12-03;
  - [x] Task 23, after Task 22, with its tests;
  - [x] under *Queued next*: *A local recovery copy after a crash* and *`CapabilityWithoutBehaviorRealizationShape`
        on a large model*, recorded, not started; the known limitation of memory.
- [x] `docs-site/troubleshooting.md`: *A large model closes the tab or the window* (`{#large-model-memory}`): the
      memory each size needs, measured; why Linux stops the largest program; what helps; the system's log line; the
      desktop dialog (2026-12-03).
- [x] `docs-site/reference/desktop.md`: *When the window stops* (`{#window-stops}`), the two dialogs, their buttons and
      what each does (2026-12-03).
- [x] `DEVELOPING.md`: `npm run bench` (exchange files, `--nesting`, the table's columns) and `npm run bench:model`
      (`--nesting`).

## F. Spike, only if D misses LM-7

D missed LM-7: importing the large exchange file peaks the renderer at 2.9 GiB in Chrome.

- [x] SHACL over the worker's Oxigraph store through a `DatasetCore` adapter, with the n3 copy dropped
      (`.agents/local/spike-shacl-oxigraph.mjs`, 2026-12-02). On the client's TriG, in Node:
  - rdf-validate-shacl over the worker's n3 copy: 35 s;
  - over Oxigraph's copy of the same data graph: unfinished after 23 minutes. Each `match` is a call into
    WebAssembly, and its results are made into JavaScript objects again;
  - the n3 copy, with the engine's indexes, takes 491 MiB of heap.
- [x] Not taken (2026-12-02). SHACL takes more than 40 times as long, where twice was the limit. Even without the n3
      copy, the renderer would stay over 2.0 GiB: about 2.4 GiB on the import.

## Open: renderer crashes that are not for memory

Recorded 2026-12-03, after the desktop app on Oxigraph 0.5.13 crashed (`crashed, exit code 139`) shortly after the
client's TriG opened. Not explained yet.

- Not memory: the machine had 37 GB free, and the system stopped nothing. The kernel's log says
  `segfault at 2 … error 6 in electron`: the renderer's main thread wrote to address 2, inside V8, where it makes a
  handle for a new string — V8's own data was overwritten.
- Not new: the kernel's log of that machine has 16 such crashes since 2026-11-17 — Chrome tabs and the desktop app,
  12 of them in a worker thread (`DedicatedWorker`), where validation runs, the others on the page; two on 2026-12-02
  before any of this work. The memory kills were apart from them (2026-11-17, 2026-11-26 the desktop app at 3.8 GB,
  2026-12-01).
- So Oxigraph 0.5.13 (KD-31 in the kernel) did not end them. Node runs of the rule-budget work on 0.5.11, which crashed
  in four of nine early on 2026-12-03, crashed in one of 18 later that day: alone on one of the fast cores.
- Of the 14 crashes the kernel's log gives a CPU for, 10 were on one core, one of the CPU's two fastest; the other fast
  core had one. The CPU, a 13th-generation Intel Core desktop part, is of the family Intel found degrading under
  elevated voltage (*Vmin shift instability*); the machine's firmware carries a microcode older than Intel's fix, the
  system loads a newer one at boot.
- Two causes are left, not told apart: a fault in V8 running Oxigraph's WebAssembly (only V8 programs crashed, but
  they are the heaviest the machine runs), or that core. To tell them apart: la-gram run without the two fast cores
  for a while (`taskset -c 0-3,8-31 npm run electron`); the firmware updated; local crash dumps from the desktop app
  (Electron's `crashReporter`, never uploaded), for a stack.
- Scripts, in `.agents/local/`: `stress-core.mjs` (every round's results against the first), `stress-version.mjs` and
  `stress-oob-ox.mjs` (another Oxigraph build, separate or as the only module), `cpu-check.mjs`.
