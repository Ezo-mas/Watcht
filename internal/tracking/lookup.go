package tracking

import (
	"context"
	"encoding/json"
	"fmt"

	"github.com/Ezo-mas/watcht/internal/db/sqlc"
)

// MaxLookupIDs bounds the number of IDs in one bulk read, including duplicates.
const MaxLookupIDs = 100

// LookupIDs identifies requested titles by their TMDB IDs.
type LookupIDs struct {
	Movies   []int64
	Shows    []int64
	Episodes []int64
}

func (ids LookupIDs) valid(userID int64, episodes bool) bool {
	if userID <= 0 || len(ids.Movies)+len(ids.Shows)+len(ids.Episodes) > MaxLookupIDs || (!episodes && len(ids.Episodes) != 0) {
		return false
	}
	for _, group := range [][]int64{ids.Movies, ids.Shows, ids.Episodes} {
		for _, id := range group {
			if id <= 0 {
				return false
			}
		}
	}
	return true
}

// lookupJSON encodes only integer slices, which json.Marshal always supports.
func lookupJSON(ids []int64) string {
	value, _ := json.Marshal(append([]int64{}, ids...))
	return string(value)
}

// LookupRatings returns every requested title. Both unstored and unrated
// titles have a nil rating, unlike GetRating's ErrNotFound for unstored titles.
func (s *Service) LookupRatings(ctx context.Context, userID int64, ids LookupIDs) (map[RatingItem]*Rating, error) {
	if !ids.valid(userID, true) {
		return nil, ErrInvalid
	}
	out := make(map[RatingItem]*Rating)
	for kind, group := range map[RatingKind][]int64{RatingMovie: ids.Movies, RatingShow: ids.Shows, RatingEpisode: ids.Episodes} {
		for _, id := range group {
			out[RatingItem{Kind: kind, TMDBID: id}] = nil
		}
	}
	tx, err := s.db.Read.BeginTx(ctx, nil)
	if err != nil {
		return nil, fmt.Errorf("begin ratings lookup: %w", err)
	}
	defer func() { _ = tx.Rollback() }()
	rows, err := sqlc.New(tx).LookupRatings(ctx, sqlc.LookupRatingsParams{
		MovieIds: lookupJSON(ids.Movies), ShowIds: lookupJSON(ids.Shows), EpisodeIds: lookupJSON(ids.Episodes), UserID: userID,
	})
	if err != nil {
		return nil, fmt.Errorf("lookup ratings: %w", err)
	}
	for _, row := range rows {
		rating, err := readRating(row.Value, row.RatedAt)
		if err != nil {
			return nil, err
		}
		out[RatingItem{Kind: RatingKind(row.Kind), TMDBID: row.TmdbID}] = &rating
	}
	return out, nil
}

// WatchlistLookup is a batch of memberships keyed by TMDB ID and title kind.
type WatchlistLookup struct {
	Movies map[int64]*WatchlistItem
	Shows  map[int64]*WatchlistItem
}

// LookupWatchlist returns nil for requested titles absent from this user's
// watchlist, including titles that aren't stored in the catalog.
func (s *Service) LookupWatchlist(ctx context.Context, userID int64, ids LookupIDs) (WatchlistLookup, error) {
	if !ids.valid(userID, false) {
		return WatchlistLookup{}, ErrInvalid
	}
	out := WatchlistLookup{Movies: make(map[int64]*WatchlistItem), Shows: make(map[int64]*WatchlistItem)}
	for _, id := range ids.Movies {
		out.Movies[id] = nil
	}
	for _, id := range ids.Shows {
		out.Shows[id] = nil
	}
	tx, err := s.db.Read.BeginTx(ctx, nil)
	if err != nil {
		return WatchlistLookup{}, fmt.Errorf("begin watchlist lookup: %w", err)
	}
	defer func() { _ = tx.Rollback() }()
	rows, err := sqlc.New(tx).LookupWatchlist(ctx, sqlc.LookupWatchlistParams{
		MovieIds: lookupJSON(ids.Movies), ShowIds: lookupJSON(ids.Shows), UserID: userID,
	})
	if err != nil {
		return WatchlistLookup{}, fmt.Errorf("lookup watchlist: %w", err)
	}
	for _, row := range rows {
		item, err := watchlistItem(sqlc.GetWatchlistItemRow(row))
		if err != nil {
			return WatchlistLookup{}, err
		}
		if item.Kind == WatchlistMovie {
			out.Movies[row.TmdbID] = &item
		} else {
			out.Shows[row.TmdbID] = &item
		}
	}
	return out, nil
}
