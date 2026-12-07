// Scrolling anywhere hides an open tooltip (DESIGN.md, Tooltips). One
// capture-phase window listener for all of them, there only while one is
// open, rather than one per tooltip: a long list has hundreds.

const open = new Set<() => void>();

function onscroll() {
	for (const hide of [...open]) hide();
	open.clear();
	stop();
}

function stop() {
	window.removeEventListener('scroll', onscroll, { capture: true });
}

/** A tooltip opened; `hide` closes it on the next scroll. */
export function tooltipOpened(hide: () => void) {
	if (open.size === 0)
		window.addEventListener('scroll', onscroll, { capture: true, passive: true });
	open.add(hide);
}

/** A tooltip closed (or went away). */
export function tooltipClosed(hide: () => void) {
	if (!open.delete(hide) || open.size > 0) return;
	stop();
}
