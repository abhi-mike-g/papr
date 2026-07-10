// Slash-menu state bridge (FR-032): the @tiptap/suggestion plugin drives
// these callbacks; SlashMenu.svelte renders the reactive state. Keyboard-first
// (INT via onKeyDown): arrows move, Enter picks, Esc dismisses.
import type { SuggestionKeyDownProps, SuggestionProps } from '@tiptap/suggestion';
import type { InsertBlockDef } from './insert-registry';

export interface SlashMenuState {
	open: boolean;
	items: InsertBlockDef[];
	active: number;
	x: number;
	y: number;
}

export interface SlashController {
	readonly state: SlashMenuState;
	pick(index: number): void;
	/** Renderer handed to the suggestion plugin's `render()` option. */
	renderer(): {
		onStart(props: SuggestionProps<InsertBlockDef, InsertBlockDef>): void;
		onUpdate(props: SuggestionProps<InsertBlockDef, InsertBlockDef>): void;
		onKeyDown(props: SuggestionKeyDownProps): boolean;
		onExit(): void;
	};
}

export function createSlashController(): SlashController {
	const state = $state<SlashMenuState>({ open: false, items: [], active: 0, x: 0, y: 0 });
	let command: ((def: InsertBlockDef) => void) | null = null;

	function sync(props: SuggestionProps<InsertBlockDef, InsertBlockDef>) {
		command = props.command;
		state.items = props.items;
		state.active = Math.min(state.active, Math.max(0, props.items.length - 1));
		const rect = props.clientRect?.();
		if (rect) {
			state.x = rect.left;
			state.y = rect.bottom;
		}
		state.open = props.items.length > 0;
	}

	function pick(index: number) {
		const def = state.items[index];
		if (def && command) command(def);
		state.open = false;
	}

	return {
		get state() {
			return state;
		},
		pick,
		renderer: () => ({
			onStart(props) {
				state.active = 0;
				sync(props);
			},
			onUpdate: sync,
			onKeyDown({ event }) {
				if (!state.open) return false;
				if (event.key === 'ArrowDown') {
					state.active = (state.active + 1) % state.items.length;
					return true;
				}
				if (event.key === 'ArrowUp') {
					state.active = (state.active - 1 + state.items.length) % state.items.length;
					return true;
				}
				if (event.key === 'Enter') {
					pick(state.active);
					return true;
				}
				if (event.key === 'Escape') {
					// Don't let the window-level handler also exit zen (FR-014).
					event.stopPropagation();
					state.open = false;
					return true;
				}
				return false;
			},
			onExit() {
				state.open = false;
				command = null;
			}
		})
	};
}
