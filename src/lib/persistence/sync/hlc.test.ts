import { describe, expect, it } from 'vitest';
import { HLC_ZERO, deviceOfHlc, formatHlc, maxHlc, parseHlc, receiveHlc, tickHlc } from './hlc';

describe('hlc', () => {
	it('formats fixed-width and round-trips', () => {
		expect(formatHlc(0, 0, 'd')).toBe('000000000-0000-d');
		expect(parseHlc(formatHlc(1795680000000, 5, 'dev'))).toEqual({
			ms: 1795680000000,
			counter: 5,
			deviceId: 'dev'
		});
	});

	it('parses device ids containing dashes', () => {
		const id = '3f2b8c1e-aaaa-bbbb-cccc-123456789abc';
		expect(parseHlc(formatHlc(42, 7, id))).toEqual({ ms: 42, counter: 7, deviceId: id });
		expect(deviceOfHlc(formatHlc(42, 7, id))).toBe(id);
	});

	it('string order equals time order', () => {
		const mss = [9, 10, 36, 1e12];
		const ms = mss.map((m) => formatHlc(m, 0, 'd'));
		expect([...ms].sort()).toEqual(ms);
		const cs = [0, 1, 35, 36].map((c) => formatHlc(5, c, 'd'));
		expect([...cs].sort()).toEqual(cs);
	});

	it('throws when ms or counter overflow the padded width', () => {
		expect(() => formatHlc(36 ** 9, 0, 'd')).toThrow();
		expect(() => formatHlc(0, 36 ** 4, 'd')).toThrow();
		expect(() => formatHlc(-1, 0, 'd')).toThrow();
	});

	it('tick is strictly increasing when the wall clock stalls or goes back', () => {
		const a = tickHlc(HLC_ZERO, 1000, 'd');
		const b = tickHlc(a, 1000, 'd');
		const c = tickHlc(b, 500, 'd');
		expect(a < b).toBe(true);
		expect(b < c).toBe(true);
		expect(parseHlc(c).ms).toBe(1000);
	});

	it('receive orders after the remote', () => {
		const r = formatHlc(5000, 3, 'x');
		expect(receiveHlc(formatHlc(1000, 0, 'd'), r, 2000, 'd') > r).toBe(true);
	});

	it('receive adopts a far-future remote clock', () => {
		const now = 1795680000000;
		const r = formatHlc(now + 365 * 86400000, 0, 'x');
		const l = receiveHlc(HLC_ZERO, r, now, 'd');
		expect(l > r).toBe(true);
		expect(tickHlc(l, now, 'd') > l).toBe(true);
	});

	it('receive orders after both local and remote when local is ahead', () => {
		const last = formatHlc(9000, 4, 'd');
		const r = formatHlc(5000, 3, 'x');
		const l = receiveHlc(last, r, 2000, 'd');
		expect(l > last).toBe(true);
		expect(l > r).toBe(true);
	});

	it('tick rolls a full counter over to the next millisecond instead of throwing', () => {
		const last = formatHlc(5000, 36 ** 4 - 1, 'd');
		const next = tickHlc(last, 1000, 'd');
		expect(parseHlc(next)).toEqual({ ms: 5001, counter: 0, deviceId: 'd' });
		expect(next > last).toBe(true);
		expect(tickHlc(next, 1000, 'd') > next).toBe(true);
	});

	it('receive of a full-counter remote rolls over and orders after it', () => {
		const r = formatHlc(5000, 36 ** 4 - 1, 'x');
		const l = receiveHlc(HLC_ZERO, r, 1000, 'd');
		expect(parseHlc(l)).toEqual({ ms: 5001, counter: 0, deviceId: 'd' });
		expect(l > r).toBe(true);
		// Local at the same millisecond with a full counter rolls over too.
		const local = formatHlc(5000, 36 ** 4 - 1, 'd');
		const l2 = receiveHlc(local, formatHlc(5000, 2, 'x'), 1000, 'd');
		expect(l2 > local).toBe(true);
	});

	it('keeps issuing clocks after adopting a clock a year ahead (no write ever fails)', () => {
		const now = 1795680000000;
		const remote = formatHlc(now + 365 * 86400000, 0, 'x');
		let h = receiveHlc(HLC_ZERO, remote, now, 'd');
		// More local writes than one millisecond's counter holds (36^4), all
		// while the wall clock is behind the adopted one.
		for (let i = 0; i < 36 ** 4 + 10; i++) {
			const next = tickHlc(h, now, 'd');
			if (!(next > h)) throw new Error(`not increasing at ${i}: ${h} -> ${next}`);
			h = next;
		}
		expect(parseHlc(h).ms).toBe(parseHlc(remote).ms + 1);
	});

	it('deviceOfHlc returns the suffix; maxHlc of none is HLC_ZERO', () => {
		expect(deviceOfHlc(formatHlc(1, 1, 'abc'))).toBe('abc');
		expect(maxHlc()).toBe(HLC_ZERO);
		const a = formatHlc(1, 0, 'd');
		const b = formatHlc(2, 0, 'd');
		expect(maxHlc(a, b, HLC_ZERO)).toBe(b);
	});
});
