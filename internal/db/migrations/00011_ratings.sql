-- +goose Up
CREATE TABLE ratings (
    id INTEGER PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    -- Catalog rows are never deleted out from under user data (as in
    -- watch_events): a future catalog cleanup must handle ratings itself.
    movie_id INTEGER REFERENCES movies (id),
    show_id INTEGER REFERENCES shows (id),
    episode_id INTEGER REFERENCES episodes (id),
    value INTEGER NOT NULL CHECK (value BETWEEN 1 AND 10),
    rated_at TEXT NOT NULL
        CHECK (rated_at IS strftime('%Y-%m-%dT%H:%M:%SZ', rated_at)),
    -- The original object when a rating came from an import.
    payload TEXT CHECK (payload IS NULL OR json_valid(payload)),
    CHECK ((movie_id IS NOT NULL) + (show_id IS NOT NULL) + (episode_id IS NOT NULL) = 1)
) STRICT;

CREATE UNIQUE INDEX ratings_user_movie ON ratings (user_id, movie_id)
    WHERE movie_id IS NOT NULL;
CREATE UNIQUE INDEX ratings_user_show ON ratings (user_id, show_id)
    WHERE show_id IS NOT NULL;
CREATE UNIQUE INDEX ratings_user_episode ON ratings (user_id, episode_id)
    WHERE episode_id IS NOT NULL;
CREATE INDEX ratings_user_rated_at ON ratings (user_id, rated_at DESC, id DESC);
