/// <reference lib="webworker" />
// FR-051/052/053: Typst compiles OFF the main thread (DR-005, NFR-02). The
// compiler + renderer wasm come from the bundle (?url), and the default font
// set is preloaded from papr's own /typst-assets/fonts/ — typst.ts's CDN
// default is never used (FR-050 AC). Multi-file projects mount into the
// compiler's shadow FS so #include/#import resolve (FR-052).
import { $typst } from '@myriaddreamin/typst.ts/contrib/snippet';
import { preloadFontAssets } from '@myriaddreamin/typst.ts/options.init';
import { CompileFormatEnum } from '@myriaddreamin/typst.ts/compiler';
import compilerWasmUrl from '@myriaddreamin/typst-ts-web-compiler/pkg/typst_ts_web_compiler_bg.wasm?url';
import rendererWasmUrl from '@myriaddreamin/typst-ts-renderer/pkg/typst_ts_renderer_bg.wasm?url';

interface CompileRequest {
	id: number;
	entry: string;
	files: [string, string][];
	format: 'svg' | 'pdf';
}

interface WireDiagnostic {
	severity: 'error' | 'warning' | 'info';
	message: string;
	file?: string;
	range?: string;
}

let configured = false;
let booted = false;

function configure() {
	if (configured) return;
	configured = true;
	$typst.setCompilerInitOptions({
		getModule: () => compilerWasmUrl,
		beforeBuild: [
			preloadFontAssets({
				assets: ['text'],
				assetUrlPrefix: new URL('/typst-assets/fonts/', self.location.origin).href
			})
		]
	});
	$typst.setRendererInitOptions({ getModule: () => rendererWasmUrl });
}

function toSeverity(value: unknown): WireDiagnostic['severity'] {
	return value === 'warning' ? 'warning' : value === 'info' ? 'info' : 'error';
}

function normalizeDiagnostics(raw: unknown): WireDiagnostic[] {
	if (!Array.isArray(raw)) {
		if (raw === undefined || raw === null) return [];
		const message = raw instanceof Error ? raw.message : String(raw);
		return [{ severity: 'error', message }];
	}
	return raw.map((item): WireDiagnostic => {
		if (item !== null && typeof item === 'object') {
			const d = item as Record<string, unknown>;
			return {
				severity: toSeverity(d.severity),
				message: typeof d.message === 'string' ? d.message : JSON.stringify(item),
				file: typeof d.path === 'string' ? d.path : undefined,
				range: typeof d.range === 'string' ? d.range : undefined
			};
		}
		return { severity: 'error', message: String(item) };
	});
}

async function handleCompile(request: CompileRequest): Promise<void> {
	configure();
	if (!booted) {
		self.postMessage({
			kind: 'status',
			status: { kind: 'booting', label: 'Loading Typst engine…' }
		});
	}
	try {
		const compiler = await $typst.getCompiler();
		booted = true;

		// Fresh shadow FS per compile — files are small UTF-8 sources, and a
		// full remount keeps deletes/renames honest (FR-052).
		await compiler.resetShadow();
		for (const [path, content] of request.files) {
			await compiler.addSource(path, content);
		}

		if (request.format === 'pdf') {
			const result = await compiler.compile({
				mainFilePath: request.entry,
				format: CompileFormatEnum.pdf,
				diagnostics: 'full'
			});
			const pdf = result.result ?? null;
			const diagnostics = normalizeDiagnostics(result.diagnostics);
			if (pdf) {
				self.postMessage({ kind: 'result', id: request.id, ok: true, pdf, diagnostics }, [
					pdf.buffer as ArrayBuffer
				]);
			} else {
				self.postMessage({ kind: 'result', id: request.id, ok: false, diagnostics });
			}
			return;
		}

		// SVG preview: compile once for structured diagnostics; on success let
		// the snippet render (its own warm compile is ~15 ms — spike-verified).
		const check = await compiler.compile({
			mainFilePath: request.entry,
			format: CompileFormatEnum.vector,
			diagnostics: 'full'
		});
		if (!check.result) {
			self.postMessage({
				kind: 'result',
				id: request.id,
				ok: false,
				diagnostics: normalizeDiagnostics(check.diagnostics)
			});
			return;
		}
		const svg = await $typst.svg({ mainFilePath: request.entry });
		self.postMessage({
			kind: 'result',
			id: request.id,
			ok: true,
			svg,
			diagnostics: normalizeDiagnostics(check.diagnostics)
		});
	} catch (error) {
		// Engine-level failure (wasm/font load, internal panic) — never crash
		// the preview; report readably (FR-051 AC).
		self.postMessage({
			kind: 'result',
			id: request.id,
			ok: false,
			diagnostics: normalizeDiagnostics(error)
		});
	}
}

self.onmessage = (event: MessageEvent<CompileRequest>) => {
	void handleCompile(event.data);
};
