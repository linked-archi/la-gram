# .agents

Shared engineering notes for people and agents working on la-gram.

| Path | Holds |
|---|---|
| [`specs/la-gram/`](specs/la-gram/) | numbered requirements, design decisions, backlog, known limitations and change log |
| [`specs/la-queries/`](specs/la-queries/) | requirements, design and implementation record for model questions |
| [`conventions.md`](conventions.md) | principles, code conventions and workflow |
| [`tasks/`](tasks/) | handoffs with decisions, verification and outstanding work |

Use [la-gram's requirements](specs/la-gram/requirements.md) and [design](specs/la-gram/design.md)
for current behaviour and decisions. For completed work, carry forward the details a later change
needs, then use Git history to retrieve earlier drafts. Keep local reviews, logs, screenshots and
other temporary outputs under `.agents/local/`. The existing MkDocs and Force graph working
artifacts are ignored at their original paths.

[AGENTS.md](../AGENTS.md) and [CLAUDE.md](../CLAUDE.md) point to the finishing checklist in
[conventions.md](conventions.md).

**Kiro** reads `.kiro/specs/` and `.kiro/steering/`: there, `.kiro/specs` and
`.kiro/steering/project-conventions.md` are links to `specs/` and `conventions.md` here, so a spec
written here is a spec in Kiro too. On Windows, Git makes them links only with `core.symlinks` on (and
the right to make links); otherwise each is a small text file holding the path.
