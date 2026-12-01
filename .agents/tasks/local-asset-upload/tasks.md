# Uploading a metamodel as several files or a folder — tasks

Recorded 2026-12-01. **Done** (2026-12-01): la-gram's Req 1.15–1.18, key design decision 74 and change log, and the
kernel's KReq 3.6–3.8 and KD-27, say what it does now. Criteria refer to [requirements.md](requirements.md); the
choices are in [design.md](design.md).

## Before

- [x] Goal, decisions, requirements (LU-1–14), design (LU-DD-1–8) (2026-12-01).
- [x] The task folder visible to Git (`.gitignore`).

## Kernel (LU-DD-1–5)

- [x] `UploadedAssetSource.addFiles`, the index and its report; `claims`; `resourcePathFor`; `clear`, `files`,
  `metamodels`
- [x] `ChainedAssetSource` skips remote sources for a claimed IRI; `claims` on the chain
- [x] Loader: the graph named by the source's document IRI; `location` on the status; the claimed message
- [x] Tests — *uploaded-files.test*; the existing suite passes
- [x] `specs/kernel/`: KReq 3.6–3.8, KD-27, the change log; repack `0.1.5`

## la-gram

- [x] Install the repacked kernel (archive and lockfile)
- [x] `App.loadAssetFiles` and the report (LU-8–10)
- [x] Reading files, a folder and a drop (LU-1–2)
- [x] The dialog, the menu's *Uploaded* section and *Forget uploaded files…* (LU-1, LU-14)
- [x] The window drop (LU-1)
- [x] Uploaded icons in `iconHref` (LU-12)
- [x] Kept in IndexedDB, restored at start (LU-13)
- [x] *Show loaded assets* (LU-11)
- [x] Tests — unit and browser
- [x] README, specs (Req 1.6, 1.15–1.18, key design decision 74, the change log), `docs-site/guide/metamodels.md`
- [x] `npm run build`, `npm run docs:build`

## Queued

- [ ] Sharing uploaded files with a collaboration room — recorded (2026-12-01), not started (la-gram's *Queued next*,
  known limitation 23).
