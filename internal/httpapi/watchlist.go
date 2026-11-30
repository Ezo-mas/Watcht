package httpapi

import (
	"bufio"
	"context"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"strconv"
	"time"

	"github.com/Ezo-mas/watcht/internal/auth"
	"github.com/Ezo-mas/watcht/internal/tracking"
)

// Watchlist is the signed-in user's saved movies and shows.
type Watchlist interface {
	GetWatchlistItem(context.Context, int64, tracking.WatchlistKind, int) (*tracking.WatchlistItem, error)
	PutWatchlistItem(context.Context, int64, tracking.WatchlistKind, int, *string, *int64) (tracking.WatchlistItem, error)
	DeleteWatchlistItem(context.Context, int64, tracking.WatchlistKind, int) error
	ListWatchlist(context.Context, int64, int, int) ([]tracking.WatchlistItem, error)
}

type watchlistHandlers struct {
	auth      *authHandlers
	watchlist Watchlist
}

func (h *watchlistHandlers) register(api *apiMux) {
	api.handle("GET /api/v1/watchlist", h.auth.withUser(h.list))
	for _, target := range []struct {
		path string
		kind tracking.WatchlistKind
	}{{"movies", tracking.WatchlistMovie}, {"shows", tracking.WatchlistShow}} {
		for _, method := range []string{http.MethodGet, http.MethodPut, http.MethodDelete} {
			api.handle(method+" /api/v1/"+target.path+"/{id}/watchlist", h.auth.withUser(func(w http.ResponseWriter, r *http.Request, u auth.User) {
				h.item(w, r, u, target.kind)
			}))
		}
	}
}

func (h *watchlistHandlers) configured(w http.ResponseWriter) bool {
	if h.watchlist == nil {
		writeError(w, http.StatusServiceUnavailable, "watchlist_unavailable", "watchlist is unavailable")
		return false
	}
	return true
}

func invalidWatchlistRequest(w http.ResponseWriter) {
	writeError(w, http.StatusBadRequest, "invalid_request", "invalid watchlist request")
}

func (h *watchlistHandlers) item(w http.ResponseWriter, r *http.Request, u auth.User, kind tracking.WatchlistKind) {
	if !h.configured(w) {
		return
	}
	id, ok := catalogPathNumber(w, r, "id", 1)
	if !ok {
		return
	}
	var item *tracking.WatchlistItem
	var err error
	switch r.Method {
	case http.MethodGet, http.MethodHead:
		item, err = h.watchlist.GetWatchlistItem(r.Context(), u.ID, kind, id)
	case http.MethodPut:
		notes, rank, ok := decodeWatchlistUpdate(w, r)
		if !ok {
			return
		}
		var added tracking.WatchlistItem
		added, err = h.watchlist.PutWatchlistItem(r.Context(), u.ID, kind, id, notes, rank)
		item = &added
	case http.MethodDelete:
		if err := h.watchlist.DeleteWatchlistItem(r.Context(), u.ID, kind, id); err != nil {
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
	var out *watchlistItemJSON
	if item != nil {
		value := watchlistResponse(*item)
		out = &value
	}
	writeJSON(w, http.StatusOK, struct {
		Item *watchlistItemJSON `json:"item"`
	}{out})
}

func decodeWatchlistUpdate(w http.ResponseWriter, r *http.Request) (*string, *int64, bool) {
	body := bufio.NewReader(r.Body)
	if _, err := body.Peek(1); errors.Is(err, io.EOF) {
		return nil, nil, true
	}
	r.Body = struct {
		io.Reader
		io.Closer
	}{body, r.Body}
	var req *struct {
		Notes json.RawMessage `json:"notes"`
		Rank  json.RawMessage `json:"rank"`
	}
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
		return nil, nil, false
	}
	if req == nil {
		invalidWatchlistRequest(w)
		return nil, nil, false
	}
	var notes *string
	var rank *int64
	if len(req.Notes) != 0 && (json.Unmarshal(req.Notes, &notes) != nil || notes == nil || len(*notes) > tracking.MaxWatchlistNotes) {
		invalidWatchlistRequest(w)
		return nil, nil, false
	}
	if len(req.Rank) != 0 && (json.Unmarshal(req.Rank, &rank) != nil || rank == nil || *rank < 0 || *rank > tracking.MaxWatchlistRank) {
		invalidWatchlistRequest(w)
		return nil, nil, false
	}
	return notes, rank, true
}

func (h *watchlistHandlers) list(w http.ResponseWriter, r *http.Request, u auth.User) {
	if !h.configured(w) {
		return
	}
	limit, offset := 50, 0
	query := r.URL.Query()
	for name, dest := range map[string]*int{"limit": &limit, "offset": &offset} {
		if query.Has(name) {
			n, err := strconv.Atoi(query.Get(name))
			if err != nil || n < 0 || int64(n) > tracking.MaxWatchlistRank-tracking.MaxWatchlistLimit || n > int(^uint(0)>>1)-tracking.MaxWatchlistLimit || (name == "limit" && (n < 1 || n > tracking.MaxWatchlistLimit)) {
				invalidWatchlistRequest(w)
				return
			}
			*dest = int(n)
		}
	}
	items, err := h.watchlist.ListWatchlist(r.Context(), u.ID, offset, limit+1)
	if err != nil {
		h.fail(w, r, err)
		return
	}
	var next *int
	if len(items) > limit {
		value := offset + limit
		next, items = &value, items[:limit]
	}
	out := make([]watchlistItemJSON, 0, len(items))
	for _, item := range items {
		out = append(out, watchlistResponse(item))
	}
	writeJSON(w, http.StatusOK, struct {
		Items      []watchlistItemJSON `json:"items"`
		NextOffset *int                `json:"next_offset"`
	}{out, next})
}

func (h *watchlistHandlers) fail(w http.ResponseWriter, r *http.Request, err error) {
	if r.Context().Err() != nil {
		return
	}
	switch {
	case errors.Is(err, tracking.ErrInvalid):
		invalidWatchlistRequest(w)
	case errors.Is(err, tracking.ErrNotFound):
		writeError(w, http.StatusNotFound, "not_found", "no such catalog item")
	default:
		h.auth.internalError(w, "watchlist request", err)
	}
}

type watchlistItemJSON struct {
	ID          int64                  `json:"id"`
	Kind        tracking.WatchlistKind `json:"kind"`
	TMDBID      int                    `json:"tmdb_id"`
	Title       string                 `json:"title"`
	PosterPath  string                 `json:"poster_path"`
	PosterURL   string                 `json:"poster_url"`
	ReleaseDate string                 `json:"release_date"`
	VoteAverage float64                `json:"vote_average"`
	Notes       string                 `json:"notes"`
	Rank        int64                  `json:"rank"`
	AddedAt     string                 `json:"added_at"`
}

func watchlistResponse(v tracking.WatchlistItem) watchlistItemJSON {
	return watchlistItemJSON{v.ID, v.Kind, v.TMDBID, v.Title, v.PosterPath, tmdbImage("w342", v.PosterPath), v.ReleaseDate, v.VoteAverage, v.Notes, v.Rank, v.AddedAt.UTC().Format(time.RFC3339)}
}
