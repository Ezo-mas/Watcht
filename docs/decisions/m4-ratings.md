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
- `GET /api/v1/ratings` returns scores newest first, breaking timestamp ties
  by rating ID. It accepts `limit` (default 50, maximum 100) and `offset`, and
  returns a nullable `next_offset`.
- Personal scores live in the detail page's action column and on the Ratings
  page. The public TMDB score remains in the title's ratings band. Household
  ratings summaries and dashboard statistics are separate work.
- Links from the ratings list carry the rated episode's TMDB ID alongside
  its display numbers. If catalog metadata no longer supplies an episode
  page, the card links to its show and offers the same picker beside the
  original rating.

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
