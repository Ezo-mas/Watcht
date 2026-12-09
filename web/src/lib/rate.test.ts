import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from './api/client';
import type { Rating } from './api/types';
import { rateTitle, type RateDeps } from './rate';
import { toast } from './toast.svelte';

const target = { kind: 'movie' as const, tmdbId: 603, title: 'The Matrix' };
const eight: Rating = { value: 8, rated_at: '2026-12-01T10:00:00Z' };

/** A stand-in for the shared ratings state: save applies at once unless told otherwise. */
function setup(start: Rating | null = eight) {
	const state = { rating: start as Rating | null | undefined, generation: 1 };
	const save = vi.fn(async (_kind: string, _id: number, value: number | null) => {
		state.rating = value === null ? null : { value, rated_at: '2026-12-07T09:00:00Z' };
		return true;
	});
	const deps: RateDeps = {
		ratings: {
			get generation() {
				return state.generation;
			},
			entry: () => ({ rating: state.rating }),
			save
		},
		list: undefined,
		reload: vi.fn(async () => {})
	};
	return { state, save, deps };
}

describe('saving and removing a rating (rateTitle)', () => {
	beforeEach(() => toast.clear());
	afterEach(() => toast.clear());

	it('removes at once, with no confirm, and offers Undo in its toast', async () => {
		const { save, deps } = setup();
		expect(await rateTitle(deps, target, null)).toEqual({ type: 'saved' });
		expect(save).toHaveBeenCalledExactlyOnceWith('movie', 603, null);
		expect(toast.items[0]).toMatchObject({
			tone: 'success',
			message: 'Removed your rating for The Matrix.',
			action: { label: 'Undo' }
		});
		expect(deps.reload).toHaveBeenCalledTimes(1);
	});

	it('puts the old score back on Undo and reloads the list', async () => {
		const { state, save, deps } = setup();
		const list = vi.fn();
		await rateTitle({ ...deps, list }, target, null);
		expect(list).toHaveBeenCalledWith('movie', 603, null);
		toast.act(toast.items[0].id);
		await vi.waitFor(() => expect(save).toHaveBeenCalledTimes(2));
		expect(save).toHaveBeenLastCalledWith('movie', 603, 8);
		expect(state.rating?.value).toBe(8);
		// The Ratings page's card has gone, so the list reloads rather than patching.
		await vi.waitFor(() => expect(deps.reload).toHaveBeenCalledTimes(1));
		expect(list).toHaveBeenCalledTimes(1);
		expect(toast.items[0].message).toBe('Rated The Matrix 8/10.');
	});

	it('does not undo into another account', async () => {
		const { state, save, deps } = setup();
		await rateTitle(deps, target, null);
		state.generation = 2;
		toast.act(toast.items[0].id);
		await Promise.resolve();
		expect(save).toHaveBeenCalledTimes(1);
	});

	it('does not undo over a score saved after the removal', async () => {
		const { save, deps } = setup();
		await rateTitle(deps, target, null);
		const undo = toast.items[0].id;
		await rateTitle(deps, target, 5);
		toast.act(undo);
		await Promise.resolve();
		expect(save).toHaveBeenCalledTimes(2);
		expect(save).toHaveBeenLastCalledWith('movie', 603, 5);
	});

	it('saves a score with a plain toast and tells the Ratings page', async () => {
		const { deps } = setup(null);
		const list = vi.fn();
		await rateTitle({ ...deps, list }, target, 9);
		expect(toast.items[0]).toMatchObject({ message: 'Rated The Matrix 9/10.' });
		expect(toast.items[0].action).toBeUndefined();
		expect(list).toHaveBeenCalledWith('movie', 603, { value: 9, rated_at: '2026-12-07T09:00:00Z' });
		expect(deps.reload).not.toHaveBeenCalled();
	});

	it('lets a modal menu close before the Ratings page takes the card out', async () => {
		const { deps } = setup();
		const order: string[] = [];
		const list = vi.fn(() => void order.push('list'));
		await rateTitle({ ...deps, list }, target, null, () => order.push('closed'));
		expect(order).toEqual(['closed', 'list']);
	});

	it('returns a failure for the caller to show, without a toast', async () => {
		const { save, deps } = setup();
		save.mockRejectedValueOnce(new ApiError(500, 'internal', 'Server error'));
		const onsaved = vi.fn();
		const result = await rateTitle(deps, target, null, onsaved);
		expect(result.type).toBe('failed');
		expect(onsaved).not.toHaveBeenCalled();
		expect(toast.items).toEqual([]);
		expect(deps.reload).not.toHaveBeenCalled();
	});

	it('skips quietly when nothing was sent', async () => {
		const { save, deps } = setup();
		save.mockResolvedValueOnce(false);
		expect(await rateTitle(deps, target, 5)).toEqual({ type: 'skipped' });
		expect(toast.items).toEqual([]);
	});
});
