# la-gram on @linked.archi/kernel — tasks

## Release candidate on 2026-12-01

- [x] Build web, canvas, editing session, Electron and CLI from `9aa9386` on kernel `0.1.5`,
  SHA-256 `a2b0665e307687426cd2aa19a88562321ddb659e0383b2bcdef48c885fc93314`.
  Typecheck, 2,358 unit tests, 113 browser and Electron tests and the strict docs build pass.
- [x] Qualify `@linked.archi/la-gram-canvas@0.1.0` and `@linked.archi/la-gram-session@0.1.0`
  in the workspace on that kernel. All 57 interoperability checks pass, and cancel, apply and undo
  pass in a 527,724-quad converter model.
- [x] Pack `@linked.archi/la-gram-git@0.1.0`, SHA-256
  `87fd1cacc7c643952a33d042c54af8c051627737a4a8a6668a1f1fbba9d06990`.
  The installed CLI checks the smoke, documentation and canonical TriG models. An arm64 Linux
  image built from that archive passes its version and TriG checks. Publication dry run passes.
- [ ] Review the CI archive from the CLI release tag and qualify the registry release.

The workspace qualification uses la-gram's existing committed source and packages. This task's
README updates the installed scope and migration status. This checklist records the tests on
the actual consumer pins.

## Public npm scope

- [x] Install the same `@linked.archi/kernel` archive as the workspace. Update imports, build
  matching, typings and dependency metadata so all la-gram entry points resolve it.
- [x] Prepare `@linked.archi/la-gram-git` for the CLI release. Verify the npm-generated filename
  through the workflow, container build inputs and bundled CI templates.
- [ ] Verify the registry package and the protected CLI release after owner review.

The kernel SHA-256 is `67b7f31e12cf31bd5e1ce076722686877ea76507c9873d36ecd4ff36e0f91158`.
The source and test imports, Vitest, webpack and the API inventory resolve that package. The
webpack expressions escape the literal dot. The canvas and session update their kernel peer
dependency and type imports. Rebuilds from `b2a582b` pass 2,205 unit tests, 104 browser and Electron
checks and the workspace's 56 interoperability cases.

The CLI pack and install jobs, published templates and Dockerfile use the new scope and npm's
`linked.archi-la-gram-git-0.1.0.tgz` filename. The archive's SHA-256 is
`6abf62e721bc22b7fc9e33dcba77334e8d52e171e753c872699e4edb5e87fedd`. The installed CLI reports
version `0.1.0` and checks the smoke and documentation models. The local Linux image builds from
the archive and passes the version and model checks. The npm dry run and strict docs build pass.

The active branch snapshot on `2c72930` passes typecheck, web, Electron and CLI builds and all
107 browser and Electron tests. Its initial unit run had three workbench failures. Two also
occurred in a test of the same snapshot with the previous scope. The focused model-question test
passed on both scopes. The 46 workbench tests passed on rerun, then the full suite passed all
2,244 tests with two workers.

