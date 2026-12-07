<script lang="ts">
	import { goto } from '$app/navigation';
	import { navigating } from '$app/state';
	import { resolve } from '$app/paths';
	import { tick, untrack } from 'svelte';
	import { ratingsPage } from '#lib/api/ratings.js';
	import type { RatingEntry } from '#lib/api/types.js';
	import Button from '#lib/components/Button.svelte';
	import Notice from '#lib/components/Notice.svelte';
	import { errorMessage } from '#lib/errors.js';
	import { ratingsRevision, useRatings } from '#lib/ratings.svelte.js';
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
	const view = $derived(data.view);
	let items = $derived(data.ratings.items);
	let offset = $derived(data.ratings.next_offset);
	const total = $derived(data.ratings.total);
	let busy = $state(false);
	let problem = $state('');
	let version = 0;

	// The list's scores fill the shared state, so the cards' stars don't each ask.
	$effect(() => {
		const loaded = data.ratings.items;
		const requestedAt = data.ratingsRequestedAt;
		untrack(() => {
			version++;
			problem = '';
			ratings.seed(loaded, requestedAt);
		});
	});

	const groups = $derived(
		groupsByMonth(view) ? byMonth(items) : [{ key: 'all', label: '', items }]
	);
	// Refreshing for a new filter keeps the old cards, dimmed, until the new ones arrive.
	const refreshing = $derived(navigating.to?.route.id === '/(app)/ratings');

	function setView(next: RatingsView) {
		const query = ratingsViewQuery(next);
		const target = query ? resolve(`/(app)/ratings?${query}`) : resolve('/(app)/ratings');
		void goto(target, { replace: true, reset: false });
	}

	function key(item: RatingEntry) {
		return `${item.kind}-${item.tmdb_id}`;
	}

	async function more() {
		if (offset === null || busy) return;
		busy = true;
		problem = '';
		const started = version;
		const account = ratings.generation;
		const requestedAt = ratingsRevision();
		try {
			const next = await ratingsPage(view, offset, 50);
			if (started !== version || account !== ratings.generation) return;
			const seen = new Set(items.map(key));
			const fresh = next.items.filter((item) => !seen.has(key(item)));
			ratings.seed(fresh, requestedAt);
			items = [...items, ...fresh];
			offset = next.next_offset;
			if (fresh.length) {
				await tick();
				document.getElementById(`rated-${key(fresh[0])}`)?.focus();
			}
		} catch (e) {
			if (started === version) problem = errorMessage(e);
		} finally {
			busy = false;
		}
	}
</script>

<svelte:head><title>Ratings · watcht</title></svelte:head>

<RatingsToolbar {view} onview={setView} />

<div class="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 py-4">
	<h1 class="text-2xl font-bold text-ink">Ratings</h1>
	<p role="status" class="text-sm text-muted tabular-nums">
		{refreshing ? 'Updating…' : ratingsCount(total)}
	</p>
</div>

{#if items.length === 0}
	<div class="mt-2 flex max-w-2xl flex-col items-start gap-3">
		{#if isFiltered(view)}
			<p class="text-sm text-ink">No ratings match these filters.</p>
			<Button variant="quiet" onclick={() => setView({ ...view, kinds: [], values: [], q: '' })}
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
						<li><RatingCard {item} /></li>
					{/each}
				</ul>
			</section>
		{/each}
	</div>
{/if}

<div class="mt-2 flex flex-col items-start gap-3">
	<Notice tone="error" message={problem} />
	{#if offset !== null && items.length > 0}
		<Button variant="quiet" {busy} onclick={more}
			>{busy ? 'Loading…' : problem ? 'Try again' : 'Load more'}</Button
		>
	{/if}
</div>
