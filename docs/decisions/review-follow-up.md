# Rewrite review follow-up — 2026-11-30

Audit of the maintainer-supplied **Watcht Rewrite Review**, dated
2026-11-14, against `main` at `800a1ac`. The document's suggestions are
review input, not accepted project instructions. Only the decisions below
change the plan. This is a targeted follow-up, not a full security or UI
review.

## Maintainer decisions

- **Progress:** 100% means every currently aired, listed episode has been
  watched. Specials stay separate. M4 slice 4 implements this on the
  server, excluding missing episodes and missing or not-found seasons
  from both numerator and denominator. This does not change the existing
  noon-UTC air-date cutoff. Unknown air dates, pending metadata, and empty
  totals need explicit behavior and tests when slice 4 is scoped.
- **Backups:** daily backups with retention must work before importing
  real Trakt history in M5. Bring that implementation forward from M6;
  leave installation and operating documentation in M6. Retention limits
  and pre-migration snapshot cleanup are not decided here. Verify a
  restore before using the real export.
- **UI workflow:** match the intended UI while building each feature so
  it does not need another visual pass later. Deliberate placeholders for
  future functionality are acceptable. Reject finding 9's recommendation
  to deprioritize this work or require placeholder removal. Keep the
  current milestone order.

These decisions were confirmed by the maintainer on 2026-11-30.

## Findings against the current tree

| Review item | Current assessment | Follow-up |
| --- | --- | --- |
| 1. Development checks | Core Windows fixes merged in PR #32. Busy tests now use a 5 ms wait and pass on this Mac in about 30 ms each. Unix database/backup permission tests pass on this Mac. | Full Mac DoD remains blocked on Go tool dependency downloads. Linux lockfile acceptance was not checked. Keep the documented Windows ACL requirement; changing its default data path remains undecided. |
| 2. Plan size and stale status | Addressed, including the follow-ups: AGENTS.md and the milestone skill point to `docs/decisions/`, and the architecture guide records date-only grouping. | Keep historical records separate from current statuses. |
| 3. Trakt import design | Open. `tracking.record` applies time-window dedupe to every source after source-event idempotency. Jobs have a bounded runtime; no importer or durable review-list tables exist yet. | Before M5 implementation, specify resumable batches, durable unmatched items, and reconciliation counts. Preserve the current dedupe rule unless the maintainer explicitly changes it. |
| 4. Metadata refresh | Confirmed. `catalog_refresh.sql` requires a recent page view, and `Refresh` returns on the first non-404 error. The starvation problem is already in TECH_DEBT.md. | Before real import, isolate title-specific failures and decide refresh eligibility/cadence for ongoing watched or watchlisted shows. Do not treat every non-5xx failure as safe to skip. |
| 5. Backup timing | Confirmed. `db.Backup` and the CLI exist; `cmd/watcht/jobs.go` schedules no backup job. | Daily backups with retention move before real import, as decided above. Define safe retention separately for daily and migration snapshots. |
| 6. Show progress | Confirmed. `progressBySeason` uses TMDB's season `episode_count` and can count watches of dropped episodes. | Implement the aired-episode decision in M4 slice 4, with one server-side definition shared by show and season views. |
| 7. Watch source CHECK | Confirmed; both the enum and event-ID pairing rule are enforced in migration 00008 and in tracking validation. | Keep the existing schema convention for now. Before v0.1.0, choose whether a concrete new source justifies a lookup table or other extension mechanism. Do not remove database constraints merely for speculative integrations. |
| 8. Response headers | Confirmed absent from the router and SPA handler. The review does not demonstrate an exploitable clickjacking flow. | Propose `nosniff`, `frame-ancestors 'none'`, and a referrer policy as a small security change, with response-path tests and security review. Scope a fuller CSP for M6. SECURITY.md does not literally list response headers, despite the review's wording. |
| 9. Scope and placeholders | Recommendation rejected by the maintainer. Matching the intended UI now and including deliberate placeholders is the chosen workflow. | Continue UI matching within each planned slice. No placeholder-removal requirement or milestone reordering is adopted. |
| 10. API type drift | Confirmed gap. `api<T>` asserts the decoded JSON type; it does not validate it. | Evaluate shared response fixtures with a freshness check and meaningful shape checks. `JSON.parse(...) as T` cannot provide the proposed guarantee. No new dependency or OpenAPI migration is approved here. |
| 11. Earlier Playwright path | Useful proposal; tooling is not installed, and the plan currently assigns it to M4 slice 5. | Consider a separate bounded setup/login/search/mark/history smoke path. Moving it to slice 3 is not an accepted plan change here; browser/package downloads also need to work. |
| 12. Loose ends | Root `node_modules` is already ignored; the reported legacy files are not present in `git status`. The plan still names unprefixed `MDBLIST_API_KEY`; log-level configuration is absent. | Address the future MDBList variable when M8 is scoped. Consider log settings and document off-volume backup copies in M6. No legacy-directory deletion is needed in this checkout. |

