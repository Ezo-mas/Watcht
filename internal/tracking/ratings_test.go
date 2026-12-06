package tracking

import (
	"context"
	"database/sql"
	"sync"
	"testing"
	"time"

	"github.com/Ezo-mas/watcht/internal/db"
)

func TestRatingConcurrentSetsAndEpisodeRenumbering(t *testing.T) {
	e := newEnv(t)
	ctx := context.Background()
	movie := RatingItem{Kind: "movie", TMDBID: 603}
	episode := RatingItem{Kind: "episode", TMDBID: 62085}
	if _, err := e.s.SetRating(ctx, e.user, movie, 8); err != nil {
		t.Fatal(err)
	}

	var sets sync.WaitGroup
	for range 8 {
		sets.Go(func() {
			got, err := e.s.SetRating(ctx, e.user, episode, 9)
			if err != nil || got.Value != 9 || !got.RatedAt.Equal(testNow) {
				t.Errorf("SetRating() = %+v, %v", got, err)
			}
		})
	}
	sets.Wait()

	if _, err := e.d.Write.Exec("UPDATE episodes SET episode_number = 5 WHERE id = ?", e.episode); err != nil {
		t.Fatal(err)
	}
	// Both ratings have the same timestamp. The newest rating row is first.
	first, err := e.s.Ratings(ctx, e.user, 1, 0)
	if err != nil || len(first) != 1 {
		t.Fatalf("first page = %+v, %v", first, err)
	}
	if got := first[0]; got.RatingItem != episode || got.Value != 9 ||
		got.ShowTMDBID != 1396 || got.ShowTitle != "Show" || got.SeasonNumber != 1 || got.EpisodeNumber != 5 {
		t.Fatalf("episode after renumbering = %+v", got)
	}
	second, err := e.s.Ratings(ctx, e.user, 2, 1)
	if err != nil || len(second) != 1 || second[0].RatingItem != movie {
		t.Fatalf("second page = %+v, %v", second, err)
	}

	// Rated catalog rows can't be deleted out from under the user's data.
	for table, id := range map[string]int64{"movies": e.movie, "episodes": e.episode} {
		if _, err := e.d.Write.Exec("DELETE FROM "+table+" WHERE id = ?", id); err == nil {
			t.Fatalf("deleted a rated row from %s", table)
		}
	}

	if _, err := e.d.Write.Exec("DELETE FROM users WHERE id = ?", e.user); err != nil {
		t.Fatal(err)
	}
	if ratings, err := e.s.Ratings(ctx, e.user, 2, 0); err != nil || len(ratings) != 0 {
		t.Fatalf("ratings after user deletion = %+v, %v", ratings, err)
	}
}

func TestRatingEpisodeLinkFollowsVisibleSeason(t *testing.T) {
	e := newEnv(t)
	ctx := context.Background()
	item := RatingItem{Kind: "episode", TMDBID: 62085}
	if _, err := e.s.SetRating(ctx, e.user, item, 9); err != nil {
		t.Fatal(err)
	}
	assertLinkable := func(want bool) {
		t.Helper()
		ratings, err := e.s.Ratings(ctx, e.user, 1, 0)
		if err != nil || len(ratings) != 1 || ratings[0].RatingItem != item || ratings[0].EpisodeLinkable != want {
			t.Fatalf("want episode linkable=%t, got %+v, %v", want, ratings, err)
		}
	}
	exec := func(statement string, args ...any) {
		t.Helper()
		if _, err := e.d.Write.ExecContext(ctx, statement, args...); err != nil {
			t.Fatal(err)
		}
	}
	assertLinkable(true)

	// A lower-ID duplicate is now the season the route selects.
	exec(`INSERT INTO seasons (tmdb_id, show_id, season_number, created_at)
		SELECT 3000, show_id, season_number, created_at FROM seasons WHERE tmdb_id = 3572`)
	assertLinkable(false)

	exec("UPDATE seasons SET not_found_since = ? WHERE tmdb_id = 3000", db.Timestamp(testNow))
	assertLinkable(true)

	exec("UPDATE episodes SET missing_since = ? WHERE id = ?", db.Timestamp(testNow), e.episode)
	assertLinkable(false)

	exec("UPDATE episodes SET missing_since = NULL WHERE id = ?", e.episode)
	exec("UPDATE seasons SET episodes_updated_at = NULL WHERE tmdb_id = 3572")
	assertLinkable(false)
}

func TestRatingManualEditOfImportedValue(t *testing.T) {
	e := newEnv(t)
	ctx := context.Background()
	movie := RatingItem{Kind: "movie", TMDBID: 603}
	importedAt := testNow.Add(-time.Hour)
	const payload = `{"rating":7}`
	if _, err := e.d.Write.Exec(`INSERT INTO ratings (user_id, movie_id, value, rated_at, payload)
		VALUES (?, ?, 7, ?, ?)`, e.user, e.movie, db.Timestamp(importedAt), payload); err != nil {
		t.Fatal(err)
	}
	getPayload := func() sql.NullString {
		t.Helper()
		var got sql.NullString
		if err := e.d.Read.QueryRow("SELECT payload FROM ratings WHERE user_id = ? AND movie_id = ?", e.user, e.movie).Scan(&got); err != nil {
			t.Fatal(err)
		}
		return got
	}
	same, err := e.s.SetRating(ctx, e.user, movie, 7)
	if err != nil || !same.RatedAt.Equal(importedAt) {
		t.Fatalf("same value = %+v, %v", same, err)
	}
	if got := getPayload(); !got.Valid || got.String != payload {
		t.Fatalf("payload after retry = %+v", got)
	}
	changed, err := e.s.SetRating(ctx, e.user, movie, 10)
	if err != nil || changed.Value != 10 || !changed.RatedAt.Equal(testNow) {
		t.Fatalf("changed value = %+v, %v", changed, err)
	}
	if got := getPayload(); got.Valid {
		t.Fatalf("payload after manual edit = %+v", got)
	}
}
