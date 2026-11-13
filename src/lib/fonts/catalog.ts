// VIEW-FREE font catalog (FR-034 / FR-121) — the single source of truth for the
// document-font mark AND the UI-font setting. Pure data + resolvers; NO CSS
// imports and NO Svelte, so the export worker can import it (Phase 8 headless
// rule). Bundled fonts are self-hosted via @fontsource[-variable] (all OFL-1.1;
// see THIRD-PARTY-LICENSES.md); their CSS lazy-loads through fonts/loaders.ts,
// never a CDN. System fonts are referenced only (zero bytes).

export type FontCategory = 'system' | 'sans' | 'serif' | 'mono' | 'display';
export type FontSource = 'system' | 'bundled';

export interface FontEntry {
	/** Stable id stored in content/settings (== the @fontsource slug for bundled). */
	id: string;
	name: string;
	category: FontCategory;
	/** The resolved CSS font-family stack — what actually gets applied. */
	stack: string;
	source: FontSource;
	weights: number[];
	license: string;
}

// Defaults + core. The document/UI default is Comfortaa (brand identity); the
// CORE set (precached via app.css so their @font-face rules ship with the shell
// and back every category stack) is Comfortaa + one sans/serif/mono fallback.
export const DOC_DEFAULT_FONT_ID = 'comfortaa';
export const UI_DEFAULT_FONT_ID = 'comfortaa';
export const CORE_FONT_IDS = ['comfortaa', 'inter', 'lora', 'jetbrains-mono'] as const;

// Category fallback chains appended to every bundled stack: the core face of the
// category, then a GUARANTEED system generic — so an offline/uncached font
// renders in the fallback, never broken.
const FALLBACK: Record<Exclude<FontCategory, 'system'>, string> = {
	sans: "'Inter Variable', system-ui, sans-serif",
	serif: "'Lora Variable', Georgia, 'Times New Roman', serif",
	mono: "'JetBrains Mono Variable', ui-monospace, 'Courier New', monospace",
	display: "'Comfortaa', system-ui, sans-serif"
};

/** [id, display name, variable?] — the @fontsource family is `<name> Variable`
 *  for variable packages, `<name>` for static (verified against the packages). */
type Row = readonly [id: string, name: string, variable: boolean];

const SANS: Row[] = [
	['inter', 'Inter', true],
	['roboto', 'Roboto', true],
	['open-sans', 'Open Sans', true],
	['lato', 'Lato', false],
	['montserrat', 'Montserrat', true],
	['source-sans-3', 'Source Sans 3', true],
	['nunito', 'Nunito', true],
	['raleway', 'Raleway', true],
	['work-sans', 'Work Sans', true],
	['poppins', 'Poppins', false],
	['rubik', 'Rubik', true],
	['dm-sans', 'DM Sans', true],
	['karla', 'Karla', true],
	['public-sans', 'Public Sans', true],
	['fira-sans', 'Fira Sans', false],
	['pt-sans', 'PT Sans', false],
	['noto-sans', 'Noto Sans', true]
];
const SERIF: Row[] = [
	['merriweather', 'Merriweather', true],
	['lora', 'Lora', true],
	['pt-serif', 'PT Serif', false],
	['source-serif-4', 'Source Serif 4', true],
	['playfair-display', 'Playfair Display', true],
	['libre-baskerville', 'Libre Baskerville', true],
	['crimson-pro', 'Crimson Pro', true],
	['eb-garamond', 'EB Garamond', true],
	['bitter', 'Bitter', true],
	['cormorant-garamond', 'Cormorant Garamond', true],
	['spectral', 'Spectral', false],
	['noto-serif', 'Noto Serif', true]
];
const MONO: Row[] = [
	['jetbrains-mono', 'JetBrains Mono', true],
	['fira-code', 'Fira Code', true],
	['source-code-pro', 'Source Code Pro', true],
	['ibm-plex-mono', 'IBM Plex Mono', false],
	['inconsolata', 'Inconsolata', true],
	['space-mono', 'Space Mono', false],
	['roboto-mono', 'Roboto Mono', true]
];
// Comfortaa is already bundled (300–700); the rest are display/handwriting.
const DISPLAY: Row[] = [
	['comfortaa', 'Comfortaa', false],
	['oswald', 'Oswald', true],
	['bebas-neue', 'Bebas Neue', false],
	['pacifico', 'Pacifico', false],
	['caveat', 'Caveat', true],
	['dancing-script', 'Dancing Script', true],
	['lobster', 'Lobster', false],
	['archivo-black', 'Archivo Black', false]
];

