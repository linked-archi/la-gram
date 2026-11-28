# Design

Build a dedicated browser entry for the existing workbench. A host opens it in a frame and supplies a message port,
the selected view, the complete model quads and the loaded metamodel documents. Reuse the application factory, model
adoption and UI. Apply starts from the exported quads of this session, with exact resource and blank-node IDs.

The parent presents Apply & close and Cancel. It applies the edit against the captured draft and records one
undo step. The workbench keeps the editing gestures and history it already runs.
