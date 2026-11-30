-- +goose Up
CREATE TABLE watchlist_items (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    movie_id INTEGER REFERENCES movies (id),
    show_id INTEGER REFERENCES shows (id),
    rank INTEGER NOT NULL CHECK (rank BETWEEN 0 AND 9007199254740991),
    notes TEXT NOT NULL DEFAULT '' CHECK (length(CAST(notes AS BLOB)) <= 2000),
    added_at TEXT NOT NULL
        CHECK (added_at IS strftime('%Y-%m-%dT%H:%M:%SZ', added_at)),
    CHECK ((movie_id IS NULL) != (show_id IS NULL))
) STRICT;

CREATE UNIQUE INDEX watchlist_user_movie ON watchlist_items (user_id, movie_id)
    WHERE movie_id IS NOT NULL;
CREATE UNIQUE INDEX watchlist_user_show ON watchlist_items (user_id, show_id)
    WHERE show_id IS NOT NULL;
CREATE INDEX watchlist_user_rank ON watchlist_items (user_id, rank, id);
