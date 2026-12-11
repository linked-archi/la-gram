/**
 * A line's outline drawn along the line (Req 11.14).
 *
 * diagram-js outlines a connection by the rectangle around its waypoints, grown by a margin (`Outline`). That is what
 * the hover, the selection and la-gram's marks — another placement's line, the other pane's selection, a
 * collaborator's, a search match — light up, and on a diagonal line, or one bent across both axes, it is a box over
 * the diagram rather than the line. {@link LineOutline} puts a path through the line's waypoints in its place, so a
 * line is highlighted along itself; `index.html` styles it as a band. diagram-js hides a selected line's outline, its
 * handles showing it instead: la-gram shows the band under the handles too, lightly.
 */

/** The outline's class, diagram-js's own: what the styles and an export's clean-up find. */
const OUTLINE_CLASS = 'djs-outline';
const SVG_NS = 'http://www.w3.org/2000/svg';

/** After diagram-js's `Outline` (1000), which makes and sizes the rectangle first. */
const AFTER_OUTLINE = 500;

interface Point {
  x: number;
  y: number;
}

interface LineEvent {
  element?: { waypoints?: Point[] };
  gfx?: SVGGElement;
}

/** The SVG path through `points`, in their order: `M x y L x y …`. */
export function linePath(points: readonly Point[]): string {
  return points.map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x} ${p.y}`).join(' ');
}

/** Keeps each line's outline a path along its waypoints, as the line is drawn and whenever it changes. */
export class LineOutline {
  static $inject = ['eventBus'];

  constructor(eventBus: { on(events: string[], priority: number, callback: (event: LineEvent) => void): void }) {
    eventBus.on(['connection.added', 'connection.changed'], AFTER_OUTLINE, (event) => {
      const { element, gfx } = event;
      if (!gfx || !element?.waypoints?.length) return;
      const outline = gfx.querySelector(`.${OUTLINE_CLASS}`);
      let path = outline;
      if (!path || path.localName !== 'path') {
        path = gfx.ownerDocument.createElementNS(SVG_NS, 'path');
        path.setAttribute('class', OUTLINE_CLASS);
        path.setAttribute('fill', 'none');
        if (outline) outline.replaceWith(path);
        else gfx.append(path);
      }
      // diagram-js sizes the outline it finds as a rectangle at each change: attributes a path does not use.
      for (const name of ['x', 'y', 'width', 'height', 'rx']) path.removeAttribute(name);
      path.setAttribute('d', linePath(element.waypoints));
    });
  }
}

/** diagram-js module: {@link LineOutline}, after `OutlineModule`. */
export const lineOutlineModule = {
  __init__: ['lineOutline'],
  lineOutline: ['type', LineOutline],
};
