# Design: large models

## A. The two rules (meta)

**`NestedNodeShape`** (core-vis-shapes). Oxigraph evaluates the `UNION` on its own before joining it with
`$this arch-vis:inNode ?value`. The first branch then pairs every placement that has a view with every other. Measured
on the large model:

- that branch alone takes 114.9 s;
- the cycle branch takes 8 ms;
- the same query on Oxigraph 0.5.13 takes 115 s.

The join goes into each branch (core-vis-shapes 0.6.1):

```sparql
SELECT $this ?value
WHERE {
    { $this arch-vis:inNode ?value . $this arch-vis:view ?view . ?value arch-vis:view ?other . FILTER(?view != ?other) }
    UNION
    { $this arch-vis:inNode ?value . $this arch-vis:inNode+ $this . }
}
```

It takes 21 ms with the same findings, since a join distributes over a union. The `FILTER(EXISTS {…} || EXISTS {…})`
form takes 20 ms; the union is kept because it reads as the published rule does.

**`SinglePointOfFailureShape`** (ArchiMate 3.2 and 4.0 principle shapes, the same query). The `FILTER NOT EXISTS` is
evaluated for each service and provider found, and its pattern begins with every typed resource (`?infra2 a
?infraType2`). The service's providers are counted instead:

```sparql
SELECT $this (SAMPLE(?provider) AS ?infra)
WHERE {
    $this rdf:type/rdfs:subClassOf* am:ExternalBehaviorElement .
    { ?provider am:realizes $this . }
    UNION
    { ?behaviour am:realizes $this . ?provider am:assignedTo ?behaviour .
      ?behaviour rdf:type/rdfs:subClassOf* am:InternalBehaviorElement . }
    ?provider a ?type .
    FILTER(?type IN (am:Node, am:Device, am:SystemSoftware))
}
GROUP BY $this
HAVING (COUNT(DISTINCT ?provider) = 1)
```

`?infra` stays the message's variable. The kernel puts the target pattern first in the outer `WHERE`, which a grouped
query takes as it is; RDF4J reports the principles examples' expected results with it.

Measured:
- 3.2 on the large model: from 3 s to 141 s → a steady 0.2 s, the same finding.
- 3.2 on the client's TriG: a steady 0.3 s.
- 4.0 on a generated 300 000-triple model: 517 → 62 ms.

Reordering the published query's patterns so that each group starts from the service was tried first. It gives the
same results by construction, but Oxigraph's time for it still varied, 0.35 s and then 11 s for the same query in the
same store. The published query itself crashed Node with a segmentation fault on the client's TriG.

**Fixtures** (done 2026-12-02).
- `examples/diagram-nesting-example.ttl` and the `core-vis-nesting` profile:
  - a node in another view's node, a node in itself, and a cycle of two, each reported;
  - two levels of nesting in two views, not reported;
  - the published rule reports the same four.
- The principles examples already have a service with one provider, one with two, and one provided through behaviour,
  among their expected results.

The kernel's timing test (B4) is the Oxigraph check that meta's RDF4J run and small examples cannot be.

**The audit.** Every bundled `sh:select` is timed by B4's test. A rule over the budget is rewritten in meta the same
way.

## B. The kernel

**B1. The worker's Oxigraph copy in one native load.**
- `ValidationEngine.rebuildSparqlData` writes the data as N-Triples and loads it once (`no_transaction`).
- Quads N-Triples cannot carry unchanged are added one by one: blank nodes (renamed by a bulk load) and directional
  literals. The test is `canLoadAsTriples`.
- The context graph is loaded the same way, into its graph.
- The store it replaces is freed (`free()`), and so is the engine's own on a new `dispose()`, which
  `InlineValidationService.dispose` calls. WebAssembly memory does not shrink, but freed memory is used again, so a
  model opened three times does not take three copies.
- The quad split and the N-Triples writing move out of `observable-store.ts` into one module, `rdf-engine/native-load.ts`,
  which both use.

**B2. A large change is a reload.**
- `ValidationEngine.apply` takes a change larger than the incremental limit (`limit`: `max(FULL_FLOOR, size /
  FULL_SHARE)`) as a reload.
- It marks the whole model to validate, so `touch` returns at once, and updates the n3 copy and the references as now.
- The Oxigraph copy is left until the end and then rebuilt by B1. A model opened or imported arrives as one such change
  (C1).

**B3. Slow rules named.**
- `SparqlRunner.run` times each constraint.
- `PlainReport.timing.slowRules` lists those that took 500 ms or more, `{ shape, ms }`, slowest first, for a whole
  validation and an incremental one alike.
