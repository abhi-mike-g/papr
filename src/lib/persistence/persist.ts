// Durable storage (DR-003 layer 3; FR-111, NFR-03). On first run the app asks
// the browser not to evict our data; the actual result is surfaced in the
// status bar (and later in settings) — never assumed.

export interface DurabilityStatus {
	/** navigator.storage.persist/persisted are available. */
	supported: boolean;
	/** The browser granted persistent (non-evictable) storage. */
	persisted: boolean;
}

function storageManager(): StorageManager | null {
	if (typeof navigator === 'undefined' || !navigator.storage) return null;
	return navigator.storage;
}

export async function getDurability(): Promise<DurabilityStatus> {
	const storage = storageManager();
	if (!storage?.persisted) return { supported: false, persisted: false };
	return { supported: true, persisted: await storage.persisted() };
}

/** Request persistent storage (idempotent); returns the resulting status. */
export async function requestPersistence(): Promise<DurabilityStatus> {
	const storage = storageManager();
	if (!storage?.persist) return { supported: false, persisted: false };
	return { supported: true, persisted: await storage.persist() };
}

export async function getStorageEstimate(): Promise<{ usage: number; quota: number } | null> {
	const storage = storageManager();
	if (!storage?.estimate) return null;
	const { usage = 0, quota = 0 } = await storage.estimate();
	return { usage, quota };
}
