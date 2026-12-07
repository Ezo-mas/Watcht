package httpapi

import (
	"net/http"
	"net/url"
	"strconv"

	"github.com/Ezo-mas/watcht/internal/auth"
	"github.com/Ezo-mas/watcht/internal/tracking"
)

// parseLookup reads repeatable positive TMDB IDs, counting duplicates toward
// the limit. Unknown query parameters are rejected rather than ignored.
func parseLookup(r *http.Request, episodes bool) (tracking.LookupIDs, bool) {
	var ids tracking.LookupIDs
	values, err := url.ParseQuery(r.URL.RawQuery)
	if err != nil {
		return ids, false
	}
	total := 0
	for kind, group := range values {
		var target *[]int64
		switch kind {
		case "movie":
			target = &ids.Movies
		case "show":
			target = &ids.Shows
		case "episode":
			if episodes {
				target = &ids.Episodes
			}
		}
		if target == nil {
			return ids, false
		}
		total += len(group)
		if total > tracking.MaxLookupIDs {
			return ids, false
		}
		for _, raw := range group {
			id, err := strconv.ParseInt(raw, 10, 64)
			if err != nil || id <= 0 {
				return ids, false
			}
			*target = append(*target, id)
		}
	}
	return ids, true
}

func (h *ratingHandlers) lookup(w http.ResponseWriter, r *http.Request, u auth.User) {
	if !h.configured(w) {
		return
	}
	ids, ok := parseLookup(r, true)
	if !ok {
		writeError(w, http.StatusBadRequest, "invalid_request", "invalid ratings lookup")
		return
	}
	items, err := h.ratings.LookupRatings(r.Context(), u.ID, ids)
	if err != nil {
		h.fail(w, r, err)
		return
	}
	out := map[string]map[int64]*ratingJSON{"movies": {}, "shows": {}, "episodes": {}}
	groups := map[tracking.RatingKind]string{tracking.RatingMovie: "movies", tracking.RatingShow: "shows", tracking.RatingEpisode: "episodes"}
	for ref, item := range items {
		var value *ratingJSON
		if item != nil {
			rating := ratingResponse(*item)
			value = &rating
		}
		out[groups[ref.Kind]][ref.TMDBID] = value
	}
	writeJSON(w, http.StatusOK, out)
}

func (h *watchlistHandlers) lookup(w http.ResponseWriter, r *http.Request, u auth.User) {
	if !h.configured(w) {
		return
	}
	ids, ok := parseLookup(r, false)
	if !ok {
		invalidWatchlistRequest(w)
		return
	}
	items, err := h.watchlist.LookupWatchlist(r.Context(), u.ID, ids)
	if err != nil {
		h.fail(w, r, err)
		return
	}
	out := map[string]map[int64]*watchlistItemJSON{"movies": {}, "shows": {}}
	for kind, group := range map[string]map[int64]*tracking.WatchlistItem{"movies": items.Movies, "shows": items.Shows} {
		for id, item := range group {
			var value *watchlistItemJSON
			if item != nil {
				member := watchlistResponse(*item)
				value = &member
			}
			out[kind][id] = value
		}
	}
	writeJSON(w, http.StatusOK, out)
}