- The worker posts the whole report, so `onTiming` receives it with the rest of the timing (done 2026-12-02; the
  kernel's KD-30).

**B4. Nesting in the generated model, and a budget** (done 2026-12-02).
- `scripts/bench-model.mjs` gets `--nesting <share>`. In each view, the first Location, which may aggregate any
  element, is made large, and that share of the view's other nodes is drawn inside it with `arch-vis:inNode`, as the
  converters write it. It is off by default and the model is then the same, so Task 22's numbers stay comparable.
  la-gram's copy of the script is the same file.
- `src/rdf-engine/__tests__/bench-sparql-rules.test.ts` is in the kernel's `timing` project:
  - for 4.0 and 3.2, it generates 300 000 triples with half of each view's nodes nested and loads them natively,
    beside every metamodel graph, as the worker's copy holds them;
  - it runs each bundled constraint alone and prints the times;
  - it fails when one takes more than 10 s. Like the kernel's other timing tests it runs locally, not on CI.

**B5. The model given to Oxigraph when SPARQL asks for it** (done 2026-12-02; the kernel's KD-28). In
`ObservableRdfStore`:
- **No backlog.** A flag, `stale` (`behind`), says whether the inner store holds an earlier state of the model, or none
  of it.
- **Writes.**
  - A default-graph write is made in canonical form and its terms are checked as before, refused now as Oxigraph would
    refuse them.
  - It reaches the copy alone while the inner store is behind, inside `inBulk(fn)`, or when it has 5 000 quads or more.
    It then leaves the inner store behind.
  - A small write while the inner store holds the model reaches both, as before, so that SPARQL after an edit does not
    wait for the model again.
  - The background giving goes.
- **Removals.**
  - The whole model removed clears the inner store's default graph, and the two agree again.
  - Otherwise, a removal crosses into the inner store only while it holds the model, and a large one leaves it behind.
- **Reads are unchanged.**
  - The default graph is read from the copy.
  - Every graph is read from the copy and the inner store's named graphs while the inner store is behind.
  - One named graph is read from the inner store.
- **Giving.**
  - `query`, `update`, a default-graph `load` and `size` call `giveAll` first, as before.
  - `giveAll` clears the inner store's default graph and gives it the copy: the quads N-Triples carries in one native
    load (B1's module), the rest one by one. A refused quad leaves the model and is told as removed.
  - About 2 s on the client's 527 724 triples.
- **The questions.** `listQuestions` reads the question sets through `queryMetamodels`. It ran at every metamodel load
  and gave Oxigraph the model on opening a file, 1.8 s.
- **Not done, not needed so far.**
  - `giveInBackground()` (C5).
  - Remembering accepted terms in `OxigraphRdfStore.check`. What is left of the import's 5 s on the UI thread is to be
    profiled before either.
- **What does not change.** Diffs, notifications, recording, batching, stamps, `onEveryWrite`, undo and collaboration
  all work on the copy, as before.
- **Tests.**
  - A property test (fast-check): random adds and removals, small and large and in bulk, and queries, against a
    reference n3 store. It checks the same reads throughout, and that SPARQL sees the model the copy holds. It fails on
    a store that never gives the model.
  - Readers of `.inner`: the workspace reads only `check` and `canonical` there, and calls `giveAll()` itself before
    its inventory.

## C. la-gram

**C1. The import as one change** (done 2026-12-02; key design decision 75).
- `App.importArchiMate` runs `applyExchangeModel`, and the deletion of the empty default view, in one `store.batch`
  and `store.inBulk`. Helpers like `withoutStamps` serve a store without them.
- `adopt` runs after the batch, as before, with its repairs and its events. Its `model-loaded` must find the model
  tree's index (`ModelContentsIndex`, told by `subscribe`) told of the import; inside the batch, it would not be.
- `knownClass` is remembered for the import, since there are few types and thousands of lookups.
- Subscribers get one change instead of 137 000. The validation worker gets one message, and B2 applies it as a
  reload. Oxigraph is given none of the file until SPARQL asks.

**C2. The lost window (desktop).**
- `src/electron-main.ts` handles the renderer going and the window becoming unresponsive.
- What the dialogs say comes from a pure function in `src/platform/renderer-gone.ts`, so that it is unit-tested
  without Electron.
- **Gone** (`render-process-gone`, not `clean-exit`):
  - a message box: *la-gram stopped* and why, by `reason`. `killed` on Linux says that the system usually does that
    when memory runs out.
  - It says that changes not saved are lost and that checkpoints (*History*) are kept, with *Reload* and *Close*.
  - *Reload* starts la-gram with no model, as at launch. Nothing reopens by itself, so a model that kills the renderer
    cannot do it in a loop.
  - The reason and exit code go to the main process's log.
- **Unresponsive**:
  - 20 s after `unresponsive`, if `responsive` has not come, a message box with *Wait* and *Reload*.
  - The box is closed by an `AbortSignal` when the window responds.
  - *Reload* calls `forcefullyCrashRenderer()`, then `reload()`, Electron's way out of a hung renderer. A renderer
    la-gram stops this way does not bring up the *Gone* dialog: a flag set before the call says so.
  - It is never shown during C1's import, which then holds the thread for less than 5 s (LM-5).

**C3. The console note.** `slowValidationNote` adds B3's slow rules, for example `slowest: NestedNodeShape 110 900 ms`.

**C4. The benchmark.** `scripts/bench.mjs` takes exchange files, which it imports with *File › Import ArchiMate
exchange…*, and `--nesting`. Besides what it reports now, it reports:

- the renderer's peak resident memory, from the process tree of the Chrome it launched;
- the longest time the UI thread was held, from the longest gap between two ticks of a 50 ms page timer;
- the validation's timing.

The client's file is named by path and never copied into `test-results/`.

**C5. SPARQL coming**, only if the first query's wait matters (about 2 s on the client's TriG). Opening the SPARQL
tab, the Graph tab or the model checks would call `store.giveInBackground?.()`, so that the first query does not wait
for the load.

## Key design decisions

**LM-DD-1. The rules are fixed where they are published.**
- The metamodel is data: the kernel does not rewrite queries meta publishes, and the bundled assets stay byte-identical
  copies of meta's.
- Rule cost is now guarded where the engine that runs it lives: B4, in the kernel. meta's checks run on RDF4J with
  small example models and could not show it.
- The rules go out as a patch of core-vis-shapes and of each principle-shapes file, with the same findings.

**LM-DD-2. Oxigraph holds the model only for SPARQL** (the kernel's KD-28).
- Since Task 22 part 4, every read of the model is answered by the n3 copy. Oxigraph's copy of the model serves only
  SPARQL over it: the SPARQL editor, model checks and the Graph tab.
- Writing it costs 8 of the import's 12 s and 315 MiB of WebAssembly that never shrinks.
- The first SPARQL query now pays for the load: about 2 s on the client's 527 724-triple TriG. C5 would take that off
  it, if it matters.
- This replaces Task 22's background giving, whose quad-by-quad slices spent the same 8 s, only spread out.

**LM-DD-3. The worker's copy is rebuilt, not followed, for a large change** (KD-29).
- A native load is 26 times faster than adding quad by quad (2.1 s against 55 s) and takes 30% less memory (402 against
  570 MiB).
- Past the incremental limit everything is validated again anyway, so following the change quad by quad buys nothing.

**LM-DD-4. Slow rules are named, and budgeted in tests, not stopped at run time** (KD-30).
- Oxigraph's JavaScript API cannot interrupt a query. Stopping one would mean terminating the worker and giving it the
  model again.
- A slow rule is therefore said, every time it runs, and kept out by B4 before a release.

**LM-DD-5. An import is one change** (la-gram's key design decision 75).
- It is not an edit (no stamps, no undo), so nothing needs its steps.
- 137 000 changes cost 137 000 messages to the worker and as many deliveries to every subscriber.

**LM-DD-6. A lost window says why and starts afresh** (la-gram's key design decision 76).
- A dead window with no word is the worst case: the user cannot tell a crash from a hang.
- Reloading without reopening the model keeps a model that kills the renderer from doing it again unasked.
- The unresponsive dialog waits 20 s more than Electron, because la-gram's long tasks are seconds, not tens of
  seconds.

**LM-DD-7. Not pursued.**
- **Lowering the renderer's `oom_score_adj`:** not without privileges, and the kernel would only kill another process
  instead.
- **V8 heap flags:** no heap limit was reached. The kernel killed the whole process.
- **Sharing one copy between the page and the worker:** `SharedArrayBuffer` needs cross-origin isolation, which la-gram's
  hosting and embedding cannot assume.
- **Autosave for crash recovery:** a feature of its own, queued in la-gram's `tasks.md`.
- **Dropping the worker's n3 copy** (SHACL over Oxigraph): part F, only if LM-7 is missed.
