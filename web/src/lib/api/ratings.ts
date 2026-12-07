import { api } from './client';
import type { Rating, RatingKind, RatingsLookup, RatingsPage, RatingsQuery } from './types';

const resource = { movie: 'movies', show: 'shows', episode: 'episodes' };

function itemPath(kind: RatingKind, id: number) {
	return `/api/v1/${resource[kind]}/${id}/rating`;
}

export async function getRating(
	kind: RatingKind,
	id: number,
	fetchFn?: typeof fetch
): Promise<Rating | null> {
	return (await api<{ rating: Rating | null }>('GET', itemPath(kind, id), undefined, fetchFn))
		.rating;
}

export async function setRating(
	kind: RatingKind,
	id: number,
	value: number,
	fetchFn?: typeof fetch
): Promise<Rating> {
	return (await api<{ rating: Rating }>('PUT', itemPath(kind, id), { value }, fetchFn)).rating;
}

export function removeRating(kind: RatingKind, id: number, fetchFn?: typeof fetch): Promise<void> {
	return api('DELETE', itemPath(kind, id), undefined, fetchFn);
}

/**
 * The query string for a page of the ratings list (no "?"): kind and value
 * repeat, q only when there's text, and sort and order always, so the
 * server never has to guess a direction.
 */
export function ratingsListQuery(view: RatingsQuery, offset = 0, limit = 50): string {
	const query = new URLSearchParams();
	for (const kind of view.kinds) query.append('kind', kind);
	for (const value of view.values) query.append('value', String(value));
	const q = view.q.trim();
	if (q) query.set('q', q);
	query.set('sort', view.sort);
	query.set('order', view.order);
	query.set('limit', String(limit));
	query.set('offset', String(offset));
	return query.toString();
}

export function ratingsPage(
	view: RatingsQuery,
	offset = 0,
	limit = 50,
	fetchFn?: typeof fetch
): Promise<RatingsPage> {
	return api('GET', `/api/v1/ratings?${ratingsListQuery(view, offset, limit)}`, undefined, fetchFn);
}

/** Reads at most 100 titles, including null for titles not stored locally. */
export function lookupRatings(
	targets: { kind: RatingKind; id: number }[],
	fetchFn?: typeof fetch
): Promise<RatingsLookup> {
	const query = new URLSearchParams();
	for (const target of targets) query.append(target.kind, String(target.id));
	return api('GET', `/api/v1/ratings/lookup?${query}`, undefined, fetchFn);
}
