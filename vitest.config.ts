import { defineConfig } from 'vitest/config';
import path from 'path';

/** The tests that time the machine they run on (benchmarks): run after the others, alone. */
const BENCH = 'src/**/{*-bench,bench-*}.test.ts';

/** On a shared CI runner, which sets `CI`, as GitHub's do. */
const ON_CI = Boolean(process.env.CI);

export default defineConfig({
  resolve: {
    alias: {
      '@ui': path.resolve(__dirname, 'src/ui'),
      '@platform': path.resolve(__dirname, 'src/platform'),
      '@import-export': path.resolve(__dirname, 'src/import-export'),
    },
  },
  test: {
    server: { deps: { inline: ['@linked.archi/kernel'] } },
    globals: true,
    // Fills DOM gaps jsdom leaves that diagram-js depends on. See the file.
    setupFiles: ['tests/setup/jsdom-shims.ts'],
    // Vitest's 5 s for a test and 10 s for a hook are too little where the mounted app loads whole metamodels:
    // 2–3 s on a developer's machine. A shared CI runner is four to six times slower, and slower still where a
    // test makes much garbage: Node 22, the version CI tests on, takes several times as long to collect it as
    // later versions do. A test or a hook that hangs still fails.
    testTimeout: ON_CI ? 60_000 : 20_000,
    hookTimeout: ON_CI ? 60_000 : 20_000,
    // Two groups, run one after the other: every unit test file, side by side; then the benchmarks,
    // alone — beside the others a benchmark measures the machine's load, not what it times.
    projects: [
      {
        extends: true,
        test: {
          name: 'unit',
          include: ['src/**/*.test.ts', 'src/**/*.property.test.ts'],
          exclude: [BENCH],
          sequence: { groupOrder: 0 },
        },
      },
      {
        extends: true,
        test: { name: 'timing', include: [BENCH], sequence: { groupOrder: 1 } },
      },
    ],
    coverage: {
      provider: 'v8',
      reporter: ['text', 'html'],
      include: ['src/**/*.ts'],
      exclude: ['src/**/*.test.ts', 'src/**/*.property.test.ts'],
    },
  },
});
