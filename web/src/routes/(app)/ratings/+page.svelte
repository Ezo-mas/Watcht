<script lang="ts">
	import { resolve } from '$app/paths';
	import type { RatingEntry } from '#lib/api/types.js';
	import PosterCard from '#lib/components/PosterCard.svelte';
	import RatingButton from '#lib/components/RatingButton.svelte';
	import { formatDate } from '#lib/format.js';
	import { episodeCode } from '#lib/media.js';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();

	function titlePath(item: RatingEntry) {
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
	}

	const pageLink =
		'inline-flex min-h-10 items-center rounded-md border border-line px-3 text-sm font-medium text-ink transition-colors hover:border-line-strong hover:bg-raised';
</script>

<svelte:head><title>Ratings · watcht</title></svelte:head>

<h1 class="py-4 text-2xl font-bold text-ink">Ratings</h1>

{#if data.ratings.items.length === 0}
	{#if data.offset === 0}
		<p class="mt-2 text-sm text-muted">
			You haven't rated anything yet. Open a movie, show, or episode to give it a rating.
		</p>
	{:else}
		<p class="mt-2 text-sm text-muted">There are no ratings on this page.</p>
	{/if}
{:else}
	<ul
		class="mt-2 grid grid-cols-2 gap-x-3 gap-y-5 sm:grid-cols-[repeat(auto-fill,minmax(10.5rem,1fr))] sm:gap-x-4 sm:gap-y-6"
	>
		{#each data.ratings.items as item (`${item.kind}:${item.tmdb_id}`)}
			{@const code =
				item.kind === 'episode' ? episodeCode(item.season_number, item.episode_number) : ''}
			{@const context =
				item.kind === 'episode'
					? `${item.show_title} · ${code}`
					: item.kind === 'movie'
						? 'Movie'
						: 'Show'}
			{@const label = item.title || code}
			{@const opensShow = item.kind === 'episode' && !item.episode_linkable}
			{#snippet ratingBar()}
				<span
					class="flex w-full items-center justify-center gap-1.5 text-sm font-semibold text-on-screen"
				>
					<svg
						aria-hidden="true"
						viewBox="0 0 16 16"
						class="size-3.5 text-on-screen-accent"
						fill="currentColor"
					>
						<path
							d="M8 1.5 10 5.6l4.5.7-3.25 3.15.77 4.45L8 11.8l-4.02 2.1.77-4.45L1.5 6.3 6 5.6z"
						/>
					</svg>
					<span class="sr-only">Your rating</span>
					<span class="tabular-nums">{item.value}/10</span>
				</span>
			{/snippet}
			<li>
				<PosterCard
					href={titlePath(item)}
					poster={item.poster_url}
					{label}
					bar={opensShow ? undefined : ratingBar}
					tooltip={item.kind === 'episode'
						? `${context} · ${label}${opensShow ? ' · Opens show' : ''}`
						: label}
				>
					<span
						class="block truncate text-[0.9375rem] leading-snug font-semibold text-ink group-hover/link:underline"
						>{label}</span
					>
					<span class="mt-0.5 block truncate text-xs text-muted">{context}</span>
					{#if opensShow}
						<span class="mt-0.5 block text-xs text-muted">Episode unavailable · Opens show</span>
					{/if}
					<time class="mt-0.5 block text-xs text-muted" datetime={item.rated_at}>
						Rated {formatDate(item.rated_at)}
					</time>
				</PosterCard>
				{#if opensShow}
					<div class="mt-2">
						<RatingButton kind="episode" tmdbId={item.tmdb_id} title={`${context} · ${label}`} />
					</div>
				{/if}
			</li>
		{/each}
	</ul>
{/if}

{#if data.offset > 0 || data.ratings.next_offset !== null}
	<nav aria-label="Ratings pages" class="mt-6 flex flex-wrap gap-2">
		{#if data.offset > 0}
			<a
				href={data.previousOffset === 0
					? resolve('/(app)/ratings')
					: resolve(`/(app)/ratings?offset=${data.previousOffset}`)}
				class={pageLink}>Previous page</a
			>
		{/if}
		{#if data.ratings.next_offset !== null}
			<a href={resolve(`/(app)/ratings?offset=${data.ratings.next_offset}`)} class={pageLink}>
				Next page
			</a>
		{/if}
	</nav>
{/if}
