// Test fixture: hand back a LIVE `$state` proxy (deliberately leaked from the
// reactive boundary) so unit tests can prove the repositories accept proxied
// inputs — the exact shape of the Phase 7 silent-persistence bug.
export function stateProxy<T extends object>(value: T): T {
	const proxied = $state(value);
	return proxied;
}
