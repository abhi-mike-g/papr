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

	/** A `save` whose promises settle only when the test says so. */
	function controlledSave() {
		const calls: { value: string; resolve: () => void; reject: (error: Error) => void }[] = [];
		const save = vi.fn(
			(value: string) =>
				new Promise<void>((resolve, reject) => {
					calls.push({ value, resolve, reject });
				})
		);
		return { save, calls };
	}

	it('starts the write synchronously when idle (teardown reads state that is gone a tick later)', () => {
		const save = vi.fn(async () => {});
		const saver = createDebouncedSaver(save, 500);
		saver.schedule('x');
		void saver.flush();
		expect(save).toHaveBeenCalledWith('x');
	});

	it('keeps the value when the write fails, and the next flush retries it', async () => {
		const save = vi
			.fn<(value: string) => Promise<void>>()
			.mockRejectedValueOnce(new Error('QuotaExceededError'))
			.mockResolvedValue(undefined);
		const saver = createDebouncedSaver(save, 500);
		saver.schedule('precious');
		await expect(saver.flush()).rejects.toThrow('QuotaExceededError');
		// Not persisted, so still dirty — the edit was not thrown away.
		expect(saver.dirty).toBe(true);
		await saver.flush();
		expect(save).toHaveBeenCalledTimes(2);
		expect(save).toHaveBeenLastCalledWith('precious');
		expect(saver.dirty).toBe(false);
	});

	it('a newer edit supersedes a failed older one instead of being overwritten by it', async () => {
		const { save, calls } = controlledSave();
		const saver = createDebouncedSaver(save, 500);
		saver.schedule('old');
		const first = saver.flush();
		saver.schedule('new'); // typed while the first write is in flight
		calls[0]!.reject(new Error('boom'));
		await expect(first).rejects.toThrow('boom');
		const second = saver.flush();
		await vi.waitFor(() => expect(calls).toHaveLength(2));
		expect(calls[1]!.value).toBe('new');
		calls[1]!.resolve();
		await second;
		expect(saver.dirty).toBe(false);
	});

	it('flush waits for a write already in flight before resolving', async () => {
		const { save, calls } = controlledSave();
		const saver = createDebouncedSaver(save, 500);
		saver.schedule('a');
		vi.advanceTimersByTime(500); // the autosave starts writing 'a'
		expect(calls).toHaveLength(1);
		expect(saver.dirty).toBe(true); // in flight is not yet persisted

		let flushed = false;
		const flush = saver.flush().then(() => {
			flushed = true;
		});
		await Promise.resolve();
		await Promise.resolve();
		// An export that awaited this flush would read storage now — it must not
		// be told "saved" while 'a' is still on its way to disk.
		expect(flushed).toBe(false);
		calls[0]!.resolve();
		await flush;
		expect(flushed).toBe(true);
		expect(save).toHaveBeenCalledTimes(1);
	});

	it('never runs two writes at once — a later edit waits its turn', async () => {
		const { save, calls } = controlledSave();
		const saver = createDebouncedSaver(save, 500);
		saver.schedule('a');
		const first = saver.flush();
		saver.schedule('b');
		const second = saver.flush();
		await Promise.resolve();
		expect(calls.map((call) => call.value)).toEqual(['a']); // 'b' has not started
		calls[0]!.resolve();
		await first;
		await vi.waitFor(() => expect(calls).toHaveLength(2));
		expect(calls[1]!.value).toBe('b');
		calls[1]!.resolve();
		await second;
	});

	it('cancel during a failing write does not bring the value back', async () => {
		const { save, calls } = controlledSave();
		const saver = createDebouncedSaver(save, 500);
		saver.schedule('discard me');
		const flush = saver.flush();
		saver.cancel();
		calls[0]!.reject(new Error('boom'));
		await expect(flush).rejects.toThrow('boom');
		expect(saver.dirty).toBe(false);
	});
});
