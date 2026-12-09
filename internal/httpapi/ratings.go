package httpapi

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/Ezo-mas/watcht/internal/auth"
	"github.com/Ezo-mas/watcht/internal/tracking"
)

// Ratings is the signed-in user's personal movie, show, and episode ratings.
type Ratings interface {
	LookupRatings(context.Context, int64, tracking.LookupIDs) (map[tracking.RatingItem]*tracking.Rating, error)
	GetRating(context.Context, int64, tracking.RatingItem) (*tracking.Rating, error)
	SetRating(context.Context, int64, tracking.RatingItem, int64) (tracking.Rating, error)
	RemoveRating(context.Context, int64, tracking.RatingItem) error
	Ratings(context.Context, int64, tracking.RatingsFilter, int64, int64) (tracking.RatingsPage, error)
}

type ratingHandlers struct {
	auth    *authHandlers
	ratings Ratings
}

func (h *ratingHandlers) register(api *apiMux) {
	api.handle("GET /api/v1/ratings", h.auth.withUser(h.list))
	api.handle("GET /api/v1/ratings/lookup", h.auth.withUser(h.lookup))
	for _, target := range []struct {
		path string
		kind tracking.RatingKind
	}{
		{"movies", tracking.RatingMovie}, {"shows", tracking.RatingShow}, {"episodes", tracking.RatingEpisode},
	} {
		for _, method := range []string{http.MethodGet, http.MethodPut, http.MethodDelete} {
			api.handle(method+" /api/v1/"+target.path+"/{id}/rating", h.auth.withUser(func(w http.ResponseWriter, r *http.Request, u auth.User) {
				h.item(w, r, u, target.kind)
			}))
		}
	}
}

func (h *ratingHandlers) configured(w http.ResponseWriter) bool {
	if h.ratings == nil {
		writeError(w, http.StatusServiceUnavailable, "ratings_unavailable", "ratings are unavailable")
		return false
	}
	return true
}

func (h *ratingHandlers) item(w http.ResponseWriter, r *http.Request, u auth.User, kind tracking.RatingKind) {
	if !h.configured(w) {
		return
	}
	id, ok := catalogPathNumber(w, r, "id", 1)
	if !ok {
		return
	}
	item := tracking.RatingItem{Kind: kind, TMDBID: int64(id)}
	var rating *tracking.Rating
	var err error
	switch r.Method {
	case http.MethodGet, http.MethodHead:
		rating, err = h.ratings.GetRating(r.Context(), u.ID, item)
	case http.MethodPut:
		value, ok := decodeRatingValue(w, r)
		if !ok {
			return
		}
		var saved tracking.Rating
		saved, err = h.ratings.SetRating(r.Context(), u.ID, item, value)
		rating = &saved
	case http.MethodDelete:
		if err := h.ratings.RemoveRating(r.Context(), u.ID, item); err != nil {
			h.fail(w, r, err)
			return
		}
		w.WriteHeader(http.StatusNoContent)
		return
	}
	if err != nil {
		h.fail(w, r, err)
		return
	}
	var result *ratingJSON
	if rating != nil {
		out := ratingResponse(*rating)
		result = &out
	}
	writeJSON(w, http.StatusOK, struct {
		Rating *ratingJSON `json:"rating"`
	}{result})
}

func decodeRatingValue(w http.ResponseWriter, r *http.Request) (int64, bool) {
	var req struct {
		Value json.RawMessage `json:"value"`
	}
	// Keep decodeJSON's limits without returning decoder details from the body.
	rec := &discardRecorder{header: http.Header{}, status: http.StatusOK}
	if !decodeJSON(rec, r, &req) {
		switch rec.status {
		case http.StatusUnsupportedMediaType:
			writeError(w, rec.status, "unsupported_media_type", "send a JSON body with Content-Type: application/json")
		case http.StatusRequestEntityTooLarge:
			writeError(w, rec.status, "too_large", "the request body is too large")
		default:
			writeError(w, http.StatusBadRequest, "invalid_json", "the request body isn't valid JSON for this endpoint")
		}
		return 0, false
	}
	var value int64
	if json.Unmarshal(req.Value, &value) != nil || value < 1 || value > 10 {
		writeError(w, http.StatusBadRequest, "invalid_request", "rating value must be an integer from 1 to 10")
		return 0, false
	}
	return value, true
}

