// Settings index (FR-120): the sections and the searchable entry list that
// power the nav and the global search. Controls themselves live in the section
// components — this is metadata only, so search can span every section without
// mounting them.

export type SettingSectionId =
	'appearance' | 'typesetting' | 'keybindings' | 'export' | 'storage' | 'local-first';

export interface SettingSection {
	id: SettingSectionId;
	label: string;
	/** Nav glyph (paired with the label — never icon-only; NFR-04). */
	glyph: string;
}

export interface SettingEntry {
	/** Anchor id, unique across sections; a search hit scrolls to it. */
	id: string;
	section: SettingSectionId;
	label: string;
	description: string;
	keywords?: string[];
}

export const SETTING_SECTIONS: SettingSection[] = [
	{ id: 'appearance', label: 'Appearance', glyph: '◐' },
	{ id: 'typesetting', label: 'Typesetting', glyph: 'Σ' },
	{ id: 'keybindings', label: 'Keybindings', glyph: '⌘' },
	{ id: 'export', label: 'Export', glyph: '⇩' },
	{ id: 'storage', label: 'Storage', glyph: '▤' },
	{ id: 'local-first', label: 'Local-first', glyph: '⌂' }
];

export const SETTING_ENTRIES: SettingEntry[] = [
	{
		id: 'theme',
		section: 'appearance',
		label: 'Theme',
		description: 'Light or dark, applied instantly.',
		keywords: ['dark', 'light', 'color', 'contrast']
	},
	{
		id: 'font-size',
		section: 'appearance',
		label: 'Editor font size',
		description: 'Base size of the writing surface.',
		keywords: ['type', 'text size', 'typography', 'zoom']
	},
	{
		id: 'line-height',
		section: 'appearance',
		label: 'Line height',
		description: 'Leading between lines of prose.',
		keywords: ['leading', 'spacing', 'typography']
	},
	{
		id: 'measure',
		section: 'appearance',
		label: 'Page width',
		description: 'Width of the editor content column.',
		keywords: ['measure', 'column', 'line length']
	},
	{
		id: 'ui-font',
		section: 'appearance',
		label: 'UI font',
		description: 'The interface font (default Comfortaa).',
		keywords: ['font', 'typeface', 'family', 'comfortaa', 'interface']
	},
	{
		id: 'latex-driver',
		section: 'typesetting',
		label: 'LaTeX engine',
		description: 'XeTeX (UTF-8/OpenType) or the lighter PdfTeX.',
		keywords: ['xetex', 'pdftex', 'tex', 'driver', 'compiler']
	},
	{
		id: 'latex-endpoint',
		section: 'typesetting',
		label: 'Package store endpoint',
		description: 'Where LaTeX fetches packages it does not already have.',
		keywords: ['tex', 'packages', 'url', 'server', 'cdn', 'store']
	},
	{
		id: 'vim',
		section: 'keybindings',
		label: 'Vim mode',
		description: 'Vim keys in code blocks and typeset editing.',
		keywords: ['modal', 'editing', 'keys', 'shortcut']
	},
	{
		id: 'shortcuts',
		section: 'keybindings',
		label: 'Keyboard shortcuts',
		description: 'The app-wide bindings and which are configurable.',
		keywords: ['keys', 'hotkey', 'binding', 'accelerator']
	},
	{
		id: 'author',
		section: 'export',
		label: 'Author name',
		description: 'Written as the author of EPUB and OpenDocument exports.',
		keywords: ['epub', 'odt', 'creator', 'byline', 'metadata', 'name']
	},
	{
		id: 'durability',
		section: 'storage',
		label: 'Durable storage',
		description: 'Whether the browser has granted non-evictable storage.',
		keywords: ['persist', 'eviction', 'quota']
	},
	{
		id: 'usage',
		section: 'storage',
		label: 'Storage usage',
		description: 'Estimated space used by your local data.',
		keywords: ['quota', 'estimate', 'space', 'disk']
	},
	{
		id: 'latex-cache',
		section: 'storage',
		label: 'LaTeX package cache',
		description: 'Fetched TeX packages; clearing re-fetches on demand.',
		keywords: ['tex', 'clear', 'cache', 'packages']
	},
	{
		id: 'local-first',
		section: 'local-first',
		label: 'What lives locally',
		description: 'Your documents never leave this device.',
		keywords: ['cloud', 'account', 'offline', 'privacy', 'network']
	}
];

/** Global search across every section's entries (FR-120). Empty query → none. */
export function searchSettings(query: string): SettingEntry[] {
	const q = query.trim().toLowerCase();
	if (q === '') return [];
	return SETTING_ENTRIES.filter((entry) =>
		[entry.label, entry.description, entry.section, ...(entry.keywords ?? [])]
			.join(' ')
			.toLowerCase()
			.includes(q)
	);
}
