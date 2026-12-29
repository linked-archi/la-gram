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
  /**
   * The model's overlays (core-vis 0.13's `arch-vis:Overlay`) whose annotations and highlights are drawn over the
   * diagram, by IRI. None by default: the diagram alone.
   */
  overlays?: readonly string[];
}

/**
 * Mount a read-only `<la-gram-diagram-preview>` in a connected host. Its SVG exposes the `canvas` part, and is
 * returned, for a host that writes the drawing out.
 *
 * The drawing is made at once, so it lacks what the page has not loaded yet: elements drawn as their icon are not
 * filled in, and pictures inside boxes are missing. Line ends always have la-gram's built-in shapes instead of the
 * published ones. {@link renderCompleteDiagramPreview} waits for all three.
 */
export declare function renderDiagramPreview(host: HTMLElement, options: DiagramPreviewOptions): SVGSVGElement;

/**
 * Mount the same preview as {@link renderDiagramPreview}, and return its SVG once the icons, the pictures and the
 * published line ends in it have been loaded. The preview is empty until then.
 *
 * - What cannot be loaded, or takes longer than 10 seconds, is as `renderDiagramPreview` draws it. That is no error.
 * - Whatever the host shows in place of the preview meanwhile stays there.
 * - The promise is rejected when the view is not a diagram or cannot be drawn.
 */
export declare function renderCompleteDiagramPreview(host: HTMLElement, options: DiagramPreviewOptions): Promise<SVGSVGElement>;
