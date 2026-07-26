// ODT body rendering (FR-102): the ProseMirror tree → the `<office:text>` of an
// ODF 1.3 `content.xml`, plus the automatic styles, font-face declarations and
// `Pictures/` payloads that content references. The package shells live in
// `odt-package.ts`. View-free — the export worker owns this end to end.
//
// ODF collapses whitespace like HTML, so code indentation must be encoded
// (`<text:s>`/`<text:tab/>`) rather than written literally — that is what makes
// the monospace blocks survive the round trip.
import { attrString, markMap, plainText, topLevel, type JsonNode } from './pm-tree';
import { safeName, xmlEscape } from './xml';
import { fontById, type FontCategory } from '$lib/fonts/catalog';
import type { PmDocJson } from '$lib/shared/types';

export interface OdtPicture {
	/** Path inside the package, e.g. `Pictures/diagram-x.svg`. */
	path: string;
	mediaType: string;
	data: string | Uint8Array;
}

export interface OdtBody {
	/** Children of `<office:text>`. */
	body: string;
	/** Children of `<office:automatic-styles>`. */
	automaticStyles: string;
	/** Children of `<office:font-face-decls>`. */
	fontFaces: string;
	pictures: OdtPicture[];
}

/** ODF's generic-family hint, from the catalog category. */
const GENERIC: Record<FontCategory, string> = {
	system: 'system',
	sans: 'swiss',
	serif: 'roman',
	mono: 'modern',
	display: 'decorative'
};

const MONO_FACE = 'Mono';
const MAX_IMAGE_CM = 16;

interface Collector {
	/** Text-style key → style name (`T1`, `T2`, …). */
	textStyles: Map<string, { name: string; properties: string }>;
	/** Font face name → declaration. */
	fonts: Map<string, string>;
	pictures: OdtPicture[];
	/** Column count of each emitted table, in order — drives its column style. */
	tables: number[];
}

// ——— inline text ———

/** Text with ODF's explicit whitespace encoding (leading + repeated spaces). */
function odtText(text: string): string {
	let out = '';
	let index = 0;
	while (index < text.length) {
		const char = text[index]!;
		if (char === '\t') {
			out += '<text:tab/>';
			index += 1;
		} else if (char === ' ') {
			let run = 0;
			while (text[index + run] === ' ') run += 1;
			// A lone space mid-text survives as-is; anything else must be explicit.
			if (run === 1 && out !== '' && index + 1 < text.length) out += ' ';
			else out += `<text:s text:c="${run}"/>`;
			index += run;
		} else {
			let run = index;
			while (run < text.length && text[run] !== ' ' && text[run] !== '\t') run += 1;
			out += xmlEscape(text.slice(index, run));
			index = run;
		}
	}
	return out;
}

function declareFont(name: string, category: FontCategory, collector: Collector): void {
	if (collector.fonts.has(name)) return;
	collector.fonts.set(
		name,
		`<style:font-face style:name="${xmlEscape(name)}" svg:font-family="${xmlEscape(name)}" style:font-family-generic="${GENERIC[category]}"/>`
	);
}

