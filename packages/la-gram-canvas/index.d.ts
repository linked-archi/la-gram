import type { PaletteDefinition } from '@linked.archi/kernel/metamodel-manager/interfaces.js';
import type { RdfStore } from '@linked.archi/kernel/rdf-engine/interfaces.js';

export interface DiagramPreviewOptions {
  store: Pick<RdfStore, 'getQuads' | 'query'>;
  modelIri: string;
  viewIri: string;
  palette: PaletteDefinition;
  label: string;
  language?: string;
  resolveAsset?: (path: string) => string;
}

/**
 * Mount a read-only `<la-gram-diagram-preview>` in a connected host. Its SVG exposes the `canvas` part, and is
 * returned, for a host that writes the drawing out.
 */
export declare function renderDiagramPreview(host: HTMLElement, options: DiagramPreviewOptions): SVGSVGElement;
