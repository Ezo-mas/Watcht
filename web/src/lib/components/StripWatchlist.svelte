<script lang="ts">
	import { tick } from 'svelte';
	import { stripIcon, stripSquare } from '#lib/strip.js';
	import type { WatchlistKind } from '#lib/api/types.js';
	import { useWatchlist } from '#lib/watchlist.svelte.js';
	import WatchlistButton from './WatchlistButton.svelte';
	import ListChooser from './ListChooser.svelte';
	import Tooltip from './Tooltip.svelte';

	interface Props {
		/** What it would add, for its name ("S01E02", "Season 1"); empty for the card's own title. */
		what?: string;
		target?: { kind: WatchlistKind; tmdbId: number; title: string };
		onremoved?: () => void;
	}

	let { what = '', target, onremoved }: Props = $props();
	const watchlist = useWatchlist();
	// Once the title is saved the bookmark goes; the list button, blue now,
	// says where it is and removes it.
	const listed = $derived.by(() => {
		if (!target) return false;
		const entry = watchlist.entry(target.kind, target.tmdbId);
		return entry.ready && entry.item !== null;
	});
	let chooser = $state<ListChooser>();
	let placeholder = $state<HTMLButtonElement>();

	// The bookmark that had focus has just gone: focus the list button
	// beside it, unless focus has moved somewhere on purpose meanwhile.
	async function added() {
		await tick();
		if (!document.activeElement || document.activeElement === document.body) chooser?.focus();
	}

	const label = $derived(
		what
			? `Add ${what} to watchlist (coming in a later update)`
			: 'Add to watchlist (coming in a later update)'
	);
</script>

<!--
	The watchlist actions on a card's bar: the list button, then the
	bookmark while the title isn't saved (after Trakt's bar). Season and
	episode cards keep an inert placeholder until those can be listed
	(DESIGN.md, Placeholders).
-->
{#if target}
	<ListChooser bind:this={chooser} {...target} compact {onremoved} />
	{#if !listed}
		<WatchlistButton {...target} compact {onremoved} onadded={added} />
	{/if}
{:else}
	<button
		bind:this={placeholder}
		type="button"
		aria-disabled="true"
		aria-label={label}
		class={[stripSquare, 'cursor-not-allowed text-on-screen-muted/40']}
	>
		<svg
			aria-hidden="true"
			viewBox="0 0 16 16"
			class={stripIcon}
			fill="none"
			stroke="currentColor"
			stroke-width="1.8"
			stroke-linecap="round"
			><path d="M6 4h7.5M6 8h7.5M6 12h7.5M2.5 4h.01M2.5 8h.01M2.5 12h.01" /></svg
		>
	</button>
	<Tooltip anchor={placeholder} text="Add to watchlist: coming in a later update" />
{/if}
