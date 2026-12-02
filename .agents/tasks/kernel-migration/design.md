# Shared kernel package boundary

## KM-DD-2 Install the same package in both consumers

la-gram and the workspace install the same qualified release. During migration, an npm-packed archive
served as the release candidate. la-gram installs its current pin from npm, and the workspace's
qualification can use a packed candidate. A checkout linked into a consumer brings a separate dependency tree and can load distinct
n3 or Oxigraph instances. The installed package gives the app, canvas, session and CLI a shared
RDF implementation and asset snapshot.

The kernel publishes TypeScript. Each consumer includes the kernel in its TypeScript build and
resolves the package's public exports. The application supplies its build identity, asset base and
checkpoint storage scope at the boundary. That keeps the kernel usable in either editor. la-gram's
build configuration uses the installed package assets for its web, desktop and CLI targets.

[Maintained architecture and setup](../../../DEVELOPING.md#layers) ·
[Bundled metamodels and icons](../../../DEVELOPING.md#bundled-metamodels-and-icons)
