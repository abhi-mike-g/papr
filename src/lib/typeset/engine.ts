// The CompilerEngine seam (DR-005): the typeset mode's UI — file tree, source
// editor, preview, diagnostics panel, engine chips — is engine-agnostic and
// talks ONLY to this interface. Typst and LaTeX differ solely in the module
// behind it (engines/typst-engine, engines/latex-engine), each loaded lazily
// (NFR-01) and compiling in its own Worker (NFR-02).

export type EngineId = 'typst' | 'latex';

export interface TypesetDiagnostic {
	severity: 'error' | 'warning' | 'info';
	message: string;
	/** Source file the diagnostic points at, when the engine knows it. */
	file?: string;
	/** Engine-formatted range, e.g. `2:9-3:15`. */
	range?: string;
	/** Package name for resolver misses (FR-058's named diagnostic). */
	pkg?: string;
}

export type CompileFormat = 'svg' | 'pdf';

export interface CompileOutput {
	ok: boolean;
	/** SVG markup of the compiled document (preview path). */
	svg?: string;
	/** Native PDF bytes (export path, FR-053/055). */
	pdf?: Uint8Array;
	diagnostics: TypesetDiagnostic[];
}

/** Engine lifecycle states the mode surfaces (SCR-05 affordances). */
export type EngineStatus =
	| { kind: 'idle' }
	/** One-time boots/downloads — Typst wasm+fonts, the LaTeX core pack. */
	| { kind: 'booting'; label: string; progress?: number }
	| { kind: 'compiling'; pass?: number }
	| { kind: 'fetching-package'; name: string };

export interface CompilerEngine {
	readonly id: EngineId;
	/**
	 * Compile `entry` against the project's virtual FS (path → UTF-8 source).
	 * Never rejects for document errors — those come back as diagnostics.
	 */
	compile(
		entry: string,
		vfs: ReadonlyMap<string, string>,
		format?: CompileFormat
	): Promise<CompileOutput>;
	dispose(): void;
}

export interface EngineFactoryOptions {
	onStatus?(status: EngineStatus): void;
}

/** File conventions per engine (FR-054's "swaps file conventions"). */
export const ENGINE_META: Record<
	EngineId,
	{ label: string; extension: string; entryFile: string; language: string }
> = {
	typst: { label: 'Typst', extension: '.typ', entryFile: 'main.typ', language: 'typst' },
	latex: { label: 'LaTeX', extension: '.tex', entryFile: 'main.tex', language: 'latex' }
};

/**
 * Load the active engine implementation — THE lazy boundary (NFR-01): the
 * heavy modules (typst.ts wasm ~28 MB; busytex wasm + core) only ever load
 * through here, when a typeset project actually opens.
 */
export async function loadEngine(
	id: EngineId,
	options: EngineFactoryOptions = {}
): Promise<CompilerEngine> {
	if (id === 'typst') {
		const { createTypstEngine } = await import('./engines/typst-engine');
		return createTypstEngine(options);
	}
	const { createLatexEngine } = await import('./engines/latex-engine');
	return createLatexEngine(options);
}
