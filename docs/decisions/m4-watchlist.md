# M4 slice 3a: Watchlist

The watchlist is the first part of M4 slice 3 (watchlist and ratings).
Ratings follow as a separate change so each part can be reviewed and
checked independently. See the [rewrite plan](../rewrite-plan.md) for
milestone status.

## Maintainer decisions

- Marking a movie watched removes it from the user's watchlist, and
  Jellyfin/Plex scrobbles do; imports don't (maintainer decision,
  2026-12-06).
- Shows stay on the watchlist until the user removes them; watching one
  episode does not remove a show.
- Watchlist and list selection are separate controls: a bookmark icon
  adds a title to the watchlist, and a list icon opens a chooser. The
  direct watchlist button stays visible but disabled once the title is
  listed; removal is available through the chooser's watchlist entry.
  Cards use icon-only versions with accessible labels. On phones, holding
  a card opens its action menu with a watchlist option. This menu focuses the
  selected card's actions, dims the background, and blocks background
  interaction until dismissed by tapping outside or pressing Escape.
- The chooser offers the watchlist in this slice. Named custom lists and
  their creation are deferred and may appear as deliberate placeholders.

Confirmed by the maintainer on 2026-11-30. Movie removal belongs in the
same transaction as the manual watch mark, including when that mark
merges with an existing watch. Removing history does not restore a
watchlist entry. Jellyfin and Plex movie scrobbles remove it the same way;
imports never touch the watchlist.

## Scope

- Per-user movie and show watchlist storage, membership reads, and
  idempotent add/remove endpoints using stored catalog metadata.
- Rank and notes as specified in the plan; one entry per user and title.
- A watchlist page and working movie/show watchlist actions using the
  existing design system. Episode and season lists are not new watchlist
  targets; unrelated placeholders stay in place.
- User isolation and transactional movie removal are covered by tests
  against real migrated temporary databases.

`DESIGN.md`, the existing title/history pages, and the five Trakt
screenshots supplied on 2026-11-30 are the UI references. The screenshots
show separate bookmark/list actions, a list chooser, and the watchlist's
toolbar and poster grid; the maintainer explicitly requested these
interaction patterns. They do not request the screenshots' unrelated
check-in, library, favourites, or social features. The original screenshot
folder from the other development machine is not present in this
checkout. UI matching and deliberate placeholders remain the
maintainer's chosen workflow.

## Implementation notes

- `watchlist_items` stores exactly one movie or show per row, with a
  per-user unique title constraint. Rank allocation and manual movie
  removal use tracking's write transaction. New additions go to the end;
  re-adding an existing entry preserves its ID, added time, position, and
  notes unless an update is explicitly supplied.
- Membership routes are `GET`, `PUT`, and `DELETE` on
  `/api/v1/movies/{id}/watchlist` and `/api/v1/shows/{id}/watchlist`.
  `PUT` accepts optional `notes` and `rank`; notes are limited to 2,000
  UTF-8 bytes and rank to a nonnegative JavaScript-safe integer. Removing
  an absent entry is idempotent. Adding an entry requires stored catalog
  metadata; watchlist operations never fetch from TMDB.
- `GET /api/v1/watchlist` returns entries by rank then ID, with `limit`
  (default 50, maximum 100), `offset`, and a nullable `next_offset`.
  Mutation responses wrap membership in `item`; an absent membership is
  `null`. List responses use `items`.
- All routes use the existing authenticated data-API guard, including
  API tokens, and the existing cross-origin protection and error shape.
- The SPA shares membership state within the signed-in app layout,
  keyed by title and reset when the signed-in user changes. This avoids
  repeated lookups for the same title on history cards. Rank edits reset
  pagination; removals account for shifted offsets.
- Ratings and the other unrelated placeholders remain for later work.

## Verification — 2026-11-30

- Final `make check`: passed, including module tidiness, sqlc freshness,
  `go vet`, golangci-lint (zero issues), Go tests, frontend type checking
  and lint, 390 web tests in 41 files, production builds, and native
  binary smoke.
- Backend tests cover user isolation, source-independent membership,
  idempotence, concurrent ranks, schema constraints, validation,
  pagination, and atomic rollback when manual movie watchlist removal
  fails. Frontend tests cover account changes, delayed responses,
  snapshot reconciliation, repeated adds, saved button semantics, and
  long-press cancellation/cleanup.
- Independent review: no remaining blockers. A Svelte runtime probe
  verified that removing a first-page entry after loading 100 entries
  keeps 99 entries and the correct offset; older responses do not restore
  removed cards.
- Light-theme browser checks at 1440×900, 1280×720, and 390×844 cover
  empty/populated lists, add/remove through the chooser, notes/order,
  movie removal after marking, and shows remaining saved. The final
  phone check measured both page and viewport at 390 px, and card/strip
  client and scroll widths at 173 px, with no horizontal overflow.
- The phone modal was checked through its visible overflow button:
  native modal state, dimmed backdrop, focus containment, background
  clicks not activating Search, outside dismissal, Escape, and focus
  return. The final saved direct bookmark is disabled and has no popup;
  the chooser's watchlist entry remains available for removal.
- **Not verified visually:** dark theme; the in-app browser exposes no
  documented color-scheme emulation, and OS appearance was not changed.
  Listed-button contrast was calculated for both themes.
- **Not exercised on physical touch input:** the long-press gesture;
  its timer, movement/scroll cancellation, and cleanup have unit coverage.
- Docker smoke was not run: no Docker files changed and Docker is not on
  PATH. No security-sensitive authentication design was changed.

Verification ran on `m4-watchlist`. The pre-existing lockfile edit
and local agent configuration were preserved.
