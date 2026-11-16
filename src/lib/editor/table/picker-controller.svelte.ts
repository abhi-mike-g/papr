// Table size picker state bridge (FR-036, CMP-24). Two things can ask for the
// picker — the ribbon's ⊞ button and the slash menu's `/table` entry — and one
// popover draws it. This is the reactive state they share, including where
// focus returns when the writer backs out with Esc.
import type { Point } from './types';

export interface TablePickerState {
	open: boolean;
	/** Viewport coords of the popover's top-left anchor. */
	x: number;
	y: number;
}

export interface TablePickerOpenOptions {
	/** The element that opened it; a press on it is a toggle, not a click away. */
	trigger?: HTMLElement;
	/** Runs when the picker is dismissed without inserting (Esc). */
	restoreFocus: () => void;
}

export interface TablePickerController {
	readonly state: TablePickerState;
	readonly trigger: HTMLElement | null;
	open(anchor: Point, options: TablePickerOpenOptions): void;
	/** Close; `restore` sends focus back to where the picker was opened from. */
	close(restore: boolean): void;
}

export function createTablePickerController(): TablePickerController {
	const state = $state<TablePickerState>({ open: false, x: 0, y: 0 });
	let trigger: HTMLElement | null = null;
	let restoreFocus: (() => void) | null = null;

	return {
		get state() {
			return state;
		},
		get trigger() {
			return trigger;
		},
		open(anchor, options) {
			state.x = anchor.x;
			state.y = anchor.y;
			trigger = options.trigger ?? null;
			restoreFocus = options.restoreFocus;
			state.open = true;
		},
		close(restore) {
			if (!state.open) return;
			const back = restoreFocus;
			state.open = false;
			trigger = null;
			restoreFocus = null;
			if (restore) back?.();
		}
	};
}
