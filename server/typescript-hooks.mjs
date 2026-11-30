/**
 * Node module hooks that let the collaboration server run TypeScript — the kernel's sources, as the kernel package
 * ships them, and la-gram's own — without a build step (key design decision 69). Registered by
 * `collab-server.mjs` before it imports any: with `module.registerHooks` where Node has it (22.15 and later), on the
 * importing thread; else with `module.register`, on Node's loader thread. The hooks are written for both: each
 * answers at once, and passes a `next…` answer on as it comes, a value or a promise.
 *
 * - **load:** a `.ts` module is transpiled with the TypeScript la-gram builds with, with la-gram's compiler options
 *   (`tsconfig.json`: ES2020, `useDefineForClassFields: false`), so it runs as la-gram's own build compiles it.
 *   Node itself strips no types inside `node_modules`, where the kernel is.
 * - **resolve:** an import of `./x.js` that is `./x.ts` until compiled — as every TypeScript source names its
 *   imports — finds the `.ts`.
 *
 * TypeScript is one of la-gram's development dependencies: the server runs from a checkout after `npm ci`.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const here = path.dirname(fileURLToPath(import.meta.url));

/** la-gram's compiler options, for emitting one module at a time as an ES module. */
const compilerOptions = (() => {
  const file = path.join(here, '..', 'tsconfig.json');
  const { config, error } = ts.readConfigFile(file, ts.sys.readFile);
  if (error) throw new Error(ts.flattenDiagnosticMessageText(error.messageText, '\n'));
  const { options } = ts.convertCompilerOptionsFromJson(config.compilerOptions ?? {}, path.dirname(file));
  return {
    ...options,
    module: ts.ModuleKind.ESNext,
    declaration: false,
    declarationMap: false,
    sourceMap: false,
    inlineSourceMap: true,
    inlineSources: true,
    noEmit: false,
  };
})();

export function resolve(specifier, context, nextResolve) {
  const asTypeScript = (err) => {
    if (err?.code === 'ERR_MODULE_NOT_FOUND' && specifier.endsWith('.js') && context.parentURL?.endsWith('.ts')) {
      return nextResolve(`${specifier.slice(0, -'.js'.length)}.ts`, context);
    }
    throw err;
  };
  try {
    const resolved = nextResolve(specifier, context);
    return resolved instanceof Promise ? resolved.catch(asTypeScript) : resolved;
  } catch (err) {
    return asTypeScript(err);
  }
}

export function load(url, context, nextLoad) {
  if (!url.startsWith('file:') || !url.endsWith('.ts')) return nextLoad(url, context);
  const fileName = fileURLToPath(url);
  const { outputText } = ts.transpileModule(readFileSync(fileName, 'utf8'), { fileName, compilerOptions });
  return { format: 'module', source: outputText, shortCircuit: true };
}
