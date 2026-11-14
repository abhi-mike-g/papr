// RTF export (FR-102): hand-rolled RTF 1.x from the ProseMirror tree — no
// library, because RTF is plain-text markup and a dependency would buy nothing.
// Escaping IS the format: `\`, `{` and `}` are structural, and anything beyond
// ASCII must travel as `\uNNNN?` (a SIGNED 16-bit code unit, per the spec, with
// `\uc1` declaring the one-character fallback that follows). View-free, so the
// export worker owns it end to end.
//
// Deliberately dropped (see FR-102): native list tables — lists render as
// hanging-indent paragraphs with a literal bullet/number/checkbox prefix;
// images and diagram embeds — readable `[Image: …]` / `[Diagram]` placeholders,
// since RTF's picture model wants raster bytes and papr's scenes are SVG.
import { attrString, markMap, plainText, topLevel, type JsonNode } from './pm-tree';
import { fontById } from '$lib/fonts/catalog';
import type { PmDocJson } from '$lib/shared/types';

const BODY_FONT = 'Georgia';
const MONO_FONT = 'Consolas';
/** Half-points, h1…h6; body is 22 (11pt). */
const HEADING_SIZE = [36, 32, 28, 26, 24, 22];
const BODY_SIZE = 22;
const CODE_SIZE = 20;
const INDENT = 720; // one level, in twips
/** Usable text width for tables (6.5in at 1440 twips/in). */
const TABLE_WIDTH = 9360;

/**
 * Escape one string for RTF. The three structural characters are backslashed;
 * every non-ASCII code point becomes `\uNNNN?` with NNNN signed to 16 bits
 * (values above 32767 wrap negative — the spec's representation). Astral
 * characters travel as their two surrogate halves, which is what readers expect.
 */
export function rtfEscape(text: string): string {
	let out = '';
	for (const char of text) {
		if (char === '\\') out += '\\\\';
		else if (char === '{') out += '\\{';
		else if (char === '}') out += '\\}';
		else if (char === '\n') out += '\\line ';
		else if (char === '\t') out += '\\tab ';
		else {
			const cp = char.codePointAt(0)!;
			if (cp >= 0x20 && cp < 0x7f) out += char;
			else if (cp <= 0xffff) out += `\\u${signed16(cp)}?`;
			else {
				const v = cp - 0x10000;
				out += `\\u${signed16(0xd800 + (v >> 10))}?\\u${signed16(0xdc00 + (v & 0x3ff))}?`;
			}
		}
	}
	return out;
}

function signed16(value: number): number {
	return value > 32767 ? value - 65536 : value;
}

/** `#abc` / `#aabbcc` / `rgb(r,g,b)` → `[r, g, b]`; anything else → null. */
export function parseColor(value: string): [number, number, number] | null {
	const hex = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(value.trim());
	if (hex) {
		const digits = hex[1]!;
		const full =
			digits.length === 3
				? digits
						.split('')
						.map((d) => d + d)
						.join('')
				: digits;
		return [
			parseInt(full.slice(0, 2), 16),
			parseInt(full.slice(2, 4), 16),
			parseInt(full.slice(4, 6), 16)
		];
	}
	const rgb = /^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/i.exec(value.trim());
	if (!rgb) return null;
	const parts = [Number(rgb[1]), Number(rgb[2]), Number(rgb[3])];
	return parts.every((n) => n >= 0 && n <= 255) ? [parts[0]!, parts[1]!, parts[2]!] : null;
}

interface Tables {
	/** Font display name → `\fN` index. */
	fonts: Map<string, number>;
	/** `r,g,b` → `\cfN` index (1-based; 0 is RTF's "auto"). */
	colors: Map<string, number>;
}

/** Walk once up front: RTF declares its fonts and colors before the body. */
function collectTables(nodes: JsonNode[], tables: Tables): void {
	for (const node of nodes) {
		const marks = markMap(node);
		const fontId = marks.get('textStyle')?.attrs?.['fontFamily'];
		const name = typeof fontId === 'string' ? fontById(fontId)?.name : undefined;
		if (name && !tables.fonts.has(name)) tables.fonts.set(name, tables.fonts.size);
		const color = marks.get('textStyle')?.attrs?.['color'];
		if (typeof color === 'string') {
			const rgb = parseColor(color);
			if (rgb) {
				const key = rgb.join(',');
				if (!tables.colors.has(key)) tables.colors.set(key, tables.colors.size + 1);
			}
		}
		collectTables(node.content ?? [], tables);
	}
}

// ——— inline runs ———

