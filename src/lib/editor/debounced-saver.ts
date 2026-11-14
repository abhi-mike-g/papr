// Debounced autosave for editor content (FR-031). The editor schedules on every
// change (~500 ms); the caller flushes on document switch and on page hide so no
// edit is lost. This holds NO storage logic — `save` is the repository call, so
// every write still goes through `document-repo` (FR-110).

export interface DebouncedSaver<T> {
	/** Record a new value and (re)arm the debounce timer. */
	schedule(value: T): void;
	/**
	 * Cancel the timer and persist the pending value now, if any. Resolves only
	 * once every write started before it has landed — so a caller that awaits
	 * this and then READS storage (export, snapshot, document switch) sees the
	 * latest edit, even when an autosave was already in flight. When nothing is
	 * in flight, `save` is invoked synchronously, before `flush()` returns:
	 * teardown paths rely on that to capture state that is gone a tick later.
	 * Rejects if the write fails — the value is KEPT and the next flush retries.
	 */
	flush(): Promise<void>;
	/** Drop the timer and any pending value without saving. */
	cancel(): void;
	/** True while a scheduled value has not yet been persisted. */
	readonly dirty: boolean;
}

export function createDebouncedSaver<T>(
	save: (value: T) => Promise<void>,
	delayMs = 500
): DebouncedSaver<T> {
	let timer: ReturnType<typeof setTimeout> | null = null;
	let pending: { value: T } | null = null;
	/** Settles (never rejects) when the write in flight does; null when idle. */
	let inFlight: Promise<void> | null = null;
	/** Bumped by cancel(), so a write that fails afterwards is not resurrected. */
	let generation = 0;

	function clearTimer() {
		if (timer !== null) {
			clearTimeout(timer);
			timer = null;
		}
	}

	async function flush(): Promise<void> {
		clearTimer();
		// One write at a time: an older write must never land after a newer one,
		// and a flush issued mid-write must not report "saved" before it has.
		while (inFlight !== null) await inFlight;
		if (pending === null) return;
		const taken = pending;
		const takenAt = generation;
		pending = null;
		// Invoked synchronously (see `flush` above); the wrapper also turns a
		// synchronous throw from `save` into a rejection handled below.
		const write = (async () => save(taken.value))();
		const settled = write.then(
			() => {},
			() => {}
		);
		inFlight = settled;
		try {
			await write;
		} catch (error) {
			// A failed write (quota, I/O) must not silently drop the edit: put it
			// back so the next flush retries — unless a newer edit already
			// superseded it, or the caller cancelled in the meantime.
			if (pending === null && takenAt === generation) pending = taken;
			throw error;
		} finally {
			if (inFlight === settled) inFlight = null;
		}
	}

	return {
		schedule(value: T) {
			pending = { value };
			clearTimer();
			timer = setTimeout(() => void flush(), delayMs);
		},
		flush,
		cancel() {
			clearTimer();
			pending = null;
			generation += 1;
		},
		get dirty() {
			return pending !== null || inFlight !== null;
		}
	};
}
