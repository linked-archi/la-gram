/**
 * The Linked.Archi mark on the canvas (Req 15.16; key design decision 62): Linked.Archi's mark and its address,
 * *linked.archi*, at the bottom right of each diagram, a link to https://linked.archi in a new tab — from the desktop
 * app, in the system's browser.
 *
 * It lies over the diagram, not in it: an exported SVG or PNG (`DiagramCanvas.toSvg`) never has it, and a pane
 * showing a catalog or a matrix hides it with the diagram's host it is in. la-gram is Apache-2.0: the mark is shown by
 * default and the README asks whoever builds on la-gram to keep it; what they must carry is its NOTICE (section 4(d)).
 */

import { LitElement, css, html, svg } from 'lit';
import { customElement } from 'lit/decorators.js';
import { LINKED_ARCHI_URL } from '../help-links.js';

/** The Linked.Archi mark, an "A" drawn as a graph, as `src/icons/favicon.svg` draws it (its test keeps them the same). */
export const MARK_DRAWING = svg`<g fill="none" stroke-linecap="round" stroke-linejoin="round" stroke-width="3.6">
    <path d="M16 5.5 L3.5 27 H9" stroke="#00baa3"></path>
    <path d="M13 27 L20.2 14.4 L27.5 27" stroke="#d55342"></path>
    <path d="M18 27 H24" stroke="#efc945"></path>
  </g>
  <circle cx="16" cy="5.5" r="4" fill="#00baa3"></circle>
  <circle cx="20.2" cy="14.4" r="3.6" fill="#d55342"></circle>
  <circle cx="27.5" cy="27" r="3.6" fill="#efc945"></circle>`;

@customElement('linked-archi-mark')
export class LinkedArchiMark extends LitElement {
  static override styles = css`
    /* Only the mark takes the pointer: the diagram around it stays the diagram's. */
    :host {
      display: block;
      pointer-events: none;
    }
    a {
      pointer-events: auto;
      display: inline-flex;
      align-items: center;
      gap: 5px;
      padding: 3px 7px 3px 5px;
      border-radius: 4px;
      background: rgba(255, 255, 255, 0.75);
      color: #5f6368;
      font: 600 11px/1 system-ui, -apple-system, 'Segoe UI', sans-serif;
      letter-spacing: 0.02em;
      text-decoration: none;
      opacity: 0.8;
    }
    a:hover,
    a:focus-visible {
      opacity: 1;
      background: #fff;
      color: #202124;
    }
    a:focus-visible {
      outline: 2px solid #1a73e8;
      outline-offset: 1px;
    }
    svg {
      width: 16px;
      height: 16px;
      flex: none;
    }
  `;

  override render() {
    return html`<a
      href=${LINKED_ARCHI_URL}
      target="_blank"
      rel="noopener noreferrer"
      title="la-gram is part of Linked.Archi — linked.archi opens in a new tab"
      aria-label="Linked.Archi: linked.archi, in a new tab"
      ><svg viewBox="0 0 32 32" aria-hidden="true" focusable="false">${MARK_DRAWING}</svg><span>linked.archi</span></a
    >`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'linked-archi-mark': LinkedArchiMark;
  }
}
