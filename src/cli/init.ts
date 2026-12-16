/**
 * `la-gram-git init github|gitlab|merge-driver`: set a model repository up.
 *
 * - `github` writes the workflow (`.github/workflows/la-gram-git.yml`);
 * - `gitlab` writes the job into a new `.gitlab-ci.yml`, or — one being there —
 *   beside it, to `include:`;
 * - `merge-driver` routes the model files to la-gram-git's merge in
 *   `.gitattributes` (committed: everyone's) and defines the driver in this
 *   clone's Git configuration (each clone's own; a clone without it merges the
 *   files as text, as before).
 *
 * The templates are the files in la-gram's `ci/` folder, shipped with the
 * package. Nothing is overwritten.
 *
 * With `--metamodels <folder>`, the folder goes where a command line is fixed
 * (Req 20.11): the CI file's check and diff lines, and the merge driver's line,
 * which Git runs from each clone's configuration. It is written relative to the
 * repository's top, where Git runs a merge driver and CI a job.
 */
import { existsSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { git, topLevel } from './git.js';
import { MODEL_EXTENSIONS } from './models.js';

/** The driver's name in `.gitattributes` and the Git configuration. */
export const DRIVER = 'la-gram-git';

/** The folder holding `ci/`: found by walking up from this module, in la-gram's repository and in the package alike. */
export function templatesRoot(from = moduleFolder()): string {
  let folder = from;
  for (let depth = 0; depth < 8; depth++) {
    if (existsSync(join(folder, 'ci', 'github', 'la-gram-git.yml'))) return join(folder, 'ci');
    const up = dirname(folder);
    if (up === folder) break;
    folder = up;
  }
  throw new Error(`The CI templates (ci/) were not found above ${from}.`);
}

/** Options for {@link init}. */
export interface InitOptions {
  /** The `--metamodels` folder, as a path from where `init` runs or absolute. */
  metamodels?: string;
}

/** Set the repository at `cwd` up; returns what was done, a line each. */
export function init(what: string, cwd = process.cwd(), templates = templatesRoot(), options: InitOptions = {}): string[] {
  const top = topLevel(cwd);
  if (!['github', 'gitlab', 'merge-driver'].includes(what)) throw new Error(`init takes github, gitlab or merge-driver, not "${what}".`);
  const folder = options.metamodels !== undefined ? folderFromTop(top, resolve(cwd, options.metamodels), options.metamodels) : undefined;
  const addByHand = folder !== undefined ? ` Add --metamodels ${folder} to its check and diff lines.` : '';
  if (what === 'github') {
    const target = join(top, '.github', 'workflows', 'la-gram-git.yml');
    if (existsSync(target)) return [`${relativeTo(top, target)} is there already: left as it is.${addByHand}`];
    const workflow = withMetamodels(readFileSync(join(templates, 'github', 'la-gram-git.yml'), 'utf8'), folder);
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, workflow);
    return [`Wrote ${relativeTo(top, target)}: commit it, and pull requests have their models checked.`];
  }
  if (what === 'gitlab') {
    const template = withMetamodels(readFileSync(join(templates, 'gitlab', 'la-gram-git.gitlab-ci.yml'), 'utf8'), folder);
    const main = join(top, '.gitlab-ci.yml');
    if (!existsSync(main)) {
      writeFileSync(main, template);
      return ['Wrote .gitlab-ci.yml: commit it, and merge requests have their models checked.', ...tokenNote()];
    }
    const beside = join(top, 'la-gram-git.gitlab-ci.yml');
    if (existsSync(beside)) return [`la-gram-git.gitlab-ci.yml is there already: left as it is.${addByHand}`];
    writeFileSync(beside, template);
    return [
      'Wrote la-gram-git.gitlab-ci.yml beside your .gitlab-ci.yml. Include it there:',
      '  include:',
      '    - local: la-gram-git.gitlab-ci.yml',
      ...tokenNote(),
    ];
  }
  // merge-driver
  const attributes = join(top, '.gitattributes');
  const existing = existsSync(attributes) ? readFileSync(attributes, 'utf8') : '';
  const lines = MODEL_EXTENSIONS.map((ext) => `*${ext} merge=${DRIVER}`).filter((line) => !existing.split('\n').includes(line));
  if (lines.length > 0) {
    const separator = existing === '' || existing.endsWith('\n') ? '' : '\n';
    writeFileSync(attributes, `${existing}${separator}# Model files merged by element (la-gram-git)\n${lines.join('\n')}\n`);
  }
  const option = folder !== undefined ? ` --metamodels ${folder}` : '';
  git(['config', `merge.${DRIVER}.name`, 'la-gram models, merged by element'], top);
  git(['config', `merge.${DRIVER}.driver`, `${DRIVER} merge${option} %O %A %B %P`], top);
  return [
    lines.length > 0 ? `Added ${lines.length} line${lines.length === 1 ? '' : 's'} to .gitattributes: commit it.` : '.gitattributes routes the model files already.',
    `Defined the ${DRIVER} merge driver in this clone's Git configuration${folder !== undefined ? `, with the metamodels in ${folder}` : ''}; ` +
      `each clone runs \`${DRIVER} init merge-driver${option}\` once (with ${DRIVER} installed: npm install --global @linked.archi/la-gram-git).`,
  ];
}

/**
 * The `--metamodels` folder as a command line `init` writes takes it: from the repository's top, where Git runs a
 * merge driver and CI a job. Refused outside the repository, which no other clone and no CI job has; and with a
 * character other than a letter, a digit, `.`, `_`, `-` or `/`, which a shell, YAML or Git's configuration could
 * read otherwise.
 */
function folderFromTop(top: string, folder: string, given: string): string {
  const path = relative(realpathSync(top), realpathSync(folder)).split(sep).join('/') || '.';
  if (path === '..' || path.startsWith('../') || isAbsolute(path)) {
    throw new Error(`--metamodels: ${given} is outside the repository; a merge driver and a CI job find the folder from the repository's top.`);
  }
  if (!/^[\w./-]+$/.test(path)) {
    throw new Error(`--metamodels: init writes the folder into a command line, so its path has letters, digits, ".", "_", "-" and "/" only, not "${path}".`);
  }
  return path;
}

/** A CI template with `--metamodels <folder>` at the end of its check and diff lines. */
function withMetamodels(template: string, folder: string | undefined): string {
  if (folder === undefined) return template;
  let lines = 0;
  const text = template.replace(/^([ \t]*(?:run:|-) .*\bla-gram-git(?:@\S+)? (?:check|diff) .*?)[ \t]*$/gm, (_, line: string) => {
    lines++;
    return `${line} --metamodels ${folder}`;
  });
  // A template whose lines read otherwise would go out without the option, and pass every file it should not.
  if (lines !== 2) throw new Error(`The CI template has ${lines} check and diff lines, not 2: --metamodels was not written.`);
  return text;
}

function tokenNote(): string[] {
  return ['To comment on merge requests, add a project or group access token (role Reporter, scope api) as a masked CI/CD variable named LA_GRAM_GIT_TOKEN.'];
}

function relativeTo(top: string, path: string): string {
  return path.slice(top.length + 1);
}

function moduleFolder(): string {
  return dirname(fileURLToPath(import.meta.url));
}
