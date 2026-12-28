/**
 * The program `rooms-server` (`bin.ts`): its version, what it says when it starts, and what it says when `PORT` or
 * `HOST` is wrong (key design decisions 163 and 164). Each test runs it in a process of its own.
 *
 * `commands.test.ts` runs its commands, and `scripts/check-rooms-packages.mjs` runs the program that npm installs.
 */
import { readFileSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { PROTOCOL } from '../../protocol.js';
import { endPrograms, runProgram, startServer } from './program.js';

const { version } = JSON.parse(readFileSync('packages/rooms-server/package.json', 'utf8')) as { version: string };

const folders: string[] = [];

afterEach(async () => {
  endPrograms();
  for (const folder of folders.splice(0)) await rm(folder, { recursive: true, force: true });
});

/** Returns the path of a folder for the rooms, which does not exist yet. */
async function newDataDir(): Promise<string> {
  const folder = await mkdtemp(path.join(tmpdir(), 'la-gram-program-'));
  folders.push(folder);
  return path.join(folder, 'rooms');
}

/** Returns the lines that the program logged. Node writes warnings of its own beside them. */
const logged = (output: string) => output.split('\n').filter((line) => line.startsWith('[rooms-server]'));

describe('the program rooms-server', () => {
  it('prints the version of its package', async () => {
    const DATA_DIR = await newDataDir();
    const [long, short] = await Promise.all([runProgram({ DATA_DIR }, '--version'), runProgram({ DATA_DIR }, '-v')]);
    expect(long.code).toBe(0);
    expect(long.output.split('\n')).toContain(version);
    expect(short).toEqual(long);
  }, 90_000);

  it('says its version, its protocol, its address and its folder when it starts', async () => {
    const DATA_DIR = await newDataDir();
    // A Compose file passes a variable without a value as a blank one. The server then uses its default.
    const server = await startServer({ PORT: '0', HOST: '', DATA_DIR });
    const { rooms } = (await (await fetch(`http://127.0.0.1:${server.port}/rooms`)).json()) as { rooms: unknown[] };
    expect(rooms).toEqual([]);
    expect(logged(server.output())).toEqual([
      `[rooms-server] ${version}, protocol ${PROTOCOL}: ws://localhost:${server.port}, rooms in ${DATA_DIR}`,
    ]);
  }, 90_000);

  it('warns that it checks nobody when other computers can reach it', async () => {
    const DATA_DIR = await newDataDir();
    const server = await startServer({ PORT: '0', HOST: '0.0.0.0', DATA_DIR });
    const warning = '[rooms-server] Whoever can reach this port can read and change every room, because the server checks nobody.';
    await expect.poll(() => logged(server.output())[1], { timeout: 15_000 }).toBe(warning);
  }, 90_000);

  it('does not start when PORT is not a port or HOST is not an address of this computer, and says why in one line', async () => {
    const DATA_DIR = await newDataDir();
    const [word, tooHigh, elsewhere] = await Promise.all([
      runProgram({ PORT: 'http', DATA_DIR }),
      runProgram({ PORT: '70000', DATA_DIR }),
      // 192.0.2.0/24 is kept for documentation, so no computer has an address in it.
      runProgram({ PORT: '0', HOST: '192.0.2.1', DATA_DIR }),
    ]);
    expect([word.code, tooHigh.code, elsewhere.code]).toEqual([1, 1, 1]);
    expect(logged(word.output)).toEqual(['[rooms-server] PORT is "http", so the server does not start. Set PORT to a number from 0 to 65535.']);
    expect(logged(tooHigh.output)).toEqual(['[rooms-server] PORT is "70000", so the server does not start. Set PORT to a number from 0 to 65535.']);
    expect(logged(elsewhere.output)).toEqual([
      '[rooms-server] This computer has no address 192.0.2.1, so the server does not start. Set HOST to 127.0.0.1 for this ' +
        'computer alone, or to 0.0.0.0 for every network interface.',
    ]);
    for (const { output } of [word, tooHigh, elsewhere]) expect(output).not.toMatch(/^\s+at /m);
  }, 90_000);
});
