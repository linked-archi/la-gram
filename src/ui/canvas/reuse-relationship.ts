/**
 * Drawing a relationship the model already has.
 *
 * A line drawn from one element to another, of a type the model already
 * relates them by in that direction but that this view does not draw — it is
 * drawn in another view, or in none — is likely that relationship again rather
 * than a second one. So the modeller is asked: the existing one, drawn here too
 * (one relationship, shown in two views), or a new one. Esc draws nothing.
 *
 * A line drawn with no type chosen — the pad's *Connect*, the toolbar's — between
 * two the model already relates, by any type and either way, asks before it draws
 * anything, in one menu: what the model has between them first, then every type
 * the pair permits, best first, as *Change relationship type* lists them. A type
 * picked there that the model already relates them by is asked about as above.
 *
 * `RdfModeling.connect` asks through {@link RdfReuseCheck} before it creates,
 * and does not create while the question is open; the answer draws the
 * existing relationship, or connects again, answered.
 */

import type { RelationshipTypeInfo } from '@linked.archi/kernel/metamodel-manager/interfaces.js';
import { assetUrl } from '../../bundled-assets.js';
import { iconHref } from './notation-shapes.js';
import { ENTRY_CLASS, preferenceNotes, relationshipEntryId, relationshipImageUrl } from './rdf-replace-menu-provider.js';

/** Popup menu id of the "the model already has it" menu. */
export const REUSE_MENU_ID = 'la-reuse-relationship';

/** A relationship the model already has between the two. */
export interface ReuseCandidate {
  iri: string;
  /** Its name, when it has one. */
  name?: string;
  /** Its type, where the menu lists relationships of any type: drawn with no type chosen. */
  typeIri?: string;
  typeLabel?: string;
  /** Its ends by their names, in its direction (*Alpha → Beta*), where that may be either way. */
  between?: string;
}

/** What the menu is for: set by the canvas as it opens it. */
export interface PendingReuse {
  typeIri: string;
  typeLabel: string;
  sourceLabel: string;
  targetLabel: string;
  existing: ReuseCandidate[];
  /**
   * Drawn with no type chosen: every type the pair permits, best first, each a new relationship — the menu then lists
   * what the model has between the two first, then these ({@link createAs}).
   */
  types?: readonly RelationshipTypeInfo[];
  /** Draw this one in the view. */
  useExisting(iri: string): void;
  /** Create another, as the line asked. */
  createNew(): void;
  /** Create one of `type`, picked among {@link types}: asked about as a line drawn of that type is. */
  createAs?(type: RelationshipTypeInfo): void;
}

/**
 * Asked by `RdfModeling.connect` before it creates a relationship: true when
 * the question is then asked, and nothing is created now. With a type chosen,
 * when the model already has one of the type between the two, in that
 * direction, not drawn between them in this view — `createNew` connects again
 * with the question answered. With none chosen, when the model has any between
 * them, either way — `connectAs` connects again with a type picked.
 */
export type RdfReuseCheck = (request: {
  source: { businessObject?: { iri?: string; label?: string } };
  target: { businessObject?: { iri?: string; label?: string } };
  typeIri: string;
  /**
   * Whether the type was chosen — in the palette, in *Connect these two…*, in this menu — rather than ranked first by
   * the rules for a connect with none chosen.
   */
  typeChosen: boolean;
  /** Every type the pair permits, best first, as the rules ranked them; empty when the caller chose without them. */
  candidates: readonly RelationshipTypeInfo[];
  createNew: () => void;
  /** Connect again with `type`, chosen. */
  connectAs: (type: RelationshipTypeInfo) => void;
}) => boolean;

/** A popup menu entry as the menu renders it, grouped under a header where it has one. */
interface ReuseMenuEntry {
  label: string;
  className: string;
  group?: { id: string; name: string };
  imageUrl?: string;
  title?: string;
  description?: string;
  search?: string;
  action: () => void;
}

/** Class on the entries for what the model has: one to use again. */
export const REUSE_ENTRY_CLASS = 'la-reuse-entry';

/** Class on the entries for a new relationship of a type, in the menu of a line drawn with no type chosen. */
export const REUSE_TYPE_ENTRY_CLASS = 'la-reuse-type';

