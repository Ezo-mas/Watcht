<script lang="ts">
	import { invalidate } from '$app/navigation';
	import { badgeView, type CommunityScore } from '#lib/card-rating.js';
	import { rateTitle } from '#lib/rate.js';
	import { ratingValues } from '#lib/rating-scale.js';
	import { ratingsListHere } from '#lib/ratings-list.svelte.js';
	import { useRatings, type RatingTarget } from '#lib/ratings.svelte.js';
	import { starAt } from '#lib/star-rating.js';
	import { toast } from '#lib/toast.svelte.js';
	import RatingDialog from './RatingDialog.svelte';
	import Tooltip from './Tooltip.svelte';

	interface Props {
		/** What it rates. */
		target: RatingTarget;
		/** The community score for the top slot (TMDB's today); none, or 0, leaves it out. */
		community?: CommunityScore;
		/** The quick stars on mouse hover; off while the watchlist is being reordered. */
		quick?: boolean;
	}

	let { target, community, quick = true }: Props = $props();
	const ratings = useRatings();
	// On the Ratings page, a change patches its list instead of reloading it.
	const list = ratingsListHere();
	const entry = $derived(ratings.entry(target.kind, target.tmdbId));
	const view = $derived(badgeView(entry, target.title, community));
	let button = $state<HTMLButtonElement>();
	let dialog = $state<RatingDialog>();
	let open = $state(false);
	let strip = $state<HTMLElement>();
	let hovered = $state(false);
	let preview = $state<number | null>(null);
	let timer: ReturnType<typeof setTimeout> | undefined;
	// What the badge's own slot shows: the star being pointed at, else your score.
	const shown = $derived(preview ?? view.yours ?? null);
	const showStrip = $derived(quick && hovered && !open && view.yours !== undefined);

	// Each card asks once (shared by kind and TMDB ID across the page), so
	// the badge can show whether you've rated it; the Ratings page fills
	// the state from its list instead.
	$effect(() => {
		void ratings.generation;
		const { kind, tmdbId } = target;
		const known = ratings.entry(kind, tmdbId);
		if (known.rating === undefined && !known.busy && !known.loadError) {
			void ratings.load(kind, tmdbId);
		}
	});

	$effect(() => () => clearTimeout(timer));

	// The quick stars are for a mouse: touch has no hover, and a tap on the
	// badge opens the menu. A short delay, so passing over a card doesn't flash them.
	function enter(event: PointerEvent) {
		if (event.pointerType !== 'mouse') return;
		clearTimeout(timer);
		timer = setTimeout(() => (hovered = true), 120);
	}

	function leave() {
		clearTimeout(timer);
		hovered = false;
		preview = null;
	}

	function point(event: PointerEvent) {
		if (strip && !entry.busy) preview = starAt(event.clientX, strip.getBoundingClientRect());
	}

	async function pick(event: MouseEvent) {
		if (!strip || entry.busy) return;
		const value = starAt(event.clientX, strip.getBoundingClientRect());
		if (value === view.yours) return;
		const result = await rateTitle(
			{ ratings, list, reload: () => invalidate('app:ratings') },
			target,
			value
		);
		if (result.type === 'failed') toast.error(result.message);
	}
</script>

{#snippet star(filled: boolean, size: string)}
	<svg
		aria-hidden="true"
		viewBox="0 0 16 16"
		class={[
			size,
			'shrink-0',
			filled ? 'fill-on-screen-rated text-on-screen-rated' : 'fill-none text-on-screen-muted'
		]}
		stroke="currentColor"
		stroke-width="1.5"
		stroke-linejoin="round"
		><path d="M8 1.5 10 5.6l4.5.7-3.25 3.15.77 4.45L8 11.8l-4.02 2.1.77-4.45L1.5 6.3 6 5.6z" /></svg
	>
{/snippet}

<!--
	The rating badge over the poster's top-right corner (DESIGN.md, Poster
	cards): the community score on top, your slot under it (a gold star
	and your score, or "Rate"). A click or tap opens your rating menu;
	hovering with a mouse shows ten quick stars under it, and a click on
	one saves that score. The stars are a mouse shortcut only (hidden from
	the keyboard and screen readers): the menu does the same from the badge.
-->
<div
	role="presentation"
	class="absolute top-1.5 right-1.5 z-10"
	onpointerenter={enter}
	onpointerleave={leave}
>
	<button
		bind:this={button}
		type="button"
		aria-label={view.name}
		aria-haspopup="dialog"
		aria-expanded={open}
		onclick={() => void dialog?.show()}
		class="relative flex min-w-10 flex-col rounded-lg border border-white/20 bg-screen/80 text-xs leading-none font-bold text-on-screen tabular-nums shadow-[0_2px_8px_rgb(0_0_0/0.35)] backdrop-blur-sm transition-colors before:absolute before:-inset-1.5 before:content-[''] hover:bg-screen focus-visible:outline-on-screen-accent aria-expanded:bg-screen"
	>
		{#if view.community}
			<span aria-hidden="true" data-community class="grid h-5 place-items-center px-1.5"
				>{view.community}</span
			>
		{/if}
		<span
			aria-hidden="true"
			data-yours
			class={[
				'flex h-5 items-center justify-center gap-0.5 px-1.5',
				view.community && 'border-t border-white/20'
			]}
		>
			{@render star(!!shown, 'size-2.5')}
			{#if shown}
				<span
					class={preview !== null && preview !== view.yours
						? 'text-on-screen'
						: 'text-on-screen-rated'}>{shown}</span
				>
			{:else if view.yours === null}
				<span class="text-[0.6875rem] font-semibold text-on-screen-muted">Rate</span>
			{/if}
		</span>
	</button>
	{#if showStrip}
		<!-- The padding bridges the gap, so moving down from the badge keeps the stars open. -->
		<div class="absolute top-full right-0 pt-1">
			<div
				class="rounded-full border border-white/20 bg-screen/85 px-2 shadow-[0_2px_8px_rgb(0_0_0/0.35)] backdrop-blur-sm"
			>
				<div
					bind:this={strip}
					aria-hidden="true"
					data-quick-stars
					onpointermove={point}
					onpointerleave={() => (preview = null)}
					onclick={pick}
					class={['flex h-7', entry.busy ? 'cursor-wait opacity-70' : 'cursor-pointer']}
				>
					{#each ratingValues as n (n)}
						<span
							class={[
								'grid w-3.5 place-items-center transition-transform duration-100',
								preview === n && 'scale-125'
							]}
						>
							{@render star(n <= (shown ?? 0), 'size-3')}
						</span>
					{/each}
				</div>
			</div>
		</div>
	{/if}
</div>
<Tooltip anchor={button}>
	{#each view.tip as line, i (i)}<span class="block whitespace-nowrap">{line}</span>{/each}
</Tooltip>
<RatingDialog bind:this={dialog} bind:open {...target} anchor={button} />
