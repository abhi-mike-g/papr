// Document status cycle (FR-025, INT-04): todo → drafting → needs-edit →
// complete, wrapping. One source of truth for order, display label, and the
// canonical color token — used by the chip, binder dots, and (later) corkboard.
import type { DocStatus } from './types';

export const STATUS_ORDER: readonly DocStatus[] = ['todo', 'drafting', 'needs-edit', 'complete'];

export const STATUS_META: Record<DocStatus, { label: string; token: string }> = {
	todo: { label: 'To do', token: 'var(--status-todo)' },
	drafting: { label: 'Drafting', token: 'var(--status-drafting)' },
	'needs-edit': { label: 'Needs edit', token: 'var(--status-needs-edit)' },
	complete: { label: 'Complete', token: 'var(--status-complete)' }
};

/** The next status in the cycle, wrapping complete → todo. */
export function nextStatus(status: DocStatus): DocStatus {
	const index = STATUS_ORDER.indexOf(status);
	return STATUS_ORDER[(index + 1) % STATUS_ORDER.length];
}
