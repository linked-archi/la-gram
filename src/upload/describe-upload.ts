/**
 * What an upload did, in one message (Req 1.16; `.agents/tasks/local-asset-upload/` LU-10): the metamodels loaded and
 * from how many files, or the documents added; then what was not used, not available, not read, or left out.
 */
import type { UploadOutcome } from '../app.js';

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** The message, and whether it asks to be looked at (`warning`). */
export function describeUpload(outcome: UploadOutcome): { message: string; level: 'info' | 'warning' } {
  const { report, loaded, added, failed, unused } = outcome;
  const parts: string[] = [];
  let warn = false;

  if (loaded.length > 0) {
    const used = new Set(
      loaded.flatMap((m) =>
        m.assets.filter((a) => a.location && (a.outcome === 'loaded' || a.outcome === 'already-loaded')).map((a) => a.location),
      ),
    );
    const names = loaded.map((m) => m.info.name || m.metamodelIri);
    const listed = names.length === 1 ? names[0] : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
    parts.push(`Loaded ${listed} from ${plural(used.size, 'file')}`);
    const missing = loaded.flatMap((m) => m.assets).filter((a) => a.outcome === 'unavailable' || a.outcome === 'error');
    if (missing.length > 0) {
      parts.push(`${plural(missing.length, 'part')} unavailable (see Show loaded assets)`);
      warn = true;
    }
  } else if (added.length > 0) {
    parts.push(`Added ${plural(added.length, 'document')}`);
  }

  if (unused.length > 0) parts.push(`${plural(unused.length, 'file')} not used by the metamodel`);
  for (const { path, message } of failed) {
    parts.push(`could not load ${path}: ${message}`);
    warn = true;
  }
  if (report.unreadable.length > 0) {
    parts.push(`could not read ${report.unreadable.map((u) => u.path).join(', ')}`);
    warn = true;
  }
  for (const path of report.models) {
    parts.push(`${path} is a model: open it with File › Open…`);
    warn = true;
  }
  for (const { iri, paths } of report.conflicts) {
    parts.push(`${paths.join(' and ')} are both <${iri}>: ${paths[0]} is used`);
    warn = true;
  }
  if (report.leftOut.length > 0) parts.push(`${plural(report.leftOut.length, 'other file')} left out`);

  if (loaded.length === 0 && added.length === 0) {
    const read = report.documents.length + report.unreadable.length + report.models.length;
    parts.unshift(read === 0 && report.images.length === 0 ? 'Nothing to load: no RDF file among them' : 'Nothing loaded');
    warn = true;
  }
  return { message: `${parts.join('; ')}.`, level: warn ? 'warning' : 'info' };
}
