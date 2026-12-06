package tracking

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"time"
	"unicode/utf8"

	"github.com/Ezo-mas/watcht/internal/db"
	"github.com/Ezo-mas/watcht/internal/db/sqlc"
)

// WatchlistKind identifies a movie or a whole show, never an episode or season.
type WatchlistKind string

const (
	WatchlistMovie WatchlistKind = "movie"
	WatchlistShow  WatchlistKind = "show"
	// MaxWatchlistRank is the largest integer a JavaScript client can retain exactly.
	MaxWatchlistRank  = 9007199254740991
	MaxWatchlistLimit = 100
	MaxWatchlistNotes = 2000
)

// WatchlistItem is one user's saved title, with its current catalog metadata.
type WatchlistItem struct {
	ID          int64
	Kind        WatchlistKind
	TMDBID      int
	Title       string
	PosterPath  string
	ReleaseDate string
	VoteAverage float64
	Notes       string
	Rank        int64
	AddedAt     time.Time
}

func watchlistKey(userID int64, kind WatchlistKind, tmdbID int) (sqlc.GetWatchlistItemParams, error) {
	p := sqlc.GetWatchlistItemParams{UserID: userID}
	if userID <= 0 || tmdbID <= 0 {
		return p, ErrInvalid
	}
	switch kind {
	case WatchlistMovie:
		p.MovieTmdbID = int64(tmdbID)
	case WatchlistShow:
		p.ShowTmdbID = int64(tmdbID)
	default:
		return p, ErrInvalid
	}
	return p, nil
}

func watchlistItem(r sqlc.GetWatchlistItemRow) (WatchlistItem, error) {
	at, err := db.ParseTimestamp(r.AddedAt)
	if err != nil {
		return WatchlistItem{}, err
	}
	return WatchlistItem{
		ID: r.ID, Kind: WatchlistKind(r.Kind), TMDBID: int(r.TmdbID), Title: r.Title,
		PosterPath: r.PosterPath, ReleaseDate: r.ReleaseDate, VoteAverage: r.VoteAverage,
		Notes: r.Notes, Rank: r.Rank, AddedAt: at,
	}, nil
}

// GetWatchlistItem returns nil when the title is not on this user's watchlist.
func (s *Service) GetWatchlistItem(ctx context.Context, userID int64, kind WatchlistKind, tmdbID int) (*WatchlistItem, error) {
	p, err := watchlistKey(userID, kind, tmdbID)
	if err != nil {
		return nil, err
	}
	r, err := s.read.GetWatchlistItem(ctx, p)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, fmt.Errorf("get watchlist item: %w", err)
	}
	item, err := watchlistItem(r)
	return &item, err
}

// PutWatchlistItem adds a title once or updates the fields supplied. Adding an
// existing title preserves its position and original added time by default.
func (s *Service) PutWatchlistItem(ctx context.Context, userID int64, kind WatchlistKind, tmdbID int, notes *string, rank *int64) (WatchlistItem, error) {
	p, err := watchlistKey(userID, kind, tmdbID)
	if err != nil || (notes != nil && (len(*notes) > MaxWatchlistNotes || !utf8.ValidString(*notes))) || (rank != nil && (*rank < 0 || *rank > MaxWatchlistRank)) {
		return WatchlistItem{}, ErrInvalid
	}
	var item WatchlistItem
	err = s.inTx(ctx, func(q *sqlc.Queries) error {
		r, err := q.GetWatchlistItem(ctx, p)
		switch {
		case err == nil:
			if notes != nil {
				r.Notes = *notes
			}
			if rank != nil {
				r.Rank = *rank
			}
			if err := q.UpdateWatchlistItem(ctx, sqlc.UpdateWatchlistItemParams{ID: r.ID, UserID: userID, Notes: r.Notes, Rank: r.Rank}); err != nil {
				return fmt.Errorf("update watchlist item: %w", err)
			}
		case errors.Is(err, sql.ErrNoRows):
			insert := sqlc.InsertWatchlistItemParams{UserID: userID, AddedAt: db.Timestamp(s.now())}
			if kind == WatchlistMovie {
				m, findErr := q.GetMovie(ctx, int64(tmdbID))
				insert.MovieID, err = nullID(m.ID), findErr
			} else {
				id, findErr := q.GetShowID(ctx, int64(tmdbID))
				insert.ShowID, err = nullID(id), findErr
			}
			if errors.Is(err, sql.ErrNoRows) {
				return ErrNotFound
			}
			if err != nil {
				return fmt.Errorf("find watchlist title: %w", err)
			}
			if rank != nil {
				insert.Rank = *rank
			} else {
				last, err := q.MaxWatchlistRank(ctx, userID)
				if err != nil {
					return fmt.Errorf("find watchlist rank: %w", err)
				}
				if last == MaxWatchlistRank {
					return ErrInvalid
				}
				insert.Rank = last + 1
			}
			if notes != nil {
				insert.Notes = *notes
			}
			if err := q.InsertWatchlistItem(ctx, insert); err != nil {
				return fmt.Errorf("insert watchlist item: %w", err)
			}
			r, err = q.GetWatchlistItem(ctx, p)
			if err != nil {
				return fmt.Errorf("read inserted watchlist item: %w", err)
			}
		default:
			return fmt.Errorf("find watchlist item: %w", err)
		}
		item, err = watchlistItem(r)
		return err
	})
	return item, err
}

