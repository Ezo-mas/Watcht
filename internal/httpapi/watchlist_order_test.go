package httpapi

import (
	"fmt"
	"net/http"
	"slices"
	"strings"
	"testing"
)

// watchlistOrder lists the signed-in user's watchlist as "kind:tmdb_id" and
// each entry's rank.
func watchlistOrder(t *testing.T, s *trackingTestServer, cookie *http.Cookie, query string) ([]string, []float64) {
	t.Helper()
	page := trackingObject(t, s.do(request{method: "GET", path: "/api/v1/watchlist" + query, cookie: cookie}), 200)
	var ids []string
	var ranks []float64
	for _, v := range page["items"].([]any) {
		item := v.(map[string]any)
		ids = append(ids, fmt.Sprintf("%s:%v", item["kind"], item["tmdb_id"]))
		ranks = append(ranks, item["rank"].(float64))
	}
	return ids, ranks
}

func errorCode(t *testing.T, s *trackingTestServer, method, path, body string, status int) string {
	t.Helper()
	obj := trackingObject(t, s.call(method, path, body), status)
	return obj["error"].(map[string]any)["code"].(string)
}

func saveWatchlist(t *testing.T, s *trackingTestServer, paths ...string) {
	t.Helper()
	for _, p := range paths {
		trackingObject(t, s.call("PUT", p+"/watchlist", "{}"), 200)
	}
}

func TestWatchlistAPISortParameters(t *testing.T) {
	s := newWatchlistServer(t)
	// 604 and the show have no release date.
	saveWatchlist(t, s, "/movies/605", "/movies/604", "/shows/1396", "/movies/603")
	byRank := []string{"movie:605", "movie:604", "show:1396", "movie:603"}
	for _, tc := range []struct {
		query string
		want  []string
	}{
		{"", byRank},
		{"?sort=rank", byRank},
		{"?order=asc", byRank},
		{"?sort=rank&order=desc", []string{"movie:603", "show:1396", "movie:604", "movie:605"}},
		{"?sort=added&order=desc", []string{"movie:603", "show:1396", "movie:604", "movie:605"}},
		{"?sort=release", []string{"movie:603", "movie:605", "movie:604", "show:1396"}},
		{"?sort=release&order=desc", []string{"movie:605", "movie:603", "show:1396", "movie:604"}},
		// Three movies share a title; ties break by ID in the same direction.
		{"?sort=title&order=desc", []string{"show:1396", "movie:603", "movie:604", "movie:605"}},
		{"?order=asc&sort=score", byRank},
		{"?sort=release&order=desc&limit=2&offset=2", []string{"show:1396", "movie:604"}},
	} {
		if ids, _ := watchlistOrder(t, s, s.cookie, tc.query); !slices.Equal(ids, tc.want) {
			t.Errorf("%s = %v, want %v", tc.query, ids, tc.want)
		}
	}
	for _, query := range []string{"sort=", "sort=bogus", "sort=RANK", "sort=position", "order=", "order=up", "order=DESC", "sort=title&order=descending"} {
		if code := errorCode(t, s, "GET", "/watchlist?"+query, "", 400); code != "invalid_request" {
			t.Errorf("%s: code %s", query, code)
		}
	}
}

