package httpapi

import (
	"fmt"
	"log/slog"
	"net/http"
	"strings"
	"testing"
	"time"

	"github.com/Ezo-mas/watcht/internal/auth"
)

func newRatingsServer(t *testing.T) *trackingTestServer {
	t.Helper()
	s := newTrackingServer(t)
	h, err := NewRouter(Deps{
		Logger:  slog.New(slog.NewTextHandler(s.logs, nil)),
		Auth:    auth.New(s.db, auth.Options{Argon2: cheapArgon2, Now: s.clock.Now}),
		WebUI:   http.NotFoundHandler(),
		Ratings: s.service,
	})
	if err != nil {
		t.Fatal(err)
	}
	s.h = h
	return s
}

func TestRatingsAPILifecycleAndPaging(t *testing.T) {
	s := newRatingsServer(t)
	trackingEqual(t, trackingObject(t, s.call("GET", "/ratings", ""), 200), `{"items":[],"next_offset":null}`)
	trackingEqual(t, trackingObject(t, s.call("GET", "/movies/603/rating", ""), 200), `{"rating":null}`)
	movieRatedAt := s.clock.Now().Format(time.RFC3339)
	movieRating := fmt.Sprintf(`{"rating":{"value":1,"rated_at":%q}}`, movieRatedAt)
	trackingEqual(t, trackingObject(t, s.call("PUT", "/movies/603/rating", `{"value":1}`), 200), movieRating)

	s.clock.t = s.clock.t.Add(time.Second)
	showRatedAt := s.clock.Now().Format(time.RFC3339)
	trackingEqual(t, trackingObject(t, s.call("PUT", "/shows/1396/rating", `{"value":7}`), 200),
		fmt.Sprintf(`{"rating":{"value":7,"rated_at":%q}}`, showRatedAt))

	s.clock.t = s.clock.t.Add(time.Second)
	episodeRatedAt := s.clock.Now().Format(time.RFC3339)
	trackingEqual(t, trackingObject(t, s.call("PUT", "/episodes/62084/rating", `{"value":10}`), 200),
		fmt.Sprintf(`{"rating":{"value":10,"rated_at":%q}}`, episodeRatedAt))
	trackingEqual(t, trackingObject(t, s.call("GET", "/episodes/62085/rating", ""), 200), `{"rating":null}`)
	trackingEqual(t, trackingObject(t, s.call("PUT", "/movies/603/rating", `{"value":1}`), 200), movieRating)
	trackingEqual(t, trackingObject(t, s.call("GET", "/movies/603/rating", ""), 200), movieRating)

	pageOne := trackingObject(t, s.call("GET", "/ratings?limit=2", ""), 200)
	trackingEqual(t, pageOne, fmt.Sprintf(`{"items":[
		{"kind":"episode","tmdb_id":62084,"value":10,"rated_at":%q,"title":"Episode","poster_url":"https://image.tmdb.org/t/p/w342/show.jpg","show_tmdb_id":1396,"show_title":"Show","season_number":0,"episode_number":1,"episode_linkable":true},
		{"kind":"show","tmdb_id":1396,"value":7,"rated_at":%q,"title":"Show","poster_url":"https://image.tmdb.org/t/p/w342/show.jpg"}
	],"next_offset":2}`, episodeRatedAt, showRatedAt))
	pageTwo := trackingObject(t, s.call("GET", "/ratings?limit=2&offset=2", ""), 200)
	trackingEqual(t, pageTwo, fmt.Sprintf(`{"items":[{"kind":"movie","tmdb_id":603,"value":1,"rated_at":%q,"title":"Movie","poster_url":"https://image.tmdb.org/t/p/w342/movie.jpg"}],"next_offset":null}`, movieRatedAt))
	trackingEqual(t, trackingObject(t, s.call("GET", "/ratings?offset=4503599627370496", ""), 200), `{"items":[],"next_offset":null}`)

	updatedRatedAt := s.clock.Now().Format(time.RFC3339)
	updated := fmt.Sprintf(`{"rating":{"value":8,"rated_at":%q}}`, updatedRatedAt)
	trackingEqual(t, trackingObject(t, s.call("PUT", "/movies/603/rating", `{"value":8}`), 200), updated)
	trackingEqual(t, trackingObject(t, s.call("GET", "/movies/603/rating", ""), 200), updated)
	for range 2 {
		rec := s.call("DELETE", "/movies/603/rating", "")
		if rec.Code != 204 || rec.Body.Len() != 0 {
			t.Fatalf("delete = %d %s", rec.Code, rec.Body)
		}
	}
	trackingEqual(t, trackingObject(t, s.call("GET", "/movies/603/rating", ""), 200), `{"rating":null}`)
}

