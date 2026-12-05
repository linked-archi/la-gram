# The Linked.Archi IRI layout in la-gram

Implemented 2026-11-18 and 2026-11-19. View deletion and the refreshed converter fixture were qualified
on 2026-11-20. The [Linked.Archi design decision DD-41](https://meta.linked.archi/docs/guide/design-decisions/)
covers the shared layout. la-gram's [design](../../specs/la-gram/design.md#iris) describes how it uses the layout.

la-gram mints model concepts as `{ns}{kind}/{id}` and placements as `{view}#node-{id}` or `{view}#link-{id}`.
It joins a part to its owner with `-` after a `#`, as in `{node}-style`, and with `/` elsewhere, as in
`{element}/name/{hash}`. Existing names remain readable and editable. A model with a namespace ending in `#`
keeps flat shape IRIs, since a view in that namespace already contains a fragment.

The kernel also handles [converted styles and routes](design.md#converted-styles-and-routes). It preserves
their part IRIs where possible and records only the changed triples. The payment-platform fixture refreshed from
converter commit `1e3e315` verifies the layout on converted data. The older `archimate-figures.trig` still
exercises reading earlier output.

The Turtle writer chooses a kind prefix, a view prefix, or a reference relative to `@base` when one applies.
The conformance check in `la-gram-git check` reports layout findings as advisories and counts legacy names
separately. A manual merge follows a namespace move in a version of the same model, with the binding. The
kernel gives a relationship made for a bare triple the same digest-based IRI as the ArchiMate derivation rules.

See the [requirements](requirements.md) for R1–R22, the [design](design.md) for the namespace, writer, and Git
decisions, and the [implementation record](tasks.md) for qualification.