On 2026-11-30 the README and [release guide](../../../RELEASING.md#before-the-first-release)
documented the CLI artifact shared by npm and Docker and the token permissions for the current
workflow. The live GitHub environment admits the CLI release tags and has one required reviewer
with self-review enabled. The release-tag ruleset is active. The strict docs build and the
11 release workflow checks in *pull-deploy.test.ts* pass.

## K02b local 0.1.5 release — 2026-11-27

- [x] Install the workspace's byte-identical `vendor/linked-archi-kernel-0.1.5.tgz` and remove the
  superseded archives. SHA-256 `56820a90bb081232e7bb59ea289f8c44096749642fadaea2ea6dda9917c3789c`.
  A clean install of `8a8a2ad` with the release pin resolves one n3 `2.13.12` and one
  Oxigraph `0.5.11`. The archive carries the candidate's code, assets and fixtures byte for byte.
- [x] Regenerate the API inventory and check its 60 application module paths against the freeze.
  The full audit covers 65 paths and 307 named imports with tests and build scripts included.
- [x] Typecheck, production web/Electron/CLI builds, 2,141 unit and timing tests across 127 files,
  and 102 browser checks across four suites pass. The browser total includes both Electron checks.
  The strict MkDocs build passes. The built and independently installed la-gram-git each check
  both the shop example and CLI smoke model with the expected advisories.
- [x] All 42 workspace browser checks pass on the matched production builds. The suite compares
  installed asset bytes and bidirectional RDF edits for ArchiMate 4.0, 3.2 and the Studio extension.
  The migration's file-level reasons are recorded in [workspace integration changes](workspace-integration-changes.md).
- [ ] Requalify the registry artifact with the workspace after K02b publication.

## Stage A pre-release recheck (2026-11-27)

- [x] Clean locked install on committed `8a8a2ad` pins the workspace's byte-identical `0.1.5-k02b.3`
  archive and resolves one n3 `2.13.12` and one Oxigraph `0.5.11`.
- [x] Typecheck, web/Electron/CLI builds, 2,141 unit and timing tests, and 102 browser tests across
  four files pass, including the Electron suite. The strict docs build passes. `la-gram-git check`
  passes on the shop example and the CLI smoke model.
- [x] The updated workspace passes all 42 interoperability checks against the isolated `8a8a2ad`
  build. The earlier fresh run on `244ea0d` passed 2,138 tests, 102 browser tests and the same 42
  workspace handoff checks. These are local candidate results for the owner's review.

## K02b local Stage A candidate — 2026-11-27

- [x] Supply la-gram's asset version, software agent and checkpoint database name at the kernel call sites.
  Preserve the asset cache keys, edit attribution and release/channel checkpoint names.
- [x] Install the shared `0.1.5-k02b.3` archive with SHA-256
  `849484b31ef75d36c9e9b6fc6b42ceae8bfbe6dce6309a069caa1fdf62996cfa`. A clean locked install resolves one
  n3 and one Oxigraph. The candidate retains the previous snapshot, including drawing order.
- [x] Qualify the candidate from isolated la-gram `abe0563` with the migration changes applied. Typecheck,
  web/Electron/CLI builds, 2,119 unit and timing tests, 101 browser checks including both Electron checks,
  and the strict docs build pass. A clean install of the packed la-gram-git checks the shop example and smoke model.
- [x] The two-app browser matrix qualifies exact RDF handoff and bundled asset parity through the normal apps.
  The active checkout also pins the candidate for review alongside the ongoing canvas work.
- [x] Qualify the stable local release. Registry adoption is tracked in the 0.1.5 section above.

## K02b shared candidate — 2026-11-26

- [x] Pin the same draft archive as the workspace, `0.1.5-k02b.0`, SHA-256
  `7781026305766c8b8f0b3cd2e20bba6171b625fb3bdc472e255cc57a5b387b41`.
- [x] Run the packed kernel's conformance fixture through `App` and the normal inline validation path.
  The existing CI test suite runs the check. The previous editable-model regression still runs.
- [x] The isolated build on `c0d399f` passed typecheck, web/Electron/CLI builds and strict docs.
  The built and clean-installed la-gram-git checked the smoke fixture and the documentation examples
  with their expected advisories. See the file-level [justification](workspace-integration-changes.md).
- [x] All 2,069 unit and timing tests, 95 web browser checks and two Electron smoke checks passed. The
  workspace harness passed 23 checks on the matching archive, including ArchiMate 3.2 and Studio handoffs.
- [x] Pin `0.1.5-k02b.1` in place of `k02b.0` (2026-11-26), with the workspace: the same candidate with drawing
  order (core-vis 0.10, `drawing-order.ts`), packed from kernel `a9f0b38` as `k02b.0` was — SHA-256
  `f37701a717664d8f8ac82796c2755158ea462d6c71dca0d82144078a64783474`; it differs from `k02b.0` only in the two
  core-vis files, the drawing-order modules and the version. la-gram's 2,069 unit tests passed on it before its
  drawing-order change, and every check after (the change log). `vendor/linked-archi-kernel-0.1.5-k02b.0.tgz` is
  no longer installed.
- [x] Install the qualified local 0.1.5 archive alongside the workspace. The registry step is tracked above.

Recorded 2026-11-20. **Implementation verified 2026-11-24.** Documentation and local release checks are
recorded in the stages below. See [requirements.md](requirements.md) and [design.md](design.md).

## Owner-requested sequence, 2026-11-24

1. [x] Re-read PD-16, PD-17 and WD-15. ArchiMate 4.0 is the bundled default; the chosen metamodel controls content.
2. [x] Check current integration: workspace typecheck, 34 tests, library/site build, all 11 CSP host checks;
   la-gram browser **4 files / 95 tests**; Electron main/preload/renderer build; CLI `check` on
   `docs-site/examples` and `packages/la-gram-git/smoke`; packed CLI installed in a clean temporary consumer and
   checked the smoke model. All passed. Build size warnings remain.
3. [x] `scripts/verify-interoperability.mjs` passed in the workspace: canonical download, field edit, exact
   undo/redo, protected dirty configuration, durable recovery, views/questions, la-gram canvas rename, and
   complete RDF equality on return. Both browser error lists were empty.
4. [x] la-gram unit suite **118 files / 2041 tests**, plus the added real-App interoperability test, passed.
5. [x] Kernel verification commit: `fa73c6ef49b6b4b63fd62a1c531502dade8c5257` (source checkpoint `0cee219`).
   The copies removed by this migration match that kernel's source; the manifest records each destination and hash.
6. [x] Step 3: complete KM-12–14 docs/API inventory and remove the kernel's copy-transition instructions.
7. [x] Step 4: remove the workspace-specific facade from the kernel. See the neutral package boundary result below.

E1/A is **open** for the Studio-generated extension and remaining workspace acceptance criteria. The browser
handoff covers both ArchiMate 4.0 and 3.2. Shared persistence and live rooms have their own gates.

## Documentation before implementation

- [x] Record the goal, what moves and what stays, the order and the transition rule (2026-11-20).
- [x] Write requirements (KM-1–15) and design (KM-DD-1–6) from the code as it was on 2026-11-20.
- [x] Make the task folder visible to Git (`.gitignore`), like `git-sync`.
- [x] List it under *Queued next* in `.agents/specs/la-gram/tasks.md`.

## Stage 0: one code base

- [x] The kernel's K01 tests pass in the kernel repository.
- [x] Commit la-gram's work in progress on these modules.
- [x] Compare: `diff -r` of `src/rdf-engine`, `src/metamodel-manager`, `src/model-manager`, `model-io.ts`, the
      fixtures and `assets/` against the kernel. Port every difference to the kernel, with its test (KM-1).
- [x] `npm pack` in the kernel.

## Stage 1: the package beside la-gram's copies

- [x] Install the tarball (KM-2); `npm ls n3 oxigraph rdf-validate-shacl` shows one copy each (KM-3).
- [x] `ts-loader` rules, la-gram-git `externals`, Vitest `server.deps.inline` (KM-DD-3).
- [x] `KERNEL_ASSETS` in `bundledAssetsPlugin`, la-gram-git's copy and `assetsVersion()` (KM-DD-4, KM-7).
- [x] Remove the three aliases (KM-8).
- [x] `npm run typecheck`, `npm test`, `npm run build` pass.

## Stage 2: imports

- [x] `rewrite-imports.mjs`; run it; review: only import lines changed (KM-DD-1).
- [x] `npm run typecheck`, `npm test`, `npm run build`, `npm run test:browser:build` pass.

## Stage 3: delete the copies

- [x] Delete the three modules, `model-io.ts` and its test, `assets/`, the moved tests and fixtures, `sync-assets`
      and its test and npm script (KM-9, KM-13).
- [x] Move the 14 to `src/__tests__/kernel/`; add *kernel-deps.test* and *kernel-assets.test* (KM-10, KM-3, KM-4, KM-7).
- [x] Every check in KM-11, including la-gram-git's check of `docs-site/examples` and the smoke model, and
      byte-identical saves of the example models.
- [x] `npm run package` produced a macOS ARM64 Electron distributable on draft kernel 0.1.4
  (design, *Open questions*).
- [x] The commit names the kernel commit the deleted files match (KM-15).

## Stage 4: documentation

- [x] `api-usage.md`: the kernel files and names la-gram imports (KM-12).
- [x] la-gram: `README.md`, `.agents/conventions.md`, the design's module paths, Req 1.9, `docs-site/developing/`,
      the change log (KM-14). `npm run docs:build` passes.
- [x] Kernel: remove *While la-gram still holds a copy* from its conventions; tick L01 in its plan.
- [x] Platform plan records the L01 package migration and its verified checks. E1/A has separate exit criteria.

## Documentation result — owner step 3, 2026-11-24

KM-12: `api-usage.md` inventories **59 module paths**, exported names and callers from the application TypeScript;
`inventory-api.mjs` reproduces it. KM-13/14: README, conventions/file tree, requirements, design, task log and
four developing pages now describe the installed kernel. Obsolete local synchronization instructions are removed.
The kernel's copy-transition section is removed, and its README/design/plan describe package delivery.
`npm run docs:build` passed with strict MkDocs: no warnings. No runtime code changed in this documentation step.

Checkboxes above record the final checked implementation, not separate green intermediate commits. The initial
source work was already checkpointed by the owner; the implementation commits are kernel `fa73c6e`, la-gram
`e6c6155`, workspace `65e6cd7`. The 2026-11-25 entry below records the later fixture ownership and equivalence checks. E1/A and the optional
Electron packaging check stay open.

## Owner step 4 — neutral package boundary, 2026-11-24

- [x] Package 0.1.1 removes the workspace application facade; same archive installed in both consumers.
- [x] Consumer interoperability test now exercises the real App against neutral shared RDF fixtures.
- [x] Typecheck and **119 files / 2,042 tests**; full web/Electron/CLI build; CLI documentation and smoke checks pass.
- [x] Browser suite: **4 files / 95 tests**; two-application browser handoff, isolated installed CLI smoke check
  and strict docs build all pass.

Every changed la-gram file and its reason is in `workspace-integration-changes.md`. No production canvas code changed.

## S01 asset refresh and migration closure checks — 2026-11-25

- [x] Install the same kernel 0.1.2 archive in the workspace and la-gram. Source commit
  `8fce481af632591094b04f1e7facb17ceac32b4e` carries S01 metadata, the neutral presentation reader and the
  shared canonical fixture. Both lockfiles match archive integrity.
- [x] Compare the real App at the pre-migration commit `208271c` and the current App with 0.1.2. Each opened
  `docs-site/examples/shop.ttl` and `src/__tests__/fixtures/merge/model.trig` in a scratch checkout. Both
  Turtle and TriG saves matched byte for byte with the same test UUID sequence (KM-11).
- [x] Delete the duplicate ModelIO test and 15 merge/diff fixtures (KM-9). The test differs from the kernel's
  copy by imports alone, and every fixture matches byte for byte. Checksums are in the migration manifest.
  The unique App and CLI checks continue to run in this consumer.
- [x] Web/desktop/CLI builds, 95 browser tests, CLI examples/smoke checks, installed CLI smoke and strict docs
  build passed. The actual workspace and modeller exchanged both ArchiMate 4.0 and 3.2 RDF.
- [x] Typecheck and the remaining 118 unit files / 2,023 tests passed after the duplicate test removal.

## RDF labels review on draft 0.1.3

- [x] Use the shared draft kernel 0.1.3 with the revised ontology and taxonomy label handling. The same archive
  is installed in the workspace. This remains a working-tree change.
- [x] Typecheck, 2,023 unit tests, web/Electron/CLI builds, 95 browser tests, CLI example and smoke checks and
  the strict docs build passed. The real two-application RDF handoff passed for ArchiMate 4.0 and 3.2.

## SHACL presentation on draft 0.1.4 — 2026-11-25

- [x] Install the same draft 0.1.4 archive as the workspace. It restores the pre-S01 core and removes the
  field-presence measure from shared code. The lockfile pins the matching archive integrity.
- [x] Typecheck, 2,023 unit tests, web/Electron/CLI builds, 95 browser tests, CLI example and smoke checks and
  the strict docs build passed. The real browser handoff passed for ArchiMate 4.0 and 3.2, including the saved
  definition's RDF value and language. The final repack trims a trailing blank line.
- [x] Requalify the installed archive after meta review at `d46b2c1`. Web, Electron and CLI builds,
  95 browser tests and CLI example and smoke checks passed using the workspace's exact archive.
- [x] Package the macOS ARM64 Electron app at la-gram `5094a61` on the reviewed 0.1.4 archive.
  The packager created `dist/packages/la-gram-darwin-arm64`. It reported webpack size warnings and the absence
  of an optional `.icon` file. The package contains the `.icns` icon and all 272 renderer assets match the
  installed kernel. The packaged app started and loaded ArchiMate 4.0 with a disposable profile and mock
  keychain. A normal launch in the test environment waited on macOS Keychain.
