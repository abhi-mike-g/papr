// DOCX export (FR-101): a direct mapping from the ProseMirror tree via the
// `docx` library — imported lazily, export-time only (NFR-01). Fidelity is
// pragmatic: headings/marks/lists/quotes/tables/code map to native Word
// constructs; math travels as its LaTeX source, diagrams as a placeholder
// (their scenes live in the ZIP backup, not in a word processor).
import type { PmDocJson } from '$lib/shared/types';
import { fontById } from '$lib/fonts/catalog';

type Docx = typeof import('docx');
type JsonNode = {
	type?: string;
	text?: string;
	attrs?: Record<string, unknown>;
	marks?: { type: string; attrs?: Record<string, unknown> }[];
	content?: JsonNode[];
};
type DocxChild = InstanceType<Docx['Paragraph']> | InstanceType<Docx['Table']>;
type InlineChild = InstanceType<Docx['TextRun']> | InstanceType<Docx['ExternalHyperlink']>;

const MONO = 'Consolas';

function inlineRuns(d: Docx, nodes: JsonNode[] | undefined): InlineChild[] {
	const runs: InlineChild[] = [];
	for (const node of nodes ?? []) {
		if (node.type === 'hardBreak') {
			runs.push(new d.TextRun({ break: 1 }));
			continue;
		}
		if (typeof node.text !== 'string') continue;
		const marks = new Map((node.marks ?? []).map((m) => [m.type, m]));
		// FR-034: map the document font mark to Word's run font (the catalog
		// NAME, which is what Word matches); inline code stays monospace.
		const fontId = marks.get('textStyle')?.attrs?.fontFamily;
		const docFont = typeof fontId === 'string' ? fontById(fontId)?.name : undefined;
		const run = new d.TextRun({
			text: node.text,
			bold: marks.has('bold') || undefined,
			italics: marks.has('italic') || undefined,
			underline: marks.has('underline') ? {} : undefined,
			strike: marks.has('strike') || undefined,
			font: marks.has('code') ? MONO : docFont
		});
		const link = marks.get('link');
		const href = typeof link?.attrs?.href === 'string' ? link.attrs.href : null;
		runs.push(href ? new d.ExternalHyperlink({ children: [run], link: href }) : run);
	}
	return runs;
}

/** Word defines nine list levels (0–8); deeper nesting clamps to the last. */
const MAX_LIST_LEVEL = 8;

interface BlockContext {
	listLevel?: number;
	ordered?: boolean;
	/**
	 * Numbering instance of the enclosing ordered list. Every separate ordered
	 * list needs its own, or Word treats them all as ONE list and the second
	 * list carries on counting from the first.
	 */
	listInstance?: number;
	/** Shared across the whole walk — hands out the instances above. */
	instances: { next: number };
	quoted?: boolean;
	task?: boolean;
	checked?: boolean;
}

function headingLevel(d: Docx, level: number) {
	const levels = [
		d.HeadingLevel.HEADING_1,
		d.HeadingLevel.HEADING_2,
		d.HeadingLevel.HEADING_3,
		d.HeadingLevel.HEADING_4,
		d.HeadingLevel.HEADING_5,
		d.HeadingLevel.HEADING_6
	];
	return levels[Math.min(Math.max(level, 1), 6) - 1];
}

function paragraphOpts(ctx: BlockContext) {
	const level = Math.min(ctx.listLevel ?? 0, MAX_LIST_LEVEL);
	return {
		...(ctx.quoted ? { indent: { left: 720 } } : {}),
		...(ctx.listLevel !== undefined
			? ctx.ordered
				? { numbering: { reference: 'papr-ordered', level, instance: ctx.listInstance ?? 0 } }
				: { bullet: { level } }
			: {})
	};
}