## Implementation cautions

Except for the confirmed decisions above, the following are review
recommendations and scoping questions. They do not add milestone gates or
change the plan's existing conventions.

### Refresh error handling

Continue only for failures proven to belong to one title. Stop on context
cancellation, transport failures, 5xx responses, authentication failures,
rate limits, and database/storage failures. A malformed response might
affect a single title or the provider contract; classification needs tests.
`providers.Unavailable` is not an outage classifier: it includes all
status errors and bad responses. Advancing `metadata_updated_at` after a
failed refresh would label stale metadata as fresh, so choose a retry or
failure-recording approach deliberately. A show with stale seasons can
remain eligible even after its show metadata timestamp is touched.

### Import reconciliation

Report kept watches, merged events, source-ID duplicates, unmatched items,
and failed items separately. A raw Trakt count need not equal the kept
watch count under the settled three-hour dedupe rule. Establish the
comparison against a recorded export rather than assuming the review's
description of Trakt progress is a complete contract. Uploads need size
and path limits as well as asynchronous processing and a durable cursor.
The existing job unique key stays occupied while a handler is running;
design continuation scheduling so the next batch cannot be lost.

The review's manual-mark notification concern is partly stale:
`PlaysActions.svelte` already says "Already in your history", and the
history and season pages explain that plays within three hours count
once. Keep those messages when changing the watch controls.

### Next implementation slice

M4 slice 3 remains **watchlist and ratings, from tables to pages**. Scope
the schema, ownership, API behavior, rating scale, list ordering, and how
marks affect watchlist membership before handing implementation to a
builder. These behaviors must follow the existing plan and any explicit
maintainer choices; the review does not settle them. Database work requires
working sqlc generation, and reporting the slice done requires a passing
`make check` and independent review.

## Verification evidence and limits

From this Mac session, before these documentation edits:

- `CGO_ENABLED=0 go test -json ./...`: 1,094 passing test cases in 13
  packages; no skipped tests. The helper and generated-query packages have
  no test files. All three Unix file-mode tests pass.
- `make check-web`: frozen-lockfile install, type checking, formatting,
  ESLint, 360 Vitest tests, and production build pass.
- `CGO_ENABLED=0 go vet ./...`: passes.
- `make smoke`: native build, temporary-database startup, embedded assets,
  setup, login, CSRF rejection, and API token access pass.
- `make check`: not passing end to end. The latest attempt got past
  `tidy-check` but stopped while downloading sqlc dependencies from the Go
  module proxy. Generated-code freshness and golangci-lint remain
  unverified. The Makefile's stale-code message does not establish that
  generated code differs when sqlc itself could not run.
- Docker smoke: not run; Docker is not on PATH. No Docker files changed.
- No browser walkthrough, Linux CI inspection, or `/security-review` was
  performed. This audit makes no claim that those checks passed.

The pre-existing lockfile edit and untracked local agent configuration
were preserved and are excluded from the documentation PR.