function inlineRuns(nodes: JsonNode[] | undefined, tables: Tables): string {
	let out = '';
	for (const node of nodes ?? []) {
		if (node.type === 'hardBreak') {
			out += '\\line ';
			continue;
		}
		if (typeof node.text !== 'string') {
			// Unknown inline wrappers still yield their text rather than vanishing.
			out += inlineRuns(node.content, tables);
			continue;
		}
		const marks = markMap(node);
		let controls = '';
		if (marks.has('bold')) controls += '\\b';
		if (marks.has('italic')) controls += '\\i';
		if (marks.has('underline')) controls += '\\ul';
		if (marks.has('strike')) controls += '\\strike';
		const style = marks.get('textStyle')?.attrs;
		const color = typeof style?.['color'] === 'string' ? parseColor(style['color']) : null;
		if (color) controls += `\\cf${tables.colors.get(color.join(',')) ?? 0}`;
		// FR-034: the document font mark → this run's font-table entry. Inline
		// code wins (mono = machine/data), matching the DOCX mapping.
		const fontId = typeof style?.['fontFamily'] === 'string' ? style['fontFamily'] : null;
		const fontName = fontId ? fontById(fontId)?.name : undefined;
		if (marks.has('code')) controls += `\\f1\\fs${CODE_SIZE}`;
		else if (fontName) controls += `\\f${tables.fonts.get(fontName) ?? 0}`;

		// A group restores every control word at `}` — no manual \b0 bookkeeping.
		// An UNSTYLED run must stay bare: `{ text}` would emit that delimiter
		// space literally (it only delimits a preceding control word).
		const text = rtfEscape(node.text);
		const run = controls === '' ? text : `{${controls} ${text}}`;
		const href = marks.get('link')?.attrs?.['href'];
		out +=
			typeof href === 'string' && href !== ''
				? `{\\field{\\*\\fldinst{HYPERLINK "${rtfEscape(href)}"}}{\\fldrslt{${run}}}}`
				: run;
	}
	return out;
}

// ——— blocks ———

const ALIGN: Record<string, string> = {
	left: '\\ql',
	center: '\\qc',
	right: '\\qr',
	justify: '\\qj'
};

interface BlockContext {
	/** Nesting depth of the enclosing list, 0 = not in a list. */
	depth: number;
	quoted: boolean;
}

function paragraph(
	runs: string,
	opts: { align?: string; indent?: number; extra?: string }
): string {
	const indent = opts.indent ? `\\li${opts.indent}` : '';
	return `\\pard\\plain${opts.extra ?? ''}${indent}${opts.align ?? ''}\\sa120\\f0\\fs${BODY_SIZE} ${runs}\\par\n`;
}

function listPrefix(node: JsonNode, item: JsonNode, index: number): string {
	if (node.type === 'taskList') return item.attrs?.['checked'] ? '\\u9745?' : '\\u9744?';
	if (node.type === 'orderedList') return `${index}.`;
	return '\\u8226?'; // •
}

function blocks(nodes: JsonNode[] | undefined, tables: Tables, ctx: BlockContext): string {
	let out = '';
	for (const node of nodes ?? []) {
		const align =
			typeof node.attrs?.['textAlign'] === 'string' ? (ALIGN[node.attrs['textAlign']] ?? '') : '';
		const indent = ctx.quoted ? INDENT : 0;
		switch (node.type) {
			case 'paragraph':
				out += paragraph(inlineRuns(node.content, tables), { align, indent });
				break;
			case 'heading': {
				const level = Math.min(Math.max(Number(node.attrs?.['level'] ?? 1), 1), 6);
				out += `\\pard\\plain\\keepn\\sb240\\sa120${align}\\f0\\fs${HEADING_SIZE[level - 1]}\\b ${inlineRuns(node.content, tables)}\\par\n`;
				break;
			}
			case 'bulletList':
			case 'orderedList':
			case 'taskList': {
				const depth = ctx.depth + 1;
				let index = Number(node.attrs?.['start'] ?? 1);
				for (const item of node.content ?? []) {
					const prefix = listPrefix(node, item, index++);
					const [first, ...rest] = item.content ?? [];
					const firstRuns = first
						? first.type === 'paragraph'
							? inlineRuns(first.content, tables)
							: ''
						: '';
					out +=
						`\\pard\\plain\\fi-360\\li${depth * INDENT}\\sa60\\f0\\fs${BODY_SIZE} ` +
						`${prefix}\\tab ${firstRuns}\\par\n`;
					// Non-paragraph first children and every later child (nested
					// lists, quotes, code) render normally, one level deeper.
					const tail = first && first.type === 'paragraph' ? rest : (item.content ?? []);
					out += blocks(tail, tables, { ...ctx, depth });
				}
				break;
			}
			case 'blockquote':
				out += blocks(node.content, tables, { ...ctx, quoted: true });
				break;
			case 'codeBlock':
				for (const line of attrString(node, 'code').split('\n')) {
					out += `\\pard\\plain\\li${INDENT / 2}\\sa0\\f1\\fs${CODE_SIZE} ${rtfEscape(line)}\\par\n`;
				}
				out += '\\pard\\plain\\sa120\\f0\\fs' + BODY_SIZE + ' \\par\n';
				break;
			case 'mathBlock':
				// No RTF math model worth the risk — the LaTeX source, verbatim.
				out += `\\pard\\plain\\qc\\sa120\\f1\\fs${CODE_SIZE} ${rtfEscape(`$$ ${attrString(node, 'latex')} $$`)}\\par\n`;
				break;
			case 'excalidrawEmbed':
				out += `\\pard\\plain\\qc\\sa120\\f1\\fs${CODE_SIZE} [Diagram]\\par\n`;
				break;
			case 'image':
				out += `\\pard\\plain\\sa120\\f1\\fs${CODE_SIZE} ${rtfEscape(`[Image: ${attrString(node, 'alt') || attrString(node, 'src')}]`)}\\par\n`;
				break;
			case 'horizontalRule':
				out += '\\pard\\plain\\brdrb\\brdrs\\brdrw10\\brsp20\\sa120\\par\n';
				break;
			case 'table':
				out += table(node, tables);
				break;
			default:
				// Unknown blocks degrade to their text — nothing vanishes silently.
				out += node.content?.length
					? blocks(node.content, tables, ctx)
					: paragraph(rtfEscape(plainText([node])), { indent });
		}
	}
	return out;
}

