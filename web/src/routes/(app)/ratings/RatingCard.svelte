<script lang="ts">
	import { resolve } from '$app/paths';
	import type { RatingEntry } from '#lib/api/types.js';
	import PosterCard from '#lib/components/PosterCard.svelte';
	import SourceMark from '#lib/components/SourceMark.svelte';
	import StripRating from '#lib/components/StripRating.svelte';
	import StripWatchlist from '#lib/components/StripWatchlist.svelte';
	import { formatDate } from '#lib/format.js';
	import { episodeCode, tmdbPercent } from '#lib/media.js';
	import { ratingSpoken, ratingWord } from '#lib/rating-scale.js';
	import { useRatings } from '#lib/ratings.svelte.js';

	let { item }: { item: RatingEntry } = $props();
	const ratings = useRatings();

	const code = $derived(
		item.kind === 'episode' ? episodeCode(item.season_number, item.episode_number) : ''
	);
	const context = $derived(
		item.kind === 'episode'
			? `${item.show_title} · ${code}`
			: item.kind === 'movie'
				? 'Movie'
				: 'Show'
	);
	const label = $derived(item.title || code);
	// An episode TMDB no longer lists opens its show (and is rated from the bar).
	const opensShow = $derived(item.kind === 'episode' && !item.episode_linkable);
	const name = $derived(item.kind === 'episode' ? `${context} · ${label}` : label);
	// A change made from the bar shows at once. Unknown (undefined) falls
	// back to the list's score; removed (null) says so until the card goes.
	const live = $derived(ratings.entry(item.kind, item.tmdb_id).rating);
	const yours = $derived(
		live === undefined ? { value: item.value, rated_at: item.rated_at } : live
	);
	const tmdb = $derived(item.tmdb_vote_average > 0 ? item.tmdb_vote_average.toFixed(1) : '');

	const href = $derived.by(() => {
		if (item.kind !== 'episode') {
			const params = { id: String(item.tmdb_id) };
			return item.kind === 'movie'
				? resolve('/(app)/movies/[id]', params)
				: resolve('/(app)/shows/[id]', params);
		}
		if (!item.episode_linkable) {
			return resolve('/(app)/shows/[id]', { id: String(item.show_tmdb_id) });
		}
		return resolve(`/(app)/shows/[id]/seasons/[n]/episodes/[e]?episodeId=${item.tmdb_id}`, {
			id: String(item.show_tmdb_id),
			n: String(item.season_number),
			e: String(item.episode_number)
		});
	});
</script>

<!--
	A rated title (DESIGN.md, Ratings): the same card and bar as everywhere
	else, then under the title your score with its word, the day you rated
	it, and TMDB's score beside it for comparison.
-->
<PosterCard
	{href}
	poster={item.poster_url}
	{label}
	linkId="rated-{item.kind}-{item.tmdb_id}"
	tooltip={item.kind === 'episode' ? `${name}${opensShow ? ' · Opens show' : ''}` : label}
>
	<span
		class="block truncate text-[0.9375rem] leading-snug font-semibold text-ink group-hover/link:underline"
		>{label}</span
	>
	<span class="mt-0.5 block truncate text-xs text-muted">{context}</span>
	{#if opensShow}
		<span class="mt-0.5 block text-xs text-muted">Episode unavailable · Opens show</span>
	{/if}
	{#if yours === null}
		<span data-yours class="mt-1.5 block text-sm text-muted">Rating removed</span>
	{:else}
		<span data-yours class="mt-1.5 flex items-baseline justify-center gap-1.5 whitespace-nowrap">
			<span class="sr-only">Your rating: {ratingSpoken(yours.value)}.</span>
			<svg
				aria-hidden="true"
				viewBox="0 0 16 16"
				class="size-3.5 shrink-0 self-center fill-rated text-rated"
				stroke="currentColor"
				stroke-width="1.3"
				stroke-linejoin="round"
				><path
					d="M8 1.5 10 5.6l4.5.7-3.25 3.15.77 4.45L8 11.8l-4.02 2.1.77-4.45L1.5 6.3 6 5.6z"
				/></svg
			>
			<span aria-hidden="true" class="text-sm font-bold text-ink tabular-nums">{yours.value}</span>
			<span aria-hidden="true" class="truncate text-xs text-muted">{ratingWord(yours.value)}</span>
		</span>
	{/if}
	<span
		class="mt-0.5 flex items-center justify-center gap-2.5 text-xs whitespace-nowrap text-muted tabular-nums"
	>
		{#if yours}
			<time datetime={yours.rated_at}
				><span class="sr-only">Rated&nbsp;</span>{formatDate(yours.rated_at)}</time
			>
		{/if}
		{#if tmdb}
			<span class="flex items-center gap-1">
				<SourceMark site="tmdb" />
				<span class="sr-only">TMDB rating</span>
				<span class="font-semibold text-ink">{tmdb}</span>
			</span>
		{/if}
	</span>

	{#snippet bar()}
		<StripWatchlist
			target={item.kind === 'episode'
				? { kind: 'show', tmdbId: item.show_tmdb_id, title: item.show_title }
				: { kind: item.kind, tmdbId: item.tmdb_id, title: label }}
		/>
		<StripRating
			rating={tmdbPercent(item.tmdb_vote_average)}
			target={{ kind: item.kind, tmdbId: item.tmdb_id, title: name }}
		/>
	{/snippet}
</PosterCard>