func TestWatchlistAPIMove(t *testing.T) {
	s := newWatchlistServer(t)
	saveWatchlist(t, s, "/movies/603", "/movies/604", "/shows/1396")
	for _, tc := range []struct {
		body string
		want []string
	}{
		{`{"kind":"show","tmdb_id":1396,"before":{"kind":"movie","tmdb_id":603}}`, []string{"show:1396", "movie:603", "movie:604"}},
		{`{"kind":"movie","tmdb_id":604,"before":{"kind":"movie","tmdb_id":603}}`, []string{"show:1396", "movie:604", "movie:603"}},
		{`{"kind":"show","tmdb_id":1396,"before":null}`, []string{"movie:604", "movie:603", "show:1396"}},
		{`{"before":null,"tmdb_id":604,"kind":"movie"}`, []string{"movie:603", "show:1396", "movie:604"}},
	} {
		if rec := s.call("PUT", "/watchlist/order", tc.body); rec.Code != 204 || rec.Body.Len() != 0 {
			t.Fatalf("%s = %d %s", tc.body, rec.Code, rec.Body)
		}
		ids, ranks := watchlistOrder(t, s, s.cookie, "")
		if !slices.Equal(ids, tc.want) || !slices.Equal(ranks, []float64{1, 2, 3}) {
			t.Fatalf("%s: order %v ranks %v, want %v", tc.body, ids, ranks, tc.want)
		}
	}
	// The membership endpoint still sets a rank directly, for imports.
	if item := trackingObject(t, s.call("PUT", "/movies/604/watchlist", `{"rank":0}`), 200)["item"].(map[string]any); item["rank"] != float64(0) {
		t.Fatalf("rank update = %+v", item)
	}
	if ids, _ := watchlistOrder(t, s, s.cookie, ""); ids[0] != "movie:604" {
		t.Fatalf("after rank update: %v", ids)
	}
}

func TestWatchlistAPIMoveValidation(t *testing.T) {
	s := newWatchlistServer(t)
	saveWatchlist(t, s, "/movies/603", "/movies/604")
	for _, body := range []string{
		`null`, `{}`, `[]`, `true`, `{} {}`, `{"kind":"movie"`,
		`{"kind":"movie","tmdb_id":603}`,
		`{"tmdb_id":603,"before":null}`,
		`{"kind":"movie","before":null}`,
		`{"kind":null,"tmdb_id":603,"before":null}`,
		`{"kind":"movie","tmdb_id":null,"before":null}`,
		`{"kind":"episode","tmdb_id":603,"before":null}`,
		`{"kind":"Movie","tmdb_id":603,"before":null}`,
		`{"kind":"movie","tmdb_id":0,"before":null}`,
		`{"kind":"movie","tmdb_id":-1,"before":null}`,
		`{"kind":"movie","tmdb_id":1.5,"before":null}`,
		`{"kind":"movie","tmdb_id":"603","before":null}`,
		`{"kind":"movie","tmdb_id":2147483648,"before":null}`,
		`{"kind":"movie","tmdb_id":603,"before":{"kind":"movie","tmdb_id":603}}`,
		`{"kind":"movie","tmdb_id":603,"before":{}}`,
		`{"kind":"movie","tmdb_id":603,"before":[]}`,
		`{"kind":"movie","tmdb_id":603,"before":"movie:604"}`,
		`{"kind":"movie","tmdb_id":603,"before":604}`,
		`{"kind":"movie","tmdb_id":603,"before":{"kind":"movie"}}`,
		`{"kind":"movie","tmdb_id":603,"before":{"kind":"show","tmdb_id":0}}`,
		`{"kind":"movie","tmdb_id":603,"before":{"kind":"movie","tmdb_id":604,"secret":"secret-value"}}`,
		`{"kind":"movie","tmdb_id":603,"before":null,"unknown":"secret-value"}`,
	} {
		t.Run(body[:min(len(body), 50)], func(t *testing.T) {
			rec := s.call("PUT", "/watchlist/order", body)
			if rec.Code != 400 || !strings.Contains(rec.Body.String(), `"invalid_request"`) || strings.Contains(rec.Body.String(), "secret-value") {
				t.Fatalf("= %d %s", rec.Code, rec.Body)
			}
		})
	}
	for _, body := range []string{
		`{"kind":"movie","tmdb_id":605,"before":null}`,
		`{"kind":"movie","tmdb_id":99999,"before":null}`,
		`{"kind":"show","tmdb_id":603,"before":null}`,
		`{"kind":"movie","tmdb_id":603,"before":{"kind":"show","tmdb_id":1396}}`,
	} {
		if code := errorCode(t, s, "PUT", "/watchlist/order", body, 404); code != "not_found" {
			t.Errorf("%s: code %s", body, code)
		}
	}
	if rec := s.call("PUT", "/watchlist/order", `{"kind":"movie","tmdb_id":603,"before":null,"x":"`+strings.Repeat("x", 70000)+`"}`); rec.Code != 413 {
		t.Fatalf("oversized body = %d %s", rec.Code, rec.Body)
	}
	if rec := s.do(request{method: "PUT", path: "/api/v1/watchlist/order", body: `{"kind":"movie","tmdb_id":603,"before":null}`, cookie: s.cookie, header: map[string]string{"Content-Type": "text/plain"}}); rec.Code != 415 {
		t.Fatalf("content type = %d %s", rec.Code, rec.Body)
	}
	for _, method := range []string{"GET", "POST", "DELETE"} {
		if rec := s.call(method, "/watchlist/order", ""); rec.Code != 405 {
			t.Errorf("%s = %d", method, rec.Code)
		}
	}
	if ids, ranks := watchlistOrder(t, s, s.cookie, ""); !slices.Equal(ids, []string{"movie:603", "movie:604"}) || !slices.Equal(ranks, []float64{1, 2}) {
		t.Fatalf("rejected moves changed the order: %v %v", ids, ranks)
	}
	s.router(s.service)
	if rec := s.call("PUT", "/watchlist/order", `{"kind":"movie","tmdb_id":603,"before":null}`); rec.Code != 503 {
		t.Fatalf("nil service = %d %s", rec.Code, rec.Body)
	}
}

