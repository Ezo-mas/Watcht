package tracking

import (
	"context"
	"errors"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/Ezo-mas/watcht/internal/providers/tmdb"
)

func TestWatchlistPersistenceOrderingAndIsolation(t *testing.T) {
	e := newEnv(t)
	ctx := context.Background()
	notes := "Watch with the household"
	first, err := e.s.PutWatchlistItem(ctx, e.user, WatchlistMovie, 603, &notes, nil)
	if err != nil || first.Rank != 1 || first.Notes != notes || !first.AddedAt.Equal(testNow) || first.Title != "Movie" {
		t.Fatalf("first = %+v, %v", first, err)
	}
	again, err := e.s.PutWatchlistItem(ctx, e.user, WatchlistMovie, 603, nil, nil)
	if err != nil || again != first {
		t.Fatalf("re-add = %+v, %v; want %+v", again, err, first)
	}
	show, err := e.s.PutWatchlistItem(ctx, e.user, WatchlistShow, 1396, nil, nil)
	if err != nil || show.Rank != 2 || show.Kind != WatchlistShow || show.Title != "Show" {
		t.Fatalf("show = %+v, %v", show, err)
	}
	if _, err := e.s.PutWatchlistItem(ctx, e.other, WatchlistMovie, 604, nil, nil); err != nil {
		t.Fatal(err)
	}
	if item, err := e.s.GetWatchlistItem(ctx, e.other, WatchlistMovie, 603); err != nil || item != nil {
		t.Fatalf("other user's item = %+v, %v", item, err)
	}
	zero := int64(0)
	empty := ""
	updated, err := e.s.PutWatchlistItem(ctx, e.user, WatchlistShow, 1396, &empty, &zero)
	if err != nil || updated.Rank != 0 || updated.ID != show.ID || !updated.AddedAt.Equal(show.AddedAt) {
		t.Fatalf("update = %+v, %v", updated, err)
	}
	items, err := e.s.ListWatchlist(ctx, e.user, SortRank, false, 0, 1)
	if err != nil || len(items) != 1 || items[0].ID != show.ID {
		t.Fatalf("first page = %+v, %v", items, err)
	}
	items, err = e.s.ListWatchlist(ctx, e.user, SortRank, false, 1, 1)
	if err != nil || len(items) != 1 || items[0].ID != first.ID {
		t.Fatalf("second page = %+v, %v", items, err)
	}
	for range 2 {
		if err := e.s.DeleteWatchlistItem(ctx, e.other, WatchlistMovie, 603); err != nil {
			t.Fatal(err)
		}
	}
	if item, err := e.s.GetWatchlistItem(ctx, e.user, WatchlistMovie, 603); err != nil || item == nil {
		t.Fatalf("other user deleted our item: %+v, %v", item, err)
	}
	if err := e.s.DeleteWatchlistItem(ctx, e.user, WatchlistMovie, 603); err != nil {
		t.Fatal(err)
	}
	if item, err := e.s.GetWatchlistItem(ctx, e.user, WatchlistMovie, 603); err != nil || item != nil {
		t.Fatalf("deleted item = %+v, %v", item, err)
	}
}

