// The device clock over storage (FR-140, design §6.1): hlc.ts arithmetic plus
// the persisted syncState `hlc`. Storage-agnostic (two callbacks) so capture
// drives it at the DBCore level and apply at the Dexie level.
import { HLC_ZERO, maxHlc, receiveHlc, tickHlc } from './hlc';
import type { Hlc, SyncRuntime } from './types';

export interface Clock {
	/** Issue a clock greater than every clock issued or received so far. */
	tick(): Hlc;
	/** Advance past a clock received from another device. */
	receive(remote: Hlc): void;
	/** Persist the last clock (no write when nothing was issued or received). */
	flush(): Promise<void>;
}

/**
 * Open the device clock for one transaction. Reads the persisted `hlc` once and
 * continues from max(persisted, this runtime's last value): two tabs share the
 * device id, so the persisted value (read + written inside each readwrite
 * transaction, which IndexedDB serialises) is what keeps their clocks distinct;
 * the in-memory value keeps one runtime monotonic across interleaved calls.
 * `get`/`put` must only touch IndexedDB (they run inside the transaction).
 */
export async function openClock(
	get: () => Promise<Hlc | undefined>,
	put: (h: Hlc) => Promise<void>,
	runtime: SyncRuntime
): Promise<Clock> {
	const persisted = await get();
	runtime.lastHlc = maxHlc(runtime.lastHlc ?? HLC_ZERO, persisted ?? HLC_ZERO);
	const last = (): Hlc => runtime.lastHlc ?? HLC_ZERO;
	let moved = false;
	return {
		tick() {
			moved = true;
			runtime.lastHlc = tickHlc(last(), runtime.now(), runtime.deviceId);
			return runtime.lastHlc;
		},
		receive(remote) {
			moved = true;
			runtime.lastHlc = receiveHlc(last(), remote, runtime.now(), runtime.deviceId);
		},
		async flush() {
			// The runtime's value, not a local one: it is >= every clock this runtime
			// issued, so a later flush can never regress the persisted clock.
			if (moved) await put(last());
		}
	};
}
