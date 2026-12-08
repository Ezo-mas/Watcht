# Tech Debt

Serious, confirmed, deferred issues only. See `AGENTS.md` for logging rules.

Entry format:

### Short title

- **Where:** `path` (`function`)
- **Problem:** What is wrong
- **Impact:** What breaks, and when
- **Evidence:** How it was confirmed
- **Logged:** YYYY-MM-DD

## Open

### A repeated season number hides one of the seasons

- **Where:** `internal/catalog` (`SyncShow`, `SeasonEpisodes`)
- **Problem:** TMDB's season endpoint is addressed by season number (`/tv/{id}/season/{n}`). If a show's season list ever has two seasons with the same number, `SyncShow` fetches `/season/n` twice and gets the same season both times, so the other season's episodes are never stored. `SeasonEpisodes(show, n)` resolves to the lower TMDB season ID, which may be the season that was never fetched.
- **Impact:** For such a show, one season shows no or stale episodes, and progress for it is wrong. It only happens when TMDB's own data repeats a number; no real case has been seen.
- **Evidence:** Found by the review of M3 slice 4a, by reading `SyncShow` against the duplicate-number rule.
- **Logged:** 2026-10-31

### One failing title can stop every metadata refresh

- **Where:** `internal/catalog` (`Refresh`)
- **Problem:** A refresh run stops at the first error that isn't a 404, so that a TMDB outage doesn't hammer the provider. Items are taken oldest first, and a failed item's metadata time doesn't move. If one title fails the same way every time (a response that no longer decodes, or a value a CHECK rejects), it stays first, every run stops on it, and shows are never reached because movies are refreshed first.
- **Impact:** Metadata stops refreshing for every title until the code or TMDB's data changes. The job fails each hour and logs the error.
- **Evidence:** Found by the re-review of M3 slice 4b by reading `Refresh` against `ListRefreshMovies`' ordering; follows from the stop-on-error rule in the slice brief.
- **Logged:** 2026-10-31

### A season that never syncs blocks marking its whole show

- **Where:** `internal/tracking` (`MarkShow`), `internal/catalog` (`SyncShow`, `Refresh`)
- **Problem:** `MarkShow` refuses with `episodes_pending` until every regular season's episodes are stored, so it never marks part of a show. A season whose sync keeps failing with an error other than 404 (the job runs out of attempts, or its data keeps failing a CHECK) stays unfetched, and is only retried by `Refresh` while the show is recently viewed.
- **Impact:** "Mark show watched" stays refused for that show, with a message to reload. Marking season by season still works.
- **Evidence:** Found by the re-review of M4 slice 2, by reading `ShowEpisodesPending` against the sync job's retry rules.
- **Logged:** 2026-11-03

### Card grids send one rating and one watchlist read per card

- **Where:** `web/src/lib/components/CardRating.svelte`, `StripWatchlist.svelte` / `WatchlistButton.svelte` / `ListChooser.svelte` (load effects), used by `PosterCard` grids and `EpisodeRow`
- **Problem:** Each card reads your rating (`GET …/{id}/rating`) and, for movies and shows, its watchlist membership on its own. Only the Ratings page (ratings) and the Watchlist page (membership) seed the shared state from their list; every other grid fans out. That is about 50 rating reads (plus up to 50 membership reads) per page of history or watchlist, and 50 membership reads per page of Ratings; one rating read per episode on a season page; and 100 per chunk on All episodes, up to about 15,000 for a long-running daily show scrolled to the end.
- **Impact:** Slow grids and needless server and SQLite load. Browsers allow 6 HTTP/1.1 connections per host, so behind a reverse proxy without HTTP/2 the reads queue, and a save or mark made meanwhile waits behind them.
- **Fix (suggested):** A bulk lookup endpoint (ratings and membership for a list of kind and TMDB ID pairs), or the user's rating and membership embedded in list payloads (history, watchlist, season episodes, ratings), seeded into the shared state as the Ratings page does.
- **Evidence:** Found by the review of M4 slice 3b (ratings), by reading the strip components' load effects against the pages that render them.
- **Logged:** 2026-12-07
