/**
 * Returns a file name, without its extension, made from the name of a model, a view or an element.
 *
 * - The letters and digits of every script stay, and so do `.`, `_` and `-`.
 * - Each run of other characters, such as spaces and what a file name cannot have, becomes one hyphen.
 * - Hyphens and dots at the start and the end are left out. A file whose name starts with a dot is hidden on macOS and
 *   Linux.
 *
 * Returns `fallback` if nothing of the name is left.
 */
export function fileNameOf(name: string | undefined, fallback: string): string {
  // A mark, such as an accent, belongs to the character before it. If that character is replaced, its marks go too, for
  // example the invisible one after many emoji.
  return (name ?? '').replace(/(?:[^\p{L}\p{M}\p{N}_.-]\p{M}*)+/gu, '-').replace(/^[-.]+|[-.]+$/g, '') || fallback;
}
