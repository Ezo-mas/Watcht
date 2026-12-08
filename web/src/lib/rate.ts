// Saving or removing your rating, the same way from every control that
// does it (the ratings band's picker, a card badge's rating menu): the save, its toast, and telling the Ratings page or reloading
// the personal list. Removing takes effect at once, with no confirm; its
// toast offers Undo (maintainer decision, 2026-12-07; DESIGN.md, Ratings).

import type { Rating, RatingKind } from './api/types';
import { errorMessage } from './errors';
import { ratingChanged, type RatingChangeHandler } from './ratings-list.svelte';
import type { RatingTarget } from './ratings.svelte';
import { toast } from './toast.svelte';

/** What rateTitle needs from around the control. */
export interface RateDeps {
	ratings: {
		readonly generation: number;
		entry(kind: RatingKind, id: number): { rating: Rating | null | undefined };
		save(kind: RatingKind, id: number, value: number | null): Promise<boolean>;
	};
	/** The Ratings page's handler (ratingsListHere), if the control is on it. */
	list: RatingChangeHandler | undefined;
	/** Reloads the personal ratings list elsewhere (invalidate('app:ratings')). */
	reload: () => Promise<void>;
}

export type RateResult =
	| { type: 'saved' }
	/** Nothing was sent or it no longer matters (busy, not loaded, another account). */
	| { type: 'skipped' }
	| { type: 'failed'; message: string };

/**
 * Saves a score (1–10) or removes it (null). On success it toasts ("Rated
 * The Matrix 8/10.", or "Removed your rating for The Matrix." with Undo,
 * which puts the old score back) and updates the list. A failure is
 * returned, not shown: a menu keeps it inline, other callers toast it.
 * `onsaved` runs as soon as the save succeeds, before the list changes: a
 * modal menu closes there, so focus can move to the next card when the
 * Ratings page takes this one out (the page behind a modal is inert).
 */
export async function rateTitle(
	deps: RateDeps,
	target: RatingTarget,
	value: number | null,
	onsaved?: () => void
): Promise<RateResult> {
	const { ratings } = deps;
	const { kind, tmdbId, title } = target;
	const account = ratings.generation;
	const before = ratings.entry(kind, tmdbId).rating ?? null;
	try {
		if (!(await ratings.save(kind, tmdbId, value))) return { type: 'skipped' };
	} catch (e) {
		if (account !== ratings.generation) return { type: 'skipped' };
		return { type: 'failed', message: errorMessage(e) };
	}
	if (account !== ratings.generation) return { type: 'skipped' };
	onsaved?.();
	if (value === null) {
		const undo = before
			? {
					label: 'Undo',
					run: () => void undoRemoval(deps, target, before.value, account)
				}
			: undefined;
		toast.success(`Removed your rating for ${title}.`, undo);
	} else {
		toast.success(`Rated ${title} ${value}/10.`);
	}
	const now = value === null ? null : (ratings.entry(kind, tmdbId).rating ?? null);
	await ratingChanged(deps.list, kind, tmdbId, now, deps.reload);
	return { type: 'saved' };
}

/**
 * Undo puts the score back, unless the title was rated again meanwhile:
 * the newer score wins. The server stores it as a new rating, so its
 * date is today's and an imported rating's raw payload stays gone. It
 * reloads the list even on the Ratings page, whose card has already left.
 */
async function undoRemoval(deps: RateDeps, target: RatingTarget, value: number, account: number) {
	if (account !== deps.ratings.generation) return;
	// Not over a score saved since the removal (or one not known yet).
	if (deps.ratings.entry(target.kind, target.tmdbId).rating !== null) return;
	const result = await rateTitle({ ...deps, list: undefined }, target, value);
	if (result.type === 'failed') toast.error(result.message);
}
