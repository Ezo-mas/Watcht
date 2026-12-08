<script lang="ts" module>
	export const tooltipSurface =
		'inset-auto m-0 w-max max-w-60 rounded-md bg-tooltip px-2.5 py-1.5 text-xs leading-snug text-on-tooltip shadow-lg';
</script>

<script lang="ts">
	import type { Snippet } from 'svelte';
	import { coveredTop, outOfView, placeNear } from '#lib/anchor.js';
	import { tooltipClosed, tooltipOpened } from '#lib/tooltip-scroll.js';

	interface Props {
		/** The control it describes; listeners go on it. */
		anchor: HTMLElement | undefined;
		/**
		 * An id makes it the anchor's description target (the caller sets
		 * aria-describedby): for information the control's name doesn't
		 * carry ("On 1 list: Watchlist"). Without one it only repeats the
		 * name for sighted users, so it's hidden from screen readers.
		 */
		id?: string;
		text?: string;
		children?: Snippet;
	}

	let { anchor, id, text = '', children }: Props = $props();

	// A small tooltip for card bar controls (DESIGN.md, Tooltips): on mouse
	// hover after a short delay (not touch), at once on keyboard focus;
	// it stays while the pointer is over it, and Esc, a click, scrolling,
	// or the control opening its menu hide it. A manual popover, so it sits
	// in the top layer over cards and sticky headings, and never takes focus.

	let tip = $state<HTMLElement>();
	let showTimer: ReturnType<typeof setTimeout> | undefined;
	let hideTimer: ReturnType<typeof setTimeout> | undefined;

	function viewport() {
		return { width: document.documentElement.clientWidth, height: window.innerHeight };
	}

	function isOpen() {
		return !!tip?.matches(':popover-open');
	}

	function show() {
		clearTimeout(showTimer);
		clearTimeout(hideTimer);
		// Its menu is open: the menu says it all.
		if (!tip || !anchor || anchor.getAttribute('aria-expanded') === 'true') return;
		try {
			if (!isOpen()) tip.showPopover();
		} catch {
			return;
		}
		tooltipOpened(hide);
		const box = anchor.getBoundingClientRect();
		const inset = coveredTop();
		if (outOfView(box, viewport(), inset)) {
			hide();
			return;
		}
		const at = placeNear(box, { width: tip.offsetWidth, height: tip.offsetHeight }, viewport(), {
			prefer: 'above',
			align: 'center',
			insetTop: inset
		});
		tip.style.top = `${at.top}px`;
		tip.style.left = `${at.left}px`;
	}

	function hide() {
		clearTimeout(showTimer);
		clearTimeout(hideTimer);
		tooltipClosed(hide);
		try {
			if (isOpen()) tip?.hidePopover();
		} catch {
			// Mid-way through a toggle; the next hide closes it.
		}
	}

	function hideSoon() {
		clearTimeout(showTimer);
		clearTimeout(hideTimer);
		hideTimer = setTimeout(hide, 120);
	}

	$effect(() => {
		const node = anchor;
		if (!node) return;
		const enter = (event: PointerEvent) => {
			if (event.pointerType === 'touch') return;
			clearTimeout(hideTimer);
			if (isOpen()) return;
			clearTimeout(showTimer);
			showTimer = setTimeout(show, 300);
		};
		const focus = (event: FocusEvent) => {
			// Not when focus comes back from the control's own menu or dialog.
			const from = event.relatedTarget as Element | null;
			if (from?.closest?.('[popover], dialog, [role="dialog"]')) return;
			if (node.matches(':focus-visible')) show();
		};
		const key = (event: KeyboardEvent) => {
			if (event.key === 'Escape' && isOpen()) {
				event.preventDefault();
				hide();
			}
		};
		node.addEventListener('pointerenter', enter);
		node.addEventListener('pointerleave', hideSoon);
		node.addEventListener('pointerdown', hide);
		node.addEventListener('focus', focus);
		node.addEventListener('blur', hide);
		node.addEventListener('keydown', key);
		return () => {
			hide();
			node.removeEventListener('pointerenter', enter);
			node.removeEventListener('pointerleave', hideSoon);
			node.removeEventListener('pointerdown', hide);
			node.removeEventListener('focus', focus);
			node.removeEventListener('blur', hide);
			node.removeEventListener('keydown', key);
		};
	});
</script>

<!-- Popovers keep their own display rules: no display utilities on this element. -->
<div
	bind:this={tip}
	{id}
	popover="manual"
	role="tooltip"
	aria-hidden={id ? undefined : 'true'}
	onpointerenter={() => clearTimeout(hideTimer)}
	onpointerleave={hideSoon}
	class={tooltipSurface}
>
	{#if children}{@render children()}{:else}{text}{/if}
</div>
