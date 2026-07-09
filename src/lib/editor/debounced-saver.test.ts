import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createDebouncedSaver } from './debounced-saver';

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe('createDebouncedSaver (FR-031)', () => {
	it('does not save until the debounce elapses, then saves once', () => {
		const save = vi.fn(async () => {});
		const saver = createDebouncedSaver(save, 500);

		saver.schedule('a');
		expect(save).not.toHaveBeenCalled();
		vi.advanceTimersByTime(499);
		expect(save).not.toHaveBeenCalled();
		vi.advanceTimersByTime(1);
		expect(save).toHaveBeenCalledTimes(1);
		expect(save).toHaveBeenCalledWith('a');
	});

	it('coalesces rapid edits into a single save with the latest value', () => {
		const save = vi.fn(async () => {});
		const saver = createDebouncedSaver(save, 500);

		saver.schedule('a');
		vi.advanceTimersByTime(200);
		saver.schedule('b');
		vi.advanceTimersByTime(200);
		saver.schedule('c');
		vi.advanceTimersByTime(500);

		expect(save).toHaveBeenCalledTimes(1);
		expect(save).toHaveBeenCalledWith('c');
	});

	it('flush persists the pending value immediately and cancels the timer', async () => {
		const save = vi.fn(async () => {});
		const saver = createDebouncedSaver(save, 500);

		saver.schedule('x');
		expect(saver.dirty).toBe(true);
		await saver.flush();
		expect(save).toHaveBeenCalledTimes(1);
		expect(save).toHaveBeenCalledWith('x');
		expect(saver.dirty).toBe(false);

		// The armed timer must not fire a second save after a manual flush.
		vi.advanceTimersByTime(1000);
		expect(save).toHaveBeenCalledTimes(1);
	});

	it('flush with nothing pending is a no-op', async () => {
		const save = vi.fn(async () => {});
		const saver = createDebouncedSaver(save, 500);
		await saver.flush();
		expect(save).not.toHaveBeenCalled();
	});

	it('cancel drops the pending value without saving', () => {
		const save = vi.fn(async () => {});
		const saver = createDebouncedSaver(save, 500);
		saver.schedule('y');
		saver.cancel();
		expect(saver.dirty).toBe(false);
		vi.advanceTimersByTime(1000);
		expect(save).not.toHaveBeenCalled();
	});
});