/** The key — the entry's `data-id` — of a new relationship of a type, in the menu of a line drawn with no type chosen. */
export function reuseTypeEntryId(typeIri: string): string {
  return relationshipEntryId(typeIri).replace(/^replace-/, 'la-reuse-type-');
}

/**
 * The menu. With a type chosen: each existing relationship of it, then a new one. With none: what the model has
 * between the two, under *In the model*, then each type the pair permits, under *New: ‹source› → ‹target›*.
 */
export class RdfReuseMenuProvider {
  pending: PendingReuse | undefined;

  /** @param iconFor The icon of a relationship type, as the palette publishes it. */
  constructor(private readonly iconFor?: (relationshipTypeIri: string) => string | undefined) {}

  getPopupMenuEntries(_target: unknown): Record<string, ReuseMenuEntry> {
    const pending = this.pending;
    if (!pending) return {};
    return pending.types ? this.existingOrNew(pending, pending.types) : this.question(pending);
  }

  /** Each existing relationship of the type drawn, then a new one. */
  private question(pending: PendingReuse): Record<string, ReuseMenuEntry> {
    const imageUrl = iconHref(this.iconFor?.(pending.typeIri), assetUrl) ?? undefined;
    const between = `${pending.sourceLabel} → ${pending.targetLabel}`;
    const entries: Record<string, ReuseMenuEntry> = {};
    pending.existing.forEach((candidate, index) => {
      entries[`la-reuse-${index}`] = {
        label: candidate.name ? `Use “${candidate.name}”` : `Use the existing ${pending.typeLabel}`,
        className: REUSE_ENTRY_CLASS,
        ...(imageUrl ? { imageUrl } : {}),
        title: 'The relationship the model already has, drawn in this view too: one relationship, in both views',
        description: between,
        action: () => pending.useExisting(candidate.iri),
      };
    });
    entries['la-reuse-new'] = {
      label: `New ${pending.typeLabel}`,
      className: REUSE_ENTRY_CLASS,
      ...(imageUrl ? { imageUrl } : {}),
      title: 'Another relationship of this type between the two',
      description: between,
      action: () => pending.createNew(),
    };
    return entries;
  }

  /** What the model has between the two, each to draw here; then every type the pair permits, each a new one. */
  private existingOrNew(pending: PendingReuse, types: readonly RelationshipTypeInfo[]): Record<string, ReuseMenuEntry> {
    const inModel = { id: 'la-reuse-existing', name: 'In the model' };
    const fresh = { id: 'la-reuse-types', name: `New: ${pending.sourceLabel} → ${pending.targetLabel}` };
    const entries: Record<string, ReuseMenuEntry> = {};
    pending.existing.forEach((candidate, index) => {
      const typeLabel = candidate.typeLabel ?? pending.typeLabel;
      const between = candidate.between ?? `${pending.sourceLabel} → ${pending.targetLabel}`;
      const imageUrl = iconHref(this.iconFor?.(candidate.typeIri ?? pending.typeIri), assetUrl) ?? undefined;
      entries[`la-reuse-${index}`] = {
        label: candidate.name ? `Use “${candidate.name}”` : `Use the existing ${typeLabel}`,
        className: REUSE_ENTRY_CLASS,
        group: inModel,
        ...(imageUrl ? { imageUrl } : {}),
        title: `The ${typeLabel} the model already has, drawn in this view too: one relationship, in both views`,
        description: candidate.name ? `${typeLabel} · ${between}` : between,
        search: [candidate.name, typeLabel, between].filter(Boolean).join(' '),
        action: () => pending.useExisting(candidate.iri),
      };
    });
    for (const type of types) {
      const notes = preferenceNotes(type).join(' · ');
      const imageUrl = relationshipImageUrl(type, this.iconFor);
      entries[reuseTypeEntryId(type.iri)] = {
        label: type.label,
        className: `${ENTRY_CLASS} ${REUSE_TYPE_ENTRY_CLASS}`,
        group: fresh,
        ...(imageUrl ? { imageUrl } : {}),
        title: `A new ${type.label} from ${pending.sourceLabel} to ${pending.targetLabel}${notes ? ` (${notes})` : ''}`,
        description: [notes, type.reason].filter(Boolean).join(' — '),
        search: type.reason ? `${type.label} ${type.reason}` : type.label,
        action: () => pending.createAs?.(type),
      };
    }
    return entries;
  }
}
