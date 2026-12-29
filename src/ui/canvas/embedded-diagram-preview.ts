import { ModelIO } from '@linked.archi/kernel/import-export/model-io.js';
import { OxigraphElementManager } from '@linked.archi/kernel/model-manager/element-manager.js';
import { typeClosure } from '@linked.archi/kernel/model-manager/model-queries.js';
import { OxigraphRelationshipManager } from '@linked.archi/kernel/model-manager/relationship-manager.js';
import { OxigraphViewManager } from '@linked.archi/kernel/model-manager/view-manager.js';
import type { RdfStore } from '@linked.archi/kernel/rdf-engine/interfaces.js';
import type {
  DiagramPreviewOptions,
  renderCompleteDiagramPreview as RenderCompleteDiagramPreview,
  renderDiagramPreview as RenderDiagramPreview,
} from '../../../packages/la-gram-canvas/index.js';
import { EventBus } from '../event-bus.js';
import { overlaysInOrder } from './annotating.js';
import { canvasLabelSource, describeCanvasConcept } from './canvas-model-readers.js';
import { DiagramCanvas } from './diagram-canvas.js';

const TAG_NAME = 'la-gram-diagram-preview';

/** Longest time, in milliseconds, that a complete drawing waits for something in it to load. */
const LOADING_LIMIT = 10_000;

function readOnlyStore(source: DiagramPreviewOptions['store']): RdfStore {
  const rejectWrite = (): never => { throw new Error('A diagram preview cannot modify the model.'); };
  return {
    getQuads: (...args) => source.getQuads(...args),
    query: sparql => source.query(sparql),
    addQuads: rejectWrite,
    removeQuads: rejectWrite,
    update: rejectWrite,
  };
}

class LaGramDiagramPreview extends HTMLElement {
  private readonly root = this.attachShadow({ mode: 'open' });

  /** Draws the view, and shows and returns the drawing at once, without what has not been loaded yet. */
  render(options: DiagramPreviewOptions): SVGSVGElement {
    const { canvas, discard } = this.draw(options);
    try {
      return this.show(canvas, options.label);
    } finally {
      discard();
    }
  }

  /** Draws the view, and shows and returns the drawing once everything in it has been loaded. */
  async renderComplete(options: DiagramPreviewOptions): Promise<SVGSVGElement> {
    const { canvas, discard } = this.draw(options);
    try {
      await canvas.renderer?.whenLoaded(LOADING_LIMIT);
      return this.show(canvas, options.label);
    } finally {
      discard();
    }
  }

  /** Draws the view on a canvas in a hidden part of this element. `discard` takes that canvas away. */
  private draw(options: DiagramPreviewOptions): { canvas: DiagramCanvas; discard: () => void } {
    const store = readOnlyStore(options.store);
    const viewManager = new OxigraphViewManager(store);
    if (viewManager.getView(options.viewIri)?.type !== 'Diagram') throw new Error('The requested view is not a diagram.');
    const closure = typeClosure(store);
    const describe = (iri: string) => describeCanvasConcept(store, iri, closure, options.language);

    const container = this.ownerDocument.createElement('div');
    container.hidden = true;
    container.inert = true;
    // The canvas removes an icon that does not load. Here it stays, so that the drawing is the same whether the icon's
    // error comes before or after the drawing is taken.
    container.addEventListener('error', (event) => event.stopPropagation(), true);
    this.root.replaceChildren(container);
    let canvas: DiagramCanvas | undefined;
    const discard = () => {
      canvas?.destroy();
      container.remove();
    };
    try {
      canvas = new DiagramCanvas({
        container,
        eventBus: new EventBus(),
        elementManager: new OxigraphElementManager(store),
        relationshipManager: new OxigraphRelationshipManager(store),
        viewManager,
        paletteDefinition: options.palette,
        modelIri: options.modelIri,
        resolveAsset: options.resolveAsset,
        describeElement: describe,
        keyboardBindTo: null,
        overlayOrder: () => overlaysInOrder(store).map((overlay) => overlay.iri),
      });
      const io = new ModelIO(store);
      let prefixes: ReturnType<ModelIO['collectPrefixes']> | undefined;
      canvas.labelSource = canvasLabelSource(
        store, describe, () => (prefixes ??= io.collectPrefixes(options.modelIri)),
        () => options.palette.presentationContextIri, options.language,
      );
      // The diagram alone unless the host names overlays to draw over it (AL-8, decision 8).
      canvas.setOverlaysShown(options.overlays ?? [], false);
      canvas.showView(options.viewIri);
      return { canvas, discard };
    } catch (error) {
      discard();
      throw error;
    }
  }

  /** Shows a copy of what is on the canvas in this element, and returns it. */
  private show(canvas: DiagramCanvas, label: string): SVGSVGElement {
    const svg = canvas.toSvgElement();
    if (!svg) throw new Error('The diagram did not render.');
    svg.setAttribute('part', 'canvas');
    svg.setAttribute('role', 'img');
    svg.setAttribute('aria-label', label);
    this.root.append(svg);
    return svg;
  }
}

/** Puts an empty preview into the host, in place of what is there. */
function mountPreview(host: HTMLElement): LaGramDiagramPreview {
  if (!customElements.get(TAG_NAME)) customElements.define(TAG_NAME, LaGramDiagramPreview);
  const preview = host.ownerDocument.createElement(TAG_NAME) as LaGramDiagramPreview;
  host.replaceChildren(preview);
  return preview;
}

/**
 * Mounts the drawing in the host and gives it back: a host that publishes it, as rdf2docs does while it writes a
 * site, takes it from here rather than from inside the preview's shadow root.
 */
export const renderDiagramPreview: typeof RenderDiagramPreview = (host, options) => {
  const preview = mountPreview(host);
  try {
    return preview.render(options);
  } catch (error) {
    preview.remove();
    throw error;
  }
};

/**
 * Mounts the same drawing as {@link renderDiagramPreview}, and gives it back once its icons, pictures and line ends have
 * been loaded (Req 25.3).
 */
export const renderCompleteDiagramPreview: typeof RenderCompleteDiagramPreview = async (host, options) => {
  const preview = mountPreview(host);
  try {
    return await preview.renderComplete(options);
  } catch (error) {
    preview.remove();
    throw error;
  }
};
