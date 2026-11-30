import type { WatchlistItem, WatchlistPage } from './api/types';

/** A late list response cannot restore a title removed while that request was running. */
export function reconcileWatchlistPage(
	page: WatchlistPage,
	removed: (item: WatchlistItem) => boolean
): WatchlistPage {
	const items = page.items.filter((item) => !removed(item));
	const difference = page.items.length - items.length;
	return {
		items,
		next_offset: page.next_offset === null ? null : Math.max(0, page.next_offset - difference)
	};
}
