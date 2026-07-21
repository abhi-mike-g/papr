// Repo-boundary defense for the Phase 7 bug: Svelte $state proxies are NOT
// structured-cloneable, so IndexedDB rejects them — and because most saves are
// fired as `void somePersist()`, the rejection is swallowed and data silently
// fails to persist. Repositories pass every open-shaped input (records,
// patches, content, metadata) through `plain()` so a forgotten call-site
// `$state.snapshot()` is corrected here rather than lost.
// (A `.svelte.ts` module: the `$state` rune is only compiled in Svelte files.)

/** Deep-unwrap a possible `$state` proxy; plain values pass through. */
export function plain<T>(value: T): T {
	return $state.snapshot(value) as T;
}