function blocks(d: Docx, nodes: JsonNode[] | undefined, ctx: BlockContext): DocxChild[] {
	const out: DocxChild[] = [];
	for (const node of nodes ?? []) {
		switch (node.type) {
			case 'paragraph': {
				const prefix = ctx.task ? [new d.TextRun({ text: ctx.checked ? '☑ ' : '☐ ' })] : [];
				out.push(
					new d.Paragraph({
						children: [...prefix, ...inlineRuns(d, node.content)],
						...paragraphOpts(ctx)
					})
				);
				break;
			}
			case 'heading':
				out.push(
					new d.Paragraph({
						heading: headingLevel(d, Number(node.attrs?.level ?? 1)),
						children: inlineRuns(d, node.content)
					})
				);
				break;
			case 'bulletList':
			case 'taskList':
				for (const item of node.content ?? []) {
					out.push(
						...blocks(d, item.content, {
							...ctx,
							listLevel: (ctx.listLevel ?? -1) + 1,
							ordered: false,
							task: node.type === 'taskList',
							checked: Boolean(item.attrs?.checked)
						})
					);
				}
				break;
			case 'orderedList': {
				// Nested inside another ordered list → a deeper level of the SAME
				// instance (Word restarts sub-levels itself); otherwise a new list.
				const listInstance =
					ctx.ordered && ctx.listInstance !== undefined ? ctx.listInstance : ctx.instances.next++;
				for (const item of node.content ?? []) {
					out.push(
						...blocks(d, item.content, {
							...ctx,
							listLevel: (ctx.listLevel ?? -1) + 1,
							ordered: true,
							listInstance,
							task: false
						})
					);
				}
				break;
			}
			case 'blockquote':
				out.push(...blocks(d, node.content, { ...ctx, quoted: true }));
				break;
			case 'codeBlock':
				for (const line of String(node.attrs?.code ?? '').split('\n')) {
					out.push(
						new d.Paragraph({
							children: [new d.TextRun({ text: line, font: MONO })],
							...paragraphOpts(ctx)
						})
					);
				}
				break;
			case 'mathBlock':
				out.push(
					new d.Paragraph({
						children: [
							new d.TextRun({ text: `$$ ${String(node.attrs?.latex ?? '')} $$`, font: MONO })
						],
						alignment: d.AlignmentType.CENTER
					})
				);
				break;
			case 'excalidrawEmbed':
				out.push(
					new d.Paragraph({
						children: [new d.TextRun({ text: '[Diagram]', font: MONO })],
						alignment: d.AlignmentType.CENTER
					})
				);
				break;
			case 'image':
				out.push(
					new d.Paragraph({
						children: [
							new d.TextRun({
								text: `[Image: ${String(node.attrs?.alt ?? node.attrs?.src ?? '')}]`,
								font: MONO
							})
						]
					})
				);
				break;
			case 'horizontalRule':
				out.push(new d.Paragraph({ thematicBreak: true }));
				break;
			case 'table':
				out.push(
					new d.Table({
						width: { size: 100, type: d.WidthType.PERCENTAGE },
						rows: (node.content ?? []).map(
							(row) =>
								new d.TableRow({
									children: (row.content ?? []).map(
										(cell) =>
											new d.TableCell({
												children: blocks(d, cell.content, {
													instances: ctx.instances
												}) as InstanceType<Docx['Paragraph']>[]
											})
									)
								})
						)
					})
				);
				break;
			default:
				// Unknown blocks degrade to their text so nothing vanishes silently.
				out.push(new d.Paragraph({ children: inlineRuns(d, node.content) }));
		}
	}
	return out;
}

export async function renderDocxDoc(content: PmDocJson, title: string): Promise<ArrayBuffer> {
	const d = await import('docx');
	const children = blocks(d, (content.content as JsonNode[] | undefined) ?? [], {
		instances: { next: 0 }
	});
	const doc = new d.Document({
		title,
		numbering: {
			config: [
				{
					reference: 'papr-ordered',
					levels: Array.from({ length: MAX_LIST_LEVEL + 1 }, (_, level) => ({
						level,
						format: d.LevelFormat.DECIMAL,
						text: `%${level + 1}.`,
						alignment: d.AlignmentType.START
					}))
				}
			]
		},
		sections: [{ children }]
	});
	const blob = await d.Packer.toBlob(doc);
	return blob.arrayBuffer();
}
