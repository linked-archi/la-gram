# Design

The canvas package renders with la-gram's RDF drawing and SVG export. Its input is the host's existing
kernel read interface and loaded palette. A short-lived canvas reads the view with a store adapter that rejects
writes, exports the drawn DOM and is disposed. The custom element holds the SVG in its shadow root so that its
definitions are scoped to that diagram. The host supplies an asset resolver and controls the available space.

The web, desktop and CLI build commands retain their existing targets. The opt-in canvas build packs an ES
module and TypeScript declarations. Its kernel and RDF imports resolve in the consuming app.
