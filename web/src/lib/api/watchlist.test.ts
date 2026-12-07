import { describe, expect, it, vi } from 'vitest';
import {
	lookupWatchlist,
	moveWatchlistItem,
	removeWatchlistItem,
	saveWatchlistItem,
	watchlistItem,
	watchlistPage
} from './watchlist';
import { ApiError } from './client';

function response(body: unknown, status = 200) {
	return vi.fn(async () => new Response(status === 204 ? null : JSON.stringify(body), { status }));
}

describe('watchlist endpoints', () => {
	it('sends repeated TMDB IDs by kind to the membership lookup', async () => {
		const result = { movies: { 603: null }, shows: { 1396: null, 1397: null } };
		const request = response(result);
		expect(
			await lookupWatchlist(
				[
					{ kind: 'movie', id: 603 },
					{ kind: 'show', id: 1396 },
					{ kind: 'show', id: 1397 }
				],
				request
			)
		).toEqual(result);
		expect(request).toHaveBeenCalledExactlyOnceWith(
			'/api/v1/watchlist/lookup?movie=603&show=1396&show=1397',
			expect.objectContaining({ method: 'GET' })
		);
	});

	it('reads membership without turning an absent entry into an error', async () => {
		const request = response({ item: null });
		expect(await watchlistItem('show', 1396, request)).toBeNull();
		expect(request).toHaveBeenCalledWith(
			'/api/v1/shows/1396/watchlist',
			expect.objectContaining({ method: 'GET' })
		);
	});
	it('preserves omitted note and rank fields when adding', async () => {
		const request = response({ item: { id: 1 } });
		await saveWatchlistItem('movie', 603, {}, request);
		expect(request).toHaveBeenCalledWith(
			'/api/v1/movies/603/watchlist',
			expect.objectContaining({ method: 'PUT', body: '{}' })
		);
	});
	it('sends explicit empty notes and zero ranks', async () => {
		const request = response({ item: { id: 1 } });
		await saveWatchlistItem('movie', 603, { notes: '', rank: 0 }, request);
		expect(request).toHaveBeenCalledWith(
			'/api/v1/movies/603/watchlist',
			expect.objectContaining({ body: '{"notes":"","rank":0}' })
		);
	});
	it('passes paging boundaries through unchanged', async () => {
		const page = { items: [], next_offset: 100 };
		const request = response(page);
		expect(await watchlistPage(50, 50, request)).toEqual(page);
		expect(request).toHaveBeenCalledWith(
			'/api/v1/watchlist?offset=50&limit=50',
			expect.objectContaining({ method: 'GET' })
		);
	});
	it('asks for a sorted page when given a view', async () => {
		const request = response({ items: [], next_offset: null });
		await watchlistPage(0, 50, request, { sort: 'release', order: 'desc' });
		expect(request).toHaveBeenCalledWith(
			'/api/v1/watchlist?offset=0&limit=50&sort=release&order=desc',
			expect.objectContaining({ method: 'GET' })
		);
	});
	it('moves a title before another one in a single request', async () => {
		const request = response(null, 204);
		await moveWatchlistItem(
			{ kind: 'show', tmdb_id: 95396 },
			{ kind: 'movie', tmdb_id: 496243 },
			request
		);
		expect(request).toHaveBeenCalledTimes(1);
		expect(request).toHaveBeenCalledWith(
			'/api/v1/watchlist/order',
			expect.objectContaining({
				method: 'PUT',
				body: '{"kind":"show","tmdb_id":95396,"before":{"kind":"movie","tmdb_id":496243}}'
			})
		);
	});
	it('sends an explicit null to move a title to the end, and keeps only the identifiers', async () => {
		const request = response(null, 204);
		const item = { kind: 'movie' as const, tmdb_id: 603, title: 'The Matrix', rank: 4 };
		await moveWatchlistItem(item, null, request);
		expect(request).toHaveBeenCalledWith(
			'/api/v1/watchlist/order',
			expect.objectContaining({ body: '{"kind":"movie","tmdb_id":603,"before":null}' })
		);
	});
	it('rejects a failed move with the server error', async () => {
		const request = response(
			{ error: { code: 'not_found', message: 'Not on your watchlist.' } },
			404
		);
		await expect(moveWatchlistItem({ kind: 'movie', tmdb_id: 603 }, null, request)).rejects.toEqual(
			new ApiError(404, 'not_found', 'Not on your watchlist.')
		);
	});
	it('removes without a JSON body', async () => {
		const request = response(null, 204);
		await removeWatchlistItem('show', 1396, request);
		expect(request).toHaveBeenCalledWith(
			'/api/v1/shows/1396/watchlist',
			expect.objectContaining({ method: 'DELETE', body: undefined })
		);
	});
	it('retains server failures rather than treating a lookup as not listed', async () => {
		const request = response({ error: { code: 'unavailable', message: 'Try later.' } }, 503);
		await expect(watchlistItem('movie', 603, request)).rejects.toEqual(
			new ApiError(503, 'unavailable', 'Try later.')
		);
	});
});
