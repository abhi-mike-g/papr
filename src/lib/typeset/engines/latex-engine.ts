// LaTeX behind the CompilerEngine seam (FR-055–058). Phase 6a interim: the
// chip is live but the engine reports its Part B status as a readable
// diagnostic — replaced wholesale by the texlyre-busytex worker in Phase 6b
// (never a silent no-op; the DR-009 disabled-chip fallback is NOT invoked).
import type { CompileOutput, CompilerEngine, EngineFactoryOptions } from '../engine';

export function createLatexEngine(options: EngineFactoryOptions = {}): CompilerEngine {
	options.onStatus?.({ kind: 'idle' });
	return {
		id: 'latex',
		compile(): Promise<CompileOutput> {
			return Promise.resolve({
				ok: false,
				diagnostics: [
					{
						severity: 'info',
						message:
							'LaTeX engine support is landing in Phase 6b — the Typst engine is fully available.'
					}
				]
			});
		},
		dispose() {}
	};
}
