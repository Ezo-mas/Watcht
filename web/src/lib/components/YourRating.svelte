<script lang="ts">
	import { invalidate } from '$app/navigation';
	import { untrack } from 'svelte';
	import { formatDate } from '#lib/format.js';
	import { rateTitle } from '#lib/rate.js';
	import { ratingWord } from '#lib/rating-scale.js';
	import { ratingsListHere } from '#lib/ratings-list.svelte.js';
	import { useRatings, type RatingTarget } from '#lib/ratings.svelte.js';
	import { toast } from '#lib/toast.svelte.js';
	import MenuPopover, { menuItem, trashIcon } from './MenuPopover.svelte';
	import StarRating from './StarRating.svelte';

	interface Props extends RatingTarget {
		/**
		 * band: in the title hero's ratings band, a compact button that opens
		 * the stars in a popover above it (reads the rating again on each
		 * page). menu: the stars inside a card's rating menu (uses what's
		 * already known).
		 */
		variant?: 'band' | 'menu';
		/** After a save or removal (or picking the same score): the menu closes. */
		ondone?: () => void;
	}

	let { kind, tmdbId, title, variant = 'band', ondone }: Props = $props();
	const ratings = useRatings();
	// On the Ratings page, a change patches its list instead of reloading it.
	const list = ratingsListHere();
	const entry = $derived(ratings.entry(kind, tmdbId));
	const id = $props.id();
	const ready = $derived(entry.rating !== undefined && !entry.loadError);
	const saved = $derived(ready ? (entry.rating?.value ?? null) : null);
	let preview = $state<number | null>(null);
	const shown = $derived(preview ?? saved);
	const pending = $derived(preview !== null && preview !== saved);
	let stars = $state<StarRating>();
	let trigger = $state<HTMLButtonElement>();
	let picker = $state<MenuPopover>();
	let pickerOpen = $state(false);
	let problem = $state('');

	$effect(() => {
		void ratings.generation;
		const target = { kind, tmdbId };
		untrack(() => {
			picker?.close();
			preview = null;
			const known = ratings.entry(target.kind, target.tmdbId);
			if (variant === 'band' || (known.rating === undefined && !known.busy)) {
				void ratings.load(target.kind, target.tmdbId);
			}
		});
	});

	/** Focuses the stars (the rating menu does as it opens). */
	export function focus() {
		stars?.focus();
	}

	function done() {
		picker?.close();
		ondone?.();
	}

	// Removing takes effect at once, with no confirm: its toast has Undo
	// (maintainer decision, 2026-12-07).
	async function save(value: number | null) {
		if (entry.busy || !ready) return;
		if (value === null && !entry.rating) return;
		if (value !== null && entry.rating?.value === value) {
			preview = null;
			done();
			return;
		}
		const target = { kind, tmdbId, title };
		problem = '';
		const stillHere = () => target.kind === kind && target.tmdbId === tmdbId;
		const result = await rateTitle(
			{ ratings, list, reload: () => invalidate('app:ratings') },
			target,
			value,
			// Closes the menu before the Ratings page takes the card out.
			() => {
				if (!stillHere()) return;
				preview = null;
				done();
			}
		);
		if (result.type === 'failed') {
			// In an open menu or picker the error stays there; otherwise it's a toast.
			if (stillHere() && (variant === 'menu' || pickerOpen)) problem = result.message;
			else toast.error(result.message);
		}
	}
</script>