func (h *ratingHandlers) list(w http.ResponseWriter, r *http.Request, u auth.User) {
	if !h.configured(w) {
		return
	}
	limit, offset, ok := parsePage(r, 50, tracking.MaxRatingsLimit, maxJSInteger-tracking.MaxRatingsLimit)
	if !ok {
		writeError(w, http.StatusBadRequest, "invalid_request", "invalid ratings pagination")
		return
	}
	filter, ok := parseRatingsFilter(w, r)
	if !ok {
		return
	}
	page, err := h.ratings.Ratings(r.Context(), u.ID, filter, limit+1, offset)
	if err != nil {
		h.fail(w, r, err)
		return
	}
	items := page.Entries
	var next *int64
	if int64(len(items)) > limit {
		value := offset + limit
		next, items = &value, items[:limit]
	}
	out := make([]ratingEntryJSON, 0, len(items))
	for _, item := range items {
		entry := ratingEntryJSON{
			ratingJSON:  ratingResponse(item.Rating),
			Kind:        item.Kind,
			TMDBID:      item.TMDBID,
			Title:       item.Title,
			PosterURL:   tmdbImage("w342", item.PosterPath),
			VoteAverage: item.TMDBVoteAverage,
			ReleaseDate: item.ReleaseDate,
		}
		if item.Kind == tracking.RatingEpisode {
			entry.EpisodeLinkable = &item.EpisodeLinkable
			entry.ShowTitle = &item.ShowTitle
			entry.SeasonNumber = &item.SeasonNumber
			entry.EpisodeNumber = &item.EpisodeNumber
			entry.ShowTMDBID = &item.ShowTMDBID
		}
		out = append(out, entry)
	}
	writeJSON(w, http.StatusOK, struct {
		Items      []ratingEntryJSON `json:"items"`
		NextOffset *int64            `json:"next_offset"`
		Total      int64             `json:"total"`
	}{out, next, page.Total})
}

// parseRatingsFilter reads the ratings list's kind, value, q, sort, and
// order parameters. kind and value repeat; absent ones match everything.
func parseRatingsFilter(w http.ResponseWriter, r *http.Request) (tracking.RatingsFilter, bool) {
	query := r.URL.Query()
	var f tracking.RatingsFilter
	for _, kind := range query["kind"] {
		switch k := tracking.RatingKind(kind); k {
		case tracking.RatingMovie, tracking.RatingShow, tracking.RatingEpisode:
			f.Kinds = append(f.Kinds, k)
		default:
			writeError(w, http.StatusBadRequest, "invalid_request", "kind must be movie, show, or episode")
			return f, false
		}
	}
	for _, raw := range query["value"] {
		value, err := strconv.ParseInt(raw, 10, 64)
		if err != nil || value < 1 || value > 10 {
			writeError(w, http.StatusBadRequest, "invalid_request", "value must be an integer from 1 to 10")
			return f, false
		}
		f.Values = append(f.Values, value)
	}
	f.Search = strings.TrimSpace(query.Get("q"))
	if utf8.RuneCountInString(f.Search) > tracking.MaxRatingsSearch {
		writeError(w, http.StatusBadRequest, "invalid_request", "q is too long")
		return f, false
	}
	if query.Has("sort") {
		switch sort := tracking.RatingSort(query.Get("sort")); sort {
		case tracking.RatingSortRated, tracking.RatingSortValue, tracking.RatingSortTitle, tracking.RatingSortRelease:
			f.Sort = sort
		default:
			writeError(w, http.StatusBadRequest, "invalid_request", "sort must be rated, value, title, or release")
			return f, false
		}
	}
	if query.Has("order") {
		switch query.Get("order") {
		case "asc":
			f.Ascending = true
		case "desc":
		default:
			writeError(w, http.StatusBadRequest, "invalid_request", "order must be asc or desc")
			return f, false
		}
	}
	return f, true
}

func (h *ratingHandlers) fail(w http.ResponseWriter, r *http.Request, err error) {
	if r.Context().Err() != nil {
		return
	}
	switch {
	case errors.Is(err, tracking.ErrInvalid):
		writeError(w, http.StatusBadRequest, "invalid_request", "invalid rating request")
	case errors.Is(err, tracking.ErrNotFound):
		writeError(w, http.StatusNotFound, "not_found", "no such catalog item")
	default:
		h.auth.internalError(w, "rating request", err)
	}
}

type ratingJSON struct {
	Value   int64  `json:"value"`
	RatedAt string `json:"rated_at"`
}

func ratingResponse(v tracking.Rating) ratingJSON {
	return ratingJSON{Value: v.Value, RatedAt: v.RatedAt.UTC().Format(time.RFC3339)}
}

type ratingEntryJSON struct {
	ratingJSON
	Kind            tracking.RatingKind `json:"kind"`
	TMDBID          int64               `json:"tmdb_id"`
	Title           string              `json:"title"`
	PosterURL       string              `json:"poster_url"`
	VoteAverage     float64             `json:"tmdb_vote_average"`
	ReleaseDate     string              `json:"release_date"`
	ShowTMDBID      *int64              `json:"show_tmdb_id,omitempty"`
	ShowTitle       *string             `json:"show_title,omitempty"`
	SeasonNumber    *int64              `json:"season_number,omitempty"`
	EpisodeNumber   *int64              `json:"episode_number,omitempty"`
	EpisodeLinkable *bool               `json:"episode_linkable,omitempty"`
}
