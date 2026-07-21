// Local types for the corkboard lenses (SCR-10).
import type { DocStatus, DocumentId } from '$lib/shared/types';

export type CorkboardLens = 'grid' | 'freeform' | 'lanes';

/** Callbacks every lens forwards from its cards; the owner persists. */
export interface CardCallbacks {
	/** Single click / Space — select for the inspector (INT-01). */
	onSelect: (id: DocumentId) => void;
	/** Double click / Enter — open the document in the editor (SCR-10). */
	onOpen: (id: DocumentId) => void;
	/** Status chip cycle (INT-04). */
	onCycleStatus: (id: DocumentId, next: DocStatus) => void;
}
