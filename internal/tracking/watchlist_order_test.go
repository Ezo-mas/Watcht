package tracking

import (
	"context"
	"errors"
	"fmt"
	"slices"
	"sync"
	"testing"
	"time"

	"github.com/Ezo-mas/watcht/internal/catalog"
	"github.com/Ezo-mas/watcht/internal/providers/tmdb"
)

// sortEnv stores five titles chosen so every sort has a tie or an edge:
// equal ranks, equal added times, equal scores, titles equal ignoring case,
// and two titles without a release date.
func sortEnv(t *testing.T) (*env, []WatchlistRef) {
	t.Helper()
	e := newEnv(t)
	ctx := context.Background()
	c := catalog.New(e.d, nil, catalog.Options{Now: func() time.Time { return testNow }})
	for _, m := range []tmdb.Movie{
		{TMDBID: 701, Title: "beta", ReleaseDate: "2020-05-01", VoteAverage: 7},
		{TMDBID: 702, Title: "Alpha", VoteAverage: 8.5},
		{TMDBID: 703, Title: "alpha", ReleaseDate: "2021-01-01", VoteAverage: 6},
	} {
		if err := c.UpsertMovie(ctx, m); err != nil {
			t.Fatal(err)
		}
	}
	for _, s := range []tmdb.Show{
		{TMDBID: 801, Name: "gamma", FirstAirDate: "2019-01-01", VoteAverage: 7},
		{TMDBID: 802, Name: "Delta", VoteAverage: 9},
	} {
		if err := c.UpsertShow(ctx, s); err != nil {
			t.Fatal(err)
		}
	}
	// Added in this order (row IDs ascending); 801 and 703 share a time.
	refs := []WatchlistRef{{WatchlistMovie, 701}, {WatchlistMovie, 702}, {WatchlistShow, 801}, {WatchlistMovie, 703}, {WatchlistShow, 802}}
	hours := []int{0, 1, 2, 2, 3}
	for i, ref := range refs {
		at := testNow.Add(time.Duration(hours[i]) * time.Hour)
		s := New(e.d, Options{Now: func() time.Time { return at }})
		if _, err := s.PutWatchlistItem(ctx, e.user, ref.Kind, ref.TMDBID, nil, nil); err != nil {
			t.Fatal(err)
		}
	}
	// 703 shares rank 2 with 702.
	if _, err := e.s.PutWatchlistItem(ctx, e.user, WatchlistMovie, 703, nil, new(int64(2))); err != nil {
		t.Fatal(err)
	}
	// Another user's titles never appear.
	if _, err := e.s.PutWatchlistItem(ctx, e.other, WatchlistMovie, 702, nil, new(int64(0))); err != nil {
		t.Fatal(err)
	}
	return e, refs
}

func watchlistIDs(items []WatchlistItem) []int {
	out := make([]int, 0, len(items))
	for _, item := range items {
		out = append(out, item.TMDBID)
	}
	return out
}

func TestWatchlistSortsAndPaging(t *testing.T) {
	e, _ := sortEnv(t)
	ctx := context.Background()
	for _, tc := range []struct {
		sort WatchlistSort
		desc bool
		want []int
	}{
		{SortRank, false, []int{701, 702, 703, 801, 802}},
		{SortRank, true, []int{802, 801, 703, 702, 701}},
		{SortAdded, false, []int{701, 702, 801, 703, 802}},
		{SortAdded, true, []int{802, 703, 801, 702, 701}},
		{SortRelease, false, []int{801, 701, 703, 702, 802}},
		{SortRelease, true, []int{703, 701, 801, 802, 702}},
		{SortTitle, false, []int{702, 703, 701, 802, 801}},
		{SortTitle, true, []int{801, 802, 701, 703, 702}},
		{SortScore, false, []int{703, 701, 801, 702, 802}},
		{SortScore, true, []int{802, 702, 801, 701, 703}},
	} {
		t.Run(fmt.Sprintf("%s desc=%v", tc.sort, tc.desc), func(t *testing.T) {
			items, err := e.s.ListWatchlist(ctx, e.user, tc.sort, tc.desc, 0, MaxWatchlistLimit)
			if err != nil || !slices.Equal(watchlistIDs(items), tc.want) {
				t.Fatalf("order = %v, %v; want %v", watchlistIDs(items), err, tc.want)
			}
			// Every page size puts a page boundary between each pair of
			// neighbours somewhere, ties included.
			for limit := 1; limit <= 3; limit++ {
				var paged []int
				for offset := 0; ; offset += limit {
					page, err := e.s.ListWatchlist(ctx, e.user, tc.sort, tc.desc, offset, limit)
					if err != nil {
						t.Fatal(err)
					}
					if len(page) == 0 {
						break
					}
					paged = append(paged, watchlistIDs(page)...)
				}
				if !slices.Equal(paged, tc.want) {
					t.Fatalf("limit %d pages = %v; want %v", limit, paged, tc.want)
				}
			}
		})
	}
	for _, sort := range []WatchlistSort{"", "Rank", "position", "vote_average"} {
		if _, err := e.s.ListWatchlist(ctx, e.user, sort, false, 0, 10); !errors.Is(err, ErrInvalid) {
			t.Fatalf("sort %q: %v", sort, err)
		}
	}
}

