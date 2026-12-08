<script lang="ts">
	import { untrack } from 'svelte';
	import type { WatchlistKind } from '#lib/api/types.js';
	import { stripIcon, stripListHover, stripSquare } from '#lib/strip.js';
	import { useWatchlist } from '#lib/watchlist.svelte.js';
	import { listSummary } from '#lib/watchlist-view.js';
	import MenuPopover, { menuItem } from './MenuPopover.svelte';
	import Tooltip from './Tooltip.svelte';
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
	const entry = $derived(watchlist.entry(kind, tmdbId));
	const listed = $derived(entry.item !== null);
	// The lists it's on, for the card's hover and focus info. Only the
	// watchlist exists until custom lists arrive.
	const lists = $derived(entry.ready && entry.item ? ['Watchlist'] : []);
	const summary = $derived(listSummary(lists));
	const id = $props.id();

	/** Moves focus here (a card's bookmark went away once the title was saved). */
	export function focus() {
		trigger?.focus();
	}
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
	aria-describedby={compact ? `${id}-info` : undefined}
	class={compact
		? [
				stripSquare,
				'transition-colors',
				listed
					? 'bg-listed text-on-listed hover:bg-listed/85 aria-expanded:bg-listed/85'
					: [
							'text-on-screen-muted aria-expanded:bg-on-screen/15 aria-expanded:text-on-screen',
							entry.ready && !entry.busy ? stripListHover : 'hover:text-on-screen'
						]
			]
		: 'inline-flex h-10 w-full items-center gap-2.5 rounded-md border border-line px-4 text-sm font-medium text-ink transition-colors hover:border-line-strong hover:bg-raised'}
>
	<svg
		aria-hidden="true"
		viewBox="0 0 16 16"
		class={compact ? stripIcon : 'size-4 shrink-0'}
		fill="none"
		stroke="currentColor"
		stroke-width="1.8"
		stroke-linecap="round"
	>
		<path d="M6 4h7.5M6 8h7.5M6 12h7.5M2.5 4h.01M2.5 8h.01M2.5 12h.01" />
	</svg>
	{#if !compact}Add to list{/if}
</button>
{#if compact}
	<Tooltip anchor={trigger} id="{id}-info">
		{#if entry.error}
			Couldn't check your lists
		{:else if !entry.ready}
			Checking your lists…
		{:else if summary.count === 0}
			{summary.heading}
		{:else}
			<span class="block">
				On <strong class="font-semibold">{summary.count}</strong>
				{summary.count === 1 ? 'list' : 'lists'}<span class="sr-only">:</span>
			</span>
			<span class="mt-1 block border-t border-on-tooltip/25 pt-1">
				{#each lists as name, i (name)}<span class="block"
						>{name}{#if i < lists.length - 1}<span class="sr-only">,</span>{/if}</span
					>{/each}
			</span>
		{/if}
	</Tooltip>
{/if}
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
