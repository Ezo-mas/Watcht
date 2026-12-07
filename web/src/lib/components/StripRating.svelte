<script lang="ts">
	import { useRatings, type RatingTarget } from '#lib/ratings.svelte.js';
	import { stripRow } from '#lib/strip.js';
	import RatingDialog from './RatingDialog.svelte';
	import Tooltip from './Tooltip.svelte';

	interface Props {
		/** TMDB's score as a percentage ("67%", tmdbPercent); "" when it has none. */
		rating: string;
		/** What the star rates; it opens your rating for it. */
		target: RatingTarget;
		/** Leaves room for the watchlist's three phone controls without shrinking their tap targets. */
		dense?: boolean;
	}

	let { rating, target, dense = false }: Props = $props();
	const ratings = useRatings();
	const entry = $derived(ratings.entry(target.kind, target.tmdbId));
	const yours = $derived(
		entry.rating !== undefined && !entry.loadError ? (entry.rating?.value ?? null) : undefined
	);
	let button = $state<HTMLButtonElement>();
	let dialog = $state<RatingDialog>();
	let open = $state(false);

	// Each card asks once (shared by kind and TMDB ID across the page), so
	// the star can show whether you've rated it; the Ratings page fills
	// the state from its list instead.
	$effect(() => {
		void ratings.generation;
		const { kind, tmdbId } = target;
		const known = ratings.entry(kind, tmdbId);
		if (known.rating === undefined && !known.busy && !known.loadError) {
			void ratings.load(kind, tmdbId);
		}
	});

	const name = $derived(
		[
			rating && `TMDB rating ${rating}.`,
			yours
				? `Your rating: ${yours} out of 10. Change your rating of ${target.title}`
				: yours === null
					? `Rate ${target.title}`
					: `Your rating of ${target.title}`
		]
			.filter(Boolean)
			.join(' ')
	);
	const tip = $derived(
		yours ? `Your rating: ${yours}` : yours === null ? 'Rate it' : 'Your rating'
	);
</script>

<!--
	TMDB's score at the bar's right end, as a button that opens your rating
	(DESIGN.md, Poster cards). The star is an outline until you've rated the
	title, then filled gold; the number stays TMDB's.
-->
<button
	bind:this={button}
	type="button"
	aria-label={name}
	aria-haspopup="dialog"
	aria-expanded={open}
	onclick={() => void dialog?.show()}
	class={[
		stripRow,
		'ml-auto min-w-10 justify-center gap-1 text-xs font-semibold text-on-screen tabular-nums transition-colors hover:bg-on-screen/10 aria-expanded:bg-on-screen/15 sm:min-w-8',
		rating ? (dense ? 'px-1.5 sm:px-2' : 'px-2') : 'px-0'
	]}
>
	<svg
		aria-hidden="true"
		viewBox="0 0 16 16"
		class={[
			'size-3.5 shrink-0',
			yours ? 'fill-on-screen-rated text-on-screen-rated' : 'fill-none text-on-screen-muted'
		]}
		stroke="currentColor"
		stroke-width="1.5"
		stroke-linejoin="round"
		><path d="M8 1.5 10 5.6l4.5.7-3.25 3.15.77 4.45L8 11.8l-4.02 2.1.77-4.45L1.5 6.3 6 5.6z" /></svg
	>
	{#if rating}<span aria-hidden="true">{rating}</span>{/if}
</button>
<Tooltip anchor={button} text={tip} />
<RatingDialog bind:this={dialog} bind:open {...target} anchor={button} />
