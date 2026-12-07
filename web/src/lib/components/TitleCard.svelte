<script lang="ts">
	import type { ResolvedPathname } from '$app/types';
	import type { Snippet } from 'svelte';
	import type { WatchlistKind } from '#lib/api/types.js';
	import type { CardTitle } from '#lib/title-card.js';
	import Button from './Button.svelte';
	import CardMark from './CardMark.svelte';
	import ListChooser from './ListChooser.svelte';
	import PosterCard from './PosterCard.svelte';
	import StripWatchlist from './StripWatchlist.svelte';
	import WatchlistButton from './WatchlistButton.svelte';

	interface Props {
		/** Where the card leads (a resolve() result). */
		href: ResolvedPathname;
		poster: string;
		/** The poster placeholder's and the actions dialog's title. */
		label: string;
		tooltip?: string;
		linkId?: string;
		/** The source chip ("Plex"); history only. */
		corner?: string;
		/** What the card is: it's marked and rated. */
		title: CardTitle;
		/** What its watchlist buttons save: the title itself, or an episode's show. */
		listed: { kind: WatchlistKind; tmdbId: number; title: string };
		/** The check's id, so the actions dialog can open it. */
		checkId: string;
		/**
		 * A check that knows the watched state (history's WatchedCheck, with
		 * `checkId` as its button id); without it, the neutral Mark as
		 * watched check (CardMark).
		 */
		check?: Snippet;
		/** The actions dialog's row for the check ("Watch history actions"); "Mark as watched" by default. */
		checkAction?: string;
		/** After a movie is marked watched from the neutral check. */
		onwatched?: () => void;
		/** After the title leaves the watchlist from the list chooser. */
		onunlisted?: () => void;
		/** The badge's quick stars; off while the watchlist is being reordered. */
		quick?: boolean;
		/** More controls over the poster (the watchlist's note button). */
		overlay?: Snippet;
		/** The caption, inside the link. */
		children: Snippet;
	}

	let {
		href,
		poster,
		label,
		tooltip,
		linkId,
		corner,
		title,
		listed,
		checkId,
		check,
		checkAction,
		onwatched,
		onunlisted,
		quick = true,
		overlay,
		children
	}: Props = $props();

	const rateTarget = $derived({
		kind: title.kind,
		tmdbId: title.tmdbId,
		title: title.name
	});
</script>

<!--
	The one card for a title (DESIGN.md, Poster cards): the poster with the
	rating badge in its top-right corner, the bar with the watched check
	and the watchlist buttons, and the caption. History, the watchlist,
	and the Ratings page all use it, so every card has the same actions;
	the long-press dialog on touch repeats them.
-->
<PosterCard
	{href}
	{poster}
	{label}
	{tooltip}
	{linkId}
	{corner}
	rating={{
		target: rateTarget,
		community: { value: title.community, source: 'TMDB' },
		quick
	}}
	{overlay}
>
	{@render children()}
	{#snippet bar()}
		{#if check}
			{@render check()}
		{:else}
			<CardMark
				kind={title.kind}
				tmdbId={title.tmdbId}
				title={title.name}
				release={title.release}
				triggerId={checkId}
				{onwatched}
			/>
		{/if}
		<StripWatchlist target={listed} onremoved={onunlisted} />
	{/snippet}
	{#snippet actions(close)}
		<Button
			variant="quiet"
			class="h-10"
			onclick={() => {
				close();
				document.getElementById(checkId)?.click();
			}}>{checkAction ?? 'Mark as watched'}</Button
		>
		<WatchlistButton {...listed} onremoved={onunlisted} />
		<ListChooser {...listed} onremoved={onunlisted} />
	{/snippet}
</PosterCard>
