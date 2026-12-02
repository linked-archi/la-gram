# Shared kernel integration (L01)

la-gram and the workspace use the same `@linked.archi/kernel`. The kernel owns RDF operations,
metamodel loading, model management, complete-model I/O and the bundled semantic assets. la-gram
owns its UI, canvas, platform adapters, Git integration, CLI and the integration tests that need
the app. This keeps the two editors' RDF behavior aligned when they read, edit and save a model.

[Integration design](design.md) records the package boundary and why both consumers use an installed
package. The migration scripts, original checklists and file-level records are in Git history.

## Public npm scope

la-gram pins the public `@linked.archi/kernel` registry release. The canvas and session packages use
it as a peer dependency so a host can supply the qualified version. See
[Updating the snapshot](../../../DEVELOPING.md#updating-the-snapshot) for the current package and
asset update procedure. The [release guide](../../../RELEASING.md#npm) covers publication of
`@linked.archi/la-gram-git`.

## Verification

The 2026-12-01 release candidate on kernel 0.1.5 passed typechecking, the web, canvas, session,
Electron and CLI builds, unit and browser tests and the strict documentation build. The workspace
passed 57 interoperability checks against the matching canvas and session packages, including
cancel, apply and undo on a 527,724-quad converted model.
[Package integration tests](../../../src/__tests__/kernel-package.test.ts) check the exact registry
pin, package identity and asset wiring.

The candidate log records a CLI pack, image smoke checks and a publication dry run. Qualify the exact
registry or CI artifact when reusing those results for a release. The same applies to the workspace
qualification when either consumer's kernel pin changes.
