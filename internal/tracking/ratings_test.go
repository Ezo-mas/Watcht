package tracking

import (
	"context"
	"database/sql"
	"errors"
	"slices"
	"strings"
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
	first, err := e.listRatings(RatingsFilter{}, 1, 0)
	if err != nil || len(first) != 1 {
		t.Fatalf("first page = %+v, %v", first, err)
	}
	if got := first[0]; got.RatingItem != episode || got.Value != 9 ||
		got.ShowTMDBID != 1396 || got.ShowTitle != "Show" || got.SeasonNumber != 1 || got.EpisodeNumber != 5 {
		t.Fatalf("episode after renumbering = %+v", got)
	}
	second, err := e.listRatings(RatingsFilter{}, 2, 1)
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
	if ratings, err := e.listRatings(RatingsFilter{}, 2, 0); err != nil || len(ratings) != 0 {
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
		ratings, err := e.listRatings(RatingsFilter{}, 1, 0)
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

func (e *env) listRatings(f RatingsFilter, limit, offset int64) ([]RatingEntry, error) {
	page, err := e.s.Ratings(context.Background(), e.user, f, limit, offset)
	return page.Entries, err
}

// seedFilterRatings stores six ratings for e.user and one for e.other:
//
//	id  item              title             value  rated   release     TMDB
//	1   movie 603         The Matrix        9      t       1999-03-31  8.2
//	2   movie 604         100% Real_Film    9      t       (none)      0
//	3   movie 605         matrix reloaded   7      t+4h    2003-05-15  7.0
//	4   show 1396         Breaking Bad      10     t+2h    2008-01-20  8.9
//	5   episode 62085     Pilot             9      t+3h    2008-01-20  8.0
//	6   episode 62086     Cat's in the Bag  7      t+3h    (none)      7.5
//
// Ties on time, value, and date are deliberate: paging must break them by ID.
// Value 7's tie (IDs 3 and 6) is in the opposite order by time, so a sort
// that leaves ties in scan order fails.
func seedFilterRatings(t *testing.T, e *env) {
	t.Helper()
	exec := func(statement string, args ...any) {
		t.Helper()
		if _, err := e.d.Write.Exec(statement, args...); err != nil {
			t.Fatal(err)
		}
	}
	now := db.Timestamp(testNow)
	exec("INSERT INTO movies (tmdb_id, created_at, metadata_updated_at) VALUES (605, ?, ?)", now, now)
	for _, m := range []struct {
		tmdbID  int
		title   string
		release any
		vote    float64
	}{
		{603, "The Matrix", "1999-03-31", 8.2},
		{604, "100% Real_Film", nil, 0},
		{605, "matrix reloaded", "2003-05-15", 7.0},
	} {
		exec("UPDATE movies SET title = ?, release_date = ?, vote_average = ? WHERE tmdb_id = ?", m.title, m.release, m.vote, m.tmdbID)
	}
	exec("UPDATE shows SET name = 'Breaking Bad', first_air_date = '2008-01-20', vote_average = 8.9 WHERE tmdb_id = 1396")
	exec("UPDATE episodes SET name = 'Pilot', air_date = '2008-01-20', vote_average = 8.0 WHERE tmdb_id = 62085")
	exec("UPDATE episodes SET name = 'Cat''s in the Bag', air_date = NULL, vote_average = 7.5 WHERE tmdb_id = 62086")
	at := func(hours int) string { return db.Timestamp(testNow.Add(time.Duration(hours) * time.Hour)) }
	for _, r := range []struct {
		column string
		tmdbID int
		value  int
		at     string
	}{
		{"movie_id", 603, 9, at(0)},
		{"movie_id", 604, 9, at(0)},
		{"movie_id", 605, 7, at(4)},
		{"show_id", 1396, 10, at(2)},
		{"episode_id", 62085, 9, at(3)},
		{"episode_id", 62086, 7, at(3)},
	} {
		table := map[string]string{"movie_id": "movies", "show_id": "shows", "episode_id": "episodes"}[r.column]
		exec("INSERT INTO ratings (user_id, "+r.column+", value, rated_at) SELECT ?, id, ?, ? FROM "+table+" WHERE tmdb_id = ?",
			e.user, r.value, r.at, r.tmdbID)
	}
	// Another user's rating matches every filter below that 603 matches.
	exec("INSERT INTO ratings (user_id, movie_id, value, rated_at) VALUES (?, ?, 9, ?)", e.other, e.movie, at(5))
}

func ratingIDs(entries []RatingEntry) []int64 {
	ids := make([]int64, len(entries))
	for i, entry := range entries {
		ids[i] = entry.TMDBID
	}
	return ids
}

func TestRatingsFilters(t *testing.T) {
	e := newEnv(t)
	seedFilterRatings(t, e)
	for _, tc := range []struct {
		name   string
		filter RatingsFilter
		want   []int64
	}{
		{"none", RatingsFilter{}, []int64{605, 62086, 62085, 1396, 604, 603}},
		{"movies", RatingsFilter{Kinds: []RatingKind{RatingMovie}}, []int64{605, 604, 603}},
		{"shows", RatingsFilter{Kinds: []RatingKind{RatingShow}}, []int64{1396}},
		{"episodes", RatingsFilter{Kinds: []RatingKind{RatingEpisode}}, []int64{62086, 62085}},
		{"movies and episodes", RatingsFilter{Kinds: []RatingKind{RatingMovie, RatingEpisode}}, []int64{605, 62086, 62085, 604, 603}},
		{"value 9", RatingsFilter{Values: []int64{9}}, []int64{62085, 604, 603}},
		{"values 7 and 10", RatingsFilter{Values: []int64{10, 7}}, []int64{605, 62086, 1396}},
		{"value with none rated", RatingsFilter{Values: []int64{1}}, []int64{}},
		{"title, any case", RatingsFilter{Search: "MATRIX"}, []int64{605, 603}},
		{"title, trimmed", RatingsFilter{Search: "  matrix\t"}, []int64{605, 603}},
		{"blank search", RatingsFilter{Search: "   "}, []int64{605, 62086, 62085, 1396, 604, 603}},
		{"episode by its name", RatingsFilter{Search: "pilot"}, []int64{62085}},
		{"episode by show name", RatingsFilter{Search: "breaking"}, []int64{62086, 62085, 1396}},
		{"literal percent", RatingsFilter{Search: "%"}, []int64{604}},
		{"literal underscore", RatingsFilter{Search: "_"}, []int64{604}},
		{"underscore is not a wildcard", RatingsFilter{Search: "Real_F"}, []int64{604}},
		{"underscore matches no other character", RatingsFilter{Search: "e_M"}, []int64{}},
		{"literal backslash", RatingsFilter{Search: `\`}, []int64{}},
		{"apostrophe", RatingsFilter{Search: "cat's"}, []int64{62086}},
		{"kind and search", RatingsFilter{Kinds: []RatingKind{RatingEpisode}, Search: "breaking"}, []int64{62086, 62085}},
		{"kind, value, and search", RatingsFilter{Kinds: []RatingKind{RatingEpisode}, Values: []int64{9}, Search: "breaking"}, []int64{62085}},
		{"movie, value, and search", RatingsFilter{Kinds: []RatingKind{RatingMovie}, Values: []int64{7}, Search: "matrix"}, []int64{605}},
		{"filters and sort", RatingsFilter{Kinds: []RatingKind{RatingMovie}, Sort: RatingSortTitle, Ascending: true}, []int64{604, 605, 603}},
	} {
		t.Run(tc.name, func(t *testing.T) {
			page, err := e.s.Ratings(context.Background(), e.user, tc.filter, MaxRatingsLimit, 0)
			if err != nil {
				t.Fatal(err)
			}
			if got := ratingIDs(page.Entries); !slices.Equal(got, tc.want) || page.Total != int64(len(tc.want)) {
				t.Fatalf("got %v total %d, want %v", got, page.Total, tc.want)
			}
		})
	}
}

func TestRatingsSortAndPaging(t *testing.T) {
	e := newEnv(t)
	seedFilterRatings(t, e)
	for _, tc := range []struct {
		sort      RatingSort
		ascending bool
		want      []int64
	}{
		{"", false, []int64{605, 62086, 62085, 1396, 604, 603}},
		{RatingSortRated, false, []int64{605, 62086, 62085, 1396, 604, 603}},
		{RatingSortRated, true, []int64{603, 604, 1396, 62085, 62086, 605}},
		{RatingSortValue, false, []int64{1396, 62085, 604, 603, 62086, 605}},
		{RatingSortValue, true, []int64{605, 62086, 603, 604, 62085, 1396}},
		{RatingSortTitle, false, []int64{603, 62085, 605, 62086, 1396, 604}},
		{RatingSortTitle, true, []int64{604, 1396, 62086, 605, 62085, 603}},
		// Missing dates are last in both directions.
		{RatingSortRelease, false, []int64{62085, 1396, 605, 603, 62086, 604}},
		{RatingSortRelease, true, []int64{603, 605, 1396, 62085, 604, 62086}},
	} {
		f := RatingsFilter{Sort: tc.sort, Ascending: tc.ascending}
		full, err := e.listRatings(f, MaxRatingsLimit, 0)
		if err != nil {
			t.Fatal(err)
		}
		if got := ratingIDs(full); !slices.Equal(got, tc.want) {
			t.Fatalf("sort %q ascending=%t = %v, want %v", tc.sort, tc.ascending, got, tc.want)
		}
		// Every page size splits some tie across a page boundary.
		for _, limit := range []int64{1, 2, 4} {
			var paged []int64
			for offset := int64(0); offset < int64(len(tc.want)); offset += limit {
				page, err := e.s.Ratings(context.Background(), e.user, f, limit, offset)
				if err != nil {
					t.Fatal(err)
				}
				if page.Total != int64(len(tc.want)) {
					t.Fatalf("total = %d", page.Total)
				}
				paged = append(paged, ratingIDs(page.Entries)...)
			}
			if !slices.Equal(paged, tc.want) {
				t.Fatalf("sort %q ascending=%t limit %d pages = %v, want %v", tc.sort, tc.ascending, limit, paged, tc.want)
			}
		}
	}
}

func TestRatingsTotalScoresAndUserScoping(t *testing.T) {
	e := newEnv(t)
	seedFilterRatings(t, e)
	ctx := context.Background()
	movies := RatingsFilter{Kinds: []RatingKind{RatingMovie}}
	page, err := e.s.Ratings(ctx, e.user, movies, 1, 0)
	if err != nil || len(page.Entries) != 1 || page.Total != 3 {
		t.Fatalf("first movie page = %+v, %v", page, err)
	}
	page, err = e.s.Ratings(ctx, e.user, movies, 2, 10)
	if err != nil || len(page.Entries) != 0 || page.Total != 3 {
		t.Fatalf("page past the end = %+v, %v", page, err)
	}

	all, err := e.listRatings(RatingsFilter{}, MaxRatingsLimit, 0)
	if err != nil {
		t.Fatal(err)
	}
	scores := map[int64]struct {
		vote    float64
		release string
	}{}
	for _, entry := range all {
		scores[entry.TMDBID] = struct {
			vote    float64
			release string
		}{entry.TMDBVoteAverage, entry.ReleaseDate}
	}
	for id, want := range map[int64]struct {
		vote    float64
		release string
	}{
		603: {8.2, "1999-03-31"}, 604: {0, ""}, 1396: {8.9, "2008-01-20"},
		// Episodes report their own score and air date, not the show's.
		62085: {8.0, "2008-01-20"}, 62086: {7.5, ""},
	} {
		if scores[id] != want {
			t.Errorf("%d: got %+v, want %+v", id, scores[id], want)
		}
	}

	other, err := e.s.Ratings(ctx, e.other, RatingsFilter{Search: "matrix", Values: []int64{9}}, MaxRatingsLimit, 0)
	if err != nil || !slices.Equal(ratingIDs(other.Entries), []int64{603}) || other.Total != 1 {
		t.Fatalf("other user's ratings = %+v, %v", other, err)
	}
}

func TestRatingsInvalidFilter(t *testing.T) {
	e := newEnv(t)
	for _, f := range []RatingsFilter{
		{Kinds: []RatingKind{"season"}},
		{Kinds: []RatingKind{""}},
		{Values: []int64{0}},
		{Values: []int64{11}},
		{Sort: "popularity"},
		{Search: strings.Repeat("é", MaxRatingsSearch+1)},
	} {
		if _, err := e.s.Ratings(context.Background(), e.user, f, 1, 0); !errors.Is(err, ErrInvalid) {
			t.Errorf("Ratings(%+v) error = %v, want ErrInvalid", f, err)
		}
	}
	if _, err := e.s.Ratings(context.Background(), e.user, RatingsFilter{Search: strings.Repeat("é", MaxRatingsSearch)}, 1, 0); err != nil {
		t.Errorf("search at the limit: %v", err)
	}
}