// ranked returns the user's watchlist in "Your order" with each entry's rank.
func ranked(t *testing.T, e *env, user int64) (ids []int, ranks []int64) {
	t.Helper()
	items, err := e.s.ListWatchlist(context.Background(), user, SortRank, false, 0, MaxWatchlistLimit)
	if err != nil {
		t.Fatal(err)
	}
	for _, item := range items {
		ids, ranks = append(ids, item.TMDBID), append(ranks, item.Rank)
	}
	return ids, ranks
}

func dense(ranks []int64) bool {
	for i, r := range ranks {
		if r != int64(i+1) {
			return false
		}
	}
	return true
}

func TestMoveWatchlistItem(t *testing.T) {
	e, _ := sortEnv(t)
	ctx := context.Background()
	movie := func(id int) WatchlistRef { return WatchlistRef{WatchlistMovie, id} }
	show := func(id int) WatchlistRef { return WatchlistRef{WatchlistShow, id} }
	// Start: 701, 702, 703, 801, 802 with ranks 1, 2, 2, 3, 5.
	for _, tc := range []struct {
		name   string
		item   WatchlistRef
		before *WatchlistRef
		want   []int
	}{
		{"to front", show(802), new(movie(701)), []int{802, 701, 702, 703, 801}},
		{"to middle", movie(701), new(show(801)), []int{802, 702, 703, 701, 801}},
		{"later to earlier", show(801), new(movie(702)), []int{802, 801, 702, 703, 701}},
		{"to end", show(802), nil, []int{801, 702, 703, 701, 802}},
		{"already in place", movie(703), new(movie(701)), []int{801, 702, 703, 701, 802}},
		{"last to end", show(802), nil, []int{801, 702, 703, 701, 802}},
	} {
		if err := e.s.MoveWatchlistItem(ctx, e.user, tc.item, tc.before); err != nil {
			t.Fatalf("%s: %v", tc.name, err)
		}
		ids, ranks := ranked(t, e, e.user)
		if !slices.Equal(ids, tc.want) || !dense(ranks) {
			t.Fatalf("%s: order %v ranks %v; want %v densely ranked", tc.name, ids, ranks, tc.want)
		}
	}
	// A new title still goes to the end.
	if item, err := e.s.PutWatchlistItem(ctx, e.user, WatchlistMovie, 603, nil, nil); err != nil || item.Rank != 6 {
		t.Fatalf("add after move = %+v, %v", item, err)
	}

	for _, tc := range []struct {
		name   string
		item   WatchlistRef
		before *WatchlistRef
		want   error
	}{
		{"before itself", movie(701), new(movie(701)), ErrInvalid},
		{"bad kind", WatchlistRef{"episode", 701}, nil, ErrInvalid},
		{"bad before kind", movie(701), &WatchlistRef{"season", 1}, ErrInvalid},
		{"bad id", movie(0), nil, ErrInvalid},
		{"bad before id", movie(701), new(movie(-1)), ErrInvalid},
		{"item not saved", movie(604), nil, ErrNotFound},
		{"item not stored", movie(99999), nil, ErrNotFound},
		{"before not saved", movie(701), new(movie(604)), ErrNotFound},
		// Same TMDB ID, other kind: 701 is saved as a movie only.
		{"kind mismatch", show(701), nil, ErrNotFound},
	} {
		if err := e.s.MoveWatchlistItem(ctx, e.user, tc.item, tc.before); !errors.Is(err, tc.want) {
			t.Fatalf("%s: %v, want %v", tc.name, err, tc.want)
		}
	}
	if err := e.s.MoveWatchlistItem(ctx, 0, movie(701), nil); !errors.Is(err, ErrInvalid) {
		t.Fatalf("no user: %v", err)
	}
	if ids, ranks := ranked(t, e, e.user); !slices.Equal(ids, []int{801, 702, 703, 701, 802, 603}) || !dense(ranks) {
		t.Fatalf("failed moves changed the order: %v %v", ids, ranks)
	}
}

