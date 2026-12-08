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

func newWatchlistServer(t *testing.T) *trackingTestServer {
	t.Helper()
	s := newTrackingServer(t)
	h, err := NewRouter(Deps{
		Logger: slog.New(slog.NewTextHandler(s.logs, nil)),
		Auth:   auth.New(s.db, auth.Options{Argon2: cheapArgon2, Now: s.clock.Now}),
		WebUI:  http.NotFoundHandler(), Tracking: s.service, Watchlist: s.service,
	})
	if err != nil {
		t.Fatal(err)
	}
	s.h = h
	return s
}

func TestWatchlistAPIShapesAndPaging(t *testing.T) {
	s := newWatchlistServer(t)
	trackingEqual(t, trackingObject(t, s.call("GET", "/watchlist", ""), 200), `{"items":[],"next_offset":null}`)
	trackingEqual(t, trackingObject(t, s.call("GET", "/movies/999/watchlist", ""), 200), `{"item":null}`)
	first := trackingObject(t, s.call("PUT", "/movies/603/watchlist", `{"notes":"For Friday"}`), 200)
	item := first["item"].(map[string]any)
	id := item["id"]
	expected := fmt.Sprintf(`{"item":{"id":%v,"kind":"movie","tmdb_id":603,"title":"Movie","poster_path":"/movie.jpg","poster_url":"https://image.tmdb.org/t/p/w342/movie.jpg","release_date":"1999-03-30","vote_average":0,"notes":"For Friday","rank":1,"added_at":%q}}`, id, s.clock.Now().Format(time.RFC3339))
	trackingEqual(t, first, expected)
	trackingEqual(t, trackingObject(t, s.call("PUT", "/movies/603/watchlist", ""), 200), expected)
	trackingEqual(t, trackingObject(t, s.call("GET", "/movies/603/watchlist", ""), 200), expected)
	trackingEqual(t, trackingObject(t, s.call("HEAD", "/movies/603/watchlist", ""), 200), expected)
	trackingEqual(t, trackingObject(t, s.call("GET", "/watchlist?offset=4503599627370496", ""), 200), `{"items":[],"next_offset":null}`)
	trackingObject(t, s.call("PUT", "/shows/1396/watchlist", "{}"), 200)
	page := trackingObject(t, s.call("GET", "/watchlist?limit=1", ""), 200)
	if page["next_offset"] != float64(1) || len(page["items"].([]any)) != 1 {
		t.Fatalf("first page = %+v", page)
	}
	page = trackingObject(t, s.call("GET", "/watchlist?limit=1&offset=1", ""), 200)
	items := page["items"].([]any)
	if page["next_offset"] != nil || len(items) != 1 || items[0].(map[string]any)["kind"] != "show" {
		t.Fatalf("final page = %+v", page)
	}
	updated := trackingObject(t, s.call("PUT", "/shows/1396/watchlist", `{"rank":0,"notes":""}`), 200)["item"].(map[string]any)
	if updated["rank"] != float64(0) || updated["title"] != "Show" || updated["release_date"] != "" {
		t.Fatalf("update = %+v", updated)
	}
	for range 2 {
		if rec := s.call("DELETE", "/movies/603/watchlist", ""); rec.Code != 204 || rec.Body.Len() != 0 {
			t.Fatalf("delete = %d %s", rec.Code, rec.Body)
		}
	}
	trackingEqual(t, trackingObject(t, s.call("GET", "/movies/603/watchlist", ""), 200), `{"item":null}`)
}