/** An automatic text style for this mark set, or null when unstyled. */
function textStyle(node: JsonNode, collector: Collector): string | null {
	const marks = markMap(node);
	const style = marks.get('textStyle')?.attrs;
	const color = typeof style?.['color'] === 'string' ? style['color'] : '';
	const fontId = typeof style?.['fontFamily'] === 'string' ? style['fontFamily'] : '';
	const font = fontById(fontId);
	const mono = marks.has('code');

	let properties = '';
	if (marks.has('bold')) {
		properties +=
			' fo:font-weight="bold" style:font-weight-asian="bold" style:font-weight-complex="bold"';
	}
	if (marks.has('italic')) {
		properties +=
			' fo:font-style="italic" style:font-style-asian="italic" style:font-style-complex="italic"';
	}
	if (marks.has('underline')) {
		properties +=
			' style:text-underline-style="solid" style:text-underline-width="auto" style:text-underline-color="font-color"';
	}
	if (marks.has('strike')) {
		properties += ' style:text-line-through-style="solid" style:text-line-through-type="single"';
	}
	if (/^#[0-9a-f]{3,8}$/i.test(color)) properties += ` fo:color="${xmlEscape(color)}"`;
	// FR-034: the font mark → an ODF font-name property (the catalog NAME, which
	// is what a word processor matches). Inline code stays monospace.
	const face = mono ? MONO_FACE : font?.name;
	if (face) {
		if (!mono && font) declareFont(font.name, font.category, collector);
		properties += ` style:font-name="${xmlEscape(face)}" style:font-name-asian="${xmlEscape(face)}" style:font-name-complex="${xmlEscape(face)}"`;
	}
	if (properties === '') return null;

	const existing = collector.textStyles.get(properties);
	if (existing) return existing.name;
	const name = `T${collector.textStyles.size + 1}`;
	collector.textStyles.set(properties, { name, properties });
	return name;
}

function inline(nodes: JsonNode[] | undefined, collector: Collector): string {
	let out = '';
	for (const node of nodes ?? []) {
		if (node.type === 'hardBreak') {
			out += '<text:line-break/>';
			continue;
		}
		if (typeof node.text !== 'string') {
			out += inline(node.content, collector);
			continue;
		}
		const style = textStyle(node, collector);
		let span = odtText(node.text);
		if (style) span = `<text:span text:style-name="${style}">${span}</text:span>`;
		const href = markMap(node).get('link')?.attrs?.['href'];
		out +=
			typeof href === 'string' && href !== ''
				? `<text:a xlink:type="simple" xlink:href="${xmlEscape(href)}">${span}</text:a>`
				: span;
	}
	return out;
}

// ——— pictures ———

/** Frame size in cm from the SVG's own width/height or viewBox (96 dpi). */
function svgSize(svg: string): { width: string; height: string } {
	const attr = (name: string) => {
		const match = new RegExp(`\\s${name}="([\\d.]+)(px)?"`).exec(svg);
		return match ? Number(match[1]) : null;
	};
	let width = attr('width');
	let height = attr('height');
	if (!width || !height) {
		const box = /\sviewBox="[\d.-]+\s+[\d.-]+\s+([\d.]+)\s+([\d.]+)"/.exec(svg);
		width = box ? Number(box[1]) : 0;
		height = box ? Number(box[2]) : 0;
	}
	if (!width || !height) return { width: '12cm', height: '8cm' };
	let cmWidth = (width / 96) * 2.54;
	let cmHeight = (height / 96) * 2.54;
	if (cmWidth > MAX_IMAGE_CM) {
		cmHeight = (cmHeight * MAX_IMAGE_CM) / cmWidth;
		cmWidth = MAX_IMAGE_CM;
	}
	return { width: `${cmWidth.toFixed(2)}cm`, height: `${cmHeight.toFixed(2)}cm` };
}

function frame(href: string, name: string, size: { width: string; height: string }): string {
	return (
		`<text:p text:style-name="Center"><draw:frame draw:style-name="Fr1" draw:name="${xmlEscape(name)}"` +
		` text:anchor-type="as-char" svg:width="${size.width}" svg:height="${size.height}" draw:z-index="0">` +
		`<draw:image xlink:href="${xmlEscape(href)}" xlink:type="simple" xlink:show="embed" xlink:actuate="onLoad"/>` +
		`</draw:frame></text:p>`
	);
}

const DATA_URI = /^data:([\w.+/-]+);base64,(.*)$/s;

/** A `data:` image becomes a real `Pictures/` entry; a URL is referenced. */
function imageNode(node: JsonNode, collector: Collector): string {
	const src = attrString(node, 'src');
	const alt = attrString(node, 'alt') || attrString(node, 'title');
	const match = DATA_URI.exec(src);
	if (match) {
		const mediaType = match[1]!;
		const extension = safeName(mediaType.split('/')[1] ?? 'bin', 'bin');
		const path = `Pictures/image-${collector.pictures.length + 1}.${extension}`;
		try {
			const binary = atob(match[2]!);
			const bytes = new Uint8Array(binary.length);
			for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
			collector.pictures.push({ path, mediaType, data: bytes });
			return frame(path, `Image ${collector.pictures.length}`, { width: '12cm', height: '8cm' });
		} catch {
			// Malformed payload — fall through to the readable placeholder.
		}
	} else if (/^https?:\/\//.test(src)) {
		return frame(src, `Image ${collector.pictures.length + 1}`, { width: '12cm', height: '8cm' });
	}
	return `<text:p text:style-name="Standard">${odtText(`[Image: ${alt || src}]`)}</text:p>`;
}

// ——— blocks ———

const ALIGN: Record<string, string> = {
	left: 'Standard',
	center: 'Center',
	right: 'Right',
	justify: 'Justify'
};

function paragraphStyle(node: JsonNode, override: string | undefined): string {
	if (override) return override;
	const align = node.attrs?.['textAlign'];
	return (typeof align === 'string' ? ALIGN[align] : undefined) ?? 'Standard';
}

function listStyle(type: string | undefined): string {
	return type === 'orderedList' ? 'L2' : 'L1';
}

function blocks(
	nodes: JsonNode[] | undefined,
	collector: Collector,
	diagrams: Record<string, string>,
	/** Forces the paragraph style of plain paragraphs (quotes, header cells). */
	override?: string
): string {
	let out = '';
	for (const node of nodes ?? []) {
		switch (node.type) {
			case 'paragraph':
				out += `<text:p text:style-name="${paragraphStyle(node, override)}">${inline(node.content, collector)}</text:p>`;
				break;
			case 'heading': {
				const level = Math.min(Math.max(Number(node.attrs?.['level'] ?? 1), 1), 6);
				out += `<text:h text:style-name="Heading_20_${level}" text:outline-level="${level}">${inline(node.content, collector)}</text:h>`;
				break;
			}
			case 'bulletList':
			case 'orderedList':
			case 'taskList': {
				out += `<text:list text:style-name="${listStyle(node.type)}">`;
				for (const item of node.content ?? []) {
					// ODF text lists have no checkbox model — the state is prefixed
					// into the item's own text so it is never lost.
					const marker = node.type === 'taskList' ? (item.attrs?.['checked'] ? '☑ ' : '☐ ') : '';
					const [first, ...rest] = item.content ?? [];
					const head =
						first?.type === 'paragraph'
							? `<text:p text:style-name="Standard">${odtText(marker)}${inline(first.content, collector)}</text:p>`
							: `<text:p text:style-name="Standard">${odtText(marker)}</text:p>`;
					const tail = first?.type === 'paragraph' ? rest : (item.content ?? []);
					out += `<text:list-item>${head}${blocks(tail, collector, diagrams, override)}</text:list-item>`;
				}
				out += '</text:list>';
				break;
			}
			case 'blockquote':
				out += blocks(node.content, collector, diagrams, 'Quotation');
				break;
			case 'codeBlock':
				for (const line of attrString(node, 'code').split('\n')) {
					out += `<text:p text:style-name="Preformatted_20_Text">${odtText(line)}</text:p>`;
				}
				break;
			case 'mathBlock':
				// A readable fallback, not an ODF formula object: that is an embedded
				// sub-document whose correctness a structural test cannot prove
				// (FR-102). The LaTeX source is never lost.
				out +=
					`<text:p text:style-name="Center"><text:span text:style-name="${monoStyle(collector)}">` +
					`${odtText(`$$ ${attrString(node, 'latex')} $$`)}</text:span></text:p>`;
				break;
			case 'excalidrawEmbed': {
				const embedId = attrString(node, 'embedId');
				const svg = diagrams[embedId];
				if (!svg) {
					out += `<text:p text:style-name="Center">${odtText('[Diagram]')}</text:p>`;
					break;
				}
				const path = `Pictures/diagram-${safeName(embedId, 'scene')}.svg`;
				if (!collector.pictures.some((picture) => picture.path === path)) {
					collector.pictures.push({ path, mediaType: 'image/svg+xml', data: svg });
				}
				out += frame(path, `Diagram ${collector.pictures.length}`, svgSize(svg));
				break;
			}
			case 'image':
				out += imageNode(node, collector);
				break;
			case 'horizontalRule':
				out += '<text:p text:style-name="Horizontal_20_Line"/>';
				break;
			case 'table':
				out += table(node, collector, diagrams);
				break;
			default:
				out += node.content?.length
					? blocks(node.content, collector, diagrams, override)
					: `<text:p text:style-name="${paragraphStyle(node, override)}">${odtText(plainText([node]))}</text:p>`;
		}
	}
	return out;
}

/** The shared monospace text style (math + anything else machine-shaped). */
function monoStyle(collector: Collector): string {
	const properties = ` style:font-name="${MONO_FACE}" style:font-name-asian="${MONO_FACE}" style:font-name-complex="${MONO_FACE}"`;
	const existing = collector.textStyles.get(properties);
	if (existing) return existing.name;
	const name = `T${collector.textStyles.size + 1}`;
	collector.textStyles.set(properties, { name, properties });
	return name;
}

function table(node: JsonNode, collector: Collector, diagrams: Record<string, string>): string {
	const rows = node.content ?? [];
	const columns = Math.max(1, ...rows.map((row) => (row.content ?? []).length));
	const index = collector.tables.push(columns);
	const name = `Ta${index}`;
	let out = `<table:table table:name="Table${index}" table:style-name="${name}">`;
	out += `<table:table-column table:style-name="${name}.col" table:number-columns-repeated="${columns}"/>`;
	for (const row of rows) {
		out += '<table:table-row>';
		for (const cell of row.content ?? []) {
			const span = Number(cell.attrs?.['colspan'] ?? 1);
			const rowSpan = Number(cell.attrs?.['rowspan'] ?? 1);
			const spans =
				(span > 1 ? ` table:number-columns-spanned="${span}"` : '') +
				(rowSpan > 1 ? ` table:number-rows-spanned="${rowSpan}"` : '');
			// Header cells get the bold Table_20_Heading paragraph style — ODF sets
			// weight on the paragraph, not on the cell.
			const cellStyle = cell.type === 'tableHeader' ? 'Table_20_Heading' : undefined;
			out +=
				`<table:table-cell table:style-name="${name}.cell" office:value-type="string"${spans}>` +
				(blocks(cell.content, collector, diagrams, cellStyle) ||
					'<text:p text:style-name="Standard"/>') +
				'</table:table-cell>';
			for (let i = 1; i < span; i++) out += '<table:covered-table-cell/>';
		}
		out += '</table:table-row>';
	}
	return `${out}</table:table><text:p text:style-name="Standard"/>`;
}

/** Automatic styles for the tables the walker actually emitted. */
function tableStyles(tables: number[]): string {
	let out = '';
	for (const [position, columns] of tables.entries()) {
		const name = `Ta${position + 1}`;
		out +=
			`<style:style style:name="${name}" style:family="table"><style:table-properties style:width="17cm" table:align="margins"/></style:style>` +
			`<style:style style:name="${name}.col" style:family="table-column"><style:table-column-properties style:column-width="${(17 / Math.max(columns, 1)).toFixed(3)}cm" style:rel-column-width="65535*"/></style:style>` +
			`<style:style style:name="${name}.cell" style:family="table-cell"><style:table-cell-properties fo:border="0.5pt solid #808080" fo:padding="0.1cm"/></style:style>`;
	}
	return out;
}

/**
 * ProseMirror JSON → the ODF body, its automatic styles, font faces and picture
 * payloads (FR-102). Pure: `odt-package.ts` turns this into a package.
 */
export function renderOdtBody(content: PmDocJson, diagrams: Record<string, string> = {}): OdtBody {
	const collector: Collector = {
		textStyles: new Map(),
		fonts: new Map([
			[
				MONO_FACE,
				`<style:font-face style:name="${MONO_FACE}" svg:font-family="Consolas, monospace" style:font-family-generic="modern" style:font-pitch="fixed"/>`
			]
		]),
		pictures: [],
		tables: []
	};
	const body = blocks(topLevel(content), collector, diagrams);
	const automaticStyles =
		[...collector.textStyles.values()]
			.map(
				({ name, properties }) =>
					`<style:style style:name="${name}" style:family="text"><style:text-properties${properties}/></style:style>`
			)
			.join('') +
		'<style:style style:name="Fr1" style:family="graphic"><style:graphic-properties style:wrap="none" style:vertical-pos="middle" style:vertical-rel="text" style:horizontal-pos="center" style:horizontal-rel="paragraph"/></style:style>' +
		tableStyles(collector.tables);

	return {
		body: body || '<text:p text:style-name="Standard"/>',
		automaticStyles,
		fontFaces: [...collector.fonts.values()].join(''),
		pictures: collector.pictures
	};
}
