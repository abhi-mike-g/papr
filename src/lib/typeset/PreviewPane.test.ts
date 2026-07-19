// @vitest-environment jsdom
// SCR-05 compile-state affordances: booting (one-time download, mandatory
// progress), compiling shimmer vs "pass n", fetching-package, diagnostics
// panel (readable, preview intact), offline package miss + retry (FR-058).
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/svelte';
import PreviewPane from './PreviewPane.svelte';
import type { EngineStatus, TypesetDiagnostic } from './engine';

afterEach(cleanup);

function renderPane(over: {
	svg?: string | null;
	pdf?: Uint8Array | null;
	status?: EngineStatus;
	diagnostics?: TypesetDiagnostic[];
	onRetry?: () => void;
}) {
	return render(PreviewPane, {
		props: {
			svg: over.svg ?? null,
			pdf: over.pdf ?? null,
			status: over.status ?? { kind: 'idle' },
			diagnostics: over.diagnostics ?? [],
			onRetry: over.onRetry
		}
	});
}

describe('PreviewPane states (SCR-05)', () => {
	it('booting: shows the one-time download label and progress', () => {
		renderPane({
			status: {
				kind: 'booting',
				label: 'Downloading LaTeX core (~123 MB, one time)…',
				progress: 0.4
			}
		});
		const banner = screen.getByTestId('engine-booting');
		expect(banner.textContent).toContain('Downloading LaTeX core');
		expect(banner.textContent).toContain('40%');
	});

	it('compiling without a pass: shimmer (Typst-fast engines)', () => {
		renderPane({ status: { kind: 'compiling' } });
		expect(screen.getByTestId('compiling').querySelector('.shimmerline')).toBeTruthy();
	});

	it('compiling with a pass: the "Compiling… pass n" affordance (FR-055)', () => {
		renderPane({ status: { kind: 'compiling', pass: 2 } });
		expect(screen.getByTestId('compiling').textContent).toContain('Compiling… pass 2');
	});

	it('fetching-package: names the package and the network need (FR-056)', () => {
		renderPane({ status: { kind: 'fetching-package', name: 'tikz' } });
		expect(screen.getByTestId('fetching-package').textContent).toContain('Fetching tikz');
		expect(screen.getByTestId('fetching-package').textContent).toContain('needs network');
	});

	it('diagnostics render readably while the last good preview stays up', () => {
		renderPane({
			svg: '<svg data-good="1"></svg>',
			diagnostics: [
				{ severity: 'error', message: 'expected expression', file: '/main.typ', range: '2:1' }
			]
		});
		expect(screen.getByTestId('preview-svg').innerHTML).toContain('data-good');
		const diag = screen.getByTestId('diagnostic');
		expect(diag.textContent).toContain('expected expression');
		expect(diag.textContent).toContain('/main.typ:2:1');
	});

	it('an info-only diagnostic still renders — engine notices are never silent', () => {
		renderPane({
			diagnostics: [{ severity: 'info', message: 'LaTeX engine support is landing in Phase 6b' }]
		});
		const panel = screen.getByTestId('diagnostics-panel');
		expect(panel.textContent).toContain('landing in Phase 6b');
		// Not an error: status semantics, not alert.
		expect(panel.getAttribute('role')).toBe('status');
	});

	it('a PDF result embeds the native PDF via a blob URL (FR-055)', async () => {
		// jsdom has no blob URLs — stub the pair and assert the lifecycle.
		const createObjectURL = vi.fn(() => 'blob:mock-pdf');
		const revokeObjectURL = vi.fn();
		vi.stubGlobal('URL', Object.assign(Object.create(URL), { createObjectURL, revokeObjectURL }));
		try {
			const { unmount } = renderPane({ pdf: new Uint8Array([0x25, 0x50, 0x44, 0x46]) });
			const frame = screen.getByTestId('preview-pdf');
			expect(frame.getAttribute('data')).toBe('blob:mock-pdf');
			expect(frame.getAttribute('type')).toBe('application/pdf');
			unmount();
			expect(revokeObjectURL).toHaveBeenCalledWith('blob:mock-pdf');
		} finally {
			vi.unstubAllGlobals();
		}
	});

	it('a package-named offline miss offers "retry when online" (FR-058)', async () => {
		const onRetry = vi.fn();
		renderPane({
			diagnostics: [
				{ severity: 'error', message: "package 'tikz' unavailable offline", pkg: 'tikz' }
			],
			onRetry
		});
		expect(screen.getByTestId('package-missing').textContent).toContain('tikz');
		await fireEvent.click(screen.getByTestId('retry-online'));
		expect(onRetry).toHaveBeenCalled();
	});
});
