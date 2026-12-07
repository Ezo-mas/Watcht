<script lang="ts">
	import { goto } from '$app/navigation';
	import { navigating } from '$app/state';
	import { resolve } from '$app/paths';
	import { tick, untrack } from 'svelte';
	import { flip } from 'svelte/animate';
	import { prefersReducedMotion } from 'svelte/motion';
	import { scale } from 'svelte/transition';
	import Button from '#lib/components/Button.svelte';
	import Notice from '#lib/components/Notice.svelte';
	import { useRatings } from '#lib/ratings.svelte.js';
	import {
		provideRatingsList,
		ratingKey as key,
		RatingsList,
		type ListedRating
	} from '#lib/ratings-list.svelte.js';
	import {
		byMonth,
		groupsByMonth,
		isFiltered,
		ratingsCount,
		ratingsViewQuery,
		type RatingsView
	} from '#lib/ratings-view.js';
	import type { PageProps } from './$types';
	import RatingCard from './RatingCard.svelte';
	import RatingsToolbar from './RatingsToolbar.svelte';

	let { data }: PageProps = $props();
	const ratings = useRatings();
	// The view the list was loaded for.
	const view = $derived(data.view);
	// The view last asked for, until its load arrives: the toolbar builds on
	// it, so a second change (or the search timer) made before the first one
	// has loaded keeps the first instead of undoing it.
	let asked = $derived(data.view);
	// The list's scores fill the shared state before the cards render, so
	// their stars don't each ask. Untracked: it runs once per load, and a
	// rating changing later must not re-run it.
	const accepted = $derived.by(() => {
		const loaded = data.ratings;
		const requestedAt = data.ratingsRequestedAt;
		untrack(() => ratings.seed(loaded.items, requestedAt));
		return loaded;
	});
	let items = $derived<ListedRating[]>(accepted.items);
	let offset = $derived(accepted.next_offset);
	let total = $derived(accepted.total);
	let heading = $state<HTMLElement>();
	// Cards fade out as they go and the rest slide up; not with reduced motion.
	const motion = $derived(prefersReducedMotion.current ? 0 : 220);
	const list = new RatingsList({
		get items() {
			return items;
		},
		set items(next) {
			items = next;
		},
		get offset() {
			return offset;
		},
		set offset(next) {
			offset = next;
		},
		get total() {
			return total;
		},
		set total(next) {
			total = next;
		},
		get loaded() {
			return data.ratings;
		},
		get view() {
			return view;
		},
		get generation() {
			return ratings.generation;
		},
		seed: (fresh, requestedAt) => ratings.seed(fresh, requestedAt)
	});

	// A score changed from a card's star patches its card; a removal takes
	// the card out and moves focus to the next one. The list isn't reloaded.
	provideRatingsList((kind, id, rating) => {
		const change = list.changed(kind, id, rating);
		if (change?.type === 'removed') void focusAfterRemoval(change.next);
	});

	$effect(() => {
		void data.ratings;
		untrack(() => list.reset());
	});

	const groups = $derived(
		groupsByMonth(view) ? byMonth(items) : [{ key: 'all', label: '', items }]
	);
	// Refreshing for a new filter keeps the old cards, dimmed, until the new ones arrive.
	const refreshing = $derived(navigating.to?.route.id === '/(app)/ratings');

	function setView(next: RatingsView) {
		asked = next;
		const query = ratingsViewQuery(next);
		const target = query ? resolve(`/(app)/ratings?${query}`) : resolve('/(app)/ratings');
		void goto(target, { replace: true, reset: false });
	}

	async function focusAfterRemoval(next: ListedRating | undefined) {
		await tick();
		const target = next && document.getElementById(`rated-${key(next)}`);
		if (target) target.focus();
		else heading?.focus();
	}

	async function more() {
		const fresh = await list.more();
		if (fresh?.length) {
			await tick();
			document.getElementById(`rated-${key(fresh[0])}`)?.focus();
		}
	}
</script>

<svelte:head><title>Ratings · watcht</title></svelte:head>

<RatingsToolbar view={asked} onview={setView} />

<div class="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 py-4">
	<h1 bind:this={heading} tabindex="-1" class="text-2xl font-bold text-ink">Ratings</h1>
	<p role="status" class="text-sm text-muted tabular-nums">
		{refreshing ? 'Updating…' : ratingsCount(total)}
	</p>
</div>

{#if items.length === 0 && offset === null}
	<div class="mt-2 flex max-w-2xl flex-col items-start gap-3">
		{#if isFiltered(view)}
			<p class="text-sm text-ink">No ratings match these filters.</p>
			<Button variant="quiet" onclick={() => setView({ ...asked, kinds: [], values: [], q: '' })}
				>Clear filters</Button
			>
		{:else}
			<p class="text-sm text-ink">
				You haven't rated anything yet. Open a movie, show, or episode and pick a score from the
				stars under its title, or use the star on any poster card.
			</p>
		{/if}
	</div>
{:else}
	<div
		class={['transition-opacity', refreshing && 'opacity-60']}
		aria-busy={refreshing || undefined}
	>
		{#each groups as group (group.key)}
			<section aria-labelledby={group.label ? `month-${group.key}` : undefined} class="mt-2">
				{#if group.label}
					<!-- Sticky under the header, like history's days. -->
					<div
						class="sticky top-12 z-10 mb-4 flex items-baseline justify-between gap-3 border-b border-line bg-canvas pt-3 pb-2"
					>
						<h2 id="month-{group.key}" class="text-lg font-semibold text-ink sm:text-xl">
							{group.label}
						</h2>
						<p class="text-sm text-muted tabular-nums">{ratingsCount(group.items.length)}</p>
					</div>
				{/if}
				<ul
					class="grid grid-cols-2 gap-x-3 gap-y-5 pb-6 sm:grid-cols-[repeat(auto-fill,minmax(10.5rem,1fr))] sm:gap-x-4 sm:gap-y-6"
				>
					{#each group.items as item (key(item))}
						<li animate:flip={{ duration: motion }} out:scale={{ duration: motion, start: 0.92 }}>
							<RatingCard {item} />
						</li>
					{/each}
				</ul>
			</section>
		{/each}
	</div>
{/if}

<div class="mt-2 flex flex-col items-start gap-3">
	<Notice tone="error" message={list.problem} />
	{#if offset !== null}
		<Button variant="quiet" busy={list.busy} onclick={more}
			>{list.busy ? 'Loading…' : list.problem ? 'Try again' : 'Load more'}</Button
		>
	{/if}
</div>
