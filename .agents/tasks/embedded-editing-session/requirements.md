# Requirements

- A browser host opens the real la-gram workbench on its selected Diagram, Catalog or Matrix, with the exact
  model RDF and chosen metamodel assets from the host.
- La-gram owns fine-grained Undo and Redo while the session is open. The host can collect the complete edited RDF
  in memory and decide when to apply it to its draft.
- The session is scoped to the supplied model and asset pins. The host keeps responsibility for file and version
  changes. Standalone la-gram retains its usual editing and file entry points.
