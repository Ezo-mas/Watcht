<script lang="ts">
	import { isRatingValue, ratingSpoken, ratingValues } from '#lib/rating-scale.js';
	import { starAt, starKey, starPress, starReleaseInside, starValueNow } from '#lib/star-rating.js';

	interface Props {
		/** The saved score, 1 to 10; null when not rated. */
		value: number | null;
		/** The slider's name ("Your rating for The Matrix"). */
		label: string;
		/**
		 * The score being pointed at or picked with the keys, not saved yet;
		 * null when nothing is. Bind it to show its word beside the stars.
		 */
		preview?: number | null;
		/** screen: on the dark hero (and the strip); surface: in a menu. */
		tone?: 'screen' | 'surface';
		/** band: 20–22 px stars in the hero's band; menu: 24 px in the rating menu. */
		size?: 'band' | 'menu';
		/** A save is running: input is ignored. */
		busy?: boolean;
		/** Not usable yet (the rating is loading or failed): shown faded, not focusable. */
		disabled?: boolean;
		/** Extra description ids (an error, a hint). */
		describedby?: string;
		/** Saves a score: a click or tap on a star, or Enter or Space. */
		oncommit: (value: number) => void;
		/** Delete or Backspace with a saved score: asks to remove it. */
		onremove?: () => void;
	}

	let {
		value,
		label,
		preview = $bindable(null),
		tone = 'screen',
		size = 'band',
		busy = false,
		disabled = false,
		describedby,
		oncommit,
		onremove
	}: Props = $props();

	const id = $props.id();
	let slider = $state<HTMLElement>();
	// A press in progress (the pointer is captured until it lifts): the
	// score follows it, and what the release does (starPress) was decided
	// when it went down.
	let pressed = false;
	let press: 'commit' | 'preview' = 'preview';
	// The pointer that has moved over the stars since it last left them.
	let movedOver: number | null = null;

	const shown = $derived(preview ?? value ?? 0);
	const pending = $derived(preview !== null && preview !== value);
	const valueText = $derived(
		shown === 0
			? 'Not rated'
			: pending
				? `${ratingSpoken(shown)}, not saved yet`
				: ratingSpoken(shown)
	);

	/** Moves keyboard focus to the stars (the rating menu does on open). */
	export function focus() {
		slider?.focus();
	}

	/** The score under a pointer (starAt): the stars split the width into ten equal cells. */
	function valueAt(clientX: number): number {
		return slider ? starAt(clientX, slider.getBoundingClientRect()) : 1;
	}

	function onpointermove(event: PointerEvent) {
		if (!pressed) movedOver = event.pointerId;
		if (busy || disabled) return;
		// A mouse previews on hover; touch and pen only while pressed.
		if (event.pointerType === 'mouse' || pressed) preview = valueAt(event.clientX);
	}

	function onpointerdown(event: PointerEvent) {
		if (busy || disabled || event.button !== 0) return;
		pressed = true;
		press = starPress(event.pointerType, movedOver === event.pointerId);
		preview = valueAt(event.clientX);
		// Every pointer type, so a release off the stars still ends the press here.
		slider?.setPointerCapture?.(event.pointerId);
	}

	function onpointerup(event: PointerEvent) {
		if (!pressed) return;
		pressed = false;
		if (busy || disabled) return;
		if (!slider || !starReleaseInside(event.clientY, slider.getBoundingClientRect())) {
			// Released above or below the stars: nothing picked.
			preview = null;
			return;
		}
		const picked = valueAt(event.clientX);
		if (press === 'preview') {
			// Shown, not saved: Enter, or a click after moving the pointer, saves it.
			preview = picked;
			return;
		}
		preview = event.pointerType === 'mouse' ? picked : null;
		oncommit(picked);
	}

	function onpointerleave(event: PointerEvent) {
		if (movedOver === event.pointerId) movedOver = null;
		if (event.pointerType === 'mouse' && !pressed) preview = null;
	}

	function onpointercancel() {
		pressed = false;
		preview = null;
	}

	function onkeydown(event: KeyboardEvent) {
		if (disabled) return;
		const action = starKey(
			event.key,
			{ value, preview },
			{ alt: event.altKey, ctrl: event.ctrlKey, meta: event.metaKey },
			!!onremove
		);
		// Space would scroll the page; Enter would click something behind.
		if (event.key === ' ' || event.key === 'Enter') event.preventDefault();
		if (!action) return;
		event.preventDefault();
		switch (action.type) {
			case 'preview':
				if (!busy) preview = action.value;
				return;
			case 'commit':
				if (!busy && isRatingValue(action.value)) oncommit(action.value);
				return;
			case 'remove':
				if (!busy) onremove?.();
				return;
			case 'cancel':
				// Drops an unsaved pick first; a second Esc closes the menu around it.
				event.stopPropagation();
				preview = null;
		}
	}
