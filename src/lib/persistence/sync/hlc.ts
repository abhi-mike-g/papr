import type { Hlc } from './types';

const MS_WIDTH = 9;
const COUNTER_WIDTH = 4;

export const HLC_ZERO = '000000000-0000-' as Hlc;

export function formatHlc(ms: number, counter: number, deviceId: string): Hlc {
	if (!Number.isInteger(ms) || ms < 0 || ms >= 36 ** MS_WIDTH) {
		throw new Error(`HLC ms out of range: ${ms}`);
	}
	if (!Number.isInteger(counter) || counter < 0 || counter >= 36 ** COUNTER_WIDTH) {
		throw new Error(`HLC counter out of range: ${counter}`);
	}
	const m = ms.toString(36).padStart(MS_WIDTH, '0');
	const c = counter.toString(36).padStart(COUNTER_WIDTH, '0');
	return `${m}-${c}-${deviceId}` as Hlc;
}

export function parseHlc(h: Hlc): { ms: number; counter: number; deviceId: string } {
	const i = h.indexOf('-');
	const j = h.indexOf('-', i + 1);
	if (i < 0 || j < 0) throw new Error(`Malformed HLC: ${h}`);
	return {
		ms: parseInt(h.slice(0, i), 36),
		counter: parseInt(h.slice(i + 1, j), 36),
		deviceId: h.slice(j + 1)
	};
}

export function deviceOfHlc(h: Hlc): string {
	return parseHlc(h).deviceId;
}

/**
 * The smallest clock after (ms, counter): the next counter, or once the counter
 * is full the next millisecond at counter 0 — still greater, so order holds and
 * no write ever fails while the wall clock lags an adopted clock (FR-140).
 */
function successor(ms: number, counter: number, deviceId: string): Hlc {
	return counter + 1 < 36 ** COUNTER_WIDTH
		? formatHlc(ms, counter + 1, deviceId)
		: formatHlc(ms + 1, 0, deviceId);
}

export function tickHlc(last: Hlc, now: number, deviceId: string): Hlc {
	const l = parseHlc(last);
	return now > l.ms ? formatHlc(now, 0, deviceId) : successor(l.ms, l.counter, deviceId);
}

export function receiveHlc(last: Hlc, remote: Hlc, now: number, deviceId: string): Hlc {
	const l = parseHlc(last);
	const r = parseHlc(remote);
	const ms = Math.max(now, l.ms, r.ms);
	const counters: number[] = [];
	if (ms === l.ms) counters.push(l.counter);
	if (ms === r.ms) counters.push(r.counter);
	return counters.length
		? successor(ms, Math.max(...counters), deviceId)
		: formatHlc(ms, 0, deviceId);
}

export function maxHlc(...hs: Hlc[]): Hlc {
	return hs.reduce((a, b) => (b > a ? b : a), HLC_ZERO);
}
