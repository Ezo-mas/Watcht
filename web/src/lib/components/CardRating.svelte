<script lang="ts">
	import { badgeView, type CommunityScore } from '#lib/card-rating.js';
	import { useRatings, type RatingTarget } from '#lib/ratings.svelte.js';
	import RatingDialog from './RatingDialog.svelte';
	import Tooltip from './Tooltip.svelte';

	interface Props {
		/** What it rates. */
		target: RatingTarget;
		/** The community score for the top slot (TMDB's today); none, or 0, leaves it out. */
		community?: CommunityScore;
	}

	let { target, community }: Props = $props();
	const ratings = useRatings();
	const entry = $derived(ratings.entry(target.kind, target.tmdbId));
	const view = $derived(badgeView(entry, target.title, community));
	let button = $state<HTMLButtonElement>();
	let dialog = $state<RatingDialog>();
	let open = $state(false);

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
</script>

<!-- The community score sits above yours. The whole badge opens the picker. -->
<button
	bind:this={button}
	type="button"
	aria-label={view.name}
	aria-haspopup="dialog"
	aria-expanded={open}
	onclick={() => void dialog?.show()}
	class="group/rating absolute top-1.5 right-1.5 z-10 flex min-w-10 flex-col rounded-lg border border-white/20 bg-screen/80 text-xs leading-none font-bold text-on-screen tabular-nums shadow-[0_2px_8px_rgb(0_0_0/0.35)] backdrop-blur-sm transition-colors before:absolute before:-inset-1.5 before:content-[''] hover:bg-screen focus-visible:outline-on-screen-accent aria-expanded:bg-screen"
>
	{#if view.community}
		<span aria-hidden="true" data-community class="grid h-5 place-items-center px-1.5"
			>{view.community}</span
		>
	{/if}
	{#if typeof view.yours === 'number'}
		<span
			aria-hidden="true"
			data-yours
			class={[
				'grid h-5 place-items-center px-1.5 text-on-screen-rated',
				view.community && 'border-t border-white/20'
			]}>{view.yours}</span
		>
	{:else if view.yours === null && view.community}
		<span
			aria-hidden="true"
			class="grid grid-rows-[0fr] transition-[grid-template-rows] duration-150 group-hover/rating:grid-rows-[1fr] group-focus-visible/rating:grid-rows-[1fr] group-focus-visible/rating:transition-none group-aria-expanded/rating:grid-rows-[1fr] group-aria-expanded/rating:transition-none motion-reduce:transition-none"
		>
			<span class="overflow-hidden">
				<span
					data-yours
					class="grid h-5 place-items-center border-t border-white/20 px-1.5 text-[0.6875rem] font-semibold text-on-screen-muted"
					>Rate</span
				>
			</span>
		</span>
	{:else if !view.community}
		<span
			aria-hidden="true"
			data-yours
			class="grid h-5 place-items-center px-1.5 text-[0.6875rem] font-semibold text-on-screen-muted"
			>{view.failed ? '–' : 'Rate'}</span
		>
	{/if}
</button>
<Tooltip anchor={button}>
	{#each view.tip as line, i (i)}<span class="block whitespace-nowrap">{line}</span>{/each}
</Tooltip>
<RatingDialog bind:this={dialog} bind:open {...target} anchor={button} />
