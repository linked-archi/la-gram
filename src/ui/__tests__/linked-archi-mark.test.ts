// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import { LINKED_ARCHI_URL, NOTICE } from '../../help-links.js';
import '../linked-archi-mark.js';

const read = (relative: string) => readFileSync(fileURLToPath(new URL(relative, import.meta.url)), 'utf8');

/** A drawing's lines and dots, attribute by attribute, in order. */
function drawing(root: ParentNode): string[] {
  return [...root.querySelectorAll('g, path, circle')].map((node) =>
    [node.tagName.toLowerCase(), ...[...node.attributes].map((a) => `${a.name}=${a.value}`).sort()].join(' '),
  );
}

afterEach(() => {
  document.body.innerHTML = '';
});

describe('the Linked.Archi mark (Req 15.16)', () => {
  it('links to linked.archi in a new tab, named so, with its address beside the mark', async () => {
    const mark = document.createElement('linked-archi-mark');
    document.body.append(mark);
    await mark.updateComplete;
    const link = mark.shadowRoot!.querySelector('a')!;
    expect(link.getAttribute('href')).toBe(LINKED_ARCHI_URL);
    expect(link.getAttribute('target')).toBe('_blank');
    expect(link.getAttribute('rel')).toBe('noopener noreferrer');
    expect(link.getAttribute('aria-label')).toBe('Linked.Archi: linked.archi, in a new tab');
    expect(link.textContent!.trim()).toBe('linked.archi');
    expect(link.querySelector('svg')!.getAttribute('aria-hidden')).toBe('true');
  });

  it('draws the mark as the app icon does', async () => {
    const mark = document.createElement('linked-archi-mark');
    document.body.append(mark);
    await mark.updateComplete;
    const icon = new DOMParser().parseFromString(read('../../icons/favicon.svg'), 'image/svg+xml');
    expect(drawing(mark.shadowRoot!.querySelector('svg')!)).toEqual(drawing(icon));
  });

  it('says what NOTICE says', () => {
    expect(read('../../../NOTICE').split('\n')[0]).toBe(NOTICE);
  });
});
