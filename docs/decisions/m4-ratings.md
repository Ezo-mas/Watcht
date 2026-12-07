# M4 slice 3b: Personal ratings

Ratings are the second part of M4 slice 3, built on the watchlist changes in
draft PR #34. See the [rewrite plan](../rewrite-plan.md) for milestone status.

- Each user can rate a stored movie, show, or episode from 1 to 10. Episodes
  use their TMDB episode ID. Watching an item is independent of rating it.
- Migration 00011 stores one current score per user and item, the UTC time
  it was rated, and an optional raw payload for M5 imports. Saving the same
  score preserves its time and payload. A different manual score updates
  the time and clears the import payload. Like `watch_events`, ratings don't
  cascade when a catalog row is deleted: the delete fails, so any future
  catalog cleanup has to handle user data explicitly.
- `GET`, `PUT`, and `DELETE` on `/api/v1/movies/{id}/rating`,
  `/api/v1/shows/{id}/rating`, and `/api/v1/episodes/{id}/rating` use the
  authenticated data API guard. `PUT` accepts `{"value": 8}`. `GET` returns
  `{"rating": null}` for a stored item without a score. `DELETE` is idempotent
  for a stored item. Ratings work from stored metadata without a TMDB key.
- `GET /api/v1/ratings` returns scores newest first by default. It filters by
  repeatable `kind` (movie, show, episode) and `value` (1 to 10), and by `q`,
  a trimmed case-insensitive title substring of at most 100 characters (the
  catalog search limit) that also matches an episode's show name. `sort` is
  `rated`, `value`, `title`, or `release` and `order` is `asc` or `desc`;
  missing release dates sort last either way, and ties break by rating ID in
  the same direction. It accepts `limit` (default 50, maximum 100) and
  `offset`, and returns a nullable `next_offset` and a `total` matching the
  filters. Each item adds `tmdb_vote_average` (an episode's own score) and
  `release_date` (release, first air, or air date; empty when unknown).
  Filters and sorting are SQL parameters in a one-row subquery, because sqlc
  binds neither ORDER BY parameters nor list parameters safely on SQLite.
- Personal scores live in the title's ratings band, after TMDB's score, and
  on the Ratings page; card bars open them from their star. Household
  ratings summaries and dashboard statistics are separate work.
- Links from the ratings list carry the rated episode's TMDB ID alongside
  its display numbers. If catalog metadata no longer supplies an episode
  page, the card links to its show and its star still rates the episode.

## UI round (maintainer brief, 2026-12-06)

DESIGN.md's Ratings section has the details.

- A reusable 10-star control (`StarRating`), whole numbers only, replaces
  the 1–10 button grid. It's one slider: hover or arrow keys preview the
  score and its word, a click or Enter saves, Delete asks to remove.
- The score words (1 Awful to 10 Masterpiece) are in
  `#lib/rating-scale.js`.
- Detail pages (movie, show, episode) show your stars in the ratings band
  next to TMDB's score, marked "YOU"; "Rate it" left the action column.
  Removal is confirmed, since it drops the rated time and any import
  payload. The All episodes page has no band, so no show rating there.
- The card bar's TMDB heart is now a star: an outline until you rate the
  title, gold after; the percentage stays TMDB's. It opens a small modal
  dialog with a light backdrop blur (a native `<dialog>`, so the page
  behind is inert). Each card reads its rating once, as cards read
  watchlist membership; the Ratings page seeds the shared state from its
  list instead, skipping titles changed after the request started.
- Your rating has its own gold tokens (`rated`, `on-screen-rated`), apart
  from TMDB's orange.
- Ratings page cards keep the normal bar and show your score and word, the
  date rated, and TMDB's score (left out when it's 0) under the title.
  Episode cards' watchlist buttons are the show's, as on history.
- The Ratings page toolbar filters by title, kind, and score, sorts by date
  rated, rating, title, or release date, and groups by month (the default)
  or merged, the grouping only with Date rated. It's all in the URL.
  Seasons is a disabled placeholder (the API has no season ratings).
  "Load more" replaced the previous and next page links.
- Not done: IMDb or other sources in the band (later work), score badges on
  posters (left out on purpose), a Rate item in the card actions dialog.

## Verification

- `make check` passed on Windows with all 396 web tests and the built
  binary's smoke test. The four existing Unix permission tests skipped on
  Windows, where ACLs determine file access.
- The independent review found no remaining blockers after the episode
  identity and sign-out fixes.
- A browser walkthrough with recorded TMDB fixtures covered creating,
  changing, and removing scores, including a rating for a hidden episode.
  The Ratings page and picker were checked in light and dark at
  1440 × 900, 1280 × 720, and 390 × 844.
