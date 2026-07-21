// @vitest-environment jsdom
// Docked viewer states (FR-091, SCR-07): loading → per-kind viewer, empty
// when no stored file, close affordance. PDF rendering itself needs a real
// browser (e2e FR-092); here the pdf branch is out of scope.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/svelte';
import type { AssetRecord } from '$lib/shared/types';

const state: { asset: AssetRecord | undefined; blob: Blob | null } = {
	asset: undefined,
	blob: null
};
vi.mock('./import-source', () => ({
	assetForDocument: vi.fn(async () => state.asset)
}));
vi.mock('$lib/persistence/asset-repo', () => ({
	getAssetBlob: vi.fn(async () => state.blob)
}));

import ResearchViewer from './ResearchViewer.svelte';
import type { DocumentId, DocumentRecord, ProjectId } from '$lib/shared/types';

afterEach(cleanup);
beforeEach(() => {
	state.asset = undefined;
	state.blob = null;
	// jsdom has no createObjectURL; the image viewer needs one.
	Object.defineProperty(URL, 'createObjectURL', { value: () => 'blob:mock', writable: true });
	Object.defineProperty(URL, 'revokeObjectURL', { value: () => {}, writable: true });
});

function doc(): DocumentRecord {
	return {
		id: 'doc-1' as DocumentId,
		projectId: 'p1' as ProjectId,
		parentId: null,
		order: 0,
		title: 'paper.pdf',
		type: 'research',
		content: '',
		synopsis: '',
		label: null,
		status: 'todo'
	};
}

function asset(kind: AssetRecord['kind']): AssetRecord {
	return {
		id: 'asset-1' as AssetRecord['id'],
		projectId: 'p1' as ProjectId,
		kind,
		blobRef: 'assets/p1/asset-1',
		filename: 'f',
		meta: { documentId: 'doc-1', url: 'https://a.example' }
	};
}

function renderViewer() {
	const onClose = vi.fn();
	render(ResearchViewer, { props: { projectId: 'p1' as ProjectId, doc: doc(), onClose } });
	return onClose;
}

describe('ResearchViewer (CMP states)', () => {
	it('shows the empty state when the source has no stored file', async () => {
		renderViewer();
		await waitFor(() => expect(screen.getByTestId('viewer-empty')).toBeTruthy());
	});

	it('docks the image preview for image sources', async () => {
		state.asset = asset('image');
		state.blob = new Blob(['png'], { type: 'image/png' });
		renderViewer();
		await waitFor(() => expect(screen.getByTestId('image-viewer')).toBeTruthy());
	});

	it('docks the sandboxed reader view for web sources', async () => {
		state.asset = asset('web');
		state.blob = new Blob(['<p>reader</p>'], { type: 'text/html' });
		renderViewer();
		await waitFor(() => expect(screen.getByTestId('web-viewer')).toBeTruthy());
		const iframe = screen.getByTitle('Web source reader view') as HTMLIFrameElement;
		expect(iframe.getAttribute('sandbox')).toBe('');
	});

	it('close returns the pane (INT-01)', async () => {
		state.asset = asset('image');
		state.blob = new Blob(['png']);
		const onClose = renderViewer();
		await waitFor(() => expect(screen.getByTestId('image-viewer')).toBeTruthy());
		await fireEvent.click(screen.getByTestId('viewer-close'));
		expect(onClose).toHaveBeenCalled();
	});
});
