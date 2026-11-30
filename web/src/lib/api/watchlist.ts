import { api } from './client';
import type { WatchlistItem, WatchlistKind, WatchlistPage } from './types';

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

export function watchlistPage(
	offset = 0,
	limit = 50,
	fetchFn?: typeof fetch
): Promise<WatchlistPage> {
	const query = new URLSearchParams({ offset: String(offset), limit: String(limit) });
	return api('GET', `/api/v1/watchlist?${query}`, undefined, fetchFn);
}
