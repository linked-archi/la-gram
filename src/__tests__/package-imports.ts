/**
 * Finds the npm packages that a program of la-gram imports, for the tests of la-gram-git's package and of the room
 * server's. webpack leaves these imports to Node, so npm has to install the packages with the program, and the
 * program's own package has to declare them.
 */
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const KERNEL = '@linked.archi/kernel/';
/** Node's own modules, as a source file names them when it leaves out `node:`. */
const OF_NODE = ['fs', 'path', 'url', 'os', 'child_process', 'util', 'crypto'];

/**
 * Returns the names of the packages that a module imports, itself or through the modules that it imports, sorted.
 * `entry` is the module's path in the checkout. The kernel's modules are followed as la-gram's own are, because webpack
 * puts their code into the program.
 *
 * Type-only imports are left out, and so are packages that hold nothing but type declarations, such as `@rdfjs/types`,
 * because neither exists any more when the program runs.
 */
export function packagesImported(entry: string): string[] {
  const seen = new Set<string>();
  const packages = new Set<string>();
  const visit = (file: string) => {
    if (seen.has(file)) return;
    seen.add(file);
    const text = readFileSync(file, 'utf8');
    for (const m of text.matchAll(/^\s*(import|export)\s+(type\s+)?[^;]*?from\s+'([^']+)'|import\('([^']+)'\)/gm)) {
      if (m[2]) continue;
      const spec = (m[3] ?? m[4])!;
      if (spec.startsWith(KERNEL)) visit(join(ROOT, 'node_modules', KERNEL, 'src', spec.slice(KERNEL.length).replace(/\.js$/, '.ts')));
      else if (spec.startsWith('.')) visit(resolve(dirname(file), spec.replace(/\.js$/, '.ts')));
      else if (!spec.startsWith('node:') && !OF_NODE.includes(spec)) {
        packages.add(spec.startsWith('@') ? spec.split('/').slice(0, 2).join('/') : spec.split('/')[0]!);
      }
    }
  };
  visit(join(ROOT, entry));
  return [...packages].filter((name) => !declarationsOnly(name)).sort();
}

/** Checks whether a package has no code to run: it names no entry point, and it has no `index.js`. */
function declarationsOnly(name: string): boolean {
  const folder = join(ROOT, 'node_modules', name);
  const meta = JSON.parse(readFileSync(join(folder, 'package.json'), 'utf8')) as Record<string, unknown>;
  return !meta['main'] && !meta['module'] && !meta['exports'] && !existsSync(join(folder, 'index.js'));
}