</script>

<!--
	A line of ten stars as one slider (DESIGN.md, Ratings): pointing at a
	star or moving with the arrow keys previews that score, a click, a tap,
	Enter, or Space saves it. Filled stars are the score shown: the saved
	one, or the one being picked; while picking a lower score, the saved
	stars past it stay as a faint fill, so it's clear what would change.
-->
<span id="{id}-how" hidden
	>Arrow keys or 1 to 9 and 0 pick a score, Enter saves it{value !== null && onremove
		? ', Delete removes it'
		: ''}.</span
>
<div
	bind:this={slider}
	role="slider"
	tabindex={disabled ? -1 : 0}
	aria-label={label}
	aria-valuemin={1}
	aria-valuemax={10}
	aria-valuenow={starValueNow(shown)}
	aria-valuetext={valueText}
	aria-describedby={[`${id}-how`, describedby].filter(Boolean).join(' ')}
	aria-disabled={disabled || undefined}
	aria-busy={busy || undefined}
	{onpointermove}
	{onpointerdown}
	{onpointerup}
	{onpointerleave}
	{onpointercancel}
	{onkeydown}
	onblur={() => (preview = null)}
	class={[
		'flex w-max shrink-0 touch-pan-y items-center rounded-md select-none',
		size === 'band' ? 'h-10' : 'h-11',
		tone === 'screen' ? 'focus-visible:outline-on-screen-accent' : 'focus-visible:outline-offset-4',
		disabled ? 'cursor-default opacity-50' : busy ? 'cursor-wait opacity-70' : 'cursor-pointer'
	]}
>
	{#each ratingValues as n (n)}
		{@const filled = n <= shown}
		{@const ghost = !filled && pending && value !== null && n <= value}
		<span
			aria-hidden="true"
			class={[
				'grid h-full place-items-center',
				size === 'band' ? 'w-5 sm:w-[1.375rem]' : 'w-[1.625rem]'
			]}
		>
			<svg
				viewBox="0 0 16 16"
				class={[
					'transition-transform duration-100',
					size === 'band' ? 'size-[1.125rem] sm:size-5' : 'size-6',
					preview === n && !busy && 'scale-115',
					filled
						? tone === 'screen'
							? 'fill-on-screen-rated text-on-screen-rated'
							: 'fill-rated text-rated'
						: ghost
							? tone === 'screen'
								? 'fill-on-screen-rated/30 text-on-screen-rated/60'
								: 'fill-rated/25 text-rated/60'
							: tone === 'screen'
								? 'fill-none text-on-screen-muted'
								: 'fill-none text-line-strong'
				]}
				stroke="currentColor"
				stroke-width="1.3"
				stroke-linejoin="round"
				><path
					d="M8 1.5 10 5.6l4.5.7-3.25 3.15.77 4.45L8 11.8l-4.02 2.1.77-4.45L1.5 6.3 6 5.6z"
				/></svg
			>
		</span>
	{/each}
</div>
