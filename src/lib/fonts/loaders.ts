// Lazy @fontsource CSS loaders (FR-034/FR-121, NFR-01) — one literal dynamic
// import per NON-core bundled font (Vite needs literal specifiers to code-split
// them into their own chunks). Core fonts (Comfortaa + Inter/Lora/JetBrains
// Mono) ship in app.css, so they are NOT here. This module imports CSS, so it is
// CLIENT-ONLY — never reached by the export worker (which imports only the
// view-free catalog). font-loader.svelte.ts calls these once per font.

/** id → () that dynamically injects the font's self-hosted @font-face CSS. */
export const FONT_LOADERS: Record<string, () => Promise<unknown>> = {
	// —— Sans (Inter is core) ——
	roboto: () => import('@fontsource-variable/roboto/index.css'),
	'open-sans': () => import('@fontsource-variable/open-sans/index.css'),
	lato: () => Promise.all([import('@fontsource/lato/400.css'), import('@fontsource/lato/700.css')]),
	montserrat: () => import('@fontsource-variable/montserrat/index.css'),
	'source-sans-3': () => import('@fontsource-variable/source-sans-3/index.css'),
	nunito: () => import('@fontsource-variable/nunito/index.css'),
	raleway: () => import('@fontsource-variable/raleway/index.css'),
	'work-sans': () => import('@fontsource-variable/work-sans/index.css'),
	poppins: () =>
		Promise.all([import('@fontsource/poppins/400.css'), import('@fontsource/poppins/700.css')]),
	rubik: () => import('@fontsource-variable/rubik/index.css'),
	'dm-sans': () => import('@fontsource-variable/dm-sans/index.css'),
	karla: () => import('@fontsource-variable/karla/index.css'),
	'public-sans': () => import('@fontsource-variable/public-sans/index.css'),
	'fira-sans': () =>
		Promise.all([import('@fontsource/fira-sans/400.css'), import('@fontsource/fira-sans/700.css')]),
	'pt-sans': () =>
		Promise.all([import('@fontsource/pt-sans/400.css'), import('@fontsource/pt-sans/700.css')]),
	'noto-sans': () => import('@fontsource-variable/noto-sans/index.css'),

	// —— Serif (Lora is core) ——
	merriweather: () => import('@fontsource-variable/merriweather/index.css'),
	'pt-serif': () =>
		Promise.all([import('@fontsource/pt-serif/400.css'), import('@fontsource/pt-serif/700.css')]),
	'source-serif-4': () => import('@fontsource-variable/source-serif-4/index.css'),
	'playfair-display': () => import('@fontsource-variable/playfair-display/index.css'),
	'libre-baskerville': () => import('@fontsource-variable/libre-baskerville/index.css'),
	'crimson-pro': () => import('@fontsource-variable/crimson-pro/index.css'),
	'eb-garamond': () => import('@fontsource-variable/eb-garamond/index.css'),
	bitter: () => import('@fontsource-variable/bitter/index.css'),
	'cormorant-garamond': () => import('@fontsource-variable/cormorant-garamond/index.css'),
	spectral: () =>
		Promise.all([import('@fontsource/spectral/400.css'), import('@fontsource/spectral/700.css')]),
	'noto-serif': () => import('@fontsource-variable/noto-serif/index.css'),

	// —— Mono (JetBrains Mono is core) ——
	'fira-code': () => import('@fontsource-variable/fira-code/index.css'),
	'source-code-pro': () => import('@fontsource-variable/source-code-pro/index.css'),
	'ibm-plex-mono': () =>
		Promise.all([
			import('@fontsource/ibm-plex-mono/400.css'),
			import('@fontsource/ibm-plex-mono/700.css')
		]),
	inconsolata: () => import('@fontsource-variable/inconsolata/index.css'),
	'space-mono': () =>
		Promise.all([
			import('@fontsource/space-mono/400.css'),
			import('@fontsource/space-mono/700.css')
		]),
	'roboto-mono': () => import('@fontsource-variable/roboto-mono/index.css'),

	// —— Display / handwriting (Comfortaa is core) ——
	oswald: () => import('@fontsource-variable/oswald/index.css'),
	'bebas-neue': () => import('@fontsource/bebas-neue/400.css'),
	pacifico: () => import('@fontsource/pacifico/400.css'),
	caveat: () => import('@fontsource-variable/caveat/index.css'),
	'dancing-script': () => import('@fontsource-variable/dancing-script/index.css'),
	lobster: () => import('@fontsource/lobster/400.css'),
	'archivo-black': () => import('@fontsource/archivo-black/400.css')
};
