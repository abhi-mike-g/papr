// Live durability status for the status bar (FR-111, FR-113, NFR-03).
// Requests persistent storage once on first run via the persistence layer and
// exposes the ACTUAL result — the indicator never claims what the browser
// didn't grant.
import { getDurability, requestPersistence } from '$lib/persistence/persist';

export type DurabilityState = 'checking' | 'persisted' | 'best-effort' | 'unsupported';

const durability = $state<{ state: DurabilityState }>({ state: 'checking' });

let initialized = false;

export async function initDurability(): Promise<void> {
	if (initialized) return;
	initialized = true;
	try {
		const current = await getDurability();
		if (!current.supported) {
			durability.state = 'unsupported';
			return;
		}
		const status = current.persisted ? current : await requestPersistence();
		durability.state = status.persisted ? 'persisted' : 'best-effort';
	} catch {
		durability.state = 'unsupported';
	}
}

export function getDurabilityState(): { state: DurabilityState } {
	return durability;
}

/**
 * Re-request persistence and update the shared state (the Settings storage
 * section's "Request" button; FR-111). Kept here so the status bar reflects it
 * too. If already persisted this is a no-op re-read.
 */
export async function refreshDurability(): Promise<void> {
	try {
		const current = await getDurability();
		if (!current.supported) {
			durability.state = 'unsupported';
			return;
		}
		const status = current.persisted ? current : await requestPersistence();
		durability.state = status.persisted ? 'persisted' : 'best-effort';
	} catch {
		durability.state = 'unsupported';
	}
}
