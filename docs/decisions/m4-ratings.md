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
- `GET /api/v1/ratings/lookup` accepts repeatable `movie`, `show`, and
  `episode` TMDB IDs. IDs must be positive integers, and each request
  accepts at most 100 IDs total, including duplicates. Invalid queries
  return 400 `invalid_request`. The response has `movies`, `shows`, and
  `episodes` maps keyed by TMDB ID. Each requested ID maps to
  `{"value":8,"rated_at":"..."}` or `null` if the caller has no rating
  or the title is unstored. An unused kind returns an empty map. The
  route accepts both sessions and API tokens.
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
  behind is inert). Cards share their rating reads. The state batches
  reads queued in the same tick into requests of up to 100 IDs. The
  Ratings page seeds the shared state from its list, skipping titles
  changed after the request started. All episodes still adds cards in
  chunks of 100 as the user scrolls.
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

## Review fixes (2026-12-07)

- The Ratings page no longer reloads for a change made on it. A new score
  patches its card in place; a removed rating takes its card out (faded,
  the rest slide up, focus to the next card or the heading), and the
  next page's offset and the total drop by one. A re-rated card stays
  in place, in its loaded month (`listed_at`), and in a filtered view
  even if it no longer matches, until the next view change or reload.
  Other pages still invalidate `app:ratings`.
- The Ratings and Watchlist pages seed the shared state while rendering
  (an untracked `$derived.by`), before the cards' load effects run. A
  rating list requested after a read was sent settles that read and
  drops its answer.
- A removed rating's card drops its date and score until the card goes,
  instead of showing the list's old score.
- The star slider always has an `aria-valuenow` (1 when unrated, with
  "Not rated" as its text). A mouse click saves only after the pointer
  moved over the stars, and a release above or below them picks nothing.
- The title filter's timer and the toolbar build on the view last asked
  for, so a quick second change keeps the first.

## Cards and band round (maintainer direction, 2026-12-07)

DESIGN.md's Poster cards and Ratings sections have the details. This
round supersedes the earlier notes on the card bar's star, confirmed
removal, and "score badges on posters (left out on purpose)".

- **Rating badge on cards.** The star and TMDB percentage left the card
  bar. A badge over the poster's top-right corner (`CardRating`) stacks
  a community score over your slot: a gold star and your score, or
  "Rate". Community first because the band reads the same way (sources,
  then YOU) and your slot stays put whether or not there's a community
  score. A click or tap opens the rating dialog; with a mouse, hovering
  shows ten quick stars under it, and a click on one saves. The quick
  stars are mouse-only and hidden from assistive tech, since the dialog
  does the same from the focusable badge. Episode rows put the badge on
  the still; seasons have none.
- **The community score (maintainer decision, 2026-12-07).** The badge's
  first number is TMDB's vote average for now (one decimal, labelled
  TMDB, hidden at 0). It will later become an average across sources,
  not an IMDb score, so the slot is generic in code (the `community`
  prop, `CommunityScore` in `#lib/card-rating.js`) and in DESIGN.md.
  Averaging needs more sources (M8) and an API field for the average.
- **One card for every view.** History, the watchlist, and the Ratings
  page share `TitleCard`, so Ratings cards gained Mark as watched. No
  card has a ⋯ menu any more (see the watchlist decisions).
- **Ratings band.** The inline star line became a compact button ("★ 8
  Great" or "Rate") that opens the stars in a small popover above it,
  with the same contents as the card dialog.
- **Removal is immediate everywhere** (band, card dialog, Ratings page,
  the Delete key), with no confirm. The toast has Undo, which saves the
  old score back as a new rating: its date becomes today's and an
  imported rating's raw payload isn't restored (the API has no restore,
  and the confirm existed to protect those; the maintainer chose speed).
  All rating controls save through `rateTitle` in `#lib/rate.js`.

## Card rating follow-up (maintainer direction, 2026-12-07)

This supersedes the previous round's gold star in the badge's slot and
the quick stars on mouse hover; cards have no quick stars now.

- Both scores on cards are numbers, with your score in gold below
  TMDB's. Unrated cards show the TMDB number and reveal "Rate" below it
  on badge hover or keyboard focus. Without a TMDB score, "Rate" is
  visible at rest. Click, tap, or Enter on the badge opens the star
  picker. The "Rate" row stays visible while the picker is open.
  Title pages retain their star icon and picker.
- Ratings cards show the date below the title. Both scores live in the
  badge. The poster link has no title tooltip (2026-12-08).
- The shared card action strip is 44 px tall on phones and 40 px
  from `sm`. Its buttons fill square targets.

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
- Review fixes (2026-12-07): `make check` passed on Fedora (Node 24):
  Go lint with 0 issues, all Go packages with no skipped tests,
  svelte-check with 0 errors, all 531 web tests in 55 files, and the
  built binary's smoke test. Mutation checks: undoing the in-place
  patch's month, the removal's offset and version changes, the stale
  Load more check, the Ratings page's handler, render-time seeding on
  either page, and the in-flight read settling each failed a test.
  Not verified: the web tests run without a DOM, so effect ordering in
  a browser, focus after removal, and the removal animation weren't
  tested. The pointer rules weren't tried with a screen reader or a
  real touch screen, and no browser walkthrough was done this round.
- Cards and band round (2026-12-07): `make check` passed on Fedora
  (Node 24): Go lint with 0 issues, svelte-check with 0 errors, all 555
  web tests in 58 files, and the built binary's smoke test. Browser
  checks against a throwaway database at 1440 × 900 (light and dark),
  1280 × 720 (history, light), and 390 × 844 (watchlist light, Ratings
  dark) covered the badge states, quick stars, the band popover,
  removal with Undo, note reveal, and Reorder's Done. Not verified: a
  real touch screen (taps and long-press were simulated), a screen
  reader, and the watchlist at 390 in dark.