{#snippet starIcon(filled: boolean)}
	<svg
		aria-hidden="true"
		viewBox="0 0 16 16"
		class={[
			'size-4 shrink-0',
			filled ? 'fill-on-screen-rated text-on-screen-rated' : 'fill-none text-on-screen-muted'
		]}
		stroke="currentColor"
		stroke-width="1.4"
		stroke-linejoin="round"
		><path d="M8 1.5 10 5.6l4.5.7-3.25 3.15.77 4.45L8 11.8l-4.02 2.1.77-4.45L1.5 6.3 6 5.6z" /></svg
	>
{/snippet}

{#snippet body()}
	<!-- The stars, the score in words, the date, and removal: a card's rating menu and the band's picker. -->
	<div class="px-3 pt-1 pb-3">
		<StarRating
			bind:this={stars}
			bind:preview
			value={saved}
			label="Your rating for {title}"
			tone="surface"
			size="menu"
			busy={entry.busy && ready}
			disabled={!ready}
			describedby={entry.loadError ? `${id}-error` : undefined}
			oncommit={(value) => void save(value)}
			onremove={() => void save(null)}
		/>
		<!-- What the stars show, in words; the slider's value text says it to screen readers. -->
		<div aria-hidden="true" class="mt-1 flex min-h-8 items-center">
			<span class="flex min-w-0 items-baseline gap-1.5 whitespace-nowrap">
				{#if !ready}
					<span class="text-sm text-muted"
						>{entry.loadError ? "Couldn't load your rating" : 'Loading…'}</span
					>
				{:else if shown}
					<!-- Gold once saved; a pick not saved yet is plain text. -->
					<span
						class={[
							'text-2xl leading-none font-bold tabular-nums',
							pending ? 'text-ink' : 'text-rated'
						]}>{shown}</span
					>
					<span class="text-sm text-muted">{ratingWord(shown)}</span>
				{:else}
					<span class="text-sm text-muted">Not rated yet</span>
				{/if}
			</span>
		</div>
		{#if entry.loadError}
			<p id="{id}-error" class="mt-1 text-xs text-danger">{entry.loadError}</p>
		{/if}
	</div>
	{#if entry.loadError}
		<div class="border-t border-line py-1">
			<button
				type="button"
				onclick={() => void ratings.load(kind, tmdbId)}
				class={[menuItem, 'hover:bg-raised']}>Try again</button
			>
		</div>
	{:else if entry.rating}
		<div class="border-t border-line py-1">
			<p class="px-3 pt-1 text-xs text-muted tabular-nums">
				Rated <time datetime={entry.rating.rated_at}>{formatDate(entry.rating.rated_at)}</time>
			</p>
			<button
				type="button"
				data-item
				aria-disabled={entry.busy || undefined}
				onclick={() => void save(null)}
				class={[menuItem, 'text-danger hover:bg-danger/10']}
			>
				{@render trashIcon()}
				Remove rating
			</button>
		</div>
	{/if}
	{#if problem}
		<p role="alert" class="mx-3 mb-3 text-xs text-danger">{problem}</p>
	{/if}
{/snippet}

{#if variant === 'band'}
	<!--
		Your rating in the hero's band, after the sources' scores: a "You"
		mark like their marks, then one compact button ("★ 8 Great", or
		"Rate"). It opens the stars in a small popover above it, so the band
		stays one quiet line (maintainer decision, 2026-12-07). Results are
		toasts.
	-->
	<div role="group" aria-label="Your rating" class="flex items-center gap-2.5">
		<span
			aria-hidden="true"
			class="inline-block rounded-full border-[1.5px] border-on-screen-rated px-1 py-px text-[0.5625rem] leading-none font-extrabold tracking-wide text-on-screen-rated"
			>YOU</span
		>
		<button
			bind:this={trigger}
			type="button"
			popovertarget="{id}-picker"
			aria-haspopup="dialog"
			aria-expanded={pickerOpen}
			aria-label={!ready
				? `Your rating for ${title}`
				: saved
					? `Your rating: ${saved} out of 10, ${ratingWord(saved)}. Change your rating of ${title}`
					: `Rate ${title}`}
			aria-describedby={entry.loadError ? `${id}-band-error` : undefined}
			class="inline-flex h-10 items-center gap-1.5 rounded-full border border-on-screen/25 px-3 whitespace-nowrap text-on-screen transition-colors hover:border-on-screen/50 hover:bg-on-screen/10 focus-visible:outline-on-screen-accent aria-expanded:bg-on-screen/15"
		>
			{@render starIcon(!!saved)}
			<span aria-hidden="true" class="flex items-baseline gap-1.5">
				{#if !ready}
					<span class="text-sm text-on-screen-muted"
						>{entry.loadError ? "Couldn't load" : 'Loading…'}</span
					>
				{:else if saved}
					<span class="text-xl leading-none font-bold text-on-screen-rated tabular-nums"
						>{saved}</span
					>
					<span class="text-sm text-on-screen-muted">{ratingWord(saved)}</span>
				{:else}
					<span class="text-sm font-semibold">Rate</span>
				{/if}
			</span>
		</button>
		{#if entry.loadError}
			<span id="{id}-band-error" class="sr-only">{entry.loadError}</span>
			<button
				type="button"
				onclick={() => void ratings.load(kind, tmdbId)}
				class="rounded-md px-2 py-1 text-sm font-medium text-on-screen underline-offset-2 hover:underline focus-visible:outline-on-screen-accent"
				>Try again</button
			>
		{/if}
	</div>
	<MenuPopover
		bind:this={picker}
		bind:open={pickerOpen}
		id="{id}-picker"
		label="Your rating for {title}"
		anchor={trigger}
		prefer="above"
		onchange={(open) => {
			// The stars first, so the arrows and Enter work at once (after
			// the menu focuses itself, which runs right after this).
			if (open) queueMicrotask(() => stars?.focus());
			else {
				problem = '';
				preview = null;
			}
		}}
		class="w-76"
	>
		{@render body()}
	</MenuPopover>
{:else}
	{@render body()}
{/if}
