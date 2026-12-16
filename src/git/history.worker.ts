/**
 * The History tab's worker (Task 21): parses Git versions and compares them off the UI thread, for
 * `history-compare.ts`, which posts one request at a time. Bundled by webpack as validation's and ELK's
 * workers are (`new Worker(new URL(…, import.meta.url))`), so the web app and the desktop renderer load it
 * from the app.
 */
import { HistoryEngine, type HistoryRequest } from './history-compare.js';

const engine = new HistoryEngine();
const scope = self as unknown as { onmessage: ((e: MessageEvent<HistoryRequest>) => void) | null; postMessage(message: unknown): void };

scope.onmessage = (event) => scope.postMessage(engine.answer(event.data));
