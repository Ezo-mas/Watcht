import { describe, expect, it } from 'vitest';
import { reconcileWatchlistPage } from './watchlist-view';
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
