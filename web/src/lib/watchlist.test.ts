import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
	lookupWatchlist,
	removeWatchlistItem,
	saveWatchlistItem,
	watchlistItem
} from './api/watchlist';
import type { WatchlistItem } from './api/types';
import { ApiError } from './api/client';
import { createWatchlistState, watchlistRevision } from './watchlist.svelte';

vi.mock('./api/watchlist', () => ({
	lookupWatchlist: vi.fn(),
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

function answer(value: WatchlistItem | null) {
	const items = { 603: value, 1396: value, 100: value };
	return { movies: items, shows: items };
}

describe('shared watchlist membership', () => {
	beforeEach(() => vi.resetAllMocks());

	it('shares concurrent and subsequent membership reads across repeated cards', async () => {
		const reply = deferred<WatchlistItem | null>();
		vi.mocked(lookupWatchlist).mockReturnValue(reply.promise.then(answer));
		const cache = createWatchlistState();
		const first = cache.load('movie', 603);
		const second = cache.load('movie', 603);
		reply.resolve(movie);
		await Promise.all([first, second]);
		await cache.load('movie', 603);
		expect(lookupWatchlist).toHaveBeenCalledTimes(1);
		expect(cache.entry('movie', 603).item).toEqual(movie);
	});

	it('reports failure for every member of a batch and coalesces retries', async () => {
		vi.mocked(lookupWatchlist).mockRejectedValueOnce(
			new ApiError(503, 'unavailable', 'Try later.')
		);
		const cache = createWatchlistState();
		await Promise.all([cache.load('movie', 603), cache.load('show', 1396)]);
		expect(cache.entry('movie', 603)).toMatchObject({ ready: false, error: 'Try later.' });
		expect(cache.entry('show', 1396)).toMatchObject({ ready: false, error: 'Try later.' });
		expect(lookupWatchlist).toHaveBeenCalledTimes(1);
		const show = { ...movie, kind: 'show' as const, tmdb_id: 1396 };
		vi.mocked(lookupWatchlist).mockResolvedValueOnce({
			movies: { 603: movie },
			shows: { 1396: show }
		});
		await Promise.all([cache.load('movie', 603, true), cache.load('show', 1396, true)]);
		expect(cache.entry('movie', 603)).toMatchObject({ ready: true, error: '', item: movie });
		expect(cache.entry('show', 1396)).toMatchObject({ ready: true, error: '', item: show });
		expect(lookupWatchlist).toHaveBeenCalledTimes(2);
		expect(lookupWatchlist).toHaveBeenLastCalledWith([
			{ kind: 'movie', id: 603 },
			{ kind: 'show', id: 1396 }
		]);
	});

	it('coalesces mixed kinds and resolves a successful chunk even when another fails', async () => {
		const targets = [
			...Array.from({ length: 99 }, (_, i) => ({ kind: 'movie' as const, id: 603 + i })),
			{ kind: 'show' as const, id: 603 },
			{ kind: 'show' as const, id: 1396 }
		];
		vi.mocked(lookupWatchlist)
			.mockResolvedValueOnce({
				movies: Object.fromEntries(
					targets.slice(0, 99).map(({ id }) => [id, id === 603 ? movie : null])
				),
				shows: { 603: null }
			})
			.mockRejectedValueOnce(new ApiError(503, 'unavailable', 'Try later.'));
		const cache = createWatchlistState();
		cache.setOwner(1);
		const reads = targets.map(({ kind, id }) => cache.load(kind, id));
		expect(cache.load('movie', 603)).toBe(reads[0]);
		expect(lookupWatchlist).not.toHaveBeenCalled();
		expect(cache.entry('movie', 603)).toMatchObject({ ready: false, busy: false });
		await Promise.all(reads);
		expect(lookupWatchlist).toHaveBeenCalledTimes(2);
		expect(lookupWatchlist).toHaveBeenNthCalledWith(1, targets.slice(0, 100));
		expect(lookupWatchlist).toHaveBeenNthCalledWith(2, targets.slice(100));
		expect(cache.entry('movie', 603)).toMatchObject({ ready: true, item: movie });
		expect(cache.entry('movie', 604)).toMatchObject({ ready: true, item: null });
		expect(cache.entry('show', 603)).toMatchObject({ ready: true, item: null });
		expect(cache.entry('show', 1396)).toMatchObject({ ready: false, error: 'Try later.' });
	});

	it('keeps movie and show membership separate even when TMDB IDs match', () => {
		const cache = createWatchlistState();
		cache.seed([movie]);
		expect(cache.entry('movie', 603).item).toEqual(movie);
		expect(cache.entry('show', 603).ready).toBe(false);
	});

	it('ignores a membership lookup that returns after marking the movie watched', async () => {
		const reply = deferred<WatchlistItem | null>();
		vi.mocked(lookupWatchlist).mockReturnValue(reply.promise.then(answer));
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
		vi.mocked(lookupWatchlist).mockResolvedValue(answer(null));
		const cache = createWatchlistState();
		await cache.load('movie', 603);
		await expect(cache.save('movie', 603)).rejects.toThrow('offline');
		expect(cache.entry('movie', 603)).toMatchObject({ item: null, busy: false });
	});

	it('clears membership and ignores in-flight reads when the account changes', async () => {
		const old = deferred<WatchlistItem | null>();
		const current = deferred<WatchlistItem | null>();
		vi.mocked(lookupWatchlist)
			.mockReturnValueOnce(old.promise.then(answer))
			.mockReturnValueOnce(current.promise.then(answer));
		const cache = createWatchlistState();
		cache.setOwner(1);
		const first = cache.load('movie', 603);
		await Promise.resolve();
		cache.setOwner(2);
		const second = cache.load('movie', 603);
		old.resolve(movie);
		await first;
		expect(cache.entry('movie', 603).ready).toBe(false);
		current.resolve(null);
		await second;
		expect(cache.entry('movie', 603)).toMatchObject({ ready: true, item: null });
		expect(lookupWatchlist).toHaveBeenCalledTimes(2);
	});

	it('drops reads still queued when the account changes', async () => {
		vi.mocked(lookupWatchlist).mockResolvedValue(answer(null));
		const cache = createWatchlistState();
		cache.setOwner(1);
		const old = cache.load('show', 1396);
		cache.setOwner(2);
		await Promise.all([old, cache.load('movie', 603)]);
		expect(lookupWatchlist).toHaveBeenCalledExactlyOnceWith([{ kind: 'movie', id: 603 }]);
		expect(cache.entry('show', 1396).ready).toBe(false);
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

	it('keeps a seeded title when a pending bulk response settles other titles', async () => {
		const reply = deferred<{ movies: { 603: null }; shows: { 1396: null } }>();
		vi.mocked(lookupWatchlist).mockReturnValueOnce(reply.promise);
		const cache = createWatchlistState();
		cache.setOwner(1);
		const reads = [cache.load('movie', 603), cache.load('show', 1396)];
		await Promise.resolve();
		cache.seed([movie], watchlistRevision());
		reply.resolve({ movies: { 603: null }, shows: { 1396: null } });
		await Promise.all(reads);
		expect(lookupWatchlist).toHaveBeenCalledOnce();
		expect(cache.entry('movie', 603)).toMatchObject({ ready: true, item: movie });
		expect(cache.entry('show', 1396)).toMatchObject({ ready: true, item: null });
	});

	it('ignores a membership read requested before a save that is still running', async () => {
		const read = deferred<WatchlistItem | null>();
		const saved = deferred<WatchlistItem>();
		vi.mocked(lookupWatchlist).mockReturnValue(read.promise.then(answer));
		vi.mocked(saveWatchlistItem).mockReturnValue(saved.promise);
		const cache = createWatchlistState();
		const loading = cache.load('movie', 603);
		const saving = cache.save('movie', 603);
		read.resolve(null);
		await loading;
		expect(cache.entry('movie', 603)).toMatchObject({ ready: false, busy: true });
		saved.resolve(movie);
		expect(await saving).toEqual(movie);
		expect(cache.entry('movie', 603)).toMatchObject({ ready: true, busy: false, item: movie });
		expect(lookupWatchlist).toHaveBeenCalledTimes(1);
	});

	it('does not seed a list page requested before a removal, and reports the removal', async () => {
		vi.mocked(removeWatchlistItem).mockResolvedValue(undefined);
		const cache = createWatchlistState();
		cache.seed([movie]);
		const requestedAt = watchlistRevision();
		await cache.remove('movie', 603);
		cache.seed([movie], requestedAt);
		expect(cache.entry('movie', 603)).toMatchObject({ ready: true, item: null });
		expect(cache.removedSince(movie, requestedAt)).toBe(true);
		expect(cache.removedSince(movie, watchlistRevision())).toBe(false);
	});

	it('runs one write per title at a time and keeps the server result', async () => {
		const saved = deferred<WatchlistItem>();
		vi.mocked(saveWatchlistItem).mockReturnValue(saved.promise);
		const cache = createWatchlistState();
		const saving = cache.save('movie', 603, { notes: 'Later' });
		expect(await cache.remove('movie', 603)).toBeUndefined();
		expect(await cache.save('movie', 603, { notes: 'Again' })).toBeUndefined();
		saved.resolve({ ...movie, notes: 'Later' });
		await saving;
		expect(saveWatchlistItem).toHaveBeenCalledTimes(1);
		expect(removeWatchlistItem).not.toHaveBeenCalled();
		expect(cache.entry('movie', 603)).toMatchObject({ busy: false, item: { notes: 'Later' } });
	});

	it('ignores a save response from the previous account', async () => {
		const saved = deferred<WatchlistItem>();
		vi.mocked(saveWatchlistItem).mockReturnValue(saved.promise);
		const cache = createWatchlistState();
		cache.setOwner(1);
		const saving = cache.save('movie', 603);
		cache.setOwner(2);
		saved.resolve(movie);
		expect(await saving).toBeUndefined();
		expect(cache.entry('movie', 603).ready).toBe(false);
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

	it('asks the server when a movie mark finishes after a newer save', async () => {
		vi.mocked(saveWatchlistItem).mockResolvedValue(movie);
		vi.mocked(watchlistItem).mockResolvedValue(movie);
		const cache = createWatchlistState();
		const markSentAt = watchlistRevision();
		await cache.save('movie', 603);
		cache.movieMarked(603, cache.generation, markSentAt);
		await vi.waitFor(() => expect(watchlistItem).toHaveBeenCalledTimes(1));
		await vi.waitFor(() => expect(cache.entry('movie', 603).item).toEqual(movie));
	});

	it('offers a retry when a write fails on a title that never loaded', async () => {
		const read = deferred<WatchlistItem | null>();
		vi.mocked(lookupWatchlist).mockReturnValue(read.promise.then(answer));
		vi.mocked(saveWatchlistItem).mockRejectedValue(new ApiError(500, 'internal', 'Server error'));
		const cache = createWatchlistState();
		const loading = cache.load('movie', 603);
		await expect(cache.save('movie', 603, { notes: 'Later' })).rejects.toThrow();
		read.resolve(movie);
		await loading;
		expect(cache.entry('movie', 603)).toMatchObject({ ready: false, busy: false });
		expect(cache.entry('movie', 603).error).not.toBe('');
	});
});
