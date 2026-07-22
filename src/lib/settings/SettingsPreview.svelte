<script lang="ts">
	// Live preview (FR-120): a representative sample rendered with the CURRENT
	// tokens — theme, font size, line height, page width. Shown only after a
	// setting changes (the parent gates mounting); aria-live announces it.
</script>

<aside class="preview" data-testid="settings-preview" aria-live="polite" aria-label="Live preview">
	<div class="cap">Preview</div>
	<div class="sample">
		<h3>The quick brown fox</h3>
		<p>
			Jumps over the lazy dog, and keeps on writing well past the edge of the line so the page width
			shows. This sample reflects your current theme and typography.
		</p>
		<code>saved locally ✓</code>
	</div>
</aside>

<style>
	.preview {
		margin-top: 1.5rem;
		border: 1px solid var(--border);
		border-radius: var(--radius-lg);
		background: var(--surface);
		box-shadow: var(--shadow-1);
		overflow: hidden;
	}
	.cap {
		padding: 0.35rem 0.75rem;
		border-bottom: 1px solid var(--border);
		background: var(--fill);
		color: var(--text-soft);
		font-family: var(--font-mono);
		font-size: var(--fs-100);
		text-transform: uppercase;
		letter-spacing: 0.08em;
	}
	.sample {
		padding: 1.25rem;
		/* Mirror the editor surface: user typography tokens (FR-121). */
		max-width: var(--measure);
		font-size: var(--editor-fs);
		line-height: var(--editor-lh);
		color: var(--text);
	}
	.sample h3 {
		font-size: 1.25em;
		font-weight: 700;
		margin-bottom: 0.4em;
	}
	.sample p {
		margin-bottom: 0.7em;
	}
	.sample code {
		font-family: var(--font-mono);
		font-size: 0.85em;
		color: var(--text-soft);
	}
</style>
