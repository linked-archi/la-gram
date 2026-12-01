import { assetUrl as kernelAssetUrl } from '@linked.archi/kernel/metamodel-manager/bundled-assets.js';

/** Digest of the installed asset snapshot, set by the la-gram build. */
export const ASSETS_VERSION = typeof __LA_GRAM_ASSETS_VERSION__ === 'string' ? __LA_GRAM_ASSETS_VERSION__ : '';

export function assetUrl(path: string): string {
  return kernelAssetUrl(path, { version: ASSETS_VERSION });
}