func TestWatchlistAPIMoveAuthenticationAndUserIsolation(t *testing.T) {
	s := newWatchlistServer(t)
	saveWatchlist(t, s, "/movies/603", "/movies/604")
	move := `{"kind":"movie","tmdb_id":604,"before":{"kind":"movie","tmdb_id":603}}`
	if rec := s.do(request{method: "PUT", path: "/api/v1/watchlist/order", body: move}); rec.Code != 401 {
		t.Fatalf("unauthenticated = %d %s", rec.Code, rec.Body)
	}
	if rec := s.do(request{method: "PUT", path: "/api/v1/watchlist/order", body: move, cookie: s.cookie, crossSite: true}); rec.Code != 403 {
		t.Fatalf("cross-origin = %d %s", rec.Code, rec.Body)
	}
	if ids, _ := watchlistOrder(t, s, s.cookie, ""); !slices.Equal(ids, []string{"movie:603", "movie:604"}) {
		t.Fatalf("rejected request moved: %v", ids)
	}
	// The member's entry exists before the admin's move and keeps its rank.
	trackingObject(t, s.call("POST", "/users", `{"username":"member","password":"member password"}`), 201)
	other := s.login("member", "member password")
	trackingObject(t, s.do(request{method: "PUT", path: "/api/v1/shows/1396/watchlist", body: `{"rank":0}`, cookie: other}), 200)
	_, token := s.issueToken(s.cookie, "long enough", "watchlist")
	if rec := s.do(request{method: "PUT", path: "/api/v1/watchlist/order", body: move, header: bearerHeader(token)}); rec.Code != 204 {
		t.Fatalf("token move = %d %s", rec.Code, rec.Body)
	}

	for _, body := range []string{
		`{"kind":"movie","tmdb_id":603,"before":null}`,
		`{"kind":"show","tmdb_id":1396,"before":{"kind":"movie","tmdb_id":604}}`,
	} {
		if rec := s.do(request{method: "PUT", path: "/api/v1/watchlist/order", body: body, cookie: other}); rec.Code != 404 {
			t.Fatalf("other user %s = %d %s", body, rec.Code, rec.Body)
		}
	}
	if ids, ranks := watchlistOrder(t, s, s.cookie, ""); !slices.Equal(ids, []string{"movie:604", "movie:603"}) || !slices.Equal(ranks, []float64{1, 2}) {
		t.Fatalf("admin order = %v %v", ids, ranks)
	}
	if ids, ranks := watchlistOrder(t, s, other, ""); !slices.Equal(ids, []string{"show:1396"}) || !slices.Equal(ranks, []float64{0}) {
		t.Fatalf("member order = %v %v", ids, ranks)
	}
}
