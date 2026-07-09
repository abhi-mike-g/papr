// Debounced autosave for editor content (FR-031). The editor schedules on every
// change (~500 ms); the caller flushes on document switch and on page hide so no
// edit is lost. This holds NO storage logic — `save` is the repository call, so
// every write still goes through `document-repo` (FR-110).

export interface DebouncedSaver<T> {
	/** Record a new value and (re)arm the debounce timer. */
	schedule(value: T): void;
	/** Cancel the timer and persist the pending value immediately, if any. */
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

	function clearTimer() {
		if (timer !== null) {
			clearTimeout(timer);
			timer = null;
		}
	}

	async function flush(): Promise<void> {
		clearTimer();
		if (pending === null) return;
		const { value } = pending;
		pending = null;
		await save(value);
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
		},
		get dirty() {
			return pending !== null;
		}
	};
}
