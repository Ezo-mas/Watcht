<script lang="ts">
	import { markEpisode, markMovie, markShow } from '#lib/api/tracking.js';
	import type { MarkWhen, RatingKind } from '#lib/api/types.js';
	import { errorMessage, trackingMessages } from '#lib/errors.js';
	import { stripCheck, stripIcon } from '#lib/strip.js';
	import { toast } from '#lib/toast.svelte.js';
	import { useWatchlist, watchlistRevision } from '#lib/watchlist.svelte.js';
	import { releaseOption } from '#lib/when.js';
	import { addedMessage } from '#lib/watched.js';
	import WhenMenu from './WhenMenu.svelte';

	interface Props {
		kind: RatingKind;
		/** The movie's, show's, or episode's TMDB ID. */
		tmdbId: number;
		/** For its name and toasts ("The Matrix", "Breaking Bad S01E02"). */
		title: string;
		/** Release date (movie) or air date (episode), YYYY-MM-DD; "" when unknown. Shows use each episode's. */
		release: string;
		/** The check's id: the card actions dialog clicks it. */
		triggerId: string;
		/** After a movie is marked (the server took it off the watchlist). */
		onwatched?: () => void;
	}

	let { kind, tmdbId, title, release, triggerId, onwatched }: Props = $props();
	const watchlist = useWatchlist();
	let busy = $state(false);

	// A neutral "Mark as watched" check: cards that don't load their
	// watched state claim none (DESIGN.md, Poster cards).
	async function mark(when: MarkWhen) {
		if (busy) return;
		busy = true;
		const account = watchlist.generation;
		const requestedAt = watchlistRevision();
		try {
			if (kind === 'show') {
				const added = await markShow(tmdbId, when);
				if (account !== watchlist.generation) return;
				toast.show(
					added ? 'success' : 'info',
					`${title}: ${added ? addedMessage(added, true) : 'No new episodes were added.'}`
				);
				return;
			}
			const result =
				kind === 'movie' ? await markMovie(tmdbId, when) : await markEpisode(tmdbId, when);
			if (account !== watchlist.generation) return;
			if (kind === 'movie') {
				watchlist.movieMarked(tmdbId, account, requestedAt);
				onwatched?.();
			}
			toast.success(
				result.merged_into === null
					? `Marked ${title} watched.`
					: `${title} is already counted in your history.`
			);
		} catch (e) {
			if (account === watchlist.generation) toast.error(errorMessage(e, trackingMessages));
		} finally {
			busy = false;
		}
	}
</script>

<WhenMenu
	label="Mark {title} watched"
	title="Mark as watched"
	{triggerId}
	onmark={mark}
	working={busy}
	release={kind === 'show'
		? { label: 'Air dates', detail: "Each episode's own", enabled: true }
		: releaseOption(kind === 'movie' ? 'Release date' : 'Air date', release, new Date())}
	popup
	align="auto"
	class={stripCheck('none')}
>
	{#snippet trigger()}
		{#if busy}
			<span
				aria-hidden="true"
				class="size-3.5 animate-spin rounded-full border-2 border-current border-r-transparent"
			></span>
		{:else}
			<svg
				aria-hidden="true"
				viewBox="0 0 16 16"
				class={stripIcon}
				fill="none"
				stroke="currentColor"
				stroke-width="2"
				stroke-linecap="round"
				stroke-linejoin="round"><path d="m3 8 3 3 7-7" /></svg
			>
		{/if}
	{/snippet}
</WhenMenu>