func TestMoveWatchlistItemRenumbersDensely(t *testing.T) {
	e := newEnv(t)
	ctx := context.Background()
	// Imports can set any rank: collisions, gaps, and the maximum.
	for _, put := range []struct {
		kind WatchlistKind
		id   int
		rank int64
	}{{WatchlistMovie, 603, MaxWatchlistRank}, {WatchlistMovie, 604, 7}, {WatchlistShow, 1396, 7}} {
		if _, err := e.s.PutWatchlistItem(ctx, e.user, put.kind, put.id, nil, new(put.rank)); err != nil {
			t.Fatal(err)
		}
	}
	if err := e.s.MoveWatchlistItem(ctx, e.user, WatchlistRef{WatchlistMovie, 604}, &WatchlistRef{WatchlistMovie, 603}); err != nil {
		t.Fatal(err)
	}
	ids, ranks := ranked(t, e, e.user)
	if !slices.Equal(ids, []int{1396, 604, 603}) || !slices.Equal(ranks, []int64{1, 2, 3}) {
		t.Fatalf("order %v ranks %v", ids, ranks)
	}
	// A later import can set the maximum again; the next move clears it.
	if _, err := e.s.PutWatchlistItem(ctx, e.user, WatchlistMovie, 603, nil, new(int64(MaxWatchlistRank))); err != nil {
		t.Fatal(err)
	}
	if err := e.s.MoveWatchlistItem(ctx, e.user, WatchlistRef{WatchlistMovie, 603}, nil); err != nil {
		t.Fatal(err)
	}
	if _, ranks := ranked(t, e, e.user); !dense(ranks) {
		t.Fatalf("ranks %v", ranks)
	}
}

func TestMoveWatchlistItemUserIsolation(t *testing.T) {
	e := newEnv(t)
	ctx := context.Background()
	for _, user := range []int64{e.user, e.other} {
		for i, id := range []int{603, 604} {
			if _, err := e.s.PutWatchlistItem(ctx, user, WatchlistMovie, id, nil, new(int64(10*(i+1)))); err != nil {
				t.Fatal(err)
			}
		}
	}
	if _, err := e.s.PutWatchlistItem(ctx, e.other, WatchlistShow, 1396, nil, new(int64(5))); err != nil {
		t.Fatal(err)
	}
	if err := e.s.MoveWatchlistItem(ctx, e.user, WatchlistRef{WatchlistMovie, 604}, &WatchlistRef{WatchlistMovie, 603}); err != nil {
		t.Fatal(err)
	}
	// The show is only on the other user's list.
	for _, tc := range []struct {
		item   WatchlistRef
		before *WatchlistRef
	}{
		{WatchlistRef{WatchlistShow, 1396}, nil},
		{WatchlistRef{WatchlistMovie, 603}, &WatchlistRef{WatchlistShow, 1396}},
	} {
		if err := e.s.MoveWatchlistItem(ctx, e.user, tc.item, tc.before); !errors.Is(err, ErrNotFound) {
			t.Fatalf("other user's title %+v: %v", tc, err)
		}
	}
	if ids, ranks := ranked(t, e, e.user); !slices.Equal(ids, []int{604, 603}) || !dense(ranks) {
		t.Fatalf("own order %v %v", ids, ranks)
	}
	if ids, ranks := ranked(t, e, e.other); !slices.Equal(ids, []int{1396, 603, 604}) || !slices.Equal(ranks, []int64{5, 10, 20}) {
		t.Fatalf("other user's order changed: %v %v", ids, ranks)
	}
}

func TestMoveWatchlistItemConcurrent(t *testing.T) {
	e, refs := sortEnv(t)
	ctx := context.Background()
	var wg sync.WaitGroup
	for i := range 24 {
		wg.Go(func() {
			item := refs[i%len(refs)]
			var before *WatchlistRef
			if i%3 != 0 {
				before = &refs[(i*7+1)%len(refs)]
			}
			if before != nil && *before == item {
				before = nil
			}
			if err := e.s.MoveWatchlistItem(ctx, e.user, item, before); err != nil {
				t.Errorf("MoveWatchlistItem: %v", err)
			}
		})
	}
	wg.Wait()
	ids, ranks := ranked(t, e, e.user)
	slices.Sort(ids)
	if !slices.Equal(ids, []int{701, 702, 703, 801, 802}) || !dense(ranks) {
		t.Fatalf("after concurrent moves: titles %v ranks %v", ids, ranks)
	}
	if ids, ranks := ranked(t, e, e.other); !slices.Equal(ids, []int{702}) || !slices.Equal(ranks, []int64{0}) {
		t.Fatalf("other user's list changed: %v %v", ids, ranks)
	}
}
