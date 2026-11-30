<script lang="ts">
	const id = $props.id();
	const control =
		'inline-flex h-10 items-center gap-2 rounded-md border border-line bg-field px-3 text-sm text-muted opacity-60 aria-disabled:cursor-not-allowed';
</script>

<div
	role="toolbar"
	aria-label="Watchlist filters"
	class="flex flex-wrap items-center gap-2 border-b border-line pb-4"
>
	<span id="{id}-later" hidden>Coming in a later update</span>
	{#each ['Media: All', 'Genre: All'] as label (label)}
		<button type="button" aria-disabled="true" aria-describedby="{id}-later" class={control}>
			{label}<span aria-hidden="true" class="text-xs">▾</span>
		</button>
	{/each}
	<div class="ml-auto flex items-center gap-2">
		<button type="button" aria-disabled="true" aria-describedby="{id}-later" class={control}>
			Sort: Your order <span aria-hidden="true">↓</span>
		</button>
		<button
			type="button"
			aria-label="Search this watchlist (coming in a later update)"
			aria-disabled="true"
			aria-describedby="{id}-later"
			title="Search this watchlist: coming in a later update"
			class={[control, 'w-10 justify-center px-0']}
		>
			<svg
				aria-hidden="true"
				viewBox="0 0 24 24"
				class="size-4"
				fill="none"
				stroke="currentColor"
				stroke-width="2"><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg
			>
		</button>
	</div>
</div>
