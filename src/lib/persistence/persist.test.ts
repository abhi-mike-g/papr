import { afterEach, describe, expect, it, vi } from 'vitest';
import { getDurability, getStorageEstimate, requestPersistence } from './persist';

function stubStorage(overrides: Partial<StorageManager>) {
	vi.stubGlobal('navigator', { storage: overrides as StorageManager });
}

afterEach(() => {
	vi.unstubAllGlobals();
});

describe('persist (FR-111)', () => {
	it('reports persisted=true when the browser granted persistence', async () => {
		stubStorage({ persist: async () => true, persisted: async () => true });
		expect(await requestPersistence()).toEqual({ supported: true, persisted: true });
		expect(await getDurability()).toEqual({ supported: true, persisted: true });
	});

	it('reflects a denied persist() honestly (never assumed)', async () => {
		stubStorage({ persist: async () => false, persisted: async () => false });
		expect(await requestPersistence()).toEqual({ supported: true, persisted: false });
		expect(await getDurability()).toEqual({ supported: true, persisted: false });
	});

	it('degrades to supported=false without navigator.storage', async () => {
		vi.stubGlobal('navigator', {});
		expect(await requestPersistence()).toEqual({ supported: false, persisted: false });
		expect(await getDurability()).toEqual({ supported: false, persisted: false });
		expect(await getStorageEstimate()).toBeNull();
	});

	it('exposes the storage estimate when available', async () => {
		stubStorage({ estimate: async () => ({ usage: 10, quota: 100 }) });
		expect(await getStorageEstimate()).toEqual({ usage: 10, quota: 100 });
	});
});
