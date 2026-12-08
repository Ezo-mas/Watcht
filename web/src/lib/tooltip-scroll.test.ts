import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { tooltipClosed, tooltipOpened } from './tooltip-scroll';

describe('tooltip scroll listener', () => {
	let win: EventTarget;
	let add: ReturnType<typeof vi.spyOn>;
	let remove: ReturnType<typeof vi.spyOn>;

	beforeEach(() => {
		win = new EventTarget();
		add = vi.spyOn(win, 'addEventListener');
		remove = vi.spyOn(win, 'removeEventListener');
		vi.stubGlobal('window', win);
	});
	afterEach(() => vi.unstubAllGlobals());

	it('listens once, only while a tooltip is open, however many there are', () => {
		const hides = Array.from({ length: 200 }, () => vi.fn());
		// Hundreds of tooltips on a long list, none open: no listener.
		expect(add).not.toHaveBeenCalled();
		tooltipOpened(hides[0]);
		tooltipOpened(hides[1]);
		expect(add).toHaveBeenCalledTimes(1);
		expect(add).toHaveBeenCalledWith('scroll', expect.any(Function), {
			capture: true,
			passive: true
		});
		tooltipClosed(hides[0]);
		expect(remove).not.toHaveBeenCalled();
		tooltipClosed(hides[1]);
		expect(remove).toHaveBeenCalledTimes(1);
		// Closing one that isn't open changes nothing.
		tooltipClosed(hides[2]);
		expect(remove).toHaveBeenCalledTimes(1);
	});

	it('hides the open tooltip on a scroll, then stops listening', () => {
		const open = vi.fn();
		// A tooltip's hide tells the module it closed, as Tooltip.svelte's does.
		open.mockImplementation(() => tooltipClosed(open));
		tooltipOpened(open);
		win.dispatchEvent(new Event('scroll'));
		expect(open).toHaveBeenCalledTimes(1);
		expect(remove).toHaveBeenCalled();
		win.dispatchEvent(new Event('scroll'));
		expect(open).toHaveBeenCalledTimes(1);
	});
});
