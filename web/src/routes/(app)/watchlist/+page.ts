import { watchlistPage } from '#lib/api/watchlist.js';
import { loadError } from '#lib/load-error.js';
import { watchlistRevision } from '#lib/watchlist.svelte.js';
import { parseWatchlistView } from '#lib/watchlist-view.js';
import type { PageLoad } from './$types';

export const load: PageLoad = async ({ fetch, depends, url }) => {
	depends('app:watchlist');
	// The sort lives in the URL (?sort=added&order=asc), so reload and Back keep it.
	const view = parseWatchlistView(url.searchParams);
	try {
		const requestedAt = watchlistRevision();
		return {
			watchlist: await watchlistPage(0, 50, fetch, view),
			watchlistRequestedAt: requestedAt,
			view
		};
	} catch (e) {
		loadError(e);
	}
};
