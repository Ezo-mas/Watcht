package tracking

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/Ezo-mas/watcht/internal/db"
	"github.com/Ezo-mas/watcht/internal/db/sqlc"
)

// MaxRatingsLimit is the most ratings one page returns.
const MaxRatingsLimit = 100

// MaxRatingsSearch is the longest ratings title search in characters, the
// same limit as catalog search.
const MaxRatingsSearch = 100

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
	TMDBVoteAverage float64
	// ReleaseDate is the movie's release date, the show's first air date, or
	// the episode's air date as YYYY-MM-DD, or empty when TMDB has none.
	ReleaseDate     string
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

// RatingSort orders a ratings list.
type RatingSort string

const (
	RatingSortRated   RatingSort = "rated"
	RatingSortValue   RatingSort = "value"
	RatingSortTitle   RatingSort = "title"
	RatingSortRelease RatingSort = "release"
)

// RatingsFilter selects and orders a user's ratings. Empty Kinds or Values
// match everything, and an empty Search matches every title. An episode
// matches Search by its own name or its show's. Sort defaults to RatingSortRated,
// newest first unless Ascending is set.
type RatingsFilter struct {
	Kinds     []RatingKind
	Values    []int64
	Search    string
	Sort      RatingSort
	Ascending bool
}

// RatingsPage is one page of ratings and the number matching the filter.
type RatingsPage struct {
	Entries []RatingEntry
	Total   int64
}

// likeEscaper escapes LIKE wildcards for the queries' backslash ESCAPE clause.
var likeEscaper = strings.NewReplacer(`\`, `\\`, `%`, `\%`, `_`, `\_`)

// Ratings lists a page of a user's ratings and counts every rating that
// matches the filter. The API can request one extra row to determine
// whether another page exists.
func (s *Service) Ratings(ctx context.Context, userID int64, f RatingsFilter, limit, offset int64) (RatingsPage, error) {
	if userID <= 0 || offset < 0 || limit < 1 || limit > MaxRatingsLimit+1 {
		return RatingsPage{}, ErrInvalid
	}
	for _, kind := range f.Kinds {
		if kind != RatingMovie && kind != RatingShow && kind != RatingEpisode {
			return RatingsPage{}, ErrInvalid
		}
	}
	for _, value := range f.Values {
		if value < 1 || value > 10 {
			return RatingsPage{}, ErrInvalid
		}
	}
	switch f.Sort {
	case "":
		f.Sort = RatingSortRated
	case RatingSortRated, RatingSortValue, RatingSortTitle, RatingSortRelease:
	default:
		return RatingsPage{}, ErrInvalid
	}
	search := strings.TrimSpace(f.Search)
	if utf8.RuneCountInString(search) > MaxRatingsSearch {
		return RatingsPage{}, ErrInvalid
	}
	var pattern string
	if search != "" {
		pattern = "%" + likeEscaper.Replace(search) + "%"
	}
	kinds, err := json.Marshal(append([]RatingKind{}, f.Kinds...))
	if err != nil {
		return RatingsPage{}, fmt.Errorf("encode rating kinds: %w", err)
	}
	values, err := json.Marshal(append([]int64{}, f.Values...))
	if err != nil {
		return RatingsPage{}, fmt.Errorf("encode rating values: %w", err)
	}
	var descending int64
	if !f.Ascending {
		descending = 1
	}

	// One read transaction keeps the total consistent with the page.
	tx, err := s.db.Read.BeginTx(ctx, nil)
	if err != nil {
		return RatingsPage{}, fmt.Errorf("begin ratings read: %w", err)
	}
	defer func() { _ = tx.Rollback() }()
	q := sqlc.New(tx)
	total, err := q.CountRatings(ctx, sqlc.CountRatingsParams{
		Kinds: string(kinds), RatingValues: string(values), Pattern: pattern, UserID: userID,
	})
	if err != nil {
		return RatingsPage{}, fmt.Errorf("count ratings: %w", err)
	}
	rows, err := q.ListRatings(ctx, sqlc.ListRatingsParams{
		Kinds: string(kinds), RatingValues: string(values), Pattern: pattern,
		SortBy: string(f.Sort), Descending: descending,
		UserID: userID, RowLimit: limit, RowOffset: offset,
	})
	if err != nil {
		return RatingsPage{}, fmt.Errorf("list ratings: %w", err)
	}
	entries := make([]RatingEntry, 0, len(rows))
	for _, row := range rows {
		rating, err := readRating(row.Value, row.RatedAt)
		if err != nil {
			return RatingsPage{}, err
		}
		entries = append(entries, RatingEntry{
			RatingItem:      RatingItem{Kind: RatingKind(row.Kind), TMDBID: row.TmdbID},
			Rating:          rating,
			Title:           row.Title,
			PosterPath:      row.PosterPath,
			TMDBVoteAverage: row.TmdbVoteAverage,
			ReleaseDate:     row.ReleaseDate,
			ShowTMDBID:      row.ShowTmdbID.Int64,
			ShowTitle:       row.ShowTitle.String,
			SeasonNumber:    row.SeasonNumber.Int64,
			EpisodeNumber:   row.EpisodeNumber.Int64,
			EpisodeLinkable: row.EpisodeLinkable,
		})
	}
	return RatingsPage{Entries: entries, Total: total}, nil
}
