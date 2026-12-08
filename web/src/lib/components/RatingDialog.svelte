<script lang="ts">
	import { tick } from 'svelte';
	import { coveredTop, outOfView, placeNear } from '#lib/anchor.js';
	import type { RatingTarget } from '#lib/ratings.svelte.js';
	import YourRating from './YourRating.svelte';

	interface Props extends RatingTarget {
		/** The control that opens it: it's placed next to it, and focus returns to it. */
		anchor: HTMLElement | undefined;
		/** Whether it's open; kept in step by the dialog (read it, don't set it). */
		open?: boolean;
	}

	let { kind, tmdbId, title, anchor, open = $bindable(false) }: Props = $props();
	const id = $props.id();
	let dialog = $state<HTMLDialogElement>();
	let rating = $state<YourRating>();

	// A card's rating menu (DESIGN.md, Ratings): a small native modal next
	// to the rating badge, so the page behind is dimmed, blurred, and inert,
	// and focus stays inside. Esc, ×, or a click outside close it, and
	// focus goes back to the badge. It follows the badge on scroll and
	// closes once the badge has left the view.

	function viewport() {
		return { width: document.documentElement.clientWidth, height: window.innerHeight };
	}

	function place() {
		if (!dialog?.open || !anchor) return;
		const box = anchor.getBoundingClientRect();
		const inset = coveredTop();
		if (outOfView(box, viewport(), inset)) {
			close();
			return;
		}
		const at = placeNear(
			box,
			{ width: dialog.offsetWidth, height: dialog.offsetHeight },
			viewport(),
			{ align: 'center', insetTop: inset }
		);
		dialog.style.top = `${at.top}px`;
		dialog.style.left = `${at.left}px`;
	}

	export async function show() {
		if (!dialog || dialog.open) return;
		dialog.showModal();
		open = true;
		await tick();
		place();
		rating?.focus();
	}

	export function close() {
		if (dialog?.open) dialog.close();
	}

	function onclose() {
		open = false;
		// Back to the badge, unless focus moved somewhere on purpose.
		const active = document.activeElement;
		if (anchor?.isConnected && (!active || active === document.body || dialog?.contains(active))) {
			anchor.focus({ preventScroll: true });
		}
	}

	// A click on the backdrop lands on the dialog itself, outside its box.
	function onclick(event: MouseEvent) {
		if (!dialog || event.target !== dialog) return;
		const box = dialog.getBoundingClientRect();
		if (
			event.clientX < box.left ||
			event.clientX > box.right ||
			event.clientY < box.top ||
			event.clientY > box.bottom
		)
			close();
	}

	$effect(() => {
		if (!open) return;
		window.addEventListener('scroll', place, { capture: true, passive: true });
		window.addEventListener('resize', place);
		const observer = dialog ? new ResizeObserver(place) : undefined;
		if (dialog) observer?.observe(dialog);
		return () => {
			window.removeEventListener('scroll', place, { capture: true });
			window.removeEventListener('resize', place);
			observer?.disconnect();
		};
	});
</script>

<dialog
	bind:this={dialog}
	aria-labelledby="{id}-title"
	{onclick}
	{onclose}
	class="fixed inset-auto m-0 w-76 max-w-[calc(100vw-1rem)] overflow-hidden rounded-lg border border-line bg-surface p-0 text-ink shadow-[0_12px_32px_rgb(0_0_0/0.25)] backdrop:bg-screen/20 backdrop:backdrop-blur-[1.5px]"
>
	{#if open}
		<div class="flex items-start gap-2 py-1 pr-1 pl-3">
			<div class="min-w-0 flex-1 pt-2">
				<p class="text-xs text-muted">Your rating</p>
				<h2 id="{id}-title" class="line-clamp-2 text-[0.9375rem] leading-snug font-semibold">
					{title}
				</h2>
			</div>
			<button
				type="button"
				aria-label="Close"
				onclick={close}
				class="grid size-10 shrink-0 place-items-center rounded-md text-muted transition-colors hover:bg-raised hover:text-ink sm:size-8"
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
		</div>
		<YourRating bind:this={rating} {kind} {tmdbId} {title} variant="menu" ondone={close} />
	{/if}
</dialog>
