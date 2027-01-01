/**
 * Runs the room server's program in a process of its own, for the tests of the program, of its commands and of the
 * server. The program runs from the source, through `server/collab-server.mjs`, as `npm run collab` runs it.
 */
import { spawn, type ChildProcess } from 'node:child_process';
import { vi } from 'vitest';

/** The environment variables that a test gives the program. With `PORT` 0, the system chooses a free port. */
export interface Variables {
  PORT?: string;
  HOST?: string;
  DATA_DIR: string;
  MAX_TRIPLES?: string;
  MAX_ROOMS?: string;
  DELETE_AFTER_DAYS?: string;
  DELETABLE_BY?: string;
}

/** A program that a test has started. */
export interface Program {
  process: ChildProcess;
  /** Returns everything that the program has written so far, to its standard output and its standard error. */
  output(): string;
  /** Resolves with the program's exit code once it has ended and all of its output has been read. */
  ended: Promise<number | null>;
}

const programs = new Set<ChildProcess>();

/** Ends every program that still runs. A test file that starts programs calls this function after each test. */
export function endPrograms(): void {
  for (const program of programs) program.kill('SIGKILL');
  programs.clear();
}

/** Starts the program with the words that follow its name on the command line. */
export function startProgram(variables: Variables, ...words: string[]): Program {
  const child = spawn(process.execPath, ['server/collab-server.mjs', ...words], {
    // Some shells have a variable HOST with the computer's name or type. It must not decide where the server listens.
    env: { ...process.env, HOST: undefined, ...variables },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  programs.add(child);
  let output = '';
  child.stdout.on('data', (chunk: Buffer) => (output += chunk.toString()));
  child.stderr.on('data', (chunk: Buffer) => (output += chunk.toString()));
  // At `close`, all of the output has been read. At `exit`, some of it may still be on its way.
  const ended = new Promise<number | null>((resolve) => child.once('close', resolve));
  return { process: child, output: () => output, ended };
}

/** Runs the program until it ends, and returns its exit code and everything that it wrote. */
export async function runProgram(variables: Variables, ...words: string[]): Promise<{ code: number | null; output: string }> {
  const program = startProgram(variables, ...words);
  const code = await program.ended;
  return { code, output: program.output() };
}

/** Starts the program as a server, and returns it once it listens, with the port that it listens on. */
export async function startServer(variables: Variables): Promise<Program & { port: number }> {
  const program = startProgram(variables);
  const port = await Promise.race([
    vi.waitFor(
      () => {
        const listening = /ws:\/\/\S+:(\d+), /.exec(program.output());
        if (!listening) throw new Error(`The server does not listen yet:\n${program.output()}`);
        return Number(listening[1]);
      },
      { timeout: 30_000, interval: 25 },
    ),
    program.ended.then((code) => {
      throw new Error(`The server ended with ${code}:\n${program.output()}`);
    }),
  ]);
  return { ...program, port };
}
