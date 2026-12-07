// Dragging a card to a new place in a grid by its handle (the
// watchlist's Reorder; DESIGN.md, Watchlist). Pointer events, so mouse,
// pen, and touch all work (the handle has touch-action: none). The page
// owns the order: this only reports where the card is over, and the
// page moves it in its list, so the grid reflows (and animates) as the
// pointer goes. A copy of the card follows the pointer; the card itself
// stays in the grid as the drop placeholder.

export interface DragHooks {
	/** The grid: positioned (relative), its children the cards with data-drag-id. */
	grid: HTMLElement;
	/** Where the card with this id is in the page's list now, or -1. */
	indexOf: (id: number) => number;
	/** Move it to `to` in the page's list. */
	move: (id: number, to: number) => void;
	/** The pointer was let go after moving it (the page saves the order if it changed). */
	drop: (id: number) => void;
	/** Escape or a cancelled pointer: the page puts the order back. */
	cancel: (id: number) => void;
	/** It started moving (past a few pixels). */
	start?: (id: number) => void;
}

/** How far the pointer moves before a press on the handle becomes a drag. */
const THRESHOLD = 4;
/** How close to the window's top or bottom edge the page starts scrolling. */
const EDGE = 64;

/**
 * The index of the card under (x, y), from the cards' layout boxes
 * (offsetLeft/Top, which leave out the FLIP animation's transforms), so a
 * card sliding out of the way can't be picked up again mid-slide. -1 over
 * a gap.
 */
export function cardAt(
	cards: { id: number; left: number; top: number; width: number; height: number }[],
	x: number,
	y: number
): number {
	const hit = cards.find(
		(c) => x >= c.left && x < c.left + c.width && y >= c.top && y < c.top + c.height
	);
	return hit ? hit.id : -1;
}

export function startDrag(event: PointerEvent, id: number, hooks: DragHooks): void {
	if (!event.isPrimary || (event.pointerType === 'mouse' && event.button !== 0)) return;
	const card = (event.currentTarget as HTMLElement).closest<HTMLElement>('[data-drag-id]');
	if (!card) return;
	event.preventDefault();

	const pointer = event.pointerId;
	const startX = event.clientX;
	const startY = event.clientY;
	let x = startX;
	let y = startY;
	let active = false;
	let ghost: HTMLElement | null = null;
	let grabX = 0;
	let grabY = 0;
	let scrollSpeed = 0;
	let frame = 0;
	const userSelect = document.body.style.userSelect;

	function makeGhost() {
		const box = card!.getBoundingClientRect();
		grabX = startX - box.left;
		grabY = startY - box.top;
		const copy = card!.cloneNode(true) as HTMLElement;
		// A picture of the poster and its bar only: no caption or note (text
		// on nothing over the next row), no duplicate ids, nothing to focus
		// or read.
		copy.removeAttribute('data-drag-id');
		copy
			.querySelectorAll('[popover], [data-card-link], [data-drag-hide], .sr-only')
			.forEach((el) => el.remove());
		copy.querySelectorAll('[id]').forEach((el) => el.removeAttribute('id'));
		copy.setAttribute('aria-hidden', 'true');
		copy.inert = true;
		Object.assign(copy.style, {
			position: 'fixed',
			left: '0',
			top: '0',
			width: `${box.width}px`,
			margin: '0',
			pointerEvents: 'none',
			zIndex: '60',
			opacity: '0.95',
			filter: 'drop-shadow(0 16px 24px rgb(0 0 0 / 0.35))'
		});
		copy.dataset.dragGhost = '';
		document.body.append(copy);
		ghost = copy;
		place();
	}

	function place() {
		if (ghost) ghost.style.transform = `translate(${x - grabX}px, ${y - grabY}px) rotate(1.5deg)`;
	}

	function retarget() {
		const grid = hooks.grid;
		const box = grid.getBoundingClientRect();
		const cards = [...grid.children]
			.filter((el): el is HTMLElement => el instanceof HTMLElement && 'dragId' in el.dataset)
			.map((el) => ({
				id: Number(el.dataset.dragId),
				left: el.offsetLeft,
				top: el.offsetTop,
				width: el.offsetWidth,
				height: el.offsetHeight
			}))
			.filter((c) => hooks.indexOf(c.id) >= 0);
		const over = cardAt(cards, x - box.left, y - box.top);
		if (over === -1 || over === id) return;
		const to = hooks.indexOf(over);
		if (to >= 0) hooks.move(id, to);
	}

	// Near the window's top (under the sticky header) or bottom edge, the
	// page scrolls, faster the closer the pointer is.
	function autoscroll() {
		frame = 0;
		if (!active || scrollSpeed === 0) return;
		window.scrollBy(0, scrollSpeed);
		retarget();
		frame = requestAnimationFrame(autoscroll);
	}

	function onmove(e: PointerEvent) {
		if (e.pointerId !== pointer) return;
		x = e.clientX;
		y = e.clientY;
		if (!active) {
			if (Math.hypot(x - startX, y - startY) < THRESHOLD) return;
			active = true;
			document.body.style.userSelect = 'none';
			makeGhost();
			hooks.start?.(id);
		}
		e.preventDefault();
		place();
		retarget();
		const header = document.querySelector('[data-app-header]')?.getBoundingClientRect().bottom ?? 0;
		const top = Math.max(0, header) + EDGE;
		const bottom = window.innerHeight - EDGE;
		scrollSpeed =
			y < top
				? -Math.ceil(((top - y) / EDGE) * 14)
				: y > bottom
					? Math.ceil(((y - bottom) / EDGE) * 14)
					: 0;
		if (scrollSpeed !== 0 && !frame) frame = requestAnimationFrame(autoscroll);
	}

	function finish(dropped: boolean) {
		window.removeEventListener('pointermove', onmove);
		window.removeEventListener('pointerup', onup);
		window.removeEventListener('pointercancel', oncancel);
		window.removeEventListener('keydown', onkey, true);
		if (frame) cancelAnimationFrame(frame);
		frame = 0;
		ghost?.remove();
		ghost = null;
		document.body.style.userSelect = userSelect;
		if (!active) return;
		active = false;
		if (dropped) hooks.drop(id);
		else hooks.cancel(id);
	}

	function onup(e: PointerEvent) {
		if (e.pointerId === pointer) finish(true);
	}
	function oncancel(e: PointerEvent) {
		if (e.pointerId === pointer) finish(false);
	}
	function onkey(e: KeyboardEvent) {
		if (e.key !== 'Escape' || !active) return;
		e.preventDefault();
		e.stopPropagation();
		finish(false);
	}

	window.addEventListener('pointermove', onmove, { passive: false });
	window.addEventListener('pointerup', onup);
	window.addEventListener('pointercancel', oncancel);
	window.addEventListener('keydown', onkey, true);
}
