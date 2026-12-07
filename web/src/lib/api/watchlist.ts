import { api } from './client';
import type {
	WatchlistItem,
	WatchlistKind,
	WatchlistLookup,
	WatchlistPage,
	WatchlistRef,
	WatchlistView
} from './types';

function itemPath(kind: WatchlistKind, id: number): string {
	return `/api/v1/${kind === 'movie' ? 'movies' : 'shows'}/${id}/watchlist`;
}

export async function watchlistItem(
	kind: WatchlistKind,
	id: number,
	fetchFn?: typeof fetch
): Promise<WatchlistItem | null> {
	return (await api<{ item: WatchlistItem | null }>('GET', itemPath(kind, id), undefined, fetchFn))
		.item;
}

export async function saveWatchlistItem(
	kind: WatchlistKind,
	id: number,
	changes: { notes?: string; rank?: number } = {},
	fetchFn?: typeof fetch
): Promise<WatchlistItem> {
	return (await api<{ item: WatchlistItem }>('PUT', itemPath(kind, id), changes, fetchFn)).item;
}

export function removeWatchlistItem(
	kind: WatchlistKind,
	id: number,
	fetchFn?: typeof fetch
): Promise<void> {
	return api('DELETE', itemPath(kind, id), undefined, fetchFn);
}

/** A page of the watchlist; without a view the server's default (your order, first to last). */
export function watchlistPage(
	offset = 0,
	limit = 50,
	fetchFn?: typeof fetch,
	view?: WatchlistView
): Promise<WatchlistPage> {
	const query = new URLSearchParams({ offset: String(offset), limit: String(limit) });
	if (view) {
		query.set('sort', view.sort);
		query.set('order', view.order);
	}
	return api('GET', `/api/v1/watchlist?${query}`, undefined, fetchFn);
}

/** Moves a title in your order to just before `before`, or to the end (null). */
export function moveWatchlistItem(
	item: WatchlistRef,
	before: WatchlistRef | null,
	fetchFn?: typeof fetch
): Promise<void> {
	return api(
		'PUT',
		'/api/v1/watchlist/order',
		{
			kind: item.kind,
			tmdb_id: item.tmdb_id,
			before: before && { kind: before.kind, tmdb_id: before.tmdb_id }
		},
		fetchFn
	);
}

/** Reads at most 100 titles, including null for titles not stored locally. */
export function lookupWatchlist(
	targets: { kind: WatchlistKind; id: number }[],
	fetchFn?: typeof fetch
): Promise<WatchlistLookup> {
	const query = new URLSearchParams();
	for (const target of targets) query.append(target.kind, String(target.id));
	return api('GET', `/api/v1/watchlist/lookup?${query}`, undefined, fetchFn);
}