/** Simple equal-width table: one `\trowd` per row, borders on every cell. */
function table(node: JsonNode, tables: Tables): string {
	const rows = node.content ?? [];
	const columns = Math.max(1, ...rows.map((row) => (row.content ?? []).length));
	const step = Math.floor(TABLE_WIDTH / columns);
	const borders =
		'\\clbrdrt\\brdrs\\brdrw10\\clbrdrl\\brdrs\\brdrw10\\clbrdrb\\brdrs\\brdrw10\\clbrdrr\\brdrs\\brdrw10';
	let out = '';
	for (const row of rows) {
		const cells = row.content ?? [];
		let header = '\\trowd\\trgaph108\\trleft0';
		for (let i = 0; i < cells.length; i++) header += `${borders}\\cellx${step * (i + 1)}`;
		out += `${header}\n`;
		for (const cell of cells) {
			// Cell blocks flatten to one paragraph (multi-block cells join with a
			// line break) — RTF nested-cell layout is not worth the fidelity.
			const runs = (cell.content ?? [])
				.map((block) =>
					block.type === 'paragraph' || block.type === 'heading'
						? inlineRuns(block.content, tables)
						: rtfEscape(plainText([block]))
				)
				.filter((text) => text !== '')
				.join('\\line ');
			const bold = cell.type === 'tableHeader';
			out += `\\pard\\intbl\\f0\\fs${BODY_SIZE} ${bold ? `{\\b ${runs}}` : runs}\\cell\n`;
		}
		out += '\\row\n';
	}
	return `${out}\\pard\\plain\\sa120\\f0\\fs${BODY_SIZE} \\par\n`;
}

/** ProseMirror JSON → a complete RTF document (FR-102). */
export function renderRtfDoc(content: PmDocJson, title: string): string {
	const tables: Tables = {
		fonts: new Map([
			[BODY_FONT, 0],
			[MONO_FONT, 1]
		]),
		colors: new Map()
	};
	const nodes = topLevel(content);
	collectTables(nodes, tables);

	const fontTable = [...tables.fonts]
		.map(([name, index]) => {
			const family = index === 1 ? '\\fmodern' : index === 0 ? '\\froman' : '\\fnil';
			return `{\\f${index}${family}\\fcharset0 ${rtfEscape(name)};}`;
		})
		.join('');
	const colorTable = [...tables.colors.keys()]
		.map((key) => {
			const [r, g, b] = key.split(',');
			return `\\red${r}\\green${g}\\blue${b};`;
		})
		.join('');

	// `\uc1`: one ASCII fallback character follows each \uNNNN (the `?`).
	return (
		`{\\rtf1\\ansi\\ansicpg1252\\uc1\\deff0\n` +
		`{\\fonttbl${fontTable}}\n` +
		`{\\colortbl;${colorTable}}\n` +
		`{\\info{\\title ${rtfEscape(title)}}{\\generator papr}}\n` +
		`\\viewkind4\\paperw12240\\paperh15840\\margl1440\\margr1440\\margt1440\\margb1440\n` +
		blocks(nodes, tables, { depth: 0, quoted: false }) +
		'}\n'
	);
}
