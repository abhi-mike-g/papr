// @vitest-environment jsdom
// CMP-15 states: timestamp (mono), optional label, excerpt thumbnail,
// selectable for compare.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/svelte';
import VersionCard from './VersionCard.svelte';
import { formatTimestamp } from '$lib/shared/format-time';
import type { DocumentId, SnapshotId, SnapshotRecord } from '$lib/shared/types';

afterEach(cleanup);

const CREATED = new Date('2026-07-01T10:30:00').getTime();

function makeSnapshot(overrides: Partial<SnapshotRecord> = {}): SnapshotRecord {
	return {
		id: 'snap-1' as SnapshotId,
		documentId: 'doc-1' as DocumentId,
		content: {
			type: 'doc',
			content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Opening line here' }] }]
		},
		createdAt: CREATED,
		label: null,
		...overrides
	};
}

describe('VersionCard (CMP-15)', () => {
	it('shows the absolute timestamp and the first-line excerpt', () => {
		render(VersionCard, { props: { snapshot: makeSnapshot(), onSelect: vi.fn() } });
		const card = screen.getByTestId('version-card');
		expect(card.textContent).toContain(formatTimestamp(CREATED));
		expect(card.textContent).toContain('Opening line here');
		expect(screen.queryByTestId('version-label')).toBeNull();
	});

	it('shows the label when present (e.g. the pre-revert safety label)', () => {
		render(VersionCard, {
			props: { snapshot: makeSnapshot({ label: 'Pre-revert safety' }), onSelect: vi.fn() }
		});
		expect(screen.getByTestId('version-label').textContent).toBe('Pre-revert safety');
	});

	it('selectable: click reports the id; selected state is exposed', async () => {
		const onSelect = vi.fn();
		render(VersionCard, { props: { snapshot: makeSnapshot(), selected: true, onSelect } });
		const card = screen.getByTestId('version-card');
		expect(card.getAttribute('aria-pressed')).toBe('true');
		expect(card.classList.contains('selected')).toBe(true);
		await fireEvent.click(card);
		expect(onSelect).toHaveBeenCalledWith('snap-1');
	});
});
