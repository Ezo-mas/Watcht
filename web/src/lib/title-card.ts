// The shared title card (TitleCard): what every card needs to know about
// its title to mark and rate it (DESIGN.md, Poster cards).

import type { RatingKind } from './api/types';

export interface CardTitle {
	kind: RatingKind;
	/** The movie's, show's, or episode's TMDB ID. */
	tmdbId: number;
	/** The name its controls and toasts use ("The Matrix", "Breaking Bad S01E02"). */
	name: string;
	/** Release date (movie) or air date (episode), YYYY-MM-DD; "" when unknown. */
	release: string;
	/** The community score, 0 to 10 (TMDB's vote average today); 0 for none. */
	community: number;
}
