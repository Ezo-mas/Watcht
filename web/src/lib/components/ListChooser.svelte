<script lang="ts">
	import { untrack } from 'svelte';
	import type { WatchlistKind } from '#lib/api/types.js';
	import { stripSquare } from '#lib/strip.js';
	import { useWatchlist } from '#lib/watchlist.svelte.js';
	import MenuPopover, { menuItem } from './MenuPopover.svelte';
	import WatchlistButton from './WatchlistButton.svelte';

	let {
		kind,
		tmdbId,
		title,
		compact = false,
		onremoved
	}: {
		kind: WatchlistKind;
		tmdbId: number;
		title: string;
		compact?: boolean;
		onremoved?: () => void;
	} = $props();
	const watchlist = useWatchlist();
	const listed = $derived(watchlist.entry(kind, tmdbId).item !== null);
	const id = $props.id();
	let trigger = $state<HTMLButtonElement>();
	let open = $state(false);
	$effect(() => {
		void watchlist.generation;
		const targetKind = kind;
		const targetId = tmdbId;
		untrack(() => void watchlist.load(targetKind, targetId));
	});
</script>

<button
	bind:this={trigger}
	type="button"
	popovertarget="{id}-lists"
	aria-haspopup="dialog"
	aria-expanded={open}
	aria-label="Add {title} to a list"
	title="Add to list"
	class={compact
		? [
				stripSquare,
				listed ? 'bg-listed text-on-listed' : 'text-on-screen-muted hover:text-on-screen'
			]
		: 'inline-flex h-10 w-full items-center gap-2.5 rounded-md border border-line px-4 text-sm font-medium text-ink transition-colors hover:border-line-strong hover:bg-raised'}
>
	<svg
		aria-hidden="true"
		viewBox="0 0 16 16"
		class="size-4 shrink-0"
		fill="none"
		stroke="currentColor"
		stroke-width="1.8"
		stroke-linecap="round"
	>
		<path d="M6 4h7.5M6 8h7.5M6 12h7.5M2.5 4h.01M2.5 8h.01M2.5 12h.01" />
	</svg>
	{#if !compact}Add to list{/if}
</button>
<MenuPopover id="{id}-lists" title="Add to lists" anchor={trigger} bind:open>
	<div class="p-2"><WatchlistButton {kind} {tmdbId} {title} {onremoved} allowRemove /></div>
	<button
		type="button"
		data-item
		aria-disabled="true"
		aria-describedby="{id}-later"
		class={[menuItem, 'cursor-not-allowed border-t border-line text-muted opacity-60']}
	>
		<span aria-hidden="true" class="text-lg">+</span> New list
	</button>
	<p id="{id}-later" class="px-3 pb-3 text-xs text-muted">
		Custom lists are coming in a later update.
	</p>
</MenuPopover>
