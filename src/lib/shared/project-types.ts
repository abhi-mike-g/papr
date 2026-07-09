// Presentation metadata for the five project types (DR-010). Shared by the
// +New chooser (CMP-16 / SCR-02), the dashboard cards (CMP-07), and the
// workspace route so type → glyph/label/default-name stays in one place.
import type { ProjectType } from './types';

export interface ProjectTypeMeta {
	/** Human label shown in the chooser and card. */
	label: string;
	/** Short monochrome ink glyph (no decorative color — Design.md §2). */
	glyph: string;
	/** One-line description for the chooser option. */
	blurb: string;
}

/** The order the chooser and any type listing present the five types. */
export const PROJECT_TYPE_ORDER: readonly ProjectType[] = [
	'note',
	'book',
	'typst',
	'latex',
	'diagram'
];

export const PROJECT_TYPE_META: Record<ProjectType, ProjectTypeMeta> = {
	note: { label: 'Plain note', glyph: '✎', blurb: 'A single centered page. Just your words.' },
	book: { label: 'Book', glyph: '❏', blurb: 'Chapters, scenes, corkboard and snapshots.' },
	typst: { label: 'Typst', glyph: 'Ty', blurb: 'Typeset IDE with the Typst engine.' },
	latex: { label: 'LaTeX', glyph: 'TX', blurb: 'Typeset IDE with the LaTeX engine.' },
	diagram: { label: 'Diagram', glyph: '◈', blurb: 'A freeform Excalidraw canvas.' }
};

/** The name a freshly-created project of each type gets (rename via FR-004). */
export const DEFAULT_PROJECT_NAME: Record<ProjectType, string> = {
	note: 'Untitled note',
	book: 'Untitled book',
	typst: 'Untitled Typst document',
	latex: 'Untitled LaTeX document',
	diagram: 'Untitled diagram'
};
