import { error } from '@sveltejs/kit';
import { ratingsPage } from '#lib/api/ratings.js';
import { loadError } from '#lib/load-error.js';
import type { PageLoad } from './$types';

const limit = 50;

export const load: PageLoad = async ({ fetch, depends, url }) => {
	depends('app:ratings');
	const value = url.searchParams.get('offset') ?? '0';
	const offset = Number(value);
	if (
		!/^\d+$/.test(value) ||
		!Number.isSafeInteger(offset) ||
		offset > Number.MAX_SAFE_INTEGER - 100
	) {
		error(400, 'This ratings page has an invalid offset.');
	}
	try {
		const ratings = await ratingsPage(offset, limit, fetch);
		return { ratings, offset, previousOffset: Math.max(0, offset - limit) };
	} catch (e) {
		loadError(e);
	}
};
