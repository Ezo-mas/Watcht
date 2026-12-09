package httpapi

import (
	"fmt"
	"reflect"
	"strings"
	"testing"
	"time"
)

func TestRatingsLookupAPI(t *testing.T) {
	s := newRatingsServer(t)
	ratedAt := s.clock.Now().Format(time.RFC3339)
	for _, put := range []struct {
		path   string
		rating int
	}{
		{"/movies/603/rating", 8}, {"/shows/1396/rating", 7}, {"/episodes/62084/rating", 10},
	} {
		trackingObject(t, s.call("PUT", put.path, fmt.Sprintf(`{"value":%d}`, put.rating)), 200)
	}
	const path = "/api/v1/ratings/lookup?movie=603&movie=603&show=1396&show=999&episode=62084&episode=62085"
	trackingEqual(t, trackingObject(t, s.call("GET", "/ratings/lookup", ""), 200), `{"movies":{},"shows":{},"episodes":{}}`)
	catalogError(t, s.do(request{method: "GET", path: path}), 401, "unauthenticated")
	_, token := s.issueToken(s.cookie, "long enough", "bulk ratings")
	trackingEqual(t, trackingObject(t, s.do(request{method: "GET", path: path, header: bearerHeader(token)}), 200),
		fmt.Sprintf(`{"movies":{"603":{"value":8,"rated_at":%q}},"shows":{"1396":{"value":7,"rated_at":%q},"999":null},
			"episodes":{"62084":{"value":10,"rated_at":%q},"62085":null}}`, ratedAt, ratedAt, ratedAt))
	trackingObject(t, s.call("POST", "/users", `{"username":"member","password":"member password"}`), 201)
	other := s.login("member", "member password")
	trackingEqual(t, trackingObject(t, s.do(request{method: "GET", path: path, cookie: other}), 200),
		`{"movies":{"603":null},"shows":{"1396":null,"999":null},"episodes":{"62084":null,"62085":null}}`)
}

func TestWatchlistLookupAPI(t *testing.T) {
	s := newWatchlistServer(t)
	const path = "/api/v1/watchlist/lookup?movie=603&movie=603&movie=604&movie=999&show=1396"
	trackingEqual(t, trackingObject(t, s.call("GET", "/watchlist/lookup", ""), 200), `{"movies":{},"shows":{}}`)
	catalogError(t, s.do(request{method: "GET", path: path}), 401, "unauthenticated")
	trackingObject(t, s.call("PUT", "/movies/603/watchlist", `{"notes":"For Friday","rank":0}`), 200)
	trackingObject(t, s.call("PUT", "/shows/1396/watchlist", "{}"), 200)
	movie := trackingObject(t, s.call("GET", "/movies/603/watchlist", ""), 200)["item"]
	show := trackingObject(t, s.call("GET", "/shows/1396/watchlist", ""), 200)["item"]
	_, token := s.issueToken(s.cookie, "long enough", "bulk watchlist")
	got := trackingObject(t, s.do(request{method: "GET", path: path, header: bearerHeader(token)}), 200)
	want := map[string]any{
		"movies": map[string]any{"603": movie, "604": nil, "999": nil},
		"shows":  map[string]any{"1396": show},
	}
	if !reflect.DeepEqual(got, want) {
		t.Fatalf("lookup = %+v, want %+v", got, want)
	}
	trackingObject(t, s.call("POST", "/users", `{"username":"member","password":"member password"}`), 201)
	other := s.login("member", "member password")
	trackingEqual(t, trackingObject(t, s.do(request{method: "GET", path: path, cookie: other}), 200),
		`{"movies":{"603":null,"604":null,"999":null},"shows":{"1396":null}}`)
}

func TestLookupAPIValidation(t *testing.T) {
	for _, tc := range []struct {
		name      string
		newServer func(*testing.T) *trackingTestServer
	}{
		{"ratings", newRatingsServer},
		{"watchlist", newWatchlistServer},
	} {
		t.Run(tc.name, func(t *testing.T) {
			s := tc.newServer(t)
			path := "/" + tc.name + "/lookup?"
			atLimit := strings.Repeat("movie=603&", 99) + "show=1396"
			trackingObject(t, s.call("GET", path+atLimit, ""), 200)
			catalogError(t, s.call("GET", path+atLimit+"&show=1396", ""), 400, "invalid_request")
			for _, query := range []string{
				"movie=0", "show=-1", "movie=1.5", "show=text", "movie=",
				"movie=9223372036854775808", "show=%XX", "movie=1;show=2", "kind=movie",
			} {
				t.Run(query, func(t *testing.T) {
					catalogError(t, s.call("GET", path+query, ""), 400, "invalid_request")
				})
			}
			if tc.name == "watchlist" {
				catalogError(t, s.call("GET", path+"episode=62084", ""), 400, "invalid_request")
			} else {
				catalogError(t, s.call("GET", path+"episode=0", ""), 400, "invalid_request")
			}
		})
	}
}
