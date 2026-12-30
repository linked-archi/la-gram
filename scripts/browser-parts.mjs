#!/usr/bin/env node
/**
 * Runs the browser suite in parts, several of them at the same time.
 *
 *   npm run build:web && npm run build:electron && npm run test:browser:parts
 *
 * `npm run test:browser` runs the suite in one process, which keeps the browsers of a file open until the file has
 * ended. The largest file opens more than 80. Here each part is a process of its own with about 20 tests, so its
 * browsers are closed much earlier.
 *
 *   npm run test:browser:parts -- --at-once 1 tests/browser/rooms.spec.ts
 *
 * runs one part at a time, and only the tests of this file. Without `--at-once`, one part runs for every four cores of
 * the processor, but never more than three.
 *
 * The output of each part is in `test-results/browser-parts/`. The exit status is 1 if a test failed, and also if a
 * test of the suite did not run.
 */
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { existsSync } from 'node:fs';
import { mkdir, open, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const OUTPUT = path.join(ROOT, 'test-results/browser-parts');
/**
 * The files that are divided into parts. Each of their top-level groups opens pages of its own, so it can run without
 * the others. In any other file the groups may share a page, so the file is one part.
 */
const DIVIDED = ['workbench.spec.ts', 'rooms.spec.ts'];
/** Number of tests in a part of a divided file, about. */
const PART_SIZE = 20;

/**
 * Divides the tests of a file into parts. `tests` are their names as Vitest lists them, with ` > ` after each group.
 * The tests of a top-level group stay together, because they may share a page.
 */
export function partsOf(file, tests) {
  const name = path.basename(file, '.spec.ts');
  if (!DIVIDED.includes(path.basename(file))) return [{ name, file, tests }];
  const parts = Array.from({ length: Math.ceil(tests.length / PART_SIZE) }, () => []);
  const groups = [...Map.groupBy(tests, (test) => test.split(' > ')[0]).values()];
  // The largest group first, and each into the part that has the fewest tests so far.
  for (const group of groups.sort((a, b) => b.length - a.length)) {
    parts.reduce((least, part) => (part.length < least.length ? part : least)).push(...group);
  }
  return parts.filter((part) => part.length > 0).map((part, i) => ({ name: `${name}-${i + 1}`, file, tests: part, pattern: patternOf(part) }));
}

/**
 * Returns a pattern for Vitest's option `-t` that fits exactly these tests. Vitest compares it with names that have a
 * space after each group, where its list has ` > `.
 */
export function patternOf(tests) {
  const escaped = (text) => text.replace(/[\\^$.*+?()[\]{}|]/g, '\\$&');
  return `^(${tests.map((test) => test.split(' > ').map(escaped).join('( >)? ')).join('|')})$`;
}

/**
 * Reads in Vitest's JSON report what became of a part's tests. Returns how many of them passed, those that failed with
 * the first line of their error, and the names of those that did not run.
 */
export function resultOf(tests, { testResults }) {
  const results = testResults
    .flatMap(({ assertionResults }) => assertionResults)
    .map(({ ancestorTitles, title, status, failureMessages: [message = ''] }) => ({
      name: [...ancestorTitles, title].join(' > '),
      status,
      error: message.split('\n')[0],
    }));
  const passed = results.filter(({ status }) => status === 'passed');
  const failed = results.filter(({ status }) => status === 'failed');
  const ran = new Set([...passed, ...failed].map(({ name }) => name));
  return { passed: passed.length, failed, missing: tests.filter((test) => !ran.has(test)) };
}

const secondsSince = (start) => `${Math.round((Date.now() - start) / 1000)} s`;
const counted = (number, noun) => `${number} ${noun}${number === 1 ? '' : 's'}`;

/** Ends the script with a message, because it cannot test anything. */
function stop(message) {
  console.error(message);
  process.exit(1);
}

/** Runs Vitest with the browser suite's configuration, and returns its exit status. Its output goes to the file `log`. */
async function vitest(args, log) {
  const file = await open(log, 'w');
  try {
    const command = [path.join(ROOT, 'node_modules/vitest/vitest.mjs'), ...args, '--config', 'vitest.browser.config.ts'];
    const [status] = await once(spawn(process.execPath, command, { cwd: ROOT, stdio: ['ignore', file.fd, file.fd] }), 'close');
    return status;
  } finally {
    await file.close();
  }
}

/** Returns the names of all tests in these files, by file. Without files, returns those of the whole suite. */
async function testsIn(files) {
  const [list, log] = ['list.json', 'list.log'].map((name) => path.join(OUTPUT, name));
  if ((await vitest(['list', `--json=${list}`, ...files], log)) !== 0) stop(await readFile(log, 'utf8'));
  const tests = JSON.parse(await readFile(list, 'utf8'));
  return new Map([...Map.groupBy(tests, ({ file }) => file)].map(([file, own]) => [file, own.map(({ name }) => name)]));
}

/** Runs a part, and says how it went. Returns how many tests passed, and what went wrong, in sentences. */
async function run({ name, file, tests, pattern }) {
  const start = Date.now();
  const report = path.join(OUTPUT, `${name}.json`);
  const options = ['--reporter=default', '--reporter=json', `--outputFile.json=${report}`, ...(pattern ? ['-t', pattern] : [])];
  const status = await vitest(['run', file, ...options], path.join(OUTPUT, `${name}.log`));
  // If Vitest stopped before the end, it has not written a report.
  const { passed, failed, missing } = resultOf(tests, existsSync(report) ? JSON.parse(await readFile(report, 'utf8')) : { testResults: [] });
  const counts = [`${passed} passed`, failed.length && `${failed.length} failed`, missing.length && `${missing.length} did not run`];
  console.log(`${name}: ${counts.filter(Boolean).join(', ')}, ${secondsSince(start)}`);
  const problems = [
    ...failed.map((test) => `Failed in ${name}: ${test.name}\n  ${test.error}`),
    ...missing.map((test) => `Did not run in ${name}: ${test}`),
  ];
  // For example an `afterAll` that failed: Vitest reports no failed test, and ends with an error.
  if (status !== 0 && problems.length === 0) problems.push(`Every test in ${name} passed, but Vitest ended with an error. See ${name}.log.`);
  return { passed, problems };
}

async function main() {
  const start = Date.now();
  const { values, positionals } = parseArgs({ options: { 'at-once': { type: 'string' } }, allowPositionals: true });
  const atOnce = Number(values['at-once'] ?? Math.min(3, Math.max(1, Math.floor(os.availableParallelism() / 4))));
  if (!Number.isInteger(atOnce) || atOnce < 1) stop(`--at-once takes a whole number from 1 up, not "${values['at-once']}".`);
  if (!existsSync(path.join(ROOT, 'dist/web/index.html'))) stop('The web app is not built. Build it first: npm run build:web');
  if (!existsSync(path.join(ROOT, 'dist/electron/main.cjs'))) {
    console.log('The desktop app is not built, so its tests are skipped. To run them too, build it first: npm run build:electron');
  }

  await rm(OUTPUT, { recursive: true, force: true });
  await mkdir(OUTPUT, { recursive: true });
  const files = await testsIn(positionals);
  // The parts with the most tests first, so that none of them is still running when all others have ended.
  const parts = [...files].flatMap(([file, tests]) => partsOf(file, tests)).sort((a, b) => b.tests.length - a.tests.length);
  const total = parts.reduce((sum, { tests }) => sum + tests.length, 0);
  if (total === 0) stop(`There is no browser test in ${positionals.join(', ') || 'the suite'}.`);
  const together = parts.length > 1 ? `, ${Math.min(atOnce, parts.length)} at a time` : '';
  console.log(`${counted(total, 'test')} in ${counted(parts.length, 'part')}${together}. Their output goes to ${path.relative(ROOT, OUTPUT)}/.`);

  const waiting = [...parts];
  const results = [];
  const worker = async () => {
    for (let part = waiting.shift(); part; part = waiting.shift()) results.push(await run(part));
  };
  await Promise.all(Array.from({ length: atOnce }, worker));

  const passed = results.reduce((sum, part) => sum + part.passed, 0);
  const problems = results.flatMap((part) => part.problems);
  for (const problem of problems) console.log(`\n${problem}`);
  console.log(`\n${passed} of ${counted(total, 'test')} passed, ${secondsSince(start)}`);
  if (problems.length > 0) process.exitCode = 1;
}

// Run the tests only when the script is started directly, not when a test imports it. The names are compared without
// their folders, because the path that Node was given can lead through a symbolic link.
if (path.basename(process.argv[1] ?? '') === path.basename(fileURLToPath(import.meta.url))) await main();
