import { api } from './client';
import type { Rating, RatingKind, RatingsPage } from './types';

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

export function ratingsPage(offset = 0, limit = 50, fetchFn?: typeof fetch): Promise<RatingsPage> {
	const query = new URLSearchParams({ offset: String(offset), limit: String(limit) });
	return api('GET', `/api/v1/ratings?${query}`, undefined, fetchFn);
}
