import { describe, expect, it, vi } from 'vitest';
import { removeWatchlistItem, saveWatchlistItem, watchlistItem, watchlistPage } from './watchlist';
import { ApiError } from './client';

function response(body: unknown, status = 200) {
	return vi.fn(async () => new Response(status === 204 ? null : JSON.stringify(body), { status }));
}

describe('watchlist endpoints', () => {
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
