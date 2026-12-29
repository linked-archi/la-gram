import { ModelIO } from '@linked.archi/kernel/import-export/model-io.js';
import { OxigraphElementManager } from '@linked.archi/kernel/model-manager/element-manager.js';
import { typeClosure } from '@linked.archi/kernel/model-manager/model-queries.js';
import { OxigraphRelationshipManager } from '@linked.archi/kernel/model-manager/relationship-manager.js';
import { OxigraphViewManager } from '@linked.archi/kernel/model-manager/view-manager.js';
import type { RdfStore } from '@linked.archi/kernel/rdf-engine/interfaces.js';
import type { DiagramPreviewOptions, renderDiagramPreview as RenderDiagramPreview } from '../../../packages/la-gram-canvas/index.js';
import { EventBus } from '../event-bus.js';
import { overlaysInOrder } from './annotating.js';
import { canvasLabelSource, describeCanvasConcept } from './canvas-model-readers.js';
import { DiagramCanvas } from './diagram-canvas.js';

const TAG_NAME = 'la-gram-diagram-preview';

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

  render(options: DiagramPreviewOptions): SVGSVGElement {
    const store = readOnlyStore(options.store);
    const viewManager = new OxigraphViewManager(store);
    if (viewManager.getView(options.viewIri)?.type !== 'Diagram') throw new Error('The requested view is not a diagram.');
    const closure = typeClosure(store);
    const describe = (iri: string) => describeCanvasConcept(store, iri, closure, options.language);

    const container = this.ownerDocument.createElement('div');
    container.hidden = true;
    container.inert = true;
    this.root.replaceChildren(container);
    let canvas: DiagramCanvas | undefined;
    let svg: SVGSVGElement | undefined;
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
      svg = canvas.toSvgElement();
    } finally {
      canvas?.destroy();
      container.remove();
    }
    if (!svg) throw new Error('The diagram did not render.');
    svg.setAttribute('part', 'canvas');
    svg.setAttribute('role', 'img');
    svg.setAttribute('aria-label', options.label);
    this.root.append(svg);
    return svg;
  }
}

/**
 * Mounts the drawing in the host and gives it back: a host that publishes it, as rdf2docs does while it writes a
 * site, takes it from here rather than from inside the preview's shadow root.
 */
export const renderDiagramPreview: typeof RenderDiagramPreview = (host, options) => {
  if (!customElements.get(TAG_NAME)) customElements.define(TAG_NAME, LaGramDiagramPreview);
  const preview = host.ownerDocument.createElement(TAG_NAME) as LaGramDiagramPreview;
  host.replaceChildren(preview);
  try {
    return preview.render(options);
  } catch (error) {
    preview.remove();
    throw error;
  }
};
