package httpapi

import (
	"net/http"
	"strconv"
)

// maxJSInteger is the largest integer a JavaScript client holds exactly.
const maxJSInteger = 1<<53 - 1

// parsePage reads the limit and offset query parameters of a list endpoint.
// limit defaults to defaultLimit and must be 1 to maxLimit; offset defaults
// to 0 and must be 0 to maxOffset. Callers choose maxOffset so that the next
// page's offset, offset+limit, stays at most maxJSInteger. ok is false when
// either parameter is present but not a decimal integer in range; the
// caller writes the error.
func parsePage(r *http.Request, defaultLimit, maxLimit, maxOffset int64) (limit, offset int64, ok bool) {
	query := r.URL.Query()
	param := func(name string, def, lowest, highest int64) (int64, bool) {
		if !query.Has(name) {
			return def, true
		}
		n, err := strconv.ParseInt(query.Get(name), 10, 64)
		if err != nil || n < lowest || n > highest {
			return 0, false
		}
		return n, true
	}
	limit, okLimit := param("limit", defaultLimit, 1, maxLimit)
	offset, okOffset := param("offset", 0, 0, maxOffset)
	if !okLimit || !okOffset {
		return 0, 0, false
	}
	return limit, offset, true
}
