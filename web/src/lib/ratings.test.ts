import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from './api/client';
import { getRating, removeRating, setRating } from './api/ratings';
import type { Rating } from './api/types';
import { createRatingState, ratingsRevision } from './ratings.svelte';

vi.mock('./api/ratings', () => ({ getRating: vi.fn(), removeRating: vi.fn(), setRating: vi.fn() }));

const rating: Rating = { value: 8, rated_at: '2026-12-01T10:00:00Z' };

describe('shared ratings state', () => {
	beforeEach(() => vi.resetAllMocks());

	it('keeps a failed read distinct from no rating and allows a retry', async () => {
		vi.mocked(getRating)
			.mockRejectedValueOnce(new ApiError(503, 'unavailable', 'Try again later.'))
			.mockResolvedValueOnce(null);
		const store = createRatingState();
		store.setOwner(1);
		await store.load('movie', 603);
		expect(store.entry('movie', 603)).toMatchObject({
			rating: undefined,
			loadError: 'Try again later.',
			busy: false
		});
		await store.load('movie', 603);
		expect(store.entry('movie', 603)).toMatchObject({ rating: null, loadError: '', busy: false });
	});

	it('shares an in-flight write across detail routes without issuing a stale read', async () => {
		vi.mocked(getRating).mockResolvedValue(null);
		let finish!: (value: Rating) => void;
		vi.mocked(setRating).mockReturnValue(new Promise((resolve) => (finish = resolve)));
		const store = createRatingState();
		store.setOwner(1);
		await store.load('show', 1396);
		const writing = store.save('show', 1396, 8);
		await store.load('show', 1396);
		expect(getRating).toHaveBeenCalledExactlyOnceWith('show', 1396);
		expect(await store.save('show', 1396, 9)).toBe(false);
		finish(rating);
		expect(await writing).toBe(true);
		expect(store.entry('show', 1396)).toMatchObject({ rating, busy: false });
		expect(store.entry('movie', 1396).rating).toBeUndefined();
	});

	it('ignores a rating response after switching accounts', async () => {
		let finish!: (value: Rating) => void;
		vi.mocked(getRating)
			.mockReturnValueOnce(new Promise((resolve) => (finish = resolve)))
			.mockResolvedValueOnce(null);
		const store = createRatingState();
		store.setOwner(1);
		const loading = store.load('episode', 100);
		store.setOwner(2);
		await store.load('episode', 100);
		finish(rating);
		await loading;
		expect(store.entry('episode', 100)).toMatchObject({ rating: null, busy: false });
	});

	it('keeps a saved rating when removing it fails and clears it after a retry', async () => {
		vi.mocked(getRating).mockResolvedValue(rating);
		vi.mocked(removeRating).mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce();
		const store = createRatingState();
		store.setOwner(1);
		await store.load('episode', 100);
		await expect(store.save('episode', 100, null)).rejects.toThrow('offline');
		expect(store.entry('episode', 100)).toMatchObject({ rating, busy: false });
		expect(await store.save('episode', 100, null)).toBe(true);
		expect(store.entry('episode', 100)).toMatchObject({ rating: null, busy: false });
	});
	it('fills ratings from a list page without overwriting a newer answer or a save in flight', async () => {
		vi.mocked(getRating).mockResolvedValue({ value: 3, rated_at: '2026-12-05T10:00:00Z' });
		let finish!: (value: Rating) => void;
		vi.mocked(setRating).mockReturnValue(new Promise((resolve) => (finish = resolve)));
		const store = createRatingState();
		store.setOwner(1);
		const requestedAt = ratingsRevision();
		// Read after the list was requested: the list's older score must not win.
		await store.load('movie', 603);
		await store.load('show', 1396);
		const saving = store.save('show', 1396, 9);
		store.seed(
			[
				{ kind: 'movie', tmdb_id: 603, ...rating },
				{ kind: 'show', tmdb_id: 1396, ...rating },
				{ kind: 'episode', tmdb_id: 100, ...rating }
			],
			requestedAt
		);
		expect(store.entry('movie', 603).rating?.value).toBe(3);
		expect(store.entry('episode', 100).rating).toEqual(rating);
		finish({ value: 9, rated_at: '2026-12-07T10:00:00Z' });
		await saving;
		expect(store.entry('show', 1396).rating?.value).toBe(9);
		// A list requested after those answers fills them in.
		store.seed([{ kind: 'movie', tmdb_id: 603, ...rating }], ratingsRevision());
		expect(store.entry('movie', 603).rating).toEqual(rating);
	});

	it('ignores a list page from before an account switch, or with no one signed in', () => {
		const store = createRatingState();
		store.setOwner(1);
		const account = store.generation;
		store.setOwner(2);
		store.seed([{ kind: 'movie', tmdb_id: 603, ...rating }], ratingsRevision(), account);
		expect(store.entry('movie', 603).rating).toBeUndefined();
		store.setOwner(null);
		store.seed([{ kind: 'movie', tmdb_id: 603, ...rating }], ratingsRevision());
		expect(store.entry('movie', 603).rating).toBeUndefined();
	});

	it('lets a list requested after a read began settle that read, and drops its late answer', async () => {
		let finish!: (value: Rating) => void;
		vi.mocked(getRating).mockReturnValueOnce(new Promise((resolve) => (finish = resolve)));
		let saved!: (value: Rating) => void;
		vi.mocked(setRating).mockReturnValueOnce(new Promise((resolve) => (saved = resolve)));
		const store = createRatingState();
		store.setOwner(1);
		const loading = store.load('movie', 603);
		expect(store.entry('movie', 603).busy).toBe(true);
		// The list is requested after the read was sent: it's newer.
		store.seed([{ kind: 'movie', tmdb_id: 603, ...rating }], ratingsRevision());
		expect(store.entry('movie', 603)).toMatchObject({ rating, busy: false });
		// A save may start at once, and the old read finishing doesn't end it.
		const saving = store.save('movie', 603, 9);
		expect(store.entry('movie', 603).busy).toBe(true);
		finish({ value: 2, rated_at: '2026-01-01T10:00:00Z' });
		await loading;
		expect(store.entry('movie', 603)).toMatchObject({ rating, busy: true });
		saved({ value: 9, rated_at: '2026-12-07T10:00:00Z' });
		expect(await saving).toBe(true);
		expect(store.entry('movie', 603)).toMatchObject({ rating: { value: 9 }, busy: false });
		expect(getRating).toHaveBeenCalledOnce();
	});

	it('leaves a read sent after the list was requested to answer', async () => {
		let finish!: (value: Rating) => void;
		vi.mocked(getRating).mockReturnValueOnce(new Promise((resolve) => (finish = resolve)));
		const store = createRatingState();
		store.setOwner(1);
		const requestedAt = ratingsRevision();
		const loading = store.load('movie', 603);
		store.seed([{ kind: 'movie', tmdb_id: 603, ...rating }], requestedAt);
		expect(store.entry('movie', 603)).toMatchObject({ rating: undefined, busy: true });
		finish({ value: 3, rated_at: '2026-12-05T10:00:00Z' });
		await loading;
		expect(store.entry('movie', 603)).toMatchObject({ rating: { value: 3 }, busy: false });
	});
});
