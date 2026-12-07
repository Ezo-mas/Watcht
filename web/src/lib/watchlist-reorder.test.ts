import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { moveWatchlistItem, watchlistPage } from './api/watchlist';
import type { WatchlistItem, WatchlistPage, WatchlistView } from './api/types';
import { ApiError } from './api/client';
import { toast } from './toast.svelte';
import {
	keyTarget,
	nextAnnouncement,
	WatchlistOrder,
	type OrderHost
} from './watchlist-reorder.svelte';

vi.mock('./api/watchlist', () => ({
	watchlistPage: vi.fn(),
	moveWatchlistItem: vi.fn(),
	watchlistItem: vi.fn(),
	saveWatchlistItem: vi.fn(),
	removeWatchlistItem: vi.fn()
}));

function title(id: number): WatchlistItem {
	return {
		id,
		kind: 'movie',
		tmdb_id: 600 + id,
		title: `Title ${id}`,
		poster_path: '',
		poster_url: '',
		release_date: '1999-03-30',
		vote_average: 8,
		notes: '',
		rank: id,
		added_at: '2026-11-30T12:00:00Z'
	};
}
const titles = (...ids: number[]) => ids.map(title);
const ids = (items: WatchlistItem[]) => items.map((i) => i.id);

function deferred<T>() {
	let resolve!: (value: T) => void;
	let reject!: (e: unknown) => void;
	const promise = new Promise<T>((done, fail) => {
		resolve = done;
		reject = fail;
	});
	return { promise, resolve, reject };
}

const rank: WatchlistView = { sort: 'rank', order: 'asc' };

/** A page's host: its items and offset reset with each load, as the page's do. */
function setup(view: WatchlistView, items: WatchlistItem[], offset: number | null) {
	const host: OrderHost & { loaded: WatchlistPage; view: WatchlistView } = {
		items,
		offset,
		loaded: { items, next_offset: offset },
		view,
		generation: 1,
		seed: vi.fn(),
		focusHandle: vi.fn(async () => {})
	};
	const order = new WatchlistOrder(host);
	/** A new load (a sort change, a direction flip, a reload) as the page applies it. */
	const reload = (next: WatchlistView, items: WatchlistItem[], offset: number | null) => {
		host.loaded = { items, next_offset: offset };
		host.view = next;
		host.items = items;
		host.offset = offset;
		order.reset();
	};
	return { host, order, reload };
}

const key = (k: string) => ({ key: k, preventDefault: vi.fn(), stopPropagation: vi.fn() });

