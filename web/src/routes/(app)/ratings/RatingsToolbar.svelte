<script lang="ts">
	import { untrack } from 'svelte';
	import type { RatingSort } from '#lib/api/types.js';
	import MenuPopover, { menuIcon, menuItem } from '#lib/components/MenuPopover.svelte';
	import Tooltip from '#lib/components/Tooltip.svelte';
	import { ratingValues, ratingWord } from '#lib/rating-scale.js';
	import {
		flipRatingOrder,
		groupsByMonth,
		pickRatingSort,
		ratingKinds,
		ratingOrderLabel,
		ratingSortLabel,
		ratingSorts,
		ratingsSearchMax,
		toggled,
		type RatingsView
	} from '#lib/ratings-view.js';

	let { view, onview }: { view: RatingsView; onview: (view: RatingsView) => void } = $props();

	const id = $props.id();
	// Filter-button shape (DESIGN.md, Badges and chips): 40 px on phones, 32 from sm.
	const chip =
		'inline-flex h-10 items-center justify-center gap-1.5 border text-sm transition-colors sm:h-8';
	const off = 'border-line bg-surface text-ink hover:border-line-strong hover:bg-raised';
	const on = 'border-accent bg-accent/15 text-ink font-medium';
	const inert = 'cursor-not-allowed border-line bg-surface text-muted opacity-60';

	let sortButton = $state<HTMLButtonElement>();
	let orderButton = $state<HTMLButtonElement>();
	let seasonsButton = $state<HTMLButtonElement>();
	let groupBox = $state<HTMLElement>();
	let menu = $state<MenuPopover>();
	let open = $state(false);
	const direction = $derived(ratingOrderLabel(view));
	const other = $derived(ratingOrderLabel(flipRatingOrder(view)));
	const canGroup = $derived(view.sort === 'rated');
	const grouped = $derived(groupsByMonth(view));

	// The title filter: typed text goes into the URL 300 ms after typing
	// stops. Text coming back from the URL (Back, a reload) replaces it.
	let text = $state('');
	let timer: ReturnType<typeof setTimeout> | undefined;
	$effect(() => {
		const q = view.q;
		// Not while typing: the URL is about to catch up with the field.
		untrack(() => {
			if (timer === undefined && q !== text.trim()) text = q;
		});
	});
	$effect(() => () => clearTimeout(timer));

	function typed() {
		clearTimeout(timer);
		timer = setTimeout(() => {
			timer = undefined;
			const q = text.trim().slice(0, ratingsSearchMax);
			if (q !== view.q) onview({ ...view, q });
		}, 300);
	}

	function choose(sort: RatingSort) {
		menu?.close();
		if (sort !== view.sort) onview(pickRatingSort(view, sort));
	}
</script>

