import { watchlistPage } from '#lib/api/watchlist.js';
import { loadError } from '#lib/load-error.js';
import { watchlistRevision } from '#lib/watchlist.svelte.js';
import type { PageLoad } from './$types';

export const load: PageLoad = async ({ fetch, depends }) => {
	depends('app:watchlist');
	try {
		const requestedAt = watchlistRevision();
		return { watchlist: await watchlistPage(0, 50, fetch), watchlistRequestedAt: requestedAt };
	} catch (e) {
		loadError(e);
	}
};
