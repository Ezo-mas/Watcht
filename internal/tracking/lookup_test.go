package tracking

import (
	"reflect"
	"testing"
)

func TestLookupRatings(t *testing.T) {
	e := newEnv(t)
	ctx := t.Context()
	movie := RatingItem{Kind: RatingMovie, TMDBID: 603}
	show := RatingItem{Kind: RatingShow, TMDBID: 1396}
	episode := RatingItem{Kind: RatingEpisode, TMDBID: 62085}
	missing := RatingItem{Kind: RatingShow, TMDBID: 603}
	unrated := RatingItem{Kind: RatingMovie, TMDBID: 604}
	otherOnly := RatingItem{Kind: RatingEpisode, TMDBID: 62086}
	own := map[RatingItem]*Rating{missing: nil, unrated: nil, otherOnly: nil}
	other := map[RatingItem]*Rating{movie: nil, show: nil, episode: nil, missing: nil, unrated: nil}
	for target, score := range map[RatingItem]int64{movie: 8, show: 7, episode: 9} {
		rating, err := e.s.SetRating(ctx, e.user, target, score)
		if err != nil {
			t.Fatal(err)
		}
		own[target] = &rating
	}
	rating, err := e.s.SetRating(ctx, e.other, otherOnly, 3)
	if err != nil {
		t.Fatal(err)
	}
	other[otherOnly] = &rating
	ids := LookupIDs{Movies: []int64{603, 604, 603}, Shows: []int64{1396, 603}, Episodes: []int64{62085, 62086}}
	for user, want := range map[int64]map[RatingItem]*Rating{e.user: own, e.other: other} {
		got, err := e.s.LookupRatings(ctx, user, ids)
		if err != nil {
			t.Fatal(err)
		}
		if len(got) != len(want) {
			t.Fatalf("user %d: got %d ratings, want %d", user, len(got), len(want))
		}
		for target, value := range want {
			if actual, ok := got[target]; !ok || !reflect.DeepEqual(actual, value) {
				t.Errorf("user %d, target %+v: got rating %+v (present %t), want %+v", user, target, actual, ok, value)
			}
		}
	}
}

func TestLookupWatchlist(t *testing.T) {
	e := newEnv(t)
	ctx := t.Context()
	movie, err := e.s.PutWatchlistItem(ctx, e.user, WatchlistMovie, 603, new("For Friday"), new(int64(4)))
	if err != nil {
		t.Fatal(err)
	}
	show, err := e.s.PutWatchlistItem(ctx, e.user, WatchlistShow, 1396, nil, nil)
	if err != nil {
		t.Fatal(err)
	}
	otherMovie, err := e.s.PutWatchlistItem(ctx, e.other, WatchlistMovie, 603, new("For Monday"), nil)
	if err != nil {
		t.Fatal(err)
	}
	// The large, unstored ID still gets its own key on 32-bit Go.
	const missing = 1<<32 + 603
	ids := LookupIDs{Movies: []int64{603, 604, 603, missing}, Shows: []int64{603, 1396}}
	for _, tc := range []struct {
		user int64
		want WatchlistLookup
	}{
		{e.user, WatchlistLookup{
			Movies: map[int64]*WatchlistItem{603: &movie, 604: nil, missing: nil},
			Shows:  map[int64]*WatchlistItem{603: nil, 1396: &show},
		}},
		{e.other, WatchlistLookup{
			Movies: map[int64]*WatchlistItem{603: &otherMovie, 604: nil, missing: nil},
			Shows:  map[int64]*WatchlistItem{603: nil, 1396: nil},
		}},
	} {
		got, err := e.s.LookupWatchlist(ctx, tc.user, ids)
		if err != nil {
			t.Fatal(err)
		}
		for kind, want := range map[WatchlistKind]map[int64]*WatchlistItem{WatchlistMovie: tc.want.Movies, WatchlistShow: tc.want.Shows} {
			group := got.Movies
			if kind == WatchlistShow {
				group = got.Shows
			}
			if len(group) != len(want) {
				t.Fatalf("user %d: got %d %ss, want %d", tc.user, len(group), kind, len(want))
			}
			for id, item := range want {
				if actual, ok := group[id]; !ok || !reflect.DeepEqual(actual, item) {
					t.Errorf("user %d, %s %d: got item %+v (present %t), want %+v", tc.user, kind, id, actual, ok, item)
				}
			}
		}
	}
}
