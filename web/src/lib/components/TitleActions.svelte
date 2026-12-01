<script lang="ts">
	import type { ClassValue } from 'svelte/elements';
	import type { WatchlistKind } from '#lib/api/types.js';
	import type { RatingTarget } from '#lib/ratings.svelte.js';
	import WatchlistButton from './WatchlistButton.svelte';
	import ListChooser from './ListChooser.svelte';
	import RatingButton from './RatingButton.svelte';

	let {
		class: className,
		watchlist,
		rating
	}: {
		class?: ClassValue;
		watchlist?: { kind: WatchlistKind; tmdbId: number; title: string };
		rating?: RatingTarget;
	} = $props();

	const id = $props.id();
</script>

<div class={['flex flex-col gap-2', className]}>
	<span id="{id}-later" hidden>Coming in a later update</span>
	{#if watchlist}
		<WatchlistButton {...watchlist} allowRemove />
		<ListChooser {...watchlist} />
	{:else}
		{@render placeholder(
			'Add to watchlist',
			'M6 4h7.5M6 8h7.5M6 12h7.5M2.5 4h.01M2.5 8h.01M2.5 12h.01'
		)}
	{/if}
	{#if rating}<RatingButton {...rating} />{/if}
	{@render placeholder('Where to watch', 'M2.25 3.25h11.5v8H2.25zM5.5 13.75h5M7 5.75v3l2.5-1.5z')}
</div>

{#snippet placeholder(label: string, path: string)}
	<button
		type="button"
		aria-disabled="true"
		aria-describedby="{id}-later"
		title="{label}: coming in a later update"
		class="inline-flex h-10 w-full cursor-not-allowed items-center gap-2.5 rounded-md border border-line px-4 text-sm font-medium text-muted opacity-60"
	>
		<svg
			aria-hidden="true"
			viewBox="0 0 16 16"
			class="size-4 shrink-0"
			fill="none"
			stroke="currentColor"
			stroke-width="1.6"
			stroke-linecap="round"
			stroke-linejoin="round"><path d={path} /></svg
		>
		{label}
	</button>
{/snippet}
