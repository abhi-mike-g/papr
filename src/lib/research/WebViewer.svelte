<script lang="ts">
	// Web source reader view (FR-091): the sanitized stored HTML rendered in a
	// fully sandboxed iframe (no scripts, no navigation — belt and braces on
	// top of the import-time sanitizer). Reader colors are the app tokens,
	// resolved at render time so the iframe follows the theme.
	let { blob, sourceUrl }: { blob: Blob; sourceUrl: string } = $props();

	let srcdoc = $state('');

	function token(name: string): string {
		return getComputedStyle(document.documentElement).getPropertyValue(name).trim();
	}

	$effect(() => {
		void blob;
		void (async () => {
			const html = await blob.text();
			const css = `
				body { margin: 1rem; background: ${token('--bg')}; color: ${token('--text')};
					font-family: ${token('--font-ui')}; line-height: 1.6; font-size: 0.9rem; }
				a { color: ${token('--accent')}; }
				pre, code { font-family: ${token('--font-mono')}; }
				blockquote { border-left: 3px solid ${token('--border')}; margin-left: 0; padding-left: 1em; }
				table, th, td { border: 1px solid ${token('--border')}; border-collapse: collapse; padding: 0.3em; }`;
			srcdoc = `<!doctype html><meta charset="utf-8"><style>${css}</style>${html}`;
		})();
	});
</script>

<div class="wrap" data-testid="web-viewer">
	{#if sourceUrl !== ''}
		<p class="src" title={sourceUrl}>{sourceUrl}</p>
	{/if}
	<iframe class="reader" title="Web source reader view" sandbox="" {srcdoc}></iframe>
</div>

<style>
	.wrap {
		display: flex;
		flex-direction: column;
		height: 100%;
		min-height: 0;
	}
	.src {
		padding: 0.3rem 0.6rem;
		border-bottom: 1px solid var(--border);
		color: var(--text-soft);
		font-family: var(--font-mono);
		font-size: var(--fs-100);
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.reader {
		flex: 1;
		min-height: 0;
		width: 100%;
		border: none;
		background: var(--bg);
	}
</style>