func TestWatchlistValidationAndRankLimit(t *testing.T) {
	e := newEnv(t)
	ctx := context.Background()
	for _, tc := range []struct {
		name  string
		kind  WatchlistKind
		id    int
		notes *string
		rank  *int64
	}{
		{name: "unknown kind", kind: "episode", id: 62085},
		{name: "invalid ID", kind: WatchlistMovie},
		{name: "too many bytes", kind: WatchlistMovie, id: 603, notes: new(strings.Repeat("é", 1001))},
		{name: "invalid UTF8", kind: WatchlistMovie, id: 603, notes: new(string([]byte{255}))},
		{name: "negative rank", kind: WatchlistMovie, id: 603, rank: new(int64(-1))},
		{name: "unsafe rank", kind: WatchlistMovie, id: 603, rank: new(int64(MaxWatchlistRank + 1))},
	} {
		t.Run(tc.name, func(t *testing.T) {
			if _, err := e.s.PutWatchlistItem(ctx, e.user, tc.kind, tc.id, tc.notes, tc.rank); !errors.Is(err, ErrInvalid) {
				t.Fatalf("error = %v, want ErrInvalid", err)
			}
		})
	}
	if _, err := e.s.PutWatchlistItem(ctx, e.user, WatchlistMovie, 99999, nil, nil); !errors.Is(err, ErrNotFound) {
		t.Fatalf("unstored title: %v", err)
	}
	if item, err := e.s.GetWatchlistItem(ctx, e.user, WatchlistMovie, 99999); err != nil || item != nil {
		t.Fatalf("unstored read = %+v, %v", item, err)
	}
	if err := e.s.DeleteWatchlistItem(ctx, e.user, WatchlistMovie, 99999); err != nil {
		t.Fatal(err)
	}
	if _, err := e.s.PutWatchlistItem(ctx, e.user, WatchlistMovie, 603, new(strings.Repeat("é", 1000)), new(int64(MaxWatchlistRank))); err != nil {
		t.Fatal(err)
	}
	if _, err := e.s.PutWatchlistItem(ctx, e.user, WatchlistMovie, 604, nil, nil); !errors.Is(err, ErrInvalid) {
		t.Fatalf("full rank: %v", err)
	}
	for _, args := range [][2]int{{-1, 5}, {0, 0}, {0, MaxWatchlistLimit + 2}} {
		if _, err := e.s.ListWatchlist(ctx, e.user, SortRank, false, args[0], args[1]); !errors.Is(err, ErrInvalid) {
			t.Fatalf("ListWatchlist(%v): %v", args, err)
		}
	}
}

func TestWatchlistConcurrentAdds(t *testing.T) {
	e := newEnv(t)
	ctx := context.Background()
	var wg sync.WaitGroup
	for range 8 {
		for _, id := range []int{603, 604} {
			wg.Go(func() {
				if _, err := e.s.PutWatchlistItem(ctx, e.user, WatchlistMovie, id, nil, nil); err != nil {
					t.Errorf("PutWatchlistItem: %v", err)
				}
			})
		}
	}
	wg.Wait()
	items, err := e.s.ListWatchlist(ctx, e.user, SortRank, false, 0, 10)
	if err != nil || len(items) != 2 || items[0].Rank != 1 || items[1].Rank != 2 {
		t.Fatalf("concurrent adds: %+v, %v", items, err)
	}
}

func TestWatchlistSchemaConstraintsAndAccountCascade(t *testing.T) {
	e := newEnv(t)
	ctx := context.Background()
	for _, values := range []string{
		"NULL, NULL, 1, '', '2026-11-03T20:00:00Z'",
		"1, 1, 1, '', '2026-11-03T20:00:00Z'",
		"1, NULL, -1, '', '2026-11-03T20:00:00Z'",
		"1, NULL, 9007199254740992, '', '2026-11-03T20:00:00Z'",
		"1, NULL, 1, '', 'invalid-time'",
		"1, NULL, 1, '', '2026-11-03 20:00:00'",
		"1, NULL, 1, NULL, '2026-11-03T20:00:00Z'",
		"1, NULL, 1, printf('%02001d', 1), '2026-11-03T20:00:00Z'",
	} {
		if _, err := e.d.Write.ExecContext(ctx, "INSERT INTO watchlist_items (user_id, movie_id, show_id, rank, notes, added_at) VALUES (?, "+values+")", e.user); err == nil {
			t.Fatalf("schema accepted %s", values)
		}
	}
	for _, user := range []int64{e.user, e.other} {
		if _, err := e.s.PutWatchlistItem(ctx, user, WatchlistMovie, 603, nil, nil); err != nil {
			t.Fatal(err)
		}
	}
	if _, err := e.d.Write.ExecContext(ctx, `INSERT INTO watchlist_items (user_id, movie_id, rank, added_at) VALUES (?, ?, 2, '2026-11-03T20:00:00Z')`, e.user, e.movie); err == nil {
		t.Fatal("schema accepted duplicate movie")
	}
	if _, err := e.d.Write.ExecContext(ctx, "DELETE FROM users WHERE id = ?", e.user); err != nil {
		t.Fatal(err)
	}
	var count int
	if err := e.d.Read.QueryRowContext(ctx, "SELECT count(*) FROM watchlist_items WHERE user_id = ?", e.user).Scan(&count); err != nil || count != 0 {
		t.Fatalf("user cascade = %d, %v", count, err)
	}
	if item, err := e.s.GetWatchlistItem(ctx, e.other, WatchlistMovie, 603); err != nil || item == nil {
		t.Fatalf("user cascade changed other user's list: %+v, %v", item, err)
	}
}