// Static single-weight families (only 400.css exists) — the loader must not ask
// for a 700 that isn't there.
const SINGLE_WEIGHT = new Set(['bebas-neue', 'pacifico', 'lobster', 'archivo-black']);

function bundled(category: Exclude<FontCategory, 'system'>, rows: Row[]): FontEntry[] {
	return rows.map(([id, name, variable]) => {
		const family = variable ? `${name} Variable` : name;
		const weights =
			id === 'comfortaa' ? [300, 400, 500, 600, 700] : SINGLE_WEIGHT.has(id) ? [400] : [400, 700];
		return {
			id,
			name,
			category,
			stack: `'${family}', ${FALLBACK[category]}`,
			source: 'bundled',
			weights,
			license: 'OFL-1.1'
		};
	});
}

function system(id: string, name: string, stack: string): FontEntry {
	return {
		id,
		name,
		category: 'system',
		stack,
		source: 'system',
		weights: [400, 700],
		license: 'system'
	};
}

const SYSTEM: FontEntry[] = [
	system('system-ui', 'System UI', 'system-ui, sans-serif'),
	system('arial', 'Arial', "Arial, Helvetica, 'Helvetica Neue', sans-serif"),
	// Proprietary (Monotype) — can never be bundled; real Helvetica on macOS/iOS,
	// the metric-compatible Arial elsewhere.
	system('helvetica', 'Helvetica', "Helvetica, 'Helvetica Neue', Arial, sans-serif"),
	system('helvetica-times', 'Times New Roman', "'Times New Roman', Times, serif"),
	system('georgia', 'Georgia', "Georgia, 'Times New Roman', serif"),
	system('courier-new', 'Courier New', "'Courier New', Courier, monospace"),
	system('verdana', 'Verdana', 'Verdana, Geneva, sans-serif'),
	system('trebuchet-ms', 'Trebuchet MS', "'Trebuchet MS', Tahoma, sans-serif"),
	system('garamond', 'Garamond', "Garamond, 'Times New Roman', serif")
];

/** The full catalog, grouped order: System · Sans · Serif · Mono · Display. */
export const FONT_CATALOG: FontEntry[] = [
	...SYSTEM,
	...bundled('sans', SANS),
	...bundled('serif', SERIF),
	...bundled('mono', MONO),
	...bundled('display', DISPLAY)
];

export const FONT_CATEGORIES: { id: FontCategory; label: string }[] = [
	{ id: 'system', label: 'System' },
	{ id: 'sans', label: 'Sans-serif' },
	{ id: 'serif', label: 'Serif' },
	{ id: 'mono', label: 'Monospace' },
	{ id: 'display', label: 'Display & handwriting' }
];

const BY_ID = new Map(FONT_CATALOG.map((f) => [f.id, f]));

export function fontById(id: string | null | undefined): FontEntry | undefined {
	return id ? BY_ID.get(id) : undefined;
}

/** Resolve a catalog id to its CSS stack; unknown/empty → null (use the CSS
 *  default). Used at render time so content stores only the id, never a name. */
export function resolveFontStack(id: string | null | undefined): string | null {
	return fontById(id)?.stack ?? null;
}

export function isCoreFont(id: string): boolean {
	return (CORE_FONT_IDS as readonly string[]).includes(id);
}

export function fontsByCategory(category: FontCategory): FontEntry[] {
	return FONT_CATALOG.filter((f) => f.category === category);
}

/** Every document-font id referenced by textStyle marks in a PM document — for
 *  loading the faces a reloaded document uses, and gathering export fonts. Pure. */
export function collectFontIds(
	content: unknown,
	into: Set<string> = new Set<string>()
): Set<string> {
	if (Array.isArray(content)) {
		for (const child of content) collectFontIds(child, into);
		return into;
	}
	if (!content || typeof content !== 'object') return into;
	const node = content as {
		marks?: { type?: string; attrs?: { fontFamily?: unknown } }[];
		content?: unknown;
	};
	for (const mark of node.marks ?? []) {
		if (mark.type === 'textStyle' && typeof mark.attrs?.fontFamily === 'string') {
			into.add(mark.attrs.fontFamily);
		}
	}
	collectFontIds(node.content, into);
	return into;
}
