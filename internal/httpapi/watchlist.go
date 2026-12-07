package httpapi

import (
	"bufio"
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"io"
	"math"
	"net/http"
	"time"

	"github.com/Ezo-mas/watcht/internal/auth"
	"github.com/Ezo-mas/watcht/internal/tracking"
)

// Watchlist is the signed-in user's saved movies and shows.
type Watchlist interface {
	LookupWatchlist(context.Context, int64, tracking.LookupIDs) (tracking.WatchlistLookup, error)
	GetWatchlistItem(context.Context, int64, tracking.WatchlistKind, int) (*tracking.WatchlistItem, error)
	PutWatchlistItem(context.Context, int64, tracking.WatchlistKind, int, *string, *int64) (tracking.WatchlistItem, error)
	DeleteWatchlistItem(context.Context, int64, tracking.WatchlistKind, int) error
	ListWatchlist(context.Context, int64, tracking.WatchlistSort, bool, int, int) ([]tracking.WatchlistItem, error)
	MoveWatchlistItem(context.Context, int64, tracking.WatchlistRef, *tracking.WatchlistRef) error
}

type watchlistHandlers struct {
	auth      *authHandlers
	watchlist Watchlist
}

func (h *watchlistHandlers) register(api *apiMux) {
	api.handle("GET /api/v1/watchlist", h.auth.withUser(h.list))
	api.handle("GET /api/v1/watchlist/lookup", h.auth.withUser(h.lookup))
	api.handle("PUT /api/v1/watchlist/order", h.auth.withUser(h.move))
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
	// The offset also stays within int, which ListWatchlist takes, with room
	// for the next page's offset.
	limit64, offset64, ok := parsePage(r, 50, tracking.MaxWatchlistLimit,
		min(maxJSInteger-tracking.MaxWatchlistLimit, math.MaxInt-tracking.MaxWatchlistLimit))
	if !ok {
		invalidWatchlistRequest(w)
		return
	}
	sort, descending, ok := parseWatchlistSort(r)
	if !ok {
		invalidWatchlistRequest(w)
		return
	}
	limit, offset := int(limit64), int(offset64)
	items, err := h.watchlist.ListWatchlist(r.Context(), u.ID, sort, descending, offset, limit+1)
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

// parseWatchlistSort reads sort (default rank) and order (asc or desc,
// default asc). ok is false for any other value, including an empty one.
func parseWatchlistSort(r *http.Request) (tracking.WatchlistSort, bool, bool) {
	query := r.URL.Query()
	sort := tracking.SortRank
	if query.Has("sort") {
		sort = tracking.WatchlistSort(query.Get("sort"))
	}
	order := "asc"
	if query.Has("order") {
		order = query.Get("order")
	}
	if !sort.Valid() || (order != "asc" && order != "desc") {
		return "", false, false
	}
	return sort, order == "desc", true
}

type watchlistRefJSON struct {
	Kind   *string `json:"kind"`
	TMDBID *int64  `json:"tmdb_id"`
}

// ref validates a title reference: a movie or show and a positive TMDB ID in
// the range the catalog routes accept.
func (v watchlistRefJSON) ref() (tracking.WatchlistRef, bool) {
	if v.Kind == nil || v.TMDBID == nil || *v.TMDBID < 1 || *v.TMDBID > math.MaxInt32 {
		return tracking.WatchlistRef{}, false
	}
	kind := tracking.WatchlistKind(*v.Kind)
	if kind != tracking.WatchlistMovie && kind != tracking.WatchlistShow {
		return tracking.WatchlistRef{}, false
	}
	return tracking.WatchlistRef{Kind: kind, TMDBID: int(*v.TMDBID)}, true
}

// move handles PUT /api/v1/watchlist/order: {"kind", "tmdb_id", "before"},
// where before is a title reference or null for the end of the list. before
// is required, so a client that forgets it gets an error rather than moving
// the title to the end.
func (h *watchlistHandlers) move(w http.ResponseWriter, r *http.Request, u auth.User) {
	if !h.configured(w) {
		return
	}
	var req *struct {
		watchlistRefJSON
		Before json.RawMessage `json:"before"`
	}
	rec := &discardRecorder{header: http.Header{}, status: http.StatusOK}
	if !decodeJSON(rec, r, &req) {
		switch rec.status {
		case http.StatusUnsupportedMediaType:
			writeError(w, rec.status, "unsupported_media_type", "send a JSON body with Content-Type: application/json")
		case http.StatusRequestEntityTooLarge:
			writeError(w, rec.status, "too_large", "the request body is too large")
		default:
			invalidWatchlistRequest(w)
		}
		return
	}
	if req == nil || len(req.Before) == 0 {
		invalidWatchlistRequest(w)
		return
	}
	item, ok := req.ref()
	if !ok {
		invalidWatchlistRequest(w)
		return
	}
	var before *tracking.WatchlistRef
	if string(req.Before) != "null" {
		var value watchlistRefJSON
		dec := json.NewDecoder(bytes.NewReader(req.Before))
		dec.DisallowUnknownFields()
		if dec.Decode(&value) != nil {
			invalidWatchlistRequest(w)
			return
		}
		ref, ok := value.ref()
		if !ok {
			invalidWatchlistRequest(w)
			return
		}
		before = &ref
	}
	err := h.watchlist.MoveWatchlistItem(r.Context(), u.ID, item, before)
	if errors.Is(err, tracking.ErrNotFound) {
		writeError(w, http.StatusNotFound, "not_found", "that title isn't on your watchlist")
		return
	}
	if err != nil {
		h.fail(w, r, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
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
