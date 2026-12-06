package tracking

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"time"

	"github.com/Ezo-mas/watcht/internal/db"
	"github.com/Ezo-mas/watcht/internal/db/sqlc"
)

// MaxRatingsLimit is the most ratings one page returns.
const MaxRatingsLimit = 100

// RatingKind is what a rating applies to.
type RatingKind string

const (
	RatingMovie   RatingKind = "movie"
	RatingShow    RatingKind = "show"
	RatingEpisode RatingKind = "episode"
)

// RatingItem identifies a movie, show, or episode by its TMDB ID.
type RatingItem struct {
	Kind   RatingKind
	TMDBID int64
}

// Rating is a user's current score on the 1–10 scale.
type Rating struct {
	Value   int64
	RatedAt time.Time
}

// RatingEntry is a rating with its current catalog metadata. The episode's
// poster comes from its show, and the show and episode numbers link to it.
type RatingEntry struct {
	RatingItem
	Rating
	Title           string
	PosterPath      string
	ShowTMDBID      int64
	ShowTitle       string
	SeasonNumber    int64
	EpisodeNumber   int64
	EpisodeLinkable bool
}

func findRatingTarget(ctx context.Context, q *sqlc.Queries, userID int64, item RatingItem) (sqlc.GetRatingTargetRow, error) {
	if userID <= 0 || item.TMDBID <= 0 {
		return sqlc.GetRatingTargetRow{}, ErrInvalid
	}
	p := sqlc.GetRatingTargetParams{UserID: userID}
	switch item.Kind {
	case RatingMovie:
		p.MovieTmdbID = item.TMDBID
	case RatingShow:
		p.ShowTmdbID = item.TMDBID
	case RatingEpisode:
		p.EpisodeTmdbID = item.TMDBID
	default:
		return sqlc.GetRatingTargetRow{}, ErrInvalid
	}
	row, err := q.GetRatingTarget(ctx, p)
	if errors.Is(err, sql.ErrNoRows) {
		return row, ErrNotFound
	}
	if err != nil {
		return row, fmt.Errorf("find rating target: %w", err)
	}
	return row, nil
}

func readRating(value int64, ratedAt string) (Rating, error) {
	at, err := db.ParseTimestamp(ratedAt)
	if err != nil {
		return Rating{}, err
	}
	return Rating{Value: value, RatedAt: at}, nil
}

// GetRating returns nil for an unrated stored item, or ErrNotFound for a
// title that isn't stored.
func (s *Service) GetRating(ctx context.Context, userID int64, item RatingItem) (*Rating, error) {
	row, err := findRatingTarget(ctx, s.read, userID, item)
	if err != nil || !row.RatingID.Valid {
		return nil, err
	}
	rating, err := readRating(row.Value.Int64, row.RatedAt.String)
	if err != nil {
		return nil, err
	}
	return &rating, nil
}

// SetRating sets a user's score for a stored item. Submitting the current
// value again preserves the original timestamp.
func (s *Service) SetRating(ctx context.Context, userID int64, item RatingItem, value int64) (Rating, error) {
	if value < 1 || value > 10 {
		return Rating{}, ErrInvalid
	}
	var rating Rating
	err := s.inTx(ctx, func(q *sqlc.Queries) error {
		row, err := findRatingTarget(ctx, q, userID, item)
		if err != nil {
			return err
		}
		if row.RatingID.Valid && row.Value.Int64 == value {
			rating, err = readRating(value, row.RatedAt.String)
			return err
		}
		rating = Rating{Value: value, RatedAt: s.now().UTC().Truncate(time.Second)}
		ratedAt := db.Timestamp(rating.RatedAt)
		if row.RatingID.Valid {
			err := q.UpdateRating(ctx, sqlc.UpdateRatingParams{
				ID: row.RatingID.Int64, UserID: userID, Value: value, RatedAt: ratedAt,
			})
			if err != nil {
				return fmt.Errorf("update rating: %w", err)
			}
			return nil
		}
		p := sqlc.InsertRatingParams{UserID: userID, Value: value, RatedAt: ratedAt}
		switch item.Kind {
		case RatingMovie:
			p.MovieID = nullID(row.CatalogID)
		case RatingShow:
			p.ShowID = nullID(row.CatalogID)
		case RatingEpisode:
			p.EpisodeID = nullID(row.CatalogID)
		}
		if err := q.InsertRating(ctx, p); err != nil {
			return fmt.Errorf("insert rating: %w", err)
		}
		return nil
	})
	if err != nil {
		return Rating{}, err
	}
	return rating, nil
}

// RemoveRating clears the rating for a stored item. An item that is already
// unrated is left as-is.
func (s *Service) RemoveRating(ctx context.Context, userID int64, item RatingItem) error {
	return s.inTx(ctx, func(q *sqlc.Queries) error {
		row, err := findRatingTarget(ctx, q, userID, item)
		if err != nil || !row.RatingID.Valid {
			return err
		}
		if err := q.DeleteRating(ctx, sqlc.DeleteRatingParams{ID: row.RatingID.Int64, UserID: userID}); err != nil {
			return fmt.Errorf("delete rating: %w", err)
		}
		return nil
	})
}

// Ratings lists a user's ratings newest first. The API can request one
// extra row to determine whether another page exists.
func (s *Service) Ratings(ctx context.Context, userID, limit, offset int64) ([]RatingEntry, error) {
	if userID <= 0 || offset < 0 || limit < 1 || limit > MaxRatingsLimit+1 {
		return nil, ErrInvalid
	}
	rows, err := s.read.ListRatings(ctx, sqlc.ListRatingsParams{UserID: userID, RowLimit: limit, RowOffset: offset})
	if err != nil {
		return nil, fmt.Errorf("list ratings: %w", err)
	}
	entries := make([]RatingEntry, 0, len(rows))
	for _, row := range rows {
		rating, err := readRating(row.Value, row.RatedAt)
		if err != nil {
			return nil, err
		}
		entries = append(entries, RatingEntry{
			RatingItem:      RatingItem{Kind: RatingKind(row.Kind), TMDBID: row.TmdbID},
			Rating:          rating,
			Title:           row.Title,
			PosterPath:      row.PosterPath,
			ShowTMDBID:      row.ShowTmdbID.Int64,
			ShowTitle:       row.ShowTitle.String,
			SeasonNumber:    row.SeasonNumber.Int64,
			EpisodeNumber:   row.EpisodeNumber.Int64,
			EpisodeLinkable: row.EpisodeLinkable,
		})
	}
	return entries, nil
}
