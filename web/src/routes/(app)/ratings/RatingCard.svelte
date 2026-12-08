<script lang="ts">
	import { resolve } from '$app/paths';
	import type { RatingEntry } from '#lib/api/types.js';
	import TitleCard from '#lib/components/TitleCard.svelte';
	import { formatDate } from '#lib/format.js';
	import { episodeCode } from '#lib/media.js';
	import { useRatings } from '#lib/ratings.svelte.js';

	let { item }: { item: RatingEntry } = $props();
	const ratings = useRatings();

	const code = $derived(
		item.kind === 'episode' ? episodeCode(item.season_number, item.episode_number) : ''
	);
	const label = $derived(item.title || code);
	const episodeLabel = $derived(code && item.title ? `${code} · ${label}` : label);
	// An episode TMDB no longer lists opens its show; the badge still rates the episode.
	const opensShow = $derived(item.kind === 'episode' && !item.episode_linkable);
	const name = $derived(item.kind === 'episode' ? `${item.show_title} · ${episodeLabel}` : label);
	// Use a new rating's date as soon as it saves, or the list's date until
	// shared state is known. A removed rating has no date during the outro.
	const live = $derived(ratings.entry(item.kind, item.tmdb_id).rating);
	const ratedAt = $derived(live === undefined ? item.rated_at : live?.rated_at);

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
	A rated title (DESIGN.md, Ratings): the shared card with the rating
	date under the title.
-->
<TitleCard
	{href}
	poster={item.poster_url}
	{label}
	linkId="rated-{item.kind}-{item.tmdb_id}"
	title={{
		kind: item.kind,
		tmdbId: item.tmdb_id,
		name,
		release: item.release_date,
		community: item.tmdb_vote_average
	}}
	listed={item.kind === 'episode'
		? { kind: 'show', tmdbId: item.show_tmdb_id, title: item.show_title }
		: { kind: item.kind, tmdbId: item.tmdb_id, title: label }}
	checkId="mark-rated-{item.kind}-{item.tmdb_id}"
>
	<span
		class={[
			'text-[0.9375rem] leading-snug font-semibold text-ink group-hover/link:underline',
			item.kind === 'episode' ? 'line-clamp-2' : 'block truncate'
		]}>{name}</span
	>
	{#if opensShow}
		<span class="sr-only">Episode unavailable. Opens show.</span>
	{/if}
	{#if ratedAt}
		<time datetime={ratedAt} class="mt-0.5 block text-xs whitespace-nowrap text-muted tabular-nums"
			><span class="sr-only">Rated&nbsp;</span>{formatDate(ratedAt)}</time
		>
	{/if}
</TitleCard>