describe('watchlist page list', () => {
	beforeEach(() => vi.resetAllMocks());
	afterEach(() => toast.clear());

	it.each([
		['a new sort', { sort: 'title', order: 'asc' } as WatchlistView],
		['a direction flip', { sort: 'rank', order: 'desc' } as WatchlistView]
	])(
		'Reorder: %s while it loads the rest keeps the old page out and Reorder off',
		async (_, next) => {
			const reply = deferred<WatchlistPage>();
			vi.mocked(watchlistPage).mockReturnValue(reply.promise);
			const { host, order, reload } = setup(rank, titles(1, 2), 2);
			const toggled = order.toggleReorder();
			expect(order.preparing).toBe(true);
			reload(next, titles(9, 8), 2);
			reply.resolve({ items: titles(3), next_offset: null });
			await toggled;
			expect(ids(host.items)).toEqual([9, 8]);
			expect(host.offset).toBe(2);
			expect(order.reordering).toBe(false);
			expect(order.preparing).toBe(false);
			expect(watchlistPage).toHaveBeenCalledTimes(1);
		}
	);

	it('Reorder: turns on once the whole list is loaded in the same view', async () => {
		vi.mocked(watchlistPage).mockResolvedValueOnce({ items: titles(3), next_offset: null });
		const { host, order } = setup(rank, titles(1, 2), 2);
		await order.toggleReorder();
		expect(ids(host.items)).toEqual([1, 2, 3]);
		expect(host.offset).toBeNull();
		expect(order.reordering).toBe(true);
	});

	it('Load more: a direction flip while it loads keeps the old page out', async () => {
		const reply = deferred<WatchlistPage>();
		vi.mocked(watchlistPage).mockReturnValue(reply.promise);
		const { host, order, reload } = setup({ sort: 'added', order: 'desc' }, titles(1, 2), 2);
		const more = order.more();
		expect(order.busy).toBe(true);
		reload({ sort: 'added', order: 'asc' }, titles(5, 4), 2);
		reply.resolve({ items: titles(3), next_offset: 3 });
		expect(await more).toBeNull();
		expect(ids(host.items)).toEqual([5, 4]);
		expect(host.offset).toBe(2);
		expect(order.busy).toBe(false);
	});

	it('Load more: a failure after a view change shows no problem on the new view', async () => {
		vi.mocked(watchlistPage).mockReturnValue(Promise.reject(new ApiError(500, 'internal', 'boom')));
		const { order, reload } = setup(rank, titles(1), 1);
		const more = order.more();
		reload({ sort: 'title', order: 'asc' }, titles(2), 1);
		await more;
		expect(order.problem).toBe('');
	});

	it('a failed save in the same view puts the order back and says so', async () => {
		vi.mocked(moveWatchlistItem).mockRejectedValue(new ApiError(500, 'internal', 'boom'));
		const { host, order } = setup(rank, titles(1, 2, 3), null);
		const original = host.items;
		host.items = titles(2, 3, 1);
		await order.save(1, original);
		expect(ids(host.items)).toEqual([1, 2, 3]);
		expect(toast.items[0].message).toContain("Couldn't move Title 1, so it's back where it was.");
	});

	it('a failed save after a view change leaves the new list alone', async () => {
		const reply = deferred<void>();
		vi.mocked(moveWatchlistItem).mockReturnValue(reply.promise);
		const { host, order, reload } = setup(rank, titles(1, 2, 3), null);
		const original = host.items;
		host.items = titles(2, 3, 1);
		const saved = order.save(1, original);
		expect(order.saving).toBe(true);
		reload({ sort: 'rank', order: 'desc' }, titles(1, 3, 2), null);
		const before = order.announcement;
		reply.reject(new ApiError(500, 'internal', 'boom'));
		await saved;
		expect(ids(host.items)).toEqual([1, 3, 2]);
		expect(order.announcement).toBe(before);
		expect(toast.items[0].message).toContain("Couldn't move Title 1.");
		expect(toast.items[0].message).not.toContain('back where it was');
		expect(order.saving).toBe(false);
	});

	it('a save after a view change announces no position from the new list', async () => {
		const reply = deferred<void>();
		vi.mocked(moveWatchlistItem).mockReturnValue(reply.promise);
		const { host, order, reload } = setup(rank, titles(1, 2, 3), null);
		const original = host.items;
		host.items = titles(2, 3, 1);
		const saved = order.save(1, original);
		reload({ sort: 'title', order: 'asc' }, titles(3, 2, 1), null);
		reply.resolve();
		await saved;
		expect(order.announcement).not.toContain('Moved');
	});

	it('a drop for a list a new load replaced sends nothing', async () => {
		const { host, order, reload } = setup(rank, titles(1, 2), null);
		const stamp = order.stamp();
		const original = host.items;
		reload(rank, titles(2, 1), null);
		await order.save(1, original, stamp);
		expect(moveWatchlistItem).not.toHaveBeenCalled();
	});

	it('handle keys move the title from where it is after the other title saved', async () => {
		const reply = deferred<void>();
		vi.mocked(moveWatchlistItem).mockReturnValue(reply.promise);
		const { host, order } = setup(rank, titles(9, 1, 2, 3), null);
		order.reordering = true;
		// Title 1 picked up and moved one place up (before 9), then the
		// arrow goes to title 2's handle while title 1 is still held.
		await order.handleKey(key('ArrowLeft'), title(1));
		expect(ids(host.items)).toEqual([1, 9, 2, 3]);
		const pressed = order.handleKey(key('ArrowLeft'), title(2));
		expect(order.saving).toBe(true);
		// While title 1's move saves, title 9 leaves the list here.
		order.listChanged();
		host.items = host.items.filter((i) => i.id !== 9);
		reply.resolve();
		await pressed;
		// Title 2 (now second) moved up one; not whatever was at its old index.
		expect(ids(host.items)).toEqual([2, 1, 3]);
		expect(order.grabbed?.id).toBe(2);
	});

	it('ignores handle keys once Reorder ended while a save waited', async () => {
		const reply = deferred<void>();
		vi.mocked(moveWatchlistItem).mockReturnValue(reply.promise);
		const { host, order, reload } = setup(rank, titles(1, 2, 3), null);
		order.reordering = true;
		await order.handleKey(key('ArrowRight'), title(1));
		const pressed = order.handleKey(key('ArrowRight'), title(3));
		reload({ sort: 'title', order: 'asc' }, titles(3, 2, 1), null);
		reply.resolve();
		await pressed;
		expect(ids(host.items)).toEqual([3, 2, 1]);
		expect(order.grabbed).toBeNull();
	});

	it('a pointer drag after a keyboard pick-up starts at once when nothing moved', async () => {
		const { order } = setup(rank, titles(1, 2), null);
		order.reordering = true;
		await order.handleKey(key('Enter'), title(1));
		expect(order.grabbed?.id).toBe(1);
		expect(order.beginPointer()).toBe(true);
		expect(order.grabbed).toBeNull();
		expect(moveWatchlistItem).not.toHaveBeenCalled();
	});

	it('a pointer drag after a keyboard move saves that move first and waits', () => {
		vi.mocked(moveWatchlistItem).mockReturnValue(new Promise(() => {}));
		const { order } = setup(rank, titles(1, 2), null);
		order.reordering = true;
		void order.handleKey(key('ArrowRight'), title(1));
		expect(order.beginPointer()).toBe(false);
		expect(moveWatchlistItem).toHaveBeenCalledTimes(1);
	});

	it('announces the same words again', () => {
		const { order } = setup(rank, titles(1), null);
		order.announce('Title 1 stays at position 1 of 1.');
		const first = order.announcement;
		order.announce('Title 1 stays at position 1 of 1.');
		expect(order.announcement).not.toBe(first);
		order.announce('Title 1 stays at position 1 of 1.');
		expect(order.announcement).toBe(first);
		expect(nextAnnouncement('a', 'b')).toBe('b');
	});

	it('maps handle keys to places', () => {
		expect(keyTarget('ArrowUp', 3, 5)).toBe(2);
		expect(keyTarget('ArrowRight', 3, 5)).toBe(4);
		expect(keyTarget('Home', 3, 5)).toBe(0);
		expect(keyTarget('End', 3, 5)).toBe(4);
		expect(keyTarget('a', 3, 5)).toBeNull();
	});
});

describe('finishing Reorder (the green check)', () => {
	beforeEach(() => vi.resetAllMocks());
	afterEach(() => toast.clear());

	it('drops a title picked up with the keyboard, saving its move, then turns Reorder off', async () => {
		vi.mocked(moveWatchlistItem).mockResolvedValue(undefined);
		const { host, order } = setup(rank, titles(1, 2, 3), null);
		order.reordering = true;
		await order.handleKey(key('ArrowRight'), title(1));
		expect(order.grabbed?.id).toBe(1);
		await order.finishReorder();
		expect(moveWatchlistItem).toHaveBeenCalledTimes(1);
		expect(ids(host.items)).toEqual([2, 1, 3]);
		expect(order.grabbed).toBeNull();
		expect(order.reordering).toBe(false);
		expect(order.announcement).toContain('Reorder done.');
	});

	it('does nothing when Reorder is already off', async () => {
		const { order } = setup(rank, titles(1, 2), null);
		await order.finishReorder();
		expect(order.reordering).toBe(false);
		expect(order.announcement).not.toContain('Reorder done.');
		expect(moveWatchlistItem).not.toHaveBeenCalled();
	});
});
