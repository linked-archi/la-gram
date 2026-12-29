/** A rectangle in diagram coordinates. */
export interface Area {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Space kept free on each side of a fitted diagram, in pixels of the screen. */
export const FIT_MARGIN = 24;

/**
 * Returns the part of the diagram to show so that all of `content` is in sight in a canvas of `size` pixels.
 *
 * - Content that is in sight at the origin at 100 % stays there. An empty diagram does too.
 * - Other content is put in the middle, with {@link FIT_MARGIN} around it, and is never drawn larger than 100 %.
 *
 * Returns `undefined` when the canvas has no size, which is the case while its tab is hidden.
 */
export function areaToShow(content: Area, size: { width: number; height: number }): Area | undefined {
  if (!(size.width > 0 && size.height > 0)) return undefined;
  const inSightAtOrigin =
    content.x >= 0 && content.y >= 0 && content.x + content.width <= size.width && content.y + content.height <= size.height;
  if (inSightAtOrigin) return { x: 0, y: 0, width: size.width, height: size.height };
  const scale = Math.min(
    1,
    Math.max(1, size.width - 2 * FIT_MARGIN) / Math.max(1, content.width),
    Math.max(1, size.height - 2 * FIT_MARGIN) / Math.max(1, content.height),
  );
  const width = size.width / scale;
  const height = size.height / scale;
  return { x: content.x + (content.width - width) / 2, y: content.y + (content.height - height) / 2, width, height };
}
