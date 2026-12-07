<script lang="ts">
	import type { WatchlistView } from '#lib/api/types.js';
	import MenuPopover, { menuIcon, menuItem } from '#lib/components/MenuPopover.svelte';
	import Tooltip from '#lib/components/Tooltip.svelte';
	import {
		flipOrder,
		orderLabel,
		pickSort,
		sortLabel,
		watchlistSorts
	} from '#lib/watchlist-view.js';

	let {
		view,
		onview,
		disabled = false
	}: {
		view: WatchlistView;
		onview: (view: WatchlistView) => void;
		/** The sort can't change now (Reorder is loading the whole list). */
		disabled?: boolean;
	} = $props();

	const id = $props.id();
	const control =
		'inline-flex h-10 items-center gap-2 rounded-md border border-line bg-field px-3 text-sm text-muted opacity-60 aria-disabled:cursor-not-allowed';
	// The working sort: the same shape as the placeholders, at full strength.
	const live =
		'inline-flex h-10 items-center gap-2 border border-line bg-surface text-sm text-ink transition-colors hover:border-line-strong hover:bg-raised disabled:cursor-wait disabled:opacity-60';
	let sortButton = $state<HTMLButtonElement>();
	let orderButton = $state<HTMLButtonElement>();
	let menu = $state<MenuPopover>();
	let open = $state(false);
	const direction = $derived(orderLabel(view));
	const other = $derived(orderLabel(flipOrder(view)));

	function choose(sort: WatchlistView['sort']) {
		menu?.close();
		if (sort !== view.sort && !disabled) onview(pickSort(sort));
	}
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
		<!-- Sort and its direction, joined (after Trakt's toolbar). -->
		<div class="flex">
			<button
				bind:this={sortButton}
				type="button"
				popovertarget="{id}-sort"
				{disabled}
				aria-haspopup="dialog"
				aria-expanded={open}
				aria-label="Sort: {sortLabel(view.sort)}"
				class={[live, 'rounded-l-md px-3 aria-expanded:bg-raised']}
			>
				<span aria-hidden="true" class="text-muted max-sm:hidden">Sort</span>
				<span aria-hidden="true" class="font-medium">{sortLabel(view.sort)}</span>
				<svg
					aria-hidden="true"
					viewBox="0 0 16 16"
					class={['size-3.5 text-muted transition-transform', open && 'rotate-180']}
					fill="none"
					stroke="currentColor"
					stroke-width="2"
					stroke-linecap="round"
					stroke-linejoin="round"><path d="m4 6 4 4 4-4" /></svg
				>
			</button>
			<button
				bind:this={orderButton}
				type="button"
				aria-label="{direction}. Switch to {other.toLowerCase()}"
				{disabled}
				onclick={() => onview(flipOrder(view))}
				class={[live, '-ml-px w-10 justify-center rounded-r-md']}
			>
				<!-- An arrow down beside bars that grow (first to last) or shrink. -->
				<svg
					aria-hidden="true"
					viewBox="0 0 16 16"
					class="size-4"
					fill="none"
					stroke="currentColor"
					stroke-width="1.6"
					stroke-linecap="round"
					stroke-linejoin="round"
				>
					<path d="M4 2.5v11M1.75 11.25 4 13.5l2.25-2.25" />
					{#if view.order === 'asc'}
						<path d="M8.5 4h2.5M8.5 8h4M8.5 12h5.5" />
					{:else}
						<path d="M8.5 4h5.5M8.5 8h4M8.5 12h2.5" />
					{/if}
				</svg>
			</button>
			<Tooltip anchor={orderButton} text={direction} />
		</div>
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

<MenuPopover
	bind:this={menu}
	bind:open
	id="{id}-sort"
	label="Sort the watchlist"
	anchor={sortButton}
	class="w-56"
>
	<div class="py-1">
		{#each watchlistSorts as sort (sort.value)}
			{@const current = sort.value === view.sort}
			<button
				type="button"
				data-item
				aria-current={current ? 'true' : undefined}
				onclick={() => choose(sort.value)}
				class={[menuItem, 'hover:bg-raised', current && 'font-semibold']}
			>
				<svg
					aria-hidden="true"
					viewBox="0 0 16 16"
					class={[menuIcon, 'text-accent-text', !current && 'invisible']}
					fill="none"
					stroke="currentColor"
					stroke-width="2"
					stroke-linecap="round"
					stroke-linejoin="round"><path d="m3 8 3 3 7-7" /></svg
				>
				{sort.label}
			</button>
		{/each}
	</div>
</MenuPopover>
