import { ratingsPage } from '#lib/api/ratings.js';
import { loadError } from '#lib/load-error.js';
import { ratingsRevision } from '#lib/ratings.svelte.js';
import { parseRatingsView } from '#lib/ratings-view.js';
import type { PageLoad } from './$types';

export const load: PageLoad = async ({ fetch, depends, url }) => {
	depends('app:ratings');
	// Filters, sort, and grouping live in the URL, so reload and Back keep them.
	const view = parseRatingsView(url.searchParams);
	try {
		const requestedAt = ratingsRevision();
		return {
			ratings: await ratingsPage(view, 0, 50, fetch),
			ratingsRequestedAt: requestedAt,
			view
		};
	} catch (e) {
		loadError(e);
	}
};