func TestRatingsAPIValidation(t *testing.T) {
	s := newRatingsServer(t)
	for _, tc := range []struct{ body, code string }{
		{`null`, "invalid_request"}, {`{}`, "invalid_request"}, {`{"value":null}`, "invalid_request"},
		{`{"value":0}`, "invalid_request"}, {`{"value":11}`, "invalid_request"},
		{`{"value":-1}`, "invalid_request"}, {`{"value":1.5}`, "invalid_request"},
		{`{"value":"1"}`, "invalid_request"}, {`{"value":true}`, "invalid_request"},
		{`{"value":9223372036854775808}`, "invalid_request"},
		{`{"value":1`, "invalid_json"}, {`[]`, "invalid_json"}, {`{"value":2} {}`, "invalid_json"},
		{`{"secret-field":"private-value"}`, "invalid_json"},
	} {
		t.Run(tc.body, func(t *testing.T) {
			rec := s.call("PUT", "/movies/603/rating", tc.body)
			catalogError(t, rec, 400, tc.code)
			if strings.Contains(rec.Body.String(), "secret-field") || strings.Contains(rec.Body.String(), "private-value") {
				t.Fatalf("decoder returned input: %s", rec.Body)
			}
		})
	}
	for _, query := range []string{"limit=0", "limit=101", "offset=-1", "offset=9007199254740992", "offset=9223372036854775808", "limit=", "limit=1.5", "offset=nope"} {
		catalogError(t, s.call("GET", "/ratings?"+query, ""), 400, "invalid_request")
	}
	for _, path := range []string{"/movies/0/rating", "/movies/-1/rating", "/movies/not-an-id/rating", "/movies/999/rating", "/shows/999/rating", "/episodes/999/rating"} {
		catalogError(t, s.call("GET", path, ""), 404, "not_found")
		catalogError(t, s.call("PUT", path, `{"value":1}`), 404, "not_found")
		catalogError(t, s.call("DELETE", path, ""), 404, "not_found")
	}
	catalogError(t, s.call("PUT", "/movies/603/rating", `{"value":"`+strings.Repeat("x", maxBodyBytes)+`"}`), 413, "too_large")
	catalogError(t, s.do(request{method: "PUT", path: "/api/v1/movies/603/rating", body: `{"value":1}`, cookie: s.cookie, header: map[string]string{"Content-Type": "text/plain"}}), 415, "unsupported_media_type")

	s.router(s.service)
	catalogError(t, s.call("GET", "/ratings", ""), 503, "ratings_unavailable")
}

func TestRatingsAPIAuthenticationAndUserIsolation(t *testing.T) {
	s := newRatingsServer(t)
	const itemPath = "/api/v1/movies/603/rating"
	for _, method := range []string{"GET", "PUT", "DELETE"} {
		catalogError(t, s.do(request{method: method, path: itemPath}), 401, "unauthenticated")
	}
	catalogError(t, s.do(request{method: "GET", path: "/api/v1/ratings"}), 401, "unauthenticated")
	catalogError(t, s.do(request{method: "PUT", path: itemPath, body: `{"value":1}`, cookie: s.cookie, crossSite: true}), 403, "cross_origin")
	_, token := s.issueToken(s.cookie, "long enough", "ratings")
	adminRating := trackingObject(t, s.do(request{method: "PUT", path: itemPath, body: `{"value":8}`, header: bearerHeader(token)}), 200)

	trackingObject(t, s.call("POST", "/users", `{"username":"member","password":"member password"}`), 201)
	member := s.login("member", "member password")
	trackingEqual(t, trackingObject(t, s.do(request{method: "GET", path: "/api/v1/ratings", cookie: member}), 200), `{"items":[],"next_offset":null}`)
	trackingEqual(t, trackingObject(t, s.do(request{method: "GET", path: itemPath, cookie: member}), 200), `{"rating":null}`)
	trackingObject(t, s.do(request{method: "PUT", path: itemPath, body: `{"value":4}`, cookie: member}), 200)
	rec := s.do(request{method: "DELETE", path: itemPath, cookie: member})
	if rec.Code != 204 {
		t.Fatalf("member delete = %d %s", rec.Code, rec.Body)
	}
	if got := trackingObject(t, s.call("GET", "/movies/603/rating", ""), 200); got["rating"].(map[string]any)["value"] != adminRating["rating"].(map[string]any)["value"] {
		t.Fatalf("admin rating changed: %v", got)
	}
}