func TestWatchlistAPIValidation(t *testing.T) {
	s := newWatchlistServer(t)
	for _, body := range []string{
		`null`, `{"notes":null}`, `{"rank":null}`, `{"notes":42}`, `{"rank":"1"}`,
		`{"rank":1.5}`, `{"rank":-1}`, `{"rank":9007199254740992}`,
		`{"notes":"` + strings.Repeat("é", 1001) + `"}`,
		`[]`, `true`, `{} {}`, `{"unknown":"secret-value"}`,
	} {
		t.Run(body[:min(len(body), 40)], func(t *testing.T) {
			rec := s.call("PUT", "/movies/603/watchlist", body)
			if rec.Code != 400 || strings.Contains(rec.Body.String(), "secret-value") {
				t.Fatalf("invalid request = %d %s", rec.Code, rec.Body)
			}
		})
	}
	for _, query := range []string{"limit=0", "limit=101", "limit=1.5", "offset=-1", "offset=9007199254740992", "offset=9223372036854775808", "limit=", "offset=nope"} {
		if rec := s.call("GET", "/watchlist?"+query, ""); rec.Code != 400 {
			t.Errorf("query %s = %d %s", query, rec.Code, rec.Body)
		}
	}
	for _, id := range []string{"0", "-1", "not-an-id"} {
		if rec := s.call("PUT", "/movies/"+id+"/watchlist", "{}"); rec.Code != 404 {
			t.Errorf("ID %s = %d %s", id, rec.Code, rec.Body)
		}
	}
	if rec := s.call("PUT", "/movies/999/watchlist", "{}"); rec.Code != 404 {
		t.Fatalf("unstored add = %d %s", rec.Code, rec.Body)
	}
	if rec := s.call("PUT", "/movies/603/watchlist", `{"notes":"`+strings.Repeat("x", 70000)+`"}`); rec.Code != 413 {
		t.Fatalf("oversized body = %d %s", rec.Code, rec.Body)
	}
	if rec := s.do(request{method: "PUT", path: "/api/v1/movies/603/watchlist", body: "{}", cookie: s.cookie, header: map[string]string{"Content-Type": "text/plain"}}); rec.Code != 415 {
		t.Fatalf("content type = %d %s", rec.Code, rec.Body)
	}
}

func TestWatchlistAPIAuthenticationAndUserIsolation(t *testing.T) {
	s := newWatchlistServer(t)
	for _, method := range []string{"GET", "PUT", "DELETE"} {
		if rec := s.do(request{method: method, path: "/api/v1/movies/603/watchlist", body: "{}"}); rec.Code != 401 {
			t.Errorf("unauthenticated %s = %d %s", method, rec.Code, rec.Body)
		}
	}
	if rec := s.do(request{method: "GET", path: "/api/v1/watchlist"}); rec.Code != 401 {
		t.Fatalf("unauthenticated list = %d", rec.Code)
	}
	if rec := s.do(request{method: "PUT", path: "/api/v1/movies/603/watchlist", body: "{}", cookie: s.cookie, crossSite: true}); rec.Code != 403 {
		t.Fatalf("cross-origin put = %d", rec.Code)
	}
	_, token := s.issueToken(s.cookie, "long enough", "watchlist")
	trackingObject(t, s.do(request{method: "PUT", path: "/api/v1/movies/603/watchlist", body: "{}", header: bearerHeader(token)}), 200)
	trackingObject(t, s.call("POST", "/users", `{"username":"member","password":"member password"}`), 201)
	other := s.login("member", "member password")
	trackingEqual(t, trackingObject(t, s.do(request{method: "GET", path: "/api/v1/watchlist", cookie: other}), 200), `{"items":[],"next_offset":null}`)
	if rec := s.do(request{method: "DELETE", path: "/api/v1/movies/603/watchlist", cookie: other}); rec.Code != 204 {
		t.Fatalf("other delete = %d", rec.Code)
	}
	if item := trackingObject(t, s.call("GET", "/movies/603/watchlist", ""), 200)["item"]; item == nil {
		t.Fatal("other user deleted the admin's saved title")
	}
}

func TestWatchlistAPIMovieMarkRemovesAndNilService(t *testing.T) {
	s := newWatchlistServer(t)
	trackingObject(t, s.call("PUT", "/movies/603/watchlist", "{}"), 200)
	trackingObject(t, s.call("POST", "/movies/603/watches", "{}"), 201)
	trackingEqual(t, trackingObject(t, s.call("GET", "/movies/603/watchlist", ""), 200), `{"item":null}`)
	s.router(s.service)
	if rec := s.call("GET", "/watchlist", ""); rec.Code != 503 {
		t.Fatalf("nil service = %d %s", rec.Code, rec.Body)
	}
}
