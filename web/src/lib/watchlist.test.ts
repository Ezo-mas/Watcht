import { beforeEach, describe, expect, it, vi } from 'vitest';
import { removeWatchlistItem, saveWatchlistItem, watchlistItem } from './api/watchlist';
import type { WatchlistItem } from './api/types';
import { ApiError } from './api/client';
import { createWatchlistState, watchlistRevision } from './watchlist.svelte';

vi.mock('./api/watchlist', () => ({
	watchlistItem: vi.fn(),
	saveWatchlistItem: vi.fn(),
	removeWatchlistItem: vi.fn()
}));

const movie: WatchlistItem = {
	id: 1,
	kind: 'movie',
	tmdb_id: 603,
	title: 'The Matrix',
	poster_path: '',
	poster_url: '',
	release_date: '1999-03-30',
	vote_average: 8,
	notes: '',
	rank: 1,
	added_at: '2026-11-30T12:00:00Z'
};

function deferred<T>() {
	let resolve!: (value: T) => void;
	const promise = new Promise<T>((done) => (resolve = done));
	return { promise, resolve };
}

describe('shared watchlist membership', () => {
	beforeEach(() => vi.resetAllMocks());

	it('shares concurrent and subsequent membership reads across repeated cards', async () => {
		const reply = deferred<WatchlistItem | null>();
		vi.mocked(watchlistItem).mockReturnValue(reply.promise);
		const cache = createWatchlistState();
		const first = cache.load('movie', 603);
		const second = cache.load('movie', 603);
		reply.resolve(movie);
		await Promise.all([first, second]);
		await cache.load('movie', 603);
		expect(watchlistItem).toHaveBeenCalledTimes(1);
		expect(cache.entry('movie', 603).item).toEqual(movie);
	});

	it('does not equate a failed read with absent membership, and retries', async () => {
		vi.mocked(watchlistItem)
			.mockRejectedValueOnce(new ApiError(503, 'unavailable', 'Try later.'))
			.mockResolvedValueOnce(movie);
		const cache = createWatchlistState();
		await cache.load('movie', 603);
		expect(cache.entry('movie', 603)).toMatchObject({ ready: false, error: 'Try later.' });
		await cache.load('movie', 603, true);
		expect(cache.entry('movie', 603)).toMatchObject({ ready: true, error: '', item: movie });
	});

	it('keeps movie and show membership separate even when TMDB IDs match', () => {
		const cache = createWatchlistState();
		cache.seed([movie]);
		expect(cache.entry('movie', 603).item).toEqual(movie);
		expect(cache.entry('show', 603).ready).toBe(false);
	});

	it('ignores a membership lookup that returns after marking the movie watched', async () => {
		const reply = deferred<WatchlistItem | null>();
		vi.mocked(watchlistItem).mockReturnValue(reply.promise);
		const cache = createWatchlistState();
		const loading = cache.load('movie', 603);
		cache.movieMarked(603);
		reply.resolve(movie);
		await loading;
		expect(cache.entry('movie', 603)).toMatchObject({ ready: true, item: null });
	});

	it('rechecks the server when a delayed save response races a successful movie mark', async () => {
		const reply = deferred<WatchlistItem>();
		vi.mocked(saveWatchlistItem).mockReturnValue(reply.promise);
		vi.mocked(watchlistItem).mockResolvedValue(null);
		const cache = createWatchlistState();
		const saving = cache.save('movie', 603);
		cache.movieMarked(603);
		reply.resolve(movie);
		expect(await saving).toBeNull();
		expect(watchlistItem).toHaveBeenCalledExactlyOnceWith('movie', 603);
		expect(cache.entry('movie', 603).item).toBeNull();
	});

	it('preserves membership when a removal fails', async () => {
		vi.mocked(removeWatchlistItem).mockRejectedValue(new Error('offline'));
		const cache = createWatchlistState();
		cache.seed([movie]);
		await expect(cache.remove('movie', 603)).rejects.toThrow('offline');
		expect(cache.entry('movie', 603)).toMatchObject({ item: movie, busy: false });
	});

	it('does not write again when Add is repeated for an already saved title', async () => {
		const cache = createWatchlistState();
		cache.seed([movie]);
		expect(await cache.save('movie', 603)).toEqual(movie);
		expect(await cache.save('movie', 603)).toEqual(movie);
		expect(saveWatchlistItem).not.toHaveBeenCalled();
		expect(removeWatchlistItem).not.toHaveBeenCalled();
	});

	it('still writes explicit note/order changes for a saved title', async () => {
		vi.mocked(saveWatchlistItem).mockResolvedValue({ ...movie, notes: 'Together', rank: 0 });
		const cache = createWatchlistState();
		cache.seed([movie]);
		await cache.save('movie', 603, { notes: 'Together', rank: 0 });
		expect(saveWatchlistItem).toHaveBeenCalledExactlyOnceWith('movie', 603, {
			notes: 'Together',
			rank: 0
		});
	});

	it('does not optimistically claim a failed addition succeeded', async () => {
		vi.mocked(saveWatchlistItem).mockRejectedValue(new Error('offline'));
		vi.mocked(watchlistItem).mockResolvedValue(null);
		const cache = createWatchlistState();
		await cache.load('movie', 603);
		await expect(cache.save('movie', 603)).rejects.toThrow('offline');
		expect(cache.entry('movie', 603)).toMatchObject({ item: null, busy: false });
	});

	it('clears membership and ignores in-flight reads when the account changes', async () => {
		const old = deferred<WatchlistItem | null>();
		const current = deferred<WatchlistItem | null>();
		vi.mocked(watchlistItem).mockReturnValueOnce(old.promise).mockReturnValueOnce(current.promise);
		const cache = createWatchlistState();
		cache.setOwner(1);
		const first = cache.load('movie', 603);
		cache.setOwner(2);
		const second = cache.load('movie', 603);
		old.resolve(movie);
		await first;
		expect(cache.entry('movie', 603).ready).toBe(false);
		current.resolve(null);
		await second;
		expect(cache.entry('movie', 603)).toMatchObject({ ready: true, item: null });
		expect(watchlistItem).toHaveBeenCalledTimes(2);
	});

	it('does not seed an old list response over a later successful movie mark', () => {
		const cache = createWatchlistState();
		const requestedAt = watchlistRevision();
		cache.movieMarked(603);
		cache.seed([movie], requestedAt);
		expect(cache.entry('movie', 603).item).toBeNull();
		cache.seed([movie], watchlistRevision());
		expect(cache.entry('movie', 603).item).toEqual(movie);
	});

	it('ignores the completion of a movie mark from the previous account', () => {
		const cache = createWatchlistState();
		cache.setOwner(1);
		const account = cache.generation;
		cache.setOwner(2);
		cache.seed([movie]);
		cache.movieMarked(603, account);
		expect(cache.entry('movie', 603).item).toEqual(movie);
	});
});
