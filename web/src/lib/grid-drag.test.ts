import { afterEach, describe, expect, it, vi } from 'vitest';
import { cardAt, startDrag } from './grid-drag';

// Two cards side by side with a 16 px gap, then one under the first.
const cards = [
	{ id: 1, left: 0, top: 0, width: 100, height: 150 },
	{ id: 2, left: 116, top: 0, width: 100, height: 150 },
	{ id: 3, left: 0, top: 174, width: 100, height: 150 }
];

describe('grid drag hit testing', () => {
	it('finds the card under the pointer from layout boxes', () => {
		expect(cardAt(cards, 50, 75)).toBe(1);
		expect(cardAt(cards, 150, 10)).toBe(2);
		expect(cardAt(cards, 99, 200)).toBe(3);
	});
	it('picks nothing over a gap, so the order holds still there', () => {
		expect(cardAt(cards, 108, 75)).toBe(-1);
		expect(cardAt(cards, 50, 160)).toBe(-1);
	});
});

// startDrag against a fake window and document: no DOM in these tests.
class FakeElement {
	dataset: Record<string, string> = {};
	style: Record<string, string> = {};
	children: FakeElement[] = [];
	inert = false;
	constructor(
		public offsetLeft = 0,
		public offsetTop = 0,
		public offsetWidth = 100,
		public offsetHeight = 150,
		public owner: FakeElement | null = null
	) {}
	closest() {
		return this.owner;
	}
	getBoundingClientRect() {
		return {
			left: this.offsetLeft,
			top: this.offsetTop,
			width: this.offsetWidth,
			height: this.offsetHeight,
			bottom: this.offsetTop + this.offsetHeight
		};
	}
	cloneNode() {
		return new FakeElement();
	}
	querySelectorAll() {
		return [];
	}
	removeAttribute() {}
	setAttribute() {}
	remove() {
		body.children = body.children.filter((el) => el !== this);
	}
}

const body = {
	style: { userSelect: 'auto' },
	children: [] as FakeElement[],
	append(el: FakeElement) {
		this.children.push(el);
	}
};
let header: FakeElement | null = null;
let visibility = 'visible';

function fakeDom() {
	body.children = [];
	body.style.userSelect = 'auto';
	header = null;
	visibility = 'visible';
	const win = Object.assign(new EventTarget(), { innerHeight: 800, scrollBy: vi.fn() });
	const doc = Object.assign(new EventTarget(), { body, querySelector: () => header });
	Object.defineProperty(doc, 'visibilityState', { get: () => visibility });
	vi.stubGlobal('window', win);
	vi.stubGlobal('document', doc);
	vi.stubGlobal('HTMLElement', FakeElement);
	vi.stubGlobal(
		'requestAnimationFrame',
		vi.fn(() => 1)
	);
	vi.stubGlobal('cancelAnimationFrame', vi.fn());
	return { win, doc };
}

/** Two cards side by side in a grid at the viewport's top left; dragging card 1. */
function begin() {
	const dom = fakeDom();
	const grid = new FakeElement(0, 0, 400, 400);
	const one = new FakeElement(0, 0);
	one.dataset.dragId = '1';
	const two = new FakeElement(116, 0);
	two.dataset.dragId = '2';
	grid.children = [one, two];
	const handle = new FakeElement(0, 0, 10, 10, one);
	const order = [1, 2];
	const hooks = {
		grid: grid as unknown as HTMLElement,
		indexOf: (id: number) => order.indexOf(id),
		move: vi.fn(),
		drop: vi.fn(),
		cancel: vi.fn(),
		start: vi.fn()
	};
	const press = {
		isPrimary: true,
		pointerType: 'mouse',
		button: 0,
		pointerId: 7,
		clientX: 50,
		clientY: 140,
		currentTarget: handle,
		preventDefault: () => {}
	} as unknown as PointerEvent;
	const stop = startDrag(press, 1, hooks);
	const fire = (type: string, props: Record<string, unknown> = {}) =>
		dom.win.dispatchEvent(
			Object.assign(new Event(type, { cancelable: true }), {
				pointerId: 7,
				pointerType: 'mouse',
				buttons: 1,
				...props
			})
		);
	return { ...dom, hooks, stop, fire };
}

describe('grid drag lifetime', () => {
	afterEach(() => vi.unstubAllGlobals());

	it('drops on the pointer coming up (and only then)', () => {
		const { hooks, fire } = begin();
		fire('pointermove', { clientX: 60, clientY: 140 });
		expect(hooks.start).toHaveBeenCalledWith(1);
		expect(body.children).toHaveLength(1);
		fire('pointerup', { buttons: 0 });
		expect(hooks.drop).toHaveBeenCalledTimes(1);
		expect(hooks.cancel).not.toHaveBeenCalled();
		expect(body.children).toHaveLength(0);
	});

	it('ends without dropping when the page goes away mid-drag, and leaves no copy', () => {
		const { hooks, fire, stop } = begin();
		fire('pointermove', { clientX: 60, clientY: 140 });
		body.style.userSelect = 'none';
		expect(body.children).toHaveLength(1);
		stop();
		expect(body.children).toHaveLength(0);
		expect(body.style.userSelect).toBe('auto');
		fire('pointerup', { buttons: 0 });
		fire('pointermove', { clientX: 150, clientY: 140 });
		expect(hooks.drop).not.toHaveBeenCalled();
		expect(hooks.cancel).not.toHaveBeenCalled();
		expect(hooks.move).not.toHaveBeenCalled();
	});

	it('cancels when a mouse moves with no button held (let go outside the window)', () => {
		const { hooks, fire } = begin();
		fire('pointermove', { clientX: 60, clientY: 140 });
		fire('pointermove', { clientX: 150, clientY: 140, buttons: 0 });
		expect(hooks.cancel).toHaveBeenCalledTimes(1);
		expect(hooks.move).not.toHaveBeenCalled();
		expect(body.children).toHaveLength(0);
		fire('pointerup', { buttons: 0 });
		expect(hooks.drop).not.toHaveBeenCalled();
	});

	it('cancels when the window loses focus', () => {
		const { hooks, fire, win } = begin();
		fire('pointermove', { clientX: 60, clientY: 140 });
		win.dispatchEvent(new Event('blur'));
		expect(hooks.cancel).toHaveBeenCalledTimes(1);
		expect(body.children).toHaveLength(0);
		fire('pointerup', { buttons: 0 });
		expect(hooks.drop).not.toHaveBeenCalled();
	});

	it('cancels when the page is hidden, not when it shows again', () => {
		const { hooks, fire, doc } = begin();
		fire('pointermove', { clientX: 60, clientY: 140 });
		doc.dispatchEvent(new Event('visibilitychange'));
		expect(hooks.cancel).not.toHaveBeenCalled();
		visibility = 'hidden';
		doc.dispatchEvent(new Event('visibilitychange'));
		expect(hooks.cancel).toHaveBeenCalledTimes(1);
	});

	it('picks no card hidden under the sticky header', () => {
		const { hooks, fire } = begin();
		header = new FakeElement(0, 0, 1000, 60);
		fire('pointermove', { clientX: 60, clientY: 140 });
		fire('pointermove', { clientX: 150, clientY: 30 });
		expect(hooks.move).not.toHaveBeenCalled();
		fire('pointermove', { clientX: 150, clientY: 100 });
		expect(hooks.move).toHaveBeenCalledWith(1, 1);
	});
});
