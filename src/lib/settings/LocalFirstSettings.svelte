<script lang="ts">
	// Local-first reassurance (FR-113): an honest statement of what lives locally
	// and the single networked moment. No cloud/account affordance anywhere.
	let { flashId = null }: { flashId?: string | null } = $props();
</script>

<div
	id="local-first"
	class="lf"
	class:flash={flashId === 'local-first'}
	data-testid="setting-local-first"
>
	<p>
		papr is <strong>local-first</strong>. Everything you write — documents, diagrams, snapshots,
		research, and these settings — is stored on this device in your browser's storage. There is no
		account, no sign-in, and no papr server your work passes through.
	</p>
	<ul>
		<li><span aria-hidden="true">✓</span> Your documents never leave this device.</li>
		<li><span aria-hidden="true">✓</span> Works fully offline once loaded.</li>
		<li>
			<span aria-hidden="true">✓</span> Export anytime to real files you control — Markdown, HTML,
			PDF, DOCX, or a <code>.zip</code> backup.
		</li>
	</ul>
	<p class="net">
		The only time papr touches the network is when a LaTeX document needs a package it doesn't
		already have — a fetch from the configurable package store, shown while it happens (DR-011,
		NFR-07). Typst and everything else stay fully offline.
	</p>
</div>

<style>
	.lf {
		max-width: 42rem;
		scroll-margin-top: 1rem;
	}
	.lf p {
		margin-bottom: 0.9rem;
		line-height: var(--lh-loose);
	}
	.lf ul {
		margin: 0 0 0.9rem;
		padding: 0;
		list-style: none;
		display: flex;
		flex-direction: column;
		gap: 0.4rem;
	}
	.lf li span {
		color: var(--status-complete);
		font-weight: 700;
		margin-right: 0.4rem;
	}
	.net {
		color: var(--text-soft);
		font-size: var(--fs-200);
	}
	code {
		font-family: var(--font-mono);
		font-size: 0.9em;
		background: var(--fill);
		border-radius: var(--radius-sm);
		padding: 0.05em 0.3em;
	}
	.flash {
		animation: flash 1.4s ease;
	}
	@keyframes flash {
		from {
			background: var(--accent-soft);
		}
		to {
			background: transparent;
		}
	}
</style>
