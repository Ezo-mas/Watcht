import { describe, expect, it } from 'vitest';
import {
	flipOrder,
	listSummary,
	moveItem,
	moveTarget,
	orderLabel,
	parseWatchlistView,
	pickSort,
	reconcileWatchlistPage,
	restoreOrder,
	sameOrder,
	sortLabel,
	watchlistViewQuery
} from './watchlist-view';
import type { WatchlistItem } from './api/types';

const item = (id: number) => ({ id }) as WatchlistItem;

describe('watchlist page reconciliation', () => {
	it('does not restore a removed card from a delayed first-page reload', () => {
		const page = { items: [item(1), item(2)], next_offset: 2 };
		expect(reconcileWatchlistPage(page, (entry) => entry.id === 2)).toEqual({
			items: [item(1)],
			next_offset: 1
		});
	});
	it('retains the end-of-list boundary after removal', () => {
		expect(reconcileWatchlistPage({ items: [item(1)], next_offset: null }, () => true)).toEqual({
			items: [],
			next_offset: null
		});
	});
});

describe('watchlist sort in the URL', () => {
	it('defaults to your order, first to last, and stays out of the URL', () => {
		const view = parseWatchlistView(new URLSearchParams(''));
		expect(view).toEqual({ sort: 'rank', order: 'asc' });
		expect(watchlistViewQuery(view)).toBe('');
	});
	it('starts each sort in its natural direction and omits that direction', () => {
		expect(pickSort('added')).toEqual({ sort: 'added', order: 'desc' });
		expect(pickSort('title')).toEqual({ sort: 'title', order: 'asc' });
		expect(watchlistViewQuery(pickSort('score'))).toBe('sort=score');
		expect(parseWatchlistView(new URLSearchParams('sort=score'))).toEqual({
			sort: 'score',
			order: 'desc'
		});
	});
	it('keeps a flipped direction through the URL', () => {
		const view = flipOrder(pickSort('release'));
		expect(view).toEqual({ sort: 'release', order: 'asc' });
		const query = watchlistViewQuery(view);
		expect(query).toBe('sort=release&order=asc');
		expect(parseWatchlistView(new URLSearchParams(query))).toEqual(view);
		expect(watchlistViewQuery(flipOrder(pickSort('rank')))).toBe('order=desc');
	});
	it('falls back on unknown values instead of sending them to the server', () => {
		expect(parseWatchlistView(new URLSearchParams('sort=popularity&order=up'))).toEqual({
			sort: 'rank',
			order: 'asc'
		});
		expect(parseWatchlistView(new URLSearchParams('sort=title&order=sideways'))).toEqual({
			sort: 'title',
			order: 'asc'
		});
	});
	it('names the sort and what its direction means', () => {
		expect(sortLabel('score')).toBe('TMDB score');
		expect(orderLabel({ sort: 'added', order: 'desc' })).toBe('Newest first');
		expect(orderLabel({ sort: 'title', order: 'desc' })).toBe('Z to A');
		expect(orderLabel({ sort: 'rank', order: 'asc' })).toBe('First to last');
	});
});

describe('list summary', () => {
	it('counts lists with the right noun', () => {
		expect(listSummary([])).toEqual({ heading: 'Not on any list', count: 0 });
		expect(listSummary(['Watchlist'])).toEqual({ heading: 'On 1 list', count: 1 });
		expect(listSummary(['Watchlist', '2025 peak'])).toEqual({ heading: 'On 2 lists', count: 2 });
	});
});

describe('reordering', () => {
	const list = [item(1), item(2), item(3), item(4)];
	it('moves an item without changing the original', () => {
		expect(moveItem(list, 0, 2).map((i) => i.id)).toEqual([2, 3, 1, 4]);
		expect(moveItem(list, 3, 0).map((i) => i.id)).toEqual([4, 1, 2, 3]);
		expect(moveItem(list, 1, 99).map((i) => i.id)).toEqual([1, 3, 4, 2]);
		expect(list.map((i) => i.id)).toEqual([1, 2, 3, 4]);
	});
	it('names the next title in your order, or the end', () => {
		const moved = moveItem(list, 0, 2); // 2 3 1 4
		expect(moveTarget(moved, 2, false)?.id).toBe(4);
		expect(moveTarget(moveItem(list, 0, 3), 3, false)).toBeNull();
	});
	it('reads a last-to-first list backwards', () => {
		// Shown 4 3 2 1; moving 1 to the top makes it last in your order.
		const shown = [item(4), item(3), item(2), item(1)];
		expect(moveTarget(moveItem(shown, 3, 0), 0, true)).toBeNull();
		// 4 moved between 2 and 1 (shown 3 2 4 1) now comes before 2 in your order.
		expect(moveTarget(moveItem(shown, 0, 2), 2, true)?.id).toBe(2);
	});
	it('rolls back to the order before a failed move, without restoring removed titles', () => {
		const before = [item(1), item(2), item(3)];
		const after = [item(2), item(3), item(1)];
		expect(restoreOrder(before, after).map((i) => i.id)).toEqual([1, 2, 3]);
		const removedMeanwhile = [item(3), item(1)];
		expect(restoreOrder(before, removedMeanwhile).map((i) => i.id)).toEqual([1, 3]);
	});
	it('tells an unchanged order apart from a move', () => {
		expect(sameOrder(list, [...list])).toBe(true);
		expect(sameOrder(list, moveItem(list, 0, 1))).toBe(false);
	});
});
