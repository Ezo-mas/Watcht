import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { longPress } from './long-press';

function surface() {
	const document = new EventTarget();
	const node = Object.assign(new EventTarget(), {
		ownerDocument: document,
		closest: (): object | null => null
	});
	const show = vi.fn();
	const cleanup = longPress(show)(node as unknown as HTMLElement);
	function pointer(type: string, values: Record<string, unknown> = {}) {
		const event = new Event(type, { cancelable: true });
		Object.assign(event, {
			pointerType: 'touch',
			isPrimary: true,
			button: 0,
			pointerId: 1,
			clientX: 10,
			clientY: 10,
			...values
		});
		node.dispatchEvent(event);
		return event;
	}
	return { node, document, show, cleanup, pointer };
}

describe('card long press', () => {
	beforeEach(() => vi.useFakeTimers());
	afterEach(() => vi.useRealTimers());
	it('opens only after holding and suppresses only the following click', () => {
		const s = surface();
		s.pointer('pointerdown');
		vi.advanceTimersByTime(549);
		expect(s.show).not.toHaveBeenCalled();
		vi.advanceTimersByTime(1);
		expect(s.show).toHaveBeenCalledOnce();
		s.pointer('pointerup');
		const click = new Event('click', { cancelable: true });
		s.node.dispatchEvent(click);
		expect(click.defaultPrevented).toBe(true);
		s.pointer('pointerdown');
		s.pointer('pointerup');
		const tap = new Event('click', { cancelable: true });
		s.node.dispatchEvent(tap);
		expect(tap.defaultPrevented).toBe(false);
		s.cleanup();
	});
	it.each(['pointerup', 'pointercancel', 'pointerleave'])(
		'cancels on %s without swallowing a tap',
		(event) => {
			const s = surface();
			s.pointer('pointerdown');
			s.pointer(event);
			vi.advanceTimersByTime(600);
			expect(s.show).not.toHaveBeenCalled();
			const click = new Event('click', { cancelable: true });
			s.node.dispatchEvent(click);
			expect(click.defaultPrevented).toBe(false);
			s.cleanup();
		}
	);
	it('cancels when the finger moves or the page scrolls', () => {
		const s = surface();
		s.pointer('pointerdown');
		s.pointer('pointermove', { clientX: 24 });
		vi.advanceTimersByTime(600);
		expect(s.show).not.toHaveBeenCalled();
		s.pointer('pointerdown');
		s.document.dispatchEvent(new Event('scroll'));
		vi.advanceTimersByTime(600);
		expect(s.show).not.toHaveBeenCalled();
		s.cleanup();
	});
	it('leaves mouse input and visible buttons alone', () => {
		const s = surface();
		s.pointer('pointerdown', { pointerType: 'mouse' });
		vi.advanceTimersByTime(600);
		expect(s.show).not.toHaveBeenCalled();
		s.node.closest = () => ({});
		s.pointer('pointerdown');
		vi.advanceTimersByTime(600);
		expect(s.show).not.toHaveBeenCalled();
		s.cleanup();
	});
	it('cleans up the pending timer when a card leaves the page', () => {
		const s = surface();
		s.pointer('pointerdown');
		s.cleanup();
		vi.advanceTimersByTime(600);
		expect(s.show).not.toHaveBeenCalled();
	});
});