func TestMovieMarkConsumesWatchlistAtomically(t *testing.T) {
	e := newEnv(t)
	ctx := context.Background()
	for _, user := range []int64{e.user, e.other} {
		if _, err := e.s.PutWatchlistItem(ctx, user, WatchlistMovie, 603, nil, nil); err != nil {
			t.Fatal(err)
		}
	}
	for i := range 2 {
		// Re-add between marks: a manual mark that merges still consumes it.
		if _, err := e.s.PutWatchlistItem(ctx, e.user, WatchlistMovie, 603, nil, nil); err != nil {
			t.Fatal(err)
		}
		res, err := e.s.MarkMovie(ctx, e.user, 603, When{})
		if err != nil || (i == 1 && res.MergedInto == 0) {
			t.Fatalf("mark: %+v, %v", res, err)
		}
		if item, err := e.s.GetWatchlistItem(ctx, e.user, WatchlistMovie, 603); err != nil || item != nil {
			t.Fatalf("marked movie remains: %+v, %v", item, err)
		}
	}
	if item, err := e.s.GetWatchlistItem(ctx, e.other, WatchlistMovie, 603); err != nil || item == nil {
		t.Fatalf("other user's saved movie changed: %+v, %v", item, err)
	}
	if _, err := e.s.PutWatchlistItem(ctx, e.user, WatchlistMovie, 604, nil, nil); err != nil {
		t.Fatal(err)
	}
	if _, err := e.d.Write.ExecContext(ctx, `CREATE TRIGGER refuse_watchlist_delete BEFORE DELETE ON watchlist_items BEGIN SELECT RAISE(ABORT, 'test rejection'); END`); err != nil {
		t.Fatal(err)
	}
	if _, err := e.s.MarkMovie(ctx, e.user, 604, When{}); err == nil {
		t.Fatal("mark unexpectedly committed")
	}
	watches, err := e.s.MovieWatches(ctx, e.user, 604)
	if err != nil || len(watches) != 0 {
		t.Fatalf("failed removal committed a watch: %+v, %v", watches, err)
	}
	if item, err := e.s.GetWatchlistItem(ctx, e.user, WatchlistMovie, 604); err != nil || item == nil {
		t.Fatalf("rollback lost saved movie: %+v, %v", item, err)
	}
}

func TestShowMarksImportsAndHistoryKeepWatchlist(t *testing.T) {
	e := newEnv(t)
	ctx := context.Background()
	e.storeMarkShow(t, map[int][]tmdb.Episode{1: {{TMDBID: 201, ShowTMDBID: markShow, EpisodeNumber: 1, AirDate: "2020-01-01"}}})
	if _, err := e.s.PutWatchlistItem(ctx, e.user, WatchlistShow, markShow, nil, nil); err != nil {
		t.Fatal(err)
	}
	if _, err := e.s.MarkShow(ctx, e.user, markShow, When{}); err != nil {
		t.Fatal(err)
	}
	if item, err := e.s.GetWatchlistItem(ctx, e.user, WatchlistShow, markShow); err != nil || item == nil {
		t.Fatalf("show mark removed show: %+v, %v", item, err)
	}
	if _, err := e.s.PutWatchlistItem(ctx, e.user, WatchlistMovie, 603, nil, nil); err != nil {
		t.Fatal(err)
	}
	for _, src := range []Source{SourceTraktImport, SourceLetterboxdImport} {
		e.record(t, Event{UserID: e.user, MovieID: e.movie, WatchedAt: testNow, Source: src, SourceEventID: "imported"})
		if item, err := e.s.GetWatchlistItem(ctx, e.user, WatchlistMovie, 603); err != nil || item == nil {
			t.Fatalf("%s import changed watchlist: %+v, %v", src, item, err)
		}
	}
	if _, err := e.s.PutWatchlistItem(ctx, e.user, WatchlistShow, 1396, nil, nil); err != nil {
		t.Fatal(err)
	}
	for i, src := range []Source{SourceJellyfin, SourcePlex} {
		e.record(t, Event{UserID: e.user, EpisodeID: e.episode, WatchedAt: testNow.Add(-time.Duration(i) * 4 * time.Hour), Source: src, SourceEventID: "episode", Scrobble: true})
	}
	if item, err := e.s.GetWatchlistItem(ctx, e.user, WatchlistShow, 1396); err != nil || item == nil {
		t.Fatalf("episode scrobble removed show: %+v, %v", item, err)
	}
	// A Jellyfin or Plex history import shares the source but isn't a scrobble.
	for _, src := range []Source{SourceJellyfin, SourcePlex} {
		e.record(t, Event{UserID: e.user, MovieID: e.movie, WatchedAt: testNow.Add(-48 * time.Hour), Source: src, SourceEventID: "history"})
		if item, err := e.s.GetWatchlistItem(ctx, e.user, WatchlistMovie, 603); err != nil || item == nil {
			t.Fatalf("%s history import removed movie: %+v, %v", src, item, err)
		}
	}
	for _, src := range []Source{SourceManual, SourceTraktImport} {
		id := "not-a-scrobble"
		if src == SourceManual {
			id = ""
		}
		if _, err := e.s.Record(ctx, Event{UserID: e.user, MovieID: e.movie, WatchedAt: testNow, Source: src, SourceEventID: id, Scrobble: true}); !errors.Is(err, ErrInvalid) {
			t.Fatalf("%s scrobble accepted: %v", src, err)
		}
	}
	if item, err := e.s.GetWatchlistItem(ctx, e.user, WatchlistMovie, 603); err != nil || item == nil {
		t.Fatalf("episode scrobble removed movie: %+v, %v", item, err)
	}
}

