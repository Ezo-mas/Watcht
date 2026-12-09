// Types for /api/v1 responses. They mirror the Go handlers in
// internal/httpapi; change both together.

/** The standard error body: {"error": {"code": "...", "message": "..."}}. */
export interface ErrorBody {
	error: { code: string; message: string };
}

/** A signed-in user (internal/httpapi userJSON). */
export interface User {
	id: number;
	username: string;
	is_admin: boolean;
}

/** GET /api/v1/auth/session. */
export interface SessionStatus {
	setup_required: boolean;
	user: User | null;
}

/** An account in admin user management (internal/httpapi accountJSON). */
export interface Account extends User {
	/** UTC, RFC 3339. */
	created_at: string;
}

/** An API token's description; the secret is only in CreatedToken. */
export interface APIToken {
	id: number;
	name: string;
	/** UTC, RFC 3339. */
	created_at: string;
}

/** POST /api/v1/tokens: the secret is shown this once and never again. */
export interface CreatedToken {
	token: APIToken;
	secret: string;
}

export interface SearchResult {
	media_type: 'movie' | 'show';
	tmdb_id: number;
	title: string;
	original_title: string;
	overview: string;
	date: string;
	poster_path: string;
	/** 342 px wide, or "" when TMDB has no image. */
	poster_url: string;
	vote_average: number;
}

export interface SearchResults {
	page: number;
	total_pages: number;
	total_results: number;
	results: SearchResult[];
}

export interface Genre {
	tmdb_id: number;
	name: string;
}

export interface Movie {
	tmdb_id: number;
	imdb_id: string;
	title: string;
	original_title: string;
	original_language: string;
	overview: string;
	tagline: string;
	status: string;
	poster_path: string;
	/** 342 px wide, or "" when TMDB has no image. */
	poster_url: string;
	backdrop_path: string;
	/** 1280 px wide, or "" when TMDB has no image. */
	backdrop_url: string;
	release_date: string;
	runtime: number;
	genres: Genre[];
	vote_average: number;
	vote_count: number;
}

export interface Season {
	tmdb_id: number;
	season_number: number;
	name: string;
	overview: string;
	poster_path: string;
	/** 342 px wide, or "" when TMDB has no image. */
	poster_url: string;
	air_date: string;
	episode_count: number;
	episodes_pending: boolean;
}

export interface Show {
	tmdb_id: number;
	imdb_id: string;
	tvdb_id: number;
	name: string;
	original_name: string;
	original_language: string;
	overview: string;
	tagline: string;
	status: string;
	poster_path: string;
	/** 342 px wide, or "" when TMDB has no image. */
	poster_url: string;
	backdrop_path: string;
	/** 1280 px wide, or "" when TMDB has no image. */
	backdrop_url: string;
	first_air_date: string;
	last_air_date: string;
	in_production: boolean;
	genres: Genre[];
	seasons: Season[];
	vote_average: number;
	vote_count: number;
}

export interface Episode {
	tmdb_id: number;
	season_number: number;
	episode_number: number;
	name: string;
	overview: string;
	still_path: string;
	/** 300 px wide, or "" when TMDB has no image. */
	still_url: string;
	/** Full size, for the episode page's hero; "" when TMDB has no image. */
	still_large_url: string;
	air_date: string;
	runtime: number;
	vote_average: number;
}

/** Every listed episode of a show; null while any season is still being fetched. */
export interface ShowEpisodes {
	show_tmdb_id: number;
	episodes_pending: boolean;
	episodes: Episode[] | null;
}

export interface SeasonDetails {
	show_tmdb_id: number;
	season: Season;
	episodes_pending: boolean;
	episodes: Episode[] | null;
}

/** Where a watch came from. Manual marks are the user's own. */
export type WatchSource = 'manual' | 'jellyfin' | 'plex' | 'trakt_import' | 'letterboxd_import';

/** One watch. Repeats of it merged by the dedupe rule aren't listed. */
export interface Watch {
	id: number;
	/** RFC 3339, UTC. For a watch with only a date, noon UTC on it: use watched_on. */
	watched_at: string;
	/**
	 * YYYY-MM-DD for a watch with a date but no time (a mark at the release or
	 * air date), shown as that date in every time zone; null otherwise.
	 */
	watched_on: string | null;
	source: WatchSource;
}

/**
 * When a mark is recorded: now (the default), a picked time, or the item's
 * release or air date (stored at noon UTC).
 */
