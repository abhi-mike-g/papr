<script lang="ts">
	// Appearance (FR-121): theme + editor typography. Every control applies live
	// (tokens change now) and persists; each change notifies the screen so the
	// live preview appears (FR-120).
	import SettingRow from './SettingRow.svelte';
	import FontPicker from '$lib/fonts/FontPicker.svelte';
	import { getTheme, setTheme, type Theme } from './theme.svelte';
	import { getUiFont, setUiFont } from './ui-font.svelte';
	import { UI_DEFAULT_FONT_ID } from '$lib/fonts/catalog';
	import {
		getTypography,
		setTypography,
		TYPOGRAPHY_BOUNDS,
		type Typography
	} from './typography.svelte';

	let { flashId = null, onChanged }: { flashId?: string | null; onChanged: () => void } = $props();

	const theme = getTheme();
	const typo = getTypography();
	const uiFont = getUiFont();

	async function pickUiFont(id: string | null) {
		await setUiFont(id ?? UI_DEFAULT_FONT_ID);
		onChanged();
	}

	const THEMES: { value: Theme; label: string }[] = [
		{ value: 'light', label: 'Light' },
		{ value: 'dark', label: 'Dark' }
	];
	const ROWS = [
		{
			field: 'fontSize',
			id: 'font-size',
			label: 'Editor font size',
			desc: 'Base size of the writing surface.'
		},
		{
			field: 'lineHeight',
			id: 'line-height',
			label: 'Line height',
			desc: 'Leading between lines of prose.'
		},
		{
			field: 'measure',
			id: 'measure',
			label: 'Page width',
			desc: 'Width of the editor content column.'
		}
	] as const;

	async function pickTheme(value: Theme) {
		await setTheme(value);
		onChanged();
	}
	async function setField(field: keyof Typography, value: number) {
		await setTypography(field, value);
		onChanged();
	}
	function display(field: keyof Typography): string {
		const v = typo.value[field];
		const unit = TYPOGRAPHY_BOUNDS[field].unit;
		return `${field === 'lineHeight' ? v.toFixed(2) : v}${unit}`;
	}
</script>

<SettingRow
	id="theme"
	label="Theme"
	description="Light or dark, applied instantly."
	flash={flashId === 'theme'}
>
	{#snippet control()}
		<div role="radiogroup" aria-labelledby="theme-label" class="seg">
			{#each THEMES as t (t.value)}
				<button
					type="button"
					role="radio"
					aria-checked={theme.current === t.value}
					class="opt"
					class:on={theme.current === t.value}
					data-testid={`theme-${t.value}`}
					onclick={() => pickTheme(t.value)}
				>
					{t.label}
				</button>
			{/each}
		</div>
	{/snippet}
</SettingRow>

<SettingRow
	id="ui-font"
	label="UI font"
	description="The interface font. Comfortaa by default (the brand face); code and metadata stay monospace."
	flash={flashId === 'ui-font'}
>
	{#snippet control()}
		<FontPicker
			value={uiFont.id}
			defaultLabel="Default (Comfortaa)"
			label="UI font"
			onSelect={(id) => void pickUiFont(id)}
		/>
	{/snippet}
</SettingRow>

{#each ROWS as row (row.id)}
	{@const b = TYPOGRAPHY_BOUNDS[row.field]}
	<SettingRow id={row.id} label={row.label} description={row.desc} flash={flashId === row.id}>
		{#snippet control()}
			<input
				type="range"
				min={b.min}
				max={b.max}
				step={b.step}
				value={typo.value[row.field]}
				aria-labelledby={`${row.id}-label`}
				data-testid={`range-${row.id}`}
				oninput={(e) => setField(row.field, Number(e.currentTarget.value))}
			/>
			<span class="val" data-testid={`val-${row.id}`}>{display(row.field)}</span>
		{/snippet}
	</SettingRow>
{/each}

<style>
	.seg {
		display: inline-flex;
		border: 1px solid var(--border);
		border-radius: var(--radius);
		overflow: hidden;
	}
	.opt {
		padding: 0.3rem 0.85rem;
		background: var(--surface);
		color: var(--text-soft);
		font-size: var(--fs-200);
		cursor: pointer;
	}
	.opt + .opt {
		border-left: 1px solid var(--border);
	}
	.opt.on {
		background: var(--accent);
		color: var(--surface);
	}
	input[type='range'] {
		width: 11rem;
		accent-color: var(--accent);
		cursor: pointer;
	}
	.val {
		min-width: 3.2rem;
		font-family: var(--font-mono);
		font-size: var(--fs-200);
		color: var(--text-soft);
	}
</style>
