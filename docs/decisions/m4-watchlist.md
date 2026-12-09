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
  adds a title to the watchlist, and a list icon opens a chooser. On card
  bars the bookmark only adds and disappears once the title is listed;
  the list button then turns blue and its hover/focus info says "On 1
  list" with the list names ("Not on any list" otherwise). On movie and
  show pages the big watchlist button toggles: it adds, and once listed
  reads "On your watchlist" and removes after a confirm (maintainer
  decision, 2026-12-06; this replaces the 2026-11-30 rule that the direct
  button stays visible but disabled). The chooser's watchlist entry still
  removes too. Cards use icon-only versions with accessible labels. On phones, holding
  a card opens its action menu with a watchlist option. This menu focuses the
  selected card's actions, dims the background, and blocks background
  interaction until dismissed by tapping outside or pressing Escape.
- The chooser offers the watchlist in this slice. Named custom lists and
  their creation are deferred and may appear as deliberate placeholders.
- The watchlist page has a sort menu (Your order, Date added, Release
  date, Title, TMDB score, each ascending or descending) and a Reorder
  mode whose drag and drop sets "Your order". The per-card position field
  leaves the UI (maintainer decision, 2026-12-06).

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
- `GET /api/v1/watchlist/lookup` accepts repeatable `movie` and `show`
  TMDB IDs. IDs must be positive integers, and each request accepts at
  most 100 IDs total, including duplicates. Invalid queries return 400
  `invalid_request`. The response has `movies` and `shows` maps keyed
  by TMDB ID. Each requested ID maps to the membership GET's `item`
  value, or `null` for absent membership or an unstored title. An unused
  kind returns an empty map.
- `GET /api/v1/watchlist` takes `sort=rank|added|release|title|score`
  (default `rank`, "Your order") and `order=asc|desc` (default `asc`);
  other values are 400 `invalid_request`. Ties break by entry ID in the
  sort's direction, so pages are deterministic. `release` uses the movie
  release date or show first air date, with undated titles last in both
  directions; `title` ignores case; `score` is the TMDB vote average. One
  query serves every sort through CASE expressions in `ORDER BY`, with the
  sort passed as a one-row parameter subquery because sqlc doesn't bind
  parameters written in `ORDER BY`. Only `rank` could use an index; the
  others sort on joined catalog columns, so SQLite filters by user through
  `watchlist_user_rank` and sorts that user's rows. Paging uses `limit`
  (default 50, maximum 100), `offset`, and a nullable `next_offset`.
- `PUT /api/v1/watchlist/order` with
  `{"kind","tmdb_id","before": {"kind","tmdb_id"} | null}` moves a title
  to just before `before` in "Your order", or to the end for `null`
  (`before` is required). One write transaction renumbers the user's ranks
  densely from 1, so ranks never collide or overflow. Returns 204; 404
  `not_found` when either title isn't on the user's watchlist; 400
  `invalid_request` for any other bad body, including `before` naming the
  title itself. The membership `PUT` keeps its `rank` field for imports.
  Mutation responses wrap membership in `item`; an absent membership is
  `null`. List responses use `items`.
- All routes use the existing authenticated data-API guard, including
  API tokens, and the existing cross-origin protection and error shape.
- The SPA shares membership state within the signed-in app layout,
  keyed by title and reset when the signed-in user changes. This avoids
  repeated lookups for the same title on history cards and batches reads
  queued in the same tick into requests of up to 100 IDs. Removals account
  for shifted offsets. Reordering is described under the UI round below.
- Ratings and the other unrelated placeholders remain for later work.

### UI round — 2026-12-06

- Every card bar button has the hand cursor (a base rule in
  `layout.css` for enabled, not aria-disabled buttons) and a tooltip
  (`Tooltip`) naming its action, shown on mouse hover after 300 ms and
  at once on keyboard focus; it never takes focus. An off card check
  keeps its native title (its reason, also its description).
- Watchlist cards show the title, the release or first-air date, and the
  note (two lines, full text in the tooltip). The note is edited from the
  card's ⋯ menu on wide screens (`WatchlistMore`, which also offers
  confirmed removal) and from the phone actions dialog; the dialog has
  no position field (maintainer decision).
- The sort is kept in the page URL (`?sort=added&order=asc`, defaults
  left out) with `replace`, so reload and Back keep it without a history
  entry per change. Picking a sort starts it in its natural direction
  (Your order and Title ascending; the dates and score newest or highest
  first).
- Reorder is only offered in Your order (either direction). Turning it on
  loads every remaining page first (100 at a time), so each move is
  between known neighbours and the order is kept locally after a move
  instead of reloading pages. One drag or one keyboard pick-up/drop is
  one `PUT /watchlist/order`; a failure restores the previous order
  (without titles removed meanwhile) and shows an error toast. Keyboard:
  arrow keys on a focused handle move the title, Enter or Space drops it,
  Escape puts it back, focus leaving drops it; a polite live region
  announces positions.
- Removing a card animates (`animate:flip` and a 220 ms fade and shrink;
  none with reduced motion).

### Cards round — 2026-12-07 (maintainer direction)

Supersedes the 2026-12-06 note about the note line and the ⋯ menu.

- No ⋯ menu on watchlist cards (`WatchlistMore` is gone), and no phone
  ⋯ button for the actions dialog: everything in that dialog is on the
  card too. Removing from the watchlist is the list chooser's Watchlist
  row, which still confirms.
- The note moved from under the caption onto the poster: an "Add note"
  pill along its bottom (on card hover, keyboard focus, or always on
  touch) or a "Read note" pill (always shown). Hovering or focusing Read
  note slides the note up over the poster; a tap shows it with "Edit
  note"; a click or Enter opens the editor. The date line stays.
- The Reorder button becomes "Done" with a checkmark, a dark green
  fill, and a lighter green border. While reordering, note buttons are
  off and the rating badge still opens the picker.
- Watchlist cards use the shared `TitleCard`, so they gained the rating
  badge (see the ratings decisions).

## Card and Watchlist polish (maintainer direction, 2026-12-08)

- Card action icons are 20 px. Custom hover tooltips, including ratings
  and history, share the same charcoal-grey style in both themes.
- Search stays in the main navigation. The Watchlist omits its duplicate
  Search button and disabled search placeholder until it has a list
  filter.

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

## Verification — UI round 2026-12-06

Review fixes for the watchlist page (view change during a page fetch or
a save, drag teardown, keyboard reorder announcements, tooltip scroll
listeners). The page's list logic moved to
`web/src/lib/watchlist-reorder.svelte.ts` so the races are unit-tested
in node (the web tests have no DOM); the page load waits for moves in
your order in flight (`web/src/lib/watchlist-moves.ts`).

- `make check` (2026-12-07, on `m4-watchlist`): passed, with 452 web
  tests in 46 files, no skipped tests, production builds, and native
  binary smoke. Docker smoke not run: no Docker files changed.
- Mutation check: removing the list-identity guard in `fetchPage` fails
  three tests (Reorder after a sort change and after a direction flip,
  Load more after a flip); removing the recheck before Reorder turns on,
  the failed-save guard, or the handle-key index fix each fails its test.
- **Not verified:** no screen reader run (the handle's label, pressed
  state, and repeated announcements are checked only in code and unit
  tests); no physical touch or pen drag; no browser run of a drag across
  a page teardown, window blur, or tab switch (covered by `grid-drag`
  unit tests against a fake window and document only).
