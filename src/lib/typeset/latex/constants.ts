// LaTeX engine + resolver constants (FR-055/056, DR-011). This module is
// import-safe from the main bundle, the Service Worker, and the worker — no
// heavy imports here.

/** Pinned TeX Live version (static/busytex/versions.txt; texCache key part). */
export const TL_VERSION = '2026.0';

/** The Service Worker resolver route the engine's remoteEndpoint points at. */
export const PAPR_TEX_ROUTE = '/papr-tex/';

/** Where the busytex runtime assets are served from (sync-busytex-assets). */
export const BUSYTEX_BASE = '/busytex/';

/**
 * Settings key for the remote package-store endpoint (FR-056 AC: configurable
 * in settings; the Settings UI itself is Phase 9). The default is the local
 * dev/e2e fixture; the release default flips to papr's published store in
 * Phase 6b2 (FR-057).
 */
export const SETTING_TEX_STORE_ENDPOINT = 'latex.storeEndpoint';
export const DEFAULT_TEX_STORE_ENDPOINT = '/tex-store/';

/** Settings key for the TeX driver; XeTeX default, PdfTeX available (DR-005). */
export const SETTING_LATEX_DRIVER = 'latex.driver';
export type LatexDriver = 'xetex' | 'pdftex';
export const DEFAULT_LATEX_DRIVER: LatexDriver = 'xetex';

/** busytex pipeline driver strings per papr driver choice. */
export const BUSYTEX_DRIVERS: Record<LatexDriver, string> = {
	xetex: 'xetex_bibtex8_dvipdfmx',
	pdftex: 'pdftex_bibtex8'
};
