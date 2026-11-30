<script lang="ts">
	import { invalidate } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { tick, untrack } from 'svelte';
	import { watchlistPage } from '#lib/api/watchlist.js';
	import type { WatchlistItem } from '#lib/api/types.js';
	import Button from '#lib/components/Button.svelte';
	import Kbd from '#lib/components/Kbd.svelte';
	import Notice from '#lib/components/Notice.svelte';
	import PosterCard from '#lib/components/PosterCard.svelte';
	import StripRating from '#lib/components/StripRating.svelte';
	import StripWatchlist from '#lib/components/StripWatchlist.svelte';
	import WatchlistEdit from '#lib/components/WatchlistEdit.svelte';
	import WatchlistButton from '#lib/components/WatchlistButton.svelte';
	import ListChooser from '#lib/components/ListChooser.svelte';
	import { errorMessage } from '#lib/errors.js';
	import { tmdbPercent, yearOf } from '#lib/media.js';
	import { searchOverlay } from '#lib/search-overlay.svelte.js';
	import { useWatchlist, watchlistRevision } from '#lib/watchlist.svelte.js';
	import { reconcileWatchlistPage } from '#lib/watchlist-view.js';
	import type { PageProps } from './$types';
	import WatchlistToolbar from './WatchlistToolbar.svelte';
	import WatchlistMark from '#lib/components/WatchlistMark.svelte';

	let { data }: PageProps = $props();
	const accepted = $derived.by(() => {
		const snapshot = data.watchlist;
		const requestedAt = data.watchlistRequestedAt;
		// Accept only when load data changes. Membership changes are handled by
		// local callbacks so removing a first-page title cannot discard later pages.
		return untrack(() =>
			reconcileWatchlistPage(snapshot, (item) => watchlist.removedSince(item, requestedAt))
		);
	});
	let items = $derived(accepted.items);
	let offset = $derived(accepted.next_offset);
	let busy = $state(false);
	let problem = $state('');
	let heading = $state<HTMLElement>();
	let version = 0;
	const watchlist = useWatchlist();

	$effect(() => {
		const loaded = data.watchlist.items;
		const requestedAt = data.watchlistRequestedAt;
		untrack(() => watchlist.seed(loaded, requestedAt));
	});

	async function more() {
		if (offset === null || busy) return;
		busy = true;
		problem = '';
		const started = version;
		const account = watchlist.generation;
		const requestedAt = watchlistRevision();
		try {
			const next = await watchlistPage(offset);
			if (started !== version || account !== watchlist.generation) return;
			const seen = new Set(items.map((item) => item.id));
			const fresh = next.items.filter((item) => !seen.has(item.id));
			watchlist.seed(fresh, requestedAt);
			items = [...items, ...fresh];
			offset = next.next_offset;
			if (fresh.length) {
				await tick();
				document.getElementById(`listed-${fresh[0].id}`)?.focus();
			}
		} catch (e) {
			problem = errorMessage(e);
		} finally {
			busy = false;
		}
	}

	async function removed(item: WatchlistItem) {
		version++;
		const at = items.findIndex((i) => i.id === item.id);
		const next = items[at + 1] ?? items[at - 1];
		items = items.filter((i) => i.id !== item.id);
		if (offset !== null && at >= 0) offset = Math.max(0, offset - 1);
		await tick();
		const target = next && document.getElementById(`listed-${next.id}`);
		if (target) target.focus();
		else heading?.focus();
	}

	async function refresh() {
		version++;
		try {
			// Reordering changes page boundaries, so start with a fresh first page.
			await invalidate('app:watchlist');
		} catch (e) {
			problem = `Your changes were saved, but the list couldn't reload: ${errorMessage(e)}`;
		}
	}
</script>

<svelte:head><title>Watchlist · watcht</title></svelte:head>

<WatchlistToolbar />
<div class="flex flex-wrap items-center justify-between gap-4 py-4">
	<div>
		<h1 bind:this={heading} tabindex="-1" class="text-2xl font-bold text-ink">Watchlist</h1>
	</div>
	<Button variant="quiet" onclick={() => (searchOverlay.open = true)}>
		Search
		<span aria-hidden="true" class="max-sm:hidden"><Kbd>/</Kbd></span>
	</Button>
</div>
<p class="rounded-sm bg-raised px-4 py-3 text-sm text-muted">
	Movies and shows you plan to watch, in your order.
</p>

{#if items.length === 0 && offset === null}
	<div class="mt-6 flex max-w-2xl flex-col items-start gap-3">
		<p class="text-sm text-ink">
			Your watchlist is empty. Find a movie or show and choose “Add to watchlist” from its page.
		</p>
		<p class="text-sm text-muted">
			Movies leave this list when you mark them watched. Shows stay until you remove them.
		</p>
	</div>
{:else}
	<ul
		class="mt-5 grid grid-cols-2 gap-x-3 gap-y-5 sm:grid-cols-[repeat(auto-fill,minmax(10.5rem,1fr))] sm:gap-x-4 sm:gap-y-6"
	>
		{#each items as item (item.id)}
			{@const year = yearOf(item.release_date)}
			{@const rating = tmdbPercent(item.vote_average)}
			<li>
				<PosterCard
					href={item.kind === 'movie'
						? resolve('/(app)/movies/[id]', { id: String(item.tmdb_id) })
						: resolve('/(app)/shows/[id]', { id: String(item.tmdb_id) })}
					poster={item.poster_url}
					label={item.title}
					linkId="listed-{item.id}"
				>
					<span
						title={item.title}
						class="block truncate text-[0.9375rem] leading-snug font-semibold text-ink group-hover/link:underline"
						>{item.title}</span
					>
					<span class="mt-0.5 block text-xs text-muted"
						>{item.kind === 'movie' ? 'Movie' : 'Show'}{#if year}
							· {year}{/if} · #{item.rank}</span
					>
					{#snippet bar()}
						<WatchlistMark {item} onwatched={() => void removed(item)} />
						<StripWatchlist
							target={{ kind: item.kind, tmdbId: item.tmdb_id, title: item.title }}
							onremoved={() => void removed(item)}
						/>
						<span class="max-sm:hidden"><WatchlistEdit {item} onsaved={refresh} /></span>
						{#if rating}<StripRating {rating} dense />{/if}
					{/snippet}
					{#snippet actions(close)}
						<Button
							variant="quiet"
							onclick={() => {
								close();
								document.getElementById(`mark-listed-${item.id}`)?.click();
							}}>Mark watched</Button
						>
						<WatchlistButton
							kind={item.kind}
							tmdbId={item.tmdb_id}
							title={item.title}
							onremoved={() => void removed(item)}
						/>
						<ListChooser
							kind={item.kind}
							tmdbId={item.tmdb_id}
							title={item.title}
							onremoved={() => void removed(item)}
						/>
						<WatchlistEdit {item} onsaved={refresh} compact={false} />
					{/snippet}
				</PosterCard>
				{#if item.notes}<p
						title={item.notes}
						class="mt-1.5 line-clamp-2 px-1 text-center text-xs leading-relaxed text-muted"
					>
						{item.notes}
					</p>{/if}
			</li>
		{/each}
	</ul>
{/if}

<div class="mt-6 flex flex-col items-start gap-3">
	<Notice tone="error" message={problem} />
	{#if offset !== null}
		<Button variant="quiet" {busy} onclick={more}
			>{busy ? 'Loading…' : problem ? 'Try again' : 'Load more'}</Button
		>
	{/if}
</div>