func TestMovieScrobblesConsumeWatchlistAtomically(t *testing.T) {
	e := newEnv(t)
	ctx := context.Background()
	save := func(user int64, tmdbID int) {
		t.Helper()
		if _, err := e.s.PutWatchlistItem(ctx, user, WatchlistMovie, tmdbID, nil, nil); err != nil {
			t.Fatal(err)
		}
	}
	saved := func(user int64, tmdbID int) bool {
		t.Helper()
		item, err := e.s.GetWatchlistItem(ctx, user, WatchlistMovie, tmdbID)
		if err != nil {
			t.Fatal(err)
		}
		return item != nil
	}
	save(e.other, 603)
	for _, tc := range []struct {
		name   string
		source Source
		id     string
		merged bool
	}{
		{"jellyfin", SourceJellyfin, "jf-1", false},
		{"jellyfin merged", SourceJellyfin, "jf-2", true},
		{"plex merged", SourcePlex, "plex-1", true},
	} {
		save(e.user, 603)
		res := e.record(t, Event{UserID: e.user, MovieID: e.movie, WatchedAt: testNow, Source: tc.source, SourceEventID: tc.id, Scrobble: true})
		if (res.MergedInto != 0) != tc.merged || res.Duplicate {
			t.Fatalf("%s: result %+v", tc.name, res)
		}
		if saved(e.user, 603) {
			t.Fatalf("%s: scrobbled movie remains saved", tc.name)
		}
	}
	// A plex event on its own, not merged into anything.
	save(e.user, 604)
	e.record(t, Event{UserID: e.user, MovieID: e.movie2, WatchedAt: testNow, Source: SourcePlex, SourceEventID: "plex-2", Scrobble: true})
	if saved(e.user, 604) {
		t.Fatal("plex: scrobbled movie remains saved")
	}
	if !saved(e.other, 603) {
		t.Fatal("other user's saved movie changed")
	}
	// A re-delivered event stores nothing, so a title saved again since stays.
	save(e.user, 603)
	if res := e.record(t, Event{UserID: e.user, MovieID: e.movie, WatchedAt: testNow, Source: SourceJellyfin, SourceEventID: "jf-1", Scrobble: true}); !res.Duplicate {
		t.Fatalf("re-delivery: %+v", res)
	}
	if !saved(e.user, 603) {
		t.Fatal("re-delivered event removed a title saved since")
	}

	if _, err := e.d.Write.ExecContext(ctx, `CREATE TRIGGER refuse_watchlist_delete BEFORE DELETE ON watchlist_items BEGIN SELECT RAISE(ABORT, 'test rejection'); END`); err != nil {
		t.Fatal(err)
	}
	before := e.count(t)
	if _, err := e.s.Record(ctx, Event{UserID: e.user, MovieID: e.movie, WatchedAt: testNow, Source: SourceJellyfin, SourceEventID: "jf-3", Scrobble: true}); err == nil {
		t.Fatal("scrobble unexpectedly committed")
	}
	if after := e.count(t); after != before {
		t.Fatalf("failed removal committed a watch: %d events, want %d", after, before)
	}
	if !saved(e.user, 603) {
		t.Fatal("rollback lost saved movie")
	}
}
