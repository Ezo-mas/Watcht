package tracking

import (
	"context"
	"errors"
	"strings"
	"sync"
	"testing"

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
	items, err := e.s.ListWatchlist(ctx, e.user, 0, 1)
	if err != nil || len(items) != 1 || items[0].ID != show.ID {
		t.Fatalf("first page = %+v, %v", items, err)
	}
	items, err = e.s.ListWatchlist(ctx, e.user, 1, 1)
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
		if _, err := e.s.ListWatchlist(ctx, e.user, args[0], args[1]); !errors.Is(err, ErrInvalid) {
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
	items, err := e.s.ListWatchlist(ctx, e.user, 0, 10)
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

func TestShowMarksAndProviderEventsKeepWatchlist(t *testing.T) {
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
	e.record(t, Event{UserID: e.user, MovieID: e.movie, WatchedAt: testNow, Source: SourceTraktImport, SourceEventID: "imported"})
	if item, err := e.s.GetWatchlistItem(ctx, e.user, WatchlistMovie, 603); err != nil || item == nil {
		t.Fatalf("provider event changed watchlist: %+v, %v", item, err)
	}
}
