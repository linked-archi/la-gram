# Design

Build a dedicated browser entry for the existing workbench. A host opens it in a frame and supplies a message port,
the selected view, the complete model quads and the loaded metamodel documents. Reuse the application factory, model
adoption and UI. Apply starts from the exported quads of this session, with exact resource and blank-node IDs.

The parent presents Apply & close and Cancel. It applies the edit against the captured draft and records one
undo step. The workbench keeps the editing gestures and history it already runs.

The host sends both the model's declarations and the resolved metamodel IRIs. A manifest URL can name the
same metamodel as its subject. The workbench resolves the declarations using the supplied asset documents
and compares the loaded identities to the host's. The original declarations stay in the model RDF.

Serve the packaged site under the same origin as the workspace. The child uses a private model store,
in-memory checkpoints and the native TriG download. The parent is responsible for applying and saving.
Apply keeps the session open while la-gram has a dialog or a running operation.
