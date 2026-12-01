import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from './api/client';
import { getRating, removeRating, setRating } from './api/ratings';
import type { Rating } from './api/types';
import { createRatingState } from './ratings.svelte';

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
});
