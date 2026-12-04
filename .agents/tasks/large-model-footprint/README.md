# Large models: memory, validation time, a lost window

Recorded 2026-12-02, la-gram `0.6.0-alpha` on kernel `0.1.5`. Parts A, B1, B2, B5 and C1 done the same day, not yet
published or released. A follow-up of Task 22 (*Large models —
performance*), whose benchmark did not have what made this model slow.

## Goal

A large model opens and is validated without taking the machine's memory or holding the UI for long. The model here,
*the large model* below, is a client's architecture: an ArchiMate 3.2 exchange file of 9.3 MB with 3 484 elements,
6 499 relationships and 542 views, 365 126 triples. Where the desktop window is lost all the same, it says so and offers to reload instead of
freezing.

On Ubuntu the browser tab crashed and the desktop app stopped responding; on a Mac it worked. Nothing in la-gram is
Linux-specific. The system journal shows the machine out of memory on 26 Nov and 1 Dec, with 61 GiB of RAM and 8 GiB of
swap used up. The kernel's out-of-memory killer then took la-gram's renderer, 3.7 GiB, because Chromium and Electron
give renderers `oom_score_adj` 300 so that they go first. macOS compresses memory and grows its swap instead, so the
same footprint only made it slower.

## What was measured (2026-12-02)

Chrome 145 on the production build; Node 22 for the kernel's parts; i9-13900K, 61 GiB, Ubuntu 26.04. The model is a
client's: it stays out of every repository, and only its numbers are recorded, not its name.

| What | Measured |
|---|---|
| Renderer (page and worker) | 845 MiB ready; 3.27 GiB at the peak; 2.96 GiB after. The page's JS heap is 267 MiB, the rest is the worker and WebAssembly |
| Import, *File › Import ArchiMate exchange…* | 13.6 s on the UI thread, up to 14 s without a frame; 146 s until the findings |
| Whole-model validation in the worker | 120 s: SHACL 9 s, tables 0.1 s, SPARQL-based rules 111 s, references 0.3 s |

What causes it:

1. **Two published rules take nearly all the validation time.**
   - core-vis's `NestedNodeShape` takes 115 s. Its `UNION`'s first branch is evaluated on its own: every placement
     with a view paired with every other, before the join with `$this arch-vis:inNode ?value`. Rewritten with the
     join inside each branch, it takes 21 ms with the same findings. Oxigraph 0.5.13 is no faster (115 s).
   - ArchiMate's `SinglePointOfFailureShape` takes from 3 s to 141 s from run to run of the same query; why it varies
     is not known. With the providers counted, it is a steady 0.3 s.
   - All 46 rules, the two rewritten: 286 s → about 12 s in Node, the same 2 524 results. The slowest left takes 2.9 s
     (`CapabilityWithoutBehaviorRealizationShape`); on the client's 527 724-triple TriG, 5.4 s.
2. **Four copies of the model live in one renderer process** (Node, the large model):
   - on the page: the n3 copy (409 MiB) and Oxigraph's (315 MiB of WebAssembly);
   - in the worker: its n3 copy with the extras (708 MiB) and its Oxigraph copy (600 MiB).
   - WebAssembly memory never shrinks.
3. **The import writes to Oxigraph one quad at a time.**
   - `ObservableRdfStore.addQuads` takes 9.2 of the import's 12.2 s (a CPU profile), 8.0 s of it in Oxigraph's own
     `addQuads`.
   - The store tells its subscribers 137 000 changes, so the worker gets 137 000 messages.
   - Of the model, Oxigraph is needed only by SPARQL: the SPARQL editor, model checks and the Graph tab.
4. **The worker's Oxigraph copy is also built quad by quad.**
   - Building it takes 55 s and 570 MiB; one native load of N-Triples takes 2.1 s and 402 MiB.
   - A model opened reaches the worker as one change, applied quad by quad.
5. **The desktop app does not handle `render-process-gone`.** A killed renderer leaves a blank, dead window, where
   Chrome would show *Aw, Snap!*
6. **The benchmarks never nest.** `bench-model.mjs` writes no `arch-vis:inNode`; the large model has 5 213. That is why
   Task 22 did not see cause 1.

## What is proposed (to be confirmed)

1. **The rules are fixed in meta** (LM-DD-1). The kernel does not rewrite published queries: the metamodel is data.
2. **The model reaches Oxigraph when SPARQL asks for it** (LM-DD-2). It arrives in one native load and is never given
   quad by quad.
3. **The worker's Oxigraph copy is built in one native load** (LM-DD-3). A change larger than the incremental limit is
   applied as a reload.
4. **A slow rule is named** (LM-DD-4): the report carries each slow rule's time.
5. **The import is one change** (LM-DD-5): one batch, and one message to the worker.
6. **The desktop app recovers a lost window** (LM-DD-6): it says why and offers *Reload*. When the window is
   unresponsive, it offers *Wait* or *Reload*.
