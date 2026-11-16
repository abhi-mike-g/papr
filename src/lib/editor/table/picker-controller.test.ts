// FR-036 / CMP-24: the open/close bridge between whatever asks for the table
// size picker (the ribbon button, the slash menu) and the popover that draws
// it — including where focus goes back to when the writer backs out.
import { describe, expect, it, vi } from 'vitest';
import { createTablePickerController } from './picker-controller.svelte';

describe('table picker controller (FR-036, CMP-24)', () => {
	it('starts closed', () => {
		const controller = createTablePickerController();
		expect(controller.state.open).toBe(false);
		expect(controller.trigger).toBeNull();
	});

	it('opens at the anchor it is given and remembers its trigger', () => {
		const controller = createTablePickerController();
		const trigger = {} as HTMLElement;
		controller.open({ x: 120, y: 48 }, { trigger, restoreFocus: vi.fn() });
		expect(controller.state).toEqual({ open: true, x: 120, y: 48 });
		expect(controller.trigger).toBe(trigger);
	});

	it('returns focus to where it was opened from when backing out', () => {
		const controller = createTablePickerController();
		const restoreFocus = vi.fn();
		controller.open({ x: 0, y: 0 }, { restoreFocus });
		controller.close(true);
		expect(controller.state.open).toBe(false);
		expect(restoreFocus).toHaveBeenCalledTimes(1);
	});

	it('leaves focus alone when closing for an insert or a click away', () => {
		const controller = createTablePickerController();
		const restoreFocus = vi.fn();
		controller.open({ x: 0, y: 0 }, { restoreFocus });
		controller.close(false);
		expect(controller.state.open).toBe(false);
		expect(restoreFocus).not.toHaveBeenCalled();
	});

	it('forgets the trigger and the focus target once closed', () => {
		const controller = createTablePickerController();
		const restoreFocus = vi.fn();
		controller.open({ x: 0, y: 0 }, { trigger: {} as HTMLElement, restoreFocus });
		controller.close(false);
		expect(controller.trigger).toBeNull();
		// A second close — already closed — must not fire a stale focus restore.
		controller.close(true);
		expect(restoreFocus).not.toHaveBeenCalled();
	});
});
