package httpapi

import (
	"net/http"
	"net/http/httptest"
	"testing"
)

func TestParsePage(t *testing.T) {
	const maxOffset = maxJSInteger - 100
	for _, tc := range []struct {
		query         string
		limit, offset int64
		ok            bool
	}{
		{"", 50, 0, true},
		{"?limit=1", 1, 0, true},
		{"?limit=100", 100, 0, true},
		{"?offset=0", 50, 0, true},
		{"?limit=7&offset=30", 7, 30, true},
		{"?offset=9007199254740891", 50, maxOffset, true},
		{"?limit=0", 0, 0, false},
		{"?limit=101", 0, 0, false},
		{"?limit=-1", 0, 0, false},
		{"?offset=-1", 0, 0, false},
		{"?offset=9007199254740892", 0, 0, false},
		{"?offset=99999999999999999999", 0, 0, false},
		{"?limit=", 0, 0, false},
		{"?limit=ten", 0, 0, false},
		{"?limit=1.5", 0, 0, false},
		{"?limit=0x10", 0, 0, false},
		{"?offset=1e3", 0, 0, false},
		{"?limit=10&offset=x", 0, 0, false},
	} {
		t.Run(tc.query, func(t *testing.T) {
			r := httptest.NewRequest(http.MethodGet, "/api/v1/list"+tc.query, nil)
			limit, offset, ok := parsePage(r, 50, 100, maxOffset)
			if limit != tc.limit || offset != tc.offset || ok != tc.ok {
				t.Fatalf("parsePage = %d, %d, %v; want %d, %d, %v", limit, offset, ok, tc.limit, tc.offset, tc.ok)
			}
		})
	}
}
