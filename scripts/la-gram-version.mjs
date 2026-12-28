/**
 * The version of a package for other apps, which la-gram releases with itself (Req 15.19, key design decision 90). The
 * package's manifest in `packages/` has no version, and its build writes la-gram's in.
 */
import { readFileSync } from 'node:fs';

const LA_GRAM = new URL('../package.json', import.meta.url);

/** Returns a manifest, a `package.json` as text or as bytes, with la-gram's version after the package's name. */
export function withLaGramVersion(content) {
  const { version } = JSON.parse(readFileSync(LA_GRAM, 'utf8'));
  const { name, ...manifest } = JSON.parse(content.toString());
  return `${JSON.stringify({ name, version, ...manifest }, null, 2)}\n`;
}
