<script lang="ts">
	import { markMovie, markShow } from '#lib/api/tracking.js';
	import type { MarkWhen, WatchlistItem } from '#lib/api/types.js';
	import { errorMessage, trackingMessages } from '#lib/errors.js';
	import { stripCheck } from '#lib/strip.js';
	import { toast } from '#lib/toast.svelte.js';
	import { useWatchlist, watchlistRevision } from '#lib/watchlist.svelte.js';
	import { releaseOption } from '#lib/when.js';
	import { addedMessage } from '#lib/watched.js';
	import WhenMenu from './WhenMenu.svelte';

	let { item, onwatched }: { item: WatchlistItem; onwatched: () => void } = $props();
	const watchlist = useWatchlist();
	let busy = $state(false);
	async function mark(when: MarkWhen) {
		if (busy) return;
		busy = true;
		const account = watchlist.generation;
		const requestedAt = watchlistRevision();
		try {
			if (item.kind === 'movie') {
				const result = await markMovie(item.tmdb_id, when);
				if (account !== watchlist.generation) return;
				watchlist.movieMarked(item.tmdb_id, account, requestedAt);
				onwatched();
				toast.success(
					result.merged_into === null
						? `Marked ${item.title} watched.`
						: `${item.title} is already counted in your history.`
				);
			} else {
				const added = await markShow(item.tmdb_id, when);
				if (account !== watchlist.generation) return;
				toast.show(
					added ? 'success' : 'info',
					`${item.title}: ${added ? addedMessage(added, true) : 'No new episodes were added.'}`
				);
			}
		} catch (e) {
			if (account === watchlist.generation) toast.error(errorMessage(e, trackingMessages));
		} finally {
			busy = false;
		}
	}
</script>

<WhenMenu
	label="Mark {item.title} watched"
	title="Mark as watched"
	triggerId="mark-listed-{item.id}"
	onmark={mark}
	working={busy}
	release={item.kind === 'movie'
		? releaseOption('Release date', item.release_date, new Date())
		: { label: 'Air dates', detail: "Each episode's own", enabled: true }}
	popup
	align="auto"
	class={stripCheck('none')}
>
	{#snippet trigger()}
		<svg
			aria-hidden="true"
			viewBox="0 0 16 16"
			class="size-4"
			fill="none"
			stroke="currentColor"
			stroke-width="2"
			stroke-linecap="round"
			stroke-linejoin="round"><path d="m3 8 3 3 7-7" /></svg
		>
	{/snippet}
</WhenMenu>
