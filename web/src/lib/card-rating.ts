// The rating badge in a card's top-right corner (DESIGN.md, Poster cards):
// what it shows and says for each state, kept here so it can be tested
// without a DOM.

import type { Rating } from './api/types';
import { ratingSpoken, ratingWord } from './rating-scale';

/**
 * The community score in the badge's top slot. TMDB's vote average today;
 * it becomes an average across sources later, so nothing here is specific
 * to one site (maintainer decision, 2026-12-07).
 */
export interface CommunityScore {
	/** 0 to 10; 0 means no score, and the slot is left out. */
	value: number;
	/** Where it comes from, for its name and tooltip ("TMDB"). */
	source: string;
}

export interface BadgeView {
	/** The community score to one decimal ("7.7"); "" when there's none. */
	community: string;
	/** Your score; null when you haven't rated it; undefined while unknown (loading or failed). */
	yours: number | null | undefined;
	/** Your rating couldn't be read, so the badge mustn't offer "Rate" as if you had none. */
	failed: boolean;
	/** The button's name: both scores, then what it does. */
	name: string;
	/** The tooltip's lines (it repeats the name, so it's hidden from screen readers). */
	tip: string[];
}

/** One decimal, or "" for no score (0, or anything not a positive number). */
export function communityText(score: CommunityScore | undefined): string {
	return score && score.value > 0 ? score.value.toFixed(1) : '';
}

export function badgeView(
	entry: { rating: Rating | null | undefined; loadError: string },
	title: string,
	score: CommunityScore | undefined
): BadgeView {
	const community = communityText(score);
	const failed = !!entry.loadError;
	const yours = entry.rating !== undefined && !failed ? (entry.rating?.value ?? null) : undefined;
	const communityName = community ? `${score!.source} score ${community}.` : '';
	const action = yours
		? `Your rating: ${ratingSpoken(yours)}. Change your rating of ${title}`
		: yours === null || (!community && !failed)
			? `Rate ${title}`
			: `Your rating of ${title}`;
	const tip = [
		community ? `${score!.source} ${community}` : '',
		yours
			? `Your rating ${yours}, ${ratingWord(yours)}`
			: yours === null
				? 'Rate it'
				: 'Your rating'
	].filter(Boolean);
	return {
		community,
		yours,
		failed,
		name: [communityName, action].filter(Boolean).join(' '),
		tip
	};
}
