<script lang="ts">
	import { invalidate } from '$app/navigation';
	import { tick, untrack } from 'svelte';
	import { errorMessage } from '#lib/errors.js';
	import { formatDate } from '#lib/format.js';
	import { ratingWord } from '#lib/rating-scale.js';
	import { ratingChanged, ratingsListHere } from '#lib/ratings-list.svelte.js';
	import { useRatings, type RatingTarget } from '#lib/ratings.svelte.js';
	import { toast } from '#lib/toast.svelte.js';
	import InlineConfirm from './InlineConfirm.svelte';
	import MenuPopover, { menuItem, trashIcon } from './MenuPopover.svelte';
	import StarRating from './StarRating.svelte';
	import Tooltip from './Tooltip.svelte';

	interface Props extends RatingTarget {
		/**
		 * band: in the title hero's ratings band, beside TMDB's score (reads
		 * the rating again on each page). menu: inside a card's rating menu
		 * (uses what's already known).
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
	let removeButton = $state<HTMLButtonElement>();
	let removeMenu = $state<MenuPopover>();
	let removeOpen = $state(false);
	let confirming = $state(false);
	let problem = $state('');

	$effect(() => {
		void ratings.generation;
		const target = { kind, tmdbId };
		untrack(() => {
			removeMenu?.close();
			confirming = false;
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

	function askRemove() {
		if (entry.busy || !entry.rating) return;
		problem = '';
		if (variant === 'menu') confirming = true;
		else removeButton?.click();
	}

	async function cancelRemove() {
		confirming = false;
		problem = '';
		if (variant === 'band') {
			removeMenu?.close();
			return;
		}
		await tick();
		focus();
	}

	async function save(value: number | null) {
		if (entry.busy || !ready) return;
		if (value !== null && entry.rating?.value === value) {
			preview = null;
			ondone?.();
			return;
		}
		const account = ratings.generation;
		const target = { kind, tmdbId, title };
		const stillHere = () =>
			account === ratings.generation && target.kind === kind && target.tmdbId === tmdbId;
		problem = '';
		try {
			if (!(await ratings.save(target.kind, target.tmdbId, value))) return;
		} catch (e) {
			if (account !== ratings.generation) return;
			const message = errorMessage(e);
			// In a menu or a confirm, the error stays there; otherwise it's a toast.
			if (stillHere() && (variant === 'menu' || removeOpen)) problem = message;
			else toast.error(message);
			return;
		}
		if (account !== ratings.generation) return;
		if (stillHere()) {
			preview = null;
			confirming = false;
			if (value === null && variant === 'band') {
				removeMenu?.close();
				await tick();
				focus();
			}
			ondone?.();
		}
		toast.success(
			value === null
				? `Removed your rating for ${target.title}.`
				: `Rated ${target.title} ${value}/10.`
		);
		const now = value === null ? null : (ratings.entry(target.kind, target.tmdbId).rating ?? null);
		await ratingChanged(list, target.kind, target.tmdbId, now, () => invalidate('app:ratings'));
	}
</script>

{#snippet readout(big: boolean)}
	<!-- What the stars show, in words; the slider's value text says it to screen readers. -->
	<span aria-hidden="true" class="flex min-w-0 items-baseline gap-1.5 whitespace-nowrap">
		{#if !ready}
			<span class={variant === 'band' ? 'text-sm text-on-screen-muted' : 'text-sm text-muted'}
				>{entry.loadError ? "Couldn't load your rating" : 'Loading…'}</span
			>
		{:else if shown}
			<span
				class={[
					'leading-none font-bold tabular-nums',
					big ? 'text-2xl' : 'text-xl',
					// Gold once saved; a pick not saved yet is plain text.
					pending
						? variant === 'band'
							? 'text-on-screen'
							: 'text-ink'
						: variant === 'band'
							? 'text-on-screen-rated'
							: 'text-rated'
				]}>{shown}</span
			>
			<span class={['text-sm', variant === 'band' ? 'text-on-screen-muted' : 'text-muted']}
				>{ratingWord(shown)}</span
			>
		{:else}
			<span class={['text-sm', variant === 'band' ? 'text-on-screen-muted' : 'text-muted']}
				>{variant === 'band' ? 'Rate it' : 'Not rated yet'}</span
			>
		{/if}
	</span>
{/snippet}

{#if variant === 'band'}
	<!--
		Your rating in the hero's band, after the sources' scores: a "You"
		mark like their marks, the stars, the score in words, and × to
		remove it (with a confirm). Results are toasts. On phones, where the
		hero's column is narrow, the stars take a line of their own under the
		mark and the score.
	-->
	<div role="group" aria-label="Your rating" class="flex flex-wrap items-center gap-x-3 gap-y-0">
		<span
			aria-hidden="true"
			class="inline-block rounded-full border-[1.5px] border-on-screen-rated px-1 py-px text-[0.5625rem] leading-none font-extrabold tracking-wide text-on-screen-rated"
			>YOU</span
		>
		<span class="max-sm:order-last max-sm:basis-full">
			<StarRating
				bind:this={stars}
				bind:preview
				value={saved}
				label="Your rating for {title}"
				tone="screen"
				size="band"
				busy={entry.busy && ready}
				disabled={!ready}
				describedby={entry.loadError ? `${id}-error` : undefined}
				oncommit={(value) => void save(value)}
				onremove={askRemove}
			/>
		</span>
		<span class="flex min-h-10 items-center gap-1 sm:min-h-8">
			{@render readout(false)}
			{#if entry.loadError}
				<span id="{id}-error" class="sr-only">{entry.loadError}</span>
				<button
					type="button"
					onclick={() => void ratings.load(kind, tmdbId)}
					class="ml-1 rounded-md px-2 py-1 text-sm font-medium text-on-screen underline-offset-2 hover:underline focus-visible:outline-on-screen-accent"
					>Try again</button
				>
			{:else if ready && entry.rating}
				<button
					bind:this={removeButton}
					type="button"
					popovertarget="{id}-remove"
					aria-haspopup="dialog"
					aria-expanded={removeOpen}
					aria-label="Remove your rating for {title}"
					class="grid size-10 place-items-center rounded-md text-on-screen-muted transition-colors hover:bg-on-screen/10 hover:text-on-screen focus-visible:-outline-offset-4 focus-visible:outline-on-screen-accent aria-expanded:bg-on-screen/15 sm:size-8"
				>
					<svg
						aria-hidden="true"
						viewBox="0 0 16 16"
						class="size-3.5"
						fill="none"
						stroke="currentColor"
						stroke-width="2"
						stroke-linecap="round"><path d="M4 4l8 8M12 4l-8 8" /></svg
					>
				</button>
				<Tooltip anchor={removeButton} text="Remove rating" />
			{/if}
		</span>
	</div>
	<!-- Only while there's a rating to remove (and until its confirm has closed). -->
	{#if entry.rating || removeOpen}
		<MenuPopover
			bind:this={removeMenu}
			bind:open={removeOpen}
			id="{id}-remove"
			label="Remove your rating for {title}"
			anchor={removeButton}
			onchange={(open) => {
				// The question first, as InlineConfirm intends: a second Enter can't remove.
				// (after the menu focuses itself, which runs right after this).
				if (open)
					queueMicrotask(() =>
						removeMenu?.element()?.querySelector<HTMLElement>('[role="group"]')?.focus()
					);
				else problem = '';
			}}
			class="w-72"
		>
			{#if removeOpen}
				<InlineConfirm
					confirmLabel="Remove rating"
					busy={entry.busy}
					error={problem}
					onconfirm={() => void save(null)}
					oncancel={cancelRemove}
					class="m-2"
				>
					Remove your {entry.rating?.value}/10 for <strong class="font-semibold">{title}</strong>?
				</InlineConfirm>
			{/if}
		</MenuPopover>
	{/if}
{:else}
	<!-- In a card's rating menu: bigger stars, the score in words, the date, and removal. -->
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
			onremove={askRemove}
		/>
		<div class="mt-1 flex min-h-8 items-center">{@render readout(true)}</div>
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
			{#if confirming}
				<InlineConfirm
					confirmLabel="Remove rating"
					busy={entry.busy}
					error={problem}
					onconfirm={() => void save(null)}
					oncancel={cancelRemove}
					class="m-2"
				>
					Remove your {entry.rating.value}/10 for <strong class="font-semibold">{title}</strong>?
				</InlineConfirm>
			{:else}
				<p class="px-3 pt-1 text-xs text-muted tabular-nums">
					Rated <time datetime={entry.rating.rated_at}>{formatDate(entry.rating.rated_at)}</time>
				</p>
				<button
					type="button"
					aria-disabled={entry.busy || undefined}
					onclick={askRemove}
					class={[menuItem, 'text-danger hover:bg-danger/10']}
				>
					{@render trashIcon()}
					Remove rating
				</button>
			{/if}
		</div>
	{/if}
	{#if problem && !confirming}
		<p role="alert" class="mx-3 mb-3 text-xs text-danger">{problem}</p>
	{/if}
{/if}