export type MarkWhen = { at: 'now' } | { at: 'time'; time: Date } | { at: 'release' };

export interface MarkResult {
	watch: Watch;
	/** The watch this mark repeats (within 3 hours), or null for a new watch. */
	merged_into: number | null;
}

export interface EpisodeWatched {
	tmdb_id: number;
	/** The episode's season, for per-season progress; 0 is specials. */
	season_number: number;
	plays: number;
	last_watched_at: string;
	/** As Watch.watched_on, for the latest watch. */
	last_watched_on: string | null;
}

export interface HistoryMovie {
	tmdb_id: number;
	title: string;
	poster_path: string;
	poster_url: string;
	release_date: string;
	/** Minutes; 0 when TMDB has none. */
	runtime: number;
	/** TMDB's rating, 0 to 10; 0 when it has no votes. */
	vote_average: number;
}

export interface HistoryEpisode {
	tmdb_id: number;
	season_number: number;
	episode_number: number;
	name: string;
	still_path: string;
	still_url: string;
	/** YYYY-MM-DD, or empty when TMDB has none. */
	air_date: string;
	/** As for HistoryMovie. */
	runtime: number;
	vote_average: number;
	show: { tmdb_id: number; name: string; poster_path: string; poster_url: string };
}

/** A watch with what was watched: exactly one of movie and episode is set. */
export interface HistoryEntry extends Watch {
	movie: HistoryMovie | null;
	episode: HistoryEpisode | null;
}

export interface HistoryPage {
	entries: HistoryEntry[];
	/** Pass to historyPage for the next page; null on the last page. */
	next_cursor: string | null;
}

export type WatchlistKind = 'movie' | 'show';

/** One movie or show saved by the signed-in user, ordered by rank then id. */
export interface WatchlistItem {
	id: number;
	kind: WatchlistKind;
	tmdb_id: number;
	title: string;
	poster_path: string;
	poster_url: string;
	release_date: string;
	vote_average: number;
	notes: string;
	rank: number;
	added_at: string;
}

export interface WatchlistPage {
	items: WatchlistItem[];
	next_offset: number | null;
}

/** GET /api/v1/watchlist's sort: your order (rank), date added, release date, title, TMDB score. */
export type WatchlistSort = 'rank' | 'added' | 'release' | 'title' | 'score';
export type SortOrder = 'asc' | 'desc';

export interface WatchlistView {
	sort: WatchlistSort;
	order: SortOrder;
}

/** A title on the watchlist, as PUT /api/v1/watchlist/order names it. */
export interface WatchlistRef {
	kind: WatchlistKind;
	tmdb_id: number;
}

export type RatingKind = 'movie' | 'show' | 'episode';

/** The signed-in user's rating on the 1–10 scale. */
export interface Rating {
	value: number;
	rated_at: string;
}

interface RatingEntryDetails extends Rating {
	tmdb_id: number;
	title: string;
	poster_url: string;
	/** TMDB's score, 0 to 10 (an episode's own); 0 when it has none. */
	tmdb_vote_average: number;
	/** YYYY-MM-DD: release, first air, or air date; empty when unknown. */
	release_date: string;
}

export type RatingEntry = RatingEntryDetails &
	(
		| { kind: 'movie' | 'show' }
		| {
				kind: 'episode';
				show_tmdb_id: number;
				show_title: string;
				season_number: number;
				episode_number: number;
				episode_linkable: boolean;
		  }
	);

export interface RatingsPage {
	items: RatingEntry[];
	next_offset: number | null;
	/** How many ratings match the filters, across every page. */
	total: number;
}

/** GET /api/v1/ratings's sort: date rated, your score, title, release date. */
export type RatingSort = 'rated' | 'value' | 'title' | 'release';

/** The ratings list's filters and order, as GET /api/v1/ratings takes them. */
export interface RatingsQuery {
	/** Empty matches every kind. */
	kinds: RatingKind[];
	/** Scores from 1 to 10; empty matches every score. */
	values: number[];
	/** A title substring (at most 100 characters); empty matches everything. */
	q: string;
	sort: RatingSort;
	order: SortOrder;
}

/** Bulk reads include every requested TMDB ID; absent and unstored titles are null. */
export interface RatingsLookup {
	movies: Record<string, Rating | null>;
	shows: Record<string, Rating | null>;
	episodes: Record<string, Rating | null>;
}

export interface WatchlistLookup {
	movies: Record<string, WatchlistItem | null>;
	shows: Record<string, WatchlistItem | null>;
}
