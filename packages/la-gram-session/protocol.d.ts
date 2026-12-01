import type { AssetDocument } from '@linked.archi/kernel/metamodel-manager/asset-sources.js';
import type { EncodedQuad } from '@linked.archi/kernel/rdf-engine/term-codec.js';

export interface SessionOpen {
  type: 'la-gram:open-editing-session';
  modelIri: string;
  viewIri: string;
  quads: EncodedQuad[];
  metamodels: string[];
  loadedMetamodels: string[];
  assets: Array<[string, AssetDocument]>;
  language: string;
}

/** After the open message transfers a port, all replies use that port. */
export type SessionRequest = { type: 'collect' };

export interface SessionSnapshot {
  type: 'snapshot';
  modelIri: string;
  quads: EncodedQuad[];
}

export type SessionReply =
  | { type: 'connected' }
  | { type: 'ready' }
  | SessionSnapshot
  | { type: 'error'; message: string };