<div role="group" aria-label="Filter and sort ratings" class="border-b border-line pb-4">
	<div class="flex flex-wrap items-center gap-x-4 gap-y-3">
		<!-- The title filter: a quiet field with a magnifier. -->
		<label class="relative block w-full sm:w-64">
			<span class="sr-only">Filter ratings by title</span>
			<svg
				aria-hidden="true"
				viewBox="0 0 24 24"
				class="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted"
				fill="none"
				stroke="currentColor"
				stroke-width="2"><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg
			>
			<input
				type="search"
				bind:value={text}
				oninput={typed}
				maxlength={ratingsSearchMax}
				placeholder="Filter by title"
				autocomplete="off"
				spellcheck="false"
				class="h-10 w-full rounded-md border border-line-strong bg-field pr-3 pl-9 text-sm text-ink placeholder:text-muted"
			/>
		</label>

		<!-- Kinds: each one a toggle; none pressed shows every kind. -->
		<div role="group" aria-label="Type" class="flex">
			{#each ratingKinds as kind, i (kind.value)}
				{@const pressed = view.kinds.includes(kind.value)}
				<button
					type="button"
					aria-pressed={pressed}
					onclick={() => onview({ ...view, kinds: toggled(view.kinds, kind.value) })}
					class={[
						chip,
						'px-3',
						i === 0 ? 'rounded-l-md' : '-ml-px',
						pressed ? `${on} relative z-10` : off
					]}>{kind.label}</button
				>
				{#if kind.value === 'show'}
					<!-- Seasons can't be rated (no season ratings exist): a deliberate placeholder. -->
					<button
						bind:this={seasonsButton}
						type="button"
						aria-disabled="true"
						aria-describedby="{id}-seasons"
						class={[chip, inert, '-ml-px px-3']}>Seasons</button
					>
				{/if}
			{/each}
		</div>
		<span id="{id}-seasons" hidden>Seasons can't be rated, so there's nothing to show.</span>
		<Tooltip anchor={seasonsButton} text="Seasons can't be rated" />

		<div class="flex flex-wrap items-center gap-2 sm:ml-auto">
			<!-- Sort and its direction, joined (as on the watchlist). -->
			<div class="flex">
				<button
					bind:this={sortButton}
					type="button"
					popovertarget="{id}-sort"
					aria-haspopup="dialog"
					aria-expanded={open}
					aria-label="Sort: {ratingSortLabel(view.sort)}"
					class={[chip, off, 'rounded-l-md px-3 aria-expanded:bg-raised']}
				>
					<span aria-hidden="true" class="text-muted max-sm:hidden">Sort</span>
					<span aria-hidden="true" class="font-medium">{ratingSortLabel(view.sort)}</span>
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
					onclick={() => onview(flipRatingOrder(view))}
					class={[chip, off, '-ml-px w-10 rounded-r-md sm:w-8']}
				>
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

			<!-- Month headings or one grid; only date rated can be grouped. -->
			<div
				bind:this={groupBox}
				role="group"
				aria-label="Grouping"
				aria-describedby={canGroup ? undefined : `${id}-group-off`}
				class="flex"
			>
				{#each [{ value: 'month', label: 'By month' }, { value: 'merged', label: 'Merged' }] as const as option, i (option.value)}
					{@const pressed = grouped === (option.value === 'month')}
					<button
						type="button"
						aria-pressed={pressed}
						aria-disabled={canGroup ? undefined : 'true'}
						aria-describedby={canGroup ? undefined : `${id}-group-off`}
						onclick={() => {
							if (canGroup && view.group !== option.value) onview({ ...view, group: option.value });
						}}
						class={[
							chip,
							'px-3',
							i === 0 ? 'rounded-l-md' : '-ml-px rounded-r-md',
							!canGroup ? inert : pressed ? `${on} relative z-10` : off
						]}>{option.label}</button
					>
				{/each}
			</div>
			<span id="{id}-group-off" hidden>Sort by date rated to group by month.</span>
			{#if !canGroup}<Tooltip anchor={groupBox} text="Sort by date rated to group by month" />{/if}
		</div>
	</div>

	<!-- Scores: any number of them; none pressed shows every score. -->
	<div role="group" aria-labelledby="{id}-values" class="mt-3 flex flex-wrap items-center gap-1.5">
		<span id="{id}-values" class="mr-1.5 text-sm text-muted">Your rating</span>
		{#each [...ratingValues].reverse() as value (value)}
			{@const pressed = view.values.includes(value)}
			<button
				type="button"
				aria-pressed={pressed}
				aria-label="{value}, {ratingWord(value)}"
				title={ratingWord(value)}
				onclick={() => onview({ ...view, values: toggled(view.values, value) })}
				class={[chip, 'min-w-10 rounded-md px-2 tabular-nums sm:min-w-9', pressed ? on : off]}
			>
				<svg
					aria-hidden="true"
					viewBox="0 0 16 16"
					class={['size-3', pressed ? 'fill-rated text-rated' : 'fill-none text-muted']}
					stroke="currentColor"
					stroke-width="1.5"
					stroke-linejoin="round"
					><path
						d="M8 1.5 10 5.6l4.5.7-3.25 3.15.77 4.45L8 11.8l-4.02 2.1.77-4.45L1.5 6.3 6 5.6z"
					/></svg
				>{value}
			</button>
		{/each}
		{#if view.values.length > 0}
			<button
				type="button"
				onclick={() => onview({ ...view, values: [] })}
				class="ml-1 inline-flex h-10 items-center rounded-md px-2 text-sm text-accent-text underline-offset-2 hover:underline sm:h-8"
				>Any rating</button
			>
		{/if}
	</div>
</div>

<MenuPopover
	bind:this={menu}
	bind:open
	id="{id}-sort"
	label="Sort your ratings"
	anchor={sortButton}
	class="w-56"
>
	<div class="py-1">
		{#each ratingSorts as sort (sort.value)}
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