7. **Not done:**
   - lowering renderer `oom_score_adj` (not without privileges);
   - V8 heap flags (no heap limit was reached);
   - crash recovery by autosave, which is queued as a feature of its own.

## Order

Cause 1 alone accounts for 110 of the 120 s, so it comes first. The parts are independent until the kernel release:

1. Baseline (`tasks.md` 0).
2. meta, then the kernel and la-gram side by side (`tasks.md` A–C).
3. The kernel release, pinned in la-gram and the workspace (D).
4. Documents (E).
5. A spike, only if the memory target is missed (F).

## Where it stands

The first part is committed in the three repositories (2026-12-02): meta's part A, the kernel's B1, B2 and B5,
la-gram's C1. The rest is not committed yet (2026-12-03), and nothing is published or released. Each change was
tried in la-gram on the kernel packed from its checkout, installed with `--no-save` with Oxigraph 0.5.13, as
`DEVELOPING.md` › *Trying a change before it is published* describes for every change to meta or the kernel.
la-gram is left on that archive (`npm ci` goes back), and the kernel's `assets/` on meta's working copy.

- **meta, part A**: done 2026-12-02 in the `linked-archi-meta/` checkout
  (`linked-archi-meta/.agents/tasks/large-model-footprint/`).
  - core-vis-shapes 0.6.1, both principle-shapes files, and then 4.0's `TechnologyServingBusinessDirectlyShape`,
    which B4's test found.
  - The `core-vis-nesting` profile and its example; a case added to the 4.0 principles example.
  - *A SPARQL-based rule starts from `$this`* in `doc/guide/validation.md`.
  - Meta's checks pass with RDF4J 6.1 (`--ci`: 25 profiles, 0 errors). The findings are the same as the published
    rules' in RDF4J and in Oxigraph.
- **The kernel, B1–B5**: done 2026-12-02 (KD-28, KD-29, KD-30; the kernel's
  `.agents/tasks/large-model-footprint/`). Then Oxigraph 0.5.13 and the terms checked once (KD-31, 2026-12-03).
- **la-gram, C1–C4**: done 2026-12-02 and 2026-12-03 (key design decisions 75 and 76).
- **Part 0 and D measured in Chrome** (2026-12-03, `tasks.md` 0): LM-2 and LM-5 met, LM-7 revised. **F** done: not
  taken.
- **Left**: the desktop build measured again and *electron.spec* run on it, once no desktop app runs from
  `dist/electron`; then committing, publishing meta, releasing the kernel and pinning it (D).
- **Measured in the desktop app** (`tasks.md` 0). On the client's TriG (527 724 triples) as *File › Open…* opens it:
  - the renderer peak is 4.75 → 3.4–3.7 GiB;
  - the findings come after 51 → 27 s;
  - the UI is held at most 2.1 s.
  On the large exchange file, the UI is held 12 → 5 s.
- **Not started**: C5 (if needed), and D's release.
- **Scripts**, kept in the untracked `.agents/local/` for parts 0, B4 and D; `tasks.md` 0 makes a benchmark of them:
  - `verify-rules.mjs`: each changed rule against meta's `HEAD`, on Oxigraph;
  - `time-all-rules.mjs`: every rule la-gram runs for a 3.2 model, timed;
  - `export-model.mjs`: an exchange file imported in the built app, saved as TriG;
  - `measure-import.mjs`: an exchange file imported in the built app in Chrome, with the renderer's memory, the UI's
    longest hold and the validation's timing;
  - `measure-electron.mjs`: the same in the desktop build, for *Import…* or *Open…*, a file of any size;
  - `profile-open.mjs`: a CPU profile of *Open…* in Chrome, by source;
  - `spof-variants.mjs`, `tsbd-variants.mjs`, `tsbd-branches.mjs`, `cwbr-variants.mjs`: one rule's forms timed and
    compared;
  - `profile-open.mjs … import`: also the longest stretch without idle, and who calls a function (`CALLERS=`);
  - `open-watch.mjs`: a model opened in Chrome, with what the page says and the renderer's memory;
  - `stress-oob.mjs`: the rule budget's work again and again in one process (KD-31);
  - `unresponsive-timing.mjs`: when Electron says a held window is unresponsive;
  - `spike-shacl-oxigraph.mjs`: part F;
  - `count-trig.mjs`: a TriG file's quads by graph.

## Files

- `requirements.md`: what la-gram, the kernel and meta do (LM-n).
- `design.md`: how, and the choices made (LM-DD-n).
- `tasks.md`: the checklist across meta, the kernel and la-gram. The kernel's part is also in
  `kernel/.agents/tasks/large-model-footprint/tasks.md`.