// DeleteWatchlistItem is idempotent, including when the title is not stored.
func (s *Service) DeleteWatchlistItem(ctx context.Context, userID int64, kind WatchlistKind, tmdbID int) error {
	p, err := watchlistKey(userID, kind, tmdbID)
	if err != nil {
		return err
	}
	return s.inTx(ctx, func(q *sqlc.Queries) error {
		if err := q.DeleteWatchlistItem(ctx, sqlc.DeleteWatchlistItemParams(p)); err != nil {
			return fmt.Errorf("delete watchlist item: %w", err)
		}
		return nil
	})
}

// WatchlistSort is a watchlist list order. Every order breaks ties by the
// entry's ID in the same direction, so paging is deterministic.
type WatchlistSort string

const (
	// SortRank is "Your order": rank, as set by MoveWatchlistItem.
	SortRank    WatchlistSort = "rank"
	SortAdded   WatchlistSort = "added"
	SortRelease WatchlistSort = "release" // undated titles last either way
	SortTitle   WatchlistSort = "title"   // case-insensitive
	SortScore   WatchlistSort = "score"   // TMDB vote average
)

// Valid reports whether s is one of the defined sorts.
func (s WatchlistSort) Valid() bool {
	switch s {
	case SortRank, SortAdded, SortRelease, SortTitle, SortScore:
		return true
	}
	return false
}

// ListWatchlist returns saved titles in the given order; descending reverses
// it, except that titles without a release date stay last.
// The API requests one extra row to determine whether another page exists.
func (s *Service) ListWatchlist(ctx context.Context, userID int64, sort WatchlistSort, descending bool, offset, limit int) ([]WatchlistItem, error) {
	if userID <= 0 || !sort.Valid() || offset < 0 || limit < 1 || limit > MaxWatchlistLimit+1 {
		return nil, ErrInvalid
	}
	rows, err := s.read.ListWatchlist(ctx, sqlc.ListWatchlistParams{
		UserID: userID, SortKey: string(sort), Descending: descending,
		RowOffset: int64(offset), RowLimit: int64(limit),
	})
	if err != nil {
		return nil, fmt.Errorf("list watchlist: %w", err)
	}
	out := make([]WatchlistItem, 0, len(rows))
	for _, row := range rows {
		item, err := watchlistItem(sqlc.GetWatchlistItemRow(row))
		if err != nil {
			return nil, err
		}
		out = append(out, item)
	}
	return out, nil
}

// WatchlistRef names a title on a watchlist.
type WatchlistRef struct {
	Kind   WatchlistKind
	TMDBID int
}

// MoveWatchlistItem moves item to just before the entry before in "Your
// order" (rank, then ID), or to the end when before is nil. It renumbers the
// user's ranks densely from 1 in the new order, in one write transaction, so
// ranks never collide or overflow however often the list is reordered.
// Both titles must be on this user's watchlist (ErrNotFound otherwise), and
// before must differ from item (ErrInvalid).
func (s *Service) MoveWatchlistItem(ctx context.Context, userID int64, item WatchlistRef, before *WatchlistRef) error {
	itemKey, err := watchlistKey(userID, item.Kind, item.TMDBID)
	if err != nil {
		return err
	}
	var beforeKey sqlc.GetWatchlistItemParams
	if before != nil {
		if *before == item {
			return ErrInvalid
		}
		if beforeKey, err = watchlistKey(userID, before.Kind, before.TMDBID); err != nil {
			return err
		}
	}
	return s.inTx(ctx, func(q *sqlc.Queries) error {
		find := func(p sqlc.GetWatchlistItemParams) (int64, error) {
			r, err := q.GetWatchlistItem(ctx, p)
			if errors.Is(err, sql.ErrNoRows) {
				return 0, ErrNotFound
			}
			if err != nil {
				return 0, fmt.Errorf("find watchlist item: %w", err)
			}
			return r.ID, nil
		}
		moved, err := find(itemKey)
		if err != nil {
			return err
		}
		var target int64
		if before != nil {
			if target, err = find(beforeKey); err != nil {
				return err
			}
		}
		rows, err := q.ListWatchlistRanks(ctx, userID)
		if err != nil {
			return fmt.Errorf("list watchlist ranks: %w", err)
		}
		order := make([]int64, 0, len(rows))
		ranks := make(map[int64]int64, len(rows))
		for _, r := range rows {
			ranks[r.ID] = r.Rank
			if r.ID == target {
				order = append(order, moved)
			}
			if r.ID != moved {
				order = append(order, r.ID)
			}
		}
		if target == 0 {
			order = append(order, moved)
		}
		for i, id := range order {
			rank := int64(i + 1)
			if ranks[id] == rank {
				continue
			}
			if err := q.SetWatchlistRank(ctx, sqlc.SetWatchlistRankParams{ID: id, UserID: userID, Rank: rank}); err != nil {
				return fmt.Errorf("set watchlist rank: %w", err)
			}
		}
		return nil
	})
}
