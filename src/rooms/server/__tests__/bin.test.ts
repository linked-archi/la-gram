/**
 * The program `rooms-server` (`bin.ts`): its version, what it says when it starts, and what it says when an environment
 * variable is wrong (key design decisions 163, 164, 187 to 189 and 191). Each test runs it in a process of its own.
 *
 * `commands.test.ts` runs its commands, and `scripts/check-rooms-packages.mjs` runs the program that npm installs.
 */
import { readFileSync } from 'node:fs';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { MESSAGES, PROTOCOL, REFUSALS } from '../../protocol.js';
import { endPrograms, runProgram, startServer } from './program.js';
import { create, created, endAll, folders, messageOf, newId, refusalOf, saveRoom } from './server-fixture.js';

const { version } = JSON.parse(readFileSync('packages/rooms-server/package.json', 'utf8')) as { version: string };

afterEach(async () => {
  endPrograms();
  await endAll();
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
    const server = await startServer({
      PORT: '0',
      HOST: '',
      MAX_TRIPLES: '',
      MAX_ROOMS: ' ',
      DELETE_AFTER_DAYS: '',
      DELETABLE_BY: '',
      DATA_DIR,
    });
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

  it('says which limits are set', async () => {
    const [all, one] = await Promise.all([
      startServer({ PORT: '0', MAX_TRIPLES: '20000', MAX_ROOMS: '1000', DELETE_AFTER_DAYS: '14', DATA_DIR: await newDataDir() }),
      startServer({ PORT: '0', MAX_ROOMS: '50', DATA_DIR: await newDataDir() }),
    ]);
    await expect
      .poll(() => [all, one].map((server) => logged(server.output()).slice(1)), { timeout: 15_000 })
      .toEqual([
        [
          '[rooms-server] The model of a room can have 20,000 triples at most. There can be 1,000 rooms at most. ' +
            'A room that nobody has changed for 14 days is deleted.',
        ],
        ['[rooms-server] There can be 50 rooms at most.'],
      ]);
  }, 90_000);

  it('keeps to the limits that are set', async () => {
    const DATA_DIR = await newDataDir();
    const old = newId();
    await saveRoom(DATA_DIR, old, Date.UTC(2020, 0, 1));
    const server = await startServer({ PORT: '0', MAX_TRIPLES: '3', MAX_ROOMS: '1', DELETE_AFTER_DAYS: '14', DATA_DIR });
    const deleted = `[rooms-server] Room ${old} ("Review One") is deleted, because nobody has changed it for 14 days.`;
    await expect.poll(() => logged(server.output()).at(-1), { timeout: 15_000 }).toBe(deleted);
    const url = `ws://127.0.0.1:${server.port}`;
    expect(await refusalOf(create(url, newId(), 'Review One', 4))).toMatchObject({ code: REFUSALS.tooLarge });
    await created(url, newId());
    expect(await refusalOf(create(url, newId()))).toMatchObject({ code: REFUSALS.tooManyRooms });
  }, 90_000);

  it('does not start when a limit is no whole number from 1, and says why in one line', async () => {
    const DATA_DIR = await newDataDir();
    const wrong = await Promise.all([
      runProgram({ PORT: '0', MAX_TRIPLES: '20,000', DATA_DIR }),
      runProgram({ PORT: '0', MAX_ROOMS: '0', DATA_DIR }),
      runProgram({ PORT: '0', DELETE_AFTER_DAYS: '1.5', DATA_DIR }),
    ]);
    expect(wrong.map(({ code }) => code)).toEqual([1, 1, 1]);
    expect(wrong.map(({ output }) => logged(output))).toEqual([
      ['[rooms-server] MAX_TRIPLES is "20,000", so the server does not start. Set MAX_TRIPLES to a whole number from 1, such as 20000.'],
      ['[rooms-server] MAX_ROOMS is "0", so the server does not start. Set MAX_ROOMS to a whole number from 1, such as 1000.'],
      [
        '[rooms-server] DELETE_AFTER_DAYS is "1.5", so the server does not start. Set DELETE_AFTER_DAYS to a whole number ' +
          'from 1, such as 14.',
      ],
    ]);
  }, 90_000);

  it('lets nobody delete a room from inside it when DELETABLE_BY says so, and says who can when it starts', async () => {
    const [nobody, everybody] = await Promise.all([
      startServer({ PORT: '0', DELETABLE_BY: 'nobody', DATA_DIR: await newDataDir() }),
      startServer({ PORT: '0', DELETABLE_BY: 'everybody', DATA_DIR: await newDataDir() }),
    ]);
    await expect
      .poll(() => [nobody, everybody].map((server) => logged(server.output()).slice(1)), { timeout: 15_000 })
      .toEqual([['[rooms-server] Nobody who is in a room can delete it.'], ['[rooms-server] Everybody who is in a room can delete it.']]);
    const told = async (server: typeof nobody) => {
      const { client } = await created(`ws://127.0.0.1:${server.port}`, newId());
      return messageOf(client, MESSAGES.room);
    };
    expect(await told(nobody)).not.toHaveProperty('deletable');
    expect(await told(everybody)).toMatchObject({ deletable: true });
  }, 90_000);

  it('does not start when DELETABLE_BY is neither of its two words, and says why in one line', async () => {
    const DATA_DIR = await newDataDir();
    // A Compose file that has `DELETABLE_BY: no` without quotes passes the word on as it is.
    const wrong = await Promise.all(['no', 'Nobody', 'nobody '].map((value) => runProgram({ PORT: '0', DELETABLE_BY: value, DATA_DIR })));
    expect(wrong.map(({ code }) => code)).toEqual([1, 1, 1]);
    expect(wrong.map(({ output }) => logged(output))).toEqual(
      ['no', 'Nobody', 'nobody '].map((value) => [
        `[rooms-server] DELETABLE_BY is "${value}", so the server does not start. Set DELETABLE_BY to everybody or to nobody.`,
      ]),
    );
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
