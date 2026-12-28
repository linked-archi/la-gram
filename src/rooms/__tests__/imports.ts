/** Reads what the modules of rooms import, for the test of their boundary and the test of the room client's package. */
import { readFileSync, readdirSync } from 'node:fs';

/** Returns the paths of the modules in a folder and its subfolders, without the tests. */
export function modulesIn(dir: string): string[] {
  return readdirSync(dir, { encoding: 'utf8', recursive: true })
    .filter((name) => name.endsWith('.ts') && !name.split('/').includes('__tests__'))
    .map((name) => `${dir}/${name}`)
    .sort();
}

/** Returns a file's code without its block comments and line comments. */
export function codeOf(file: string): string {
  return readFileSync(file, 'utf8')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/^\s*\/\/.*$/gm, '');
}

/**
 * Returns the module names that a source file imports: static imports, re-exports and dynamic imports.
 * Type-only imports are included.
 */
export function importsOf(file: string): string[] {
  const code = codeOf(file);
  const names = [
    ...code.matchAll(/\bfrom\s+['"]([^'"]+)['"]/g),
    ...code.matchAll(/\bimport\s+['"]([^'"]+)['"]/g),
    ...code.matchAll(/\bimport\(\s*['"]([^'"]+)['"]\s*\)/g),
  ].map((m) => m[1]!);
  return [...new Set(names)].sort();
}
