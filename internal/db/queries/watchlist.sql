-- name: GetWatchlistItem :one
SELECT w.id, w.rank, w.notes, w.added_at,
    CAST(CASE WHEN w.movie_id IS NOT NULL THEN 'movie' ELSE 'show' END AS TEXT) AS kind,
    CAST(COALESCE(m.tmdb_id, s.tmdb_id) AS INTEGER) AS tmdb_id,
    CAST(COALESCE(m.title, s.name) AS TEXT) AS title,
    CAST(COALESCE(m.poster_path, s.poster_path) AS TEXT) AS poster_path,
    CAST(COALESCE(m.release_date, s.first_air_date, '') AS TEXT) AS release_date,
    CAST(COALESCE(m.vote_average, s.vote_average) AS REAL) AS vote_average
FROM watchlist_items AS w
LEFT JOIN movies AS m ON m.id = w.movie_id
LEFT JOIN shows AS s ON s.id = w.show_id
WHERE w.user_id = sqlc.arg(user_id)
    AND (m.tmdb_id = sqlc.arg(movie_tmdb_id) OR s.tmdb_id = sqlc.arg(show_tmdb_id));

-- name: ListWatchlist :many
SELECT w.id, w.rank, w.notes, w.added_at,
    CAST(CASE WHEN w.movie_id IS NOT NULL THEN 'movie' ELSE 'show' END AS TEXT) AS kind,
    CAST(COALESCE(m.tmdb_id, s.tmdb_id) AS INTEGER) AS tmdb_id,
    CAST(COALESCE(m.title, s.name) AS TEXT) AS title,
    CAST(COALESCE(m.poster_path, s.poster_path) AS TEXT) AS poster_path,
    CAST(COALESCE(m.release_date, s.first_air_date, '') AS TEXT) AS release_date,
    CAST(COALESCE(m.vote_average, s.vote_average) AS REAL) AS vote_average
FROM watchlist_items AS w
-- The sort arrives as a one-row parameter table: sqlc doesn't bind
-- parameters written directly in ORDER BY.
CROSS JOIN (SELECT CAST(sqlc.arg(sort_key) AS TEXT) AS sort_key,
    CAST(sqlc.arg(descending) AS BOOLEAN) AS descending) AS o
LEFT JOIN movies AS m ON m.id = w.movie_id
LEFT JOIN shows AS s ON s.id = w.show_id
WHERE w.user_id = sqlc.arg(user_id)
-- One query serves every sort: sqlc can't parameterise ORDER BY, and the
-- sort keys other than rank live in the joined catalog tables, so no index
-- could serve them anyway; SQLite filters by the user through
-- watchlist_user_rank and sorts that user's rows. Each CASE yields NULL
-- (a constant) for the sorts it doesn't apply to. Empty release dates sort
-- last in both directions, and ties break by ID in the sort's direction, so
-- descending is the exact reverse of ascending apart from those dates.
ORDER BY
    CASE WHEN o.sort_key = 'release'
        THEN COALESCE(m.release_date, s.first_air_date, '') = '' END,
    CASE WHEN NOT o.descending THEN
        CASE o.sort_key
            WHEN 'rank' THEN w.rank
            WHEN 'added' THEN w.added_at
            WHEN 'release' THEN COALESCE(m.release_date, s.first_air_date, '')
            WHEN 'score' THEN COALESCE(m.vote_average, s.vote_average)
        END
    END ASC,
    CASE WHEN o.descending THEN
        CASE o.sort_key
            WHEN 'rank' THEN w.rank
            WHEN 'added' THEN w.added_at
            WHEN 'release' THEN COALESCE(m.release_date, s.first_air_date, '')
            WHEN 'score' THEN COALESCE(m.vote_average, s.vote_average)
        END
    END DESC,
    CASE WHEN o.sort_key = 'title' AND NOT o.descending
        THEN COALESCE(m.title, s.name) END COLLATE NOCASE ASC,
    CASE WHEN o.sort_key = 'title' AND o.descending
        THEN COALESCE(m.title, s.name) END COLLATE NOCASE DESC,
    CASE WHEN NOT o.descending THEN w.id END ASC,
    CASE WHEN o.descending THEN w.id END DESC
LIMIT sqlc.arg(row_limit) OFFSET sqlc.arg(row_offset);

-- name: ListWatchlistRanks :many
-- The user's whole watchlist in "Your order", for renumbering.
SELECT id, rank FROM watchlist_items
WHERE user_id = sqlc.arg(user_id)
ORDER BY rank, id;

-- name: SetWatchlistRank :exec
UPDATE watchlist_items SET rank = sqlc.arg(rank)
WHERE id = sqlc.arg(id) AND user_id = sqlc.arg(user_id);

-- name: MaxWatchlistRank :one
SELECT CAST(COALESCE(MAX(rank), 0) AS INTEGER) FROM watchlist_items
WHERE user_id = sqlc.arg(user_id);

-- name: InsertWatchlistItem :exec
INSERT INTO watchlist_items (user_id, movie_id, show_id, rank, notes, added_at)
VALUES (sqlc.arg(user_id), sqlc.narg(movie_id), sqlc.narg(show_id),
    sqlc.arg(rank), sqlc.arg(notes), sqlc.arg(added_at));

-- name: UpdateWatchlistItem :exec
UPDATE watchlist_items SET rank = sqlc.arg(rank), notes = sqlc.arg(notes)
WHERE id = sqlc.arg(id) AND user_id = sqlc.arg(user_id);

-- name: DeleteWatchlistItem :exec
DELETE FROM watchlist_items WHERE user_id = sqlc.arg(user_id)
AND (movie_id = (SELECT movies.id FROM movies WHERE movies.tmdb_id = sqlc.arg(movie_tmdb_id))
    OR show_id = (SELECT shows.id FROM shows WHERE shows.tmdb_id = sqlc.arg(show_tmdb_id)));

-- name: DeleteWatchlistMovie :exec
DELETE FROM watchlist_items WHERE user_id = sqlc.arg(user_id) AND movie_id = sqlc.arg(movie_id);

-- name: LookupWatchlist :many
-- Probe the per-user membership indexes for the requested titles only.
WITH p AS (SELECT CAST(sqlc.arg(movie_ids) AS TEXT) AS movie_ids,
    CAST(sqlc.arg(show_ids) AS TEXT) AS show_ids,
    CAST(sqlc.arg(user_id) AS INTEGER) AS user_id)
SELECT w.id, w.rank, w.notes, w.added_at, CAST('movie' AS TEXT) AS kind,
    m.tmdb_id, m.title, m.poster_path, CAST(COALESCE(m.release_date, '') AS TEXT) AS release_date, m.vote_average
FROM p
CROSS JOIN movies AS m ON m.tmdb_id IN (SELECT value FROM json_each(p.movie_ids))
CROSS JOIN watchlist_items AS w ON w.movie_id = m.id AND w.user_id = p.user_id
UNION ALL
SELECT w.id, w.rank, w.notes, w.added_at, 'show',
    s.tmdb_id, s.name, s.poster_path, COALESCE(s.first_air_date, ''), s.vote_average
FROM p
CROSS JOIN shows AS s ON s.tmdb_id IN (SELECT value FROM json_each(p.show_ids))
CROSS JOIN watchlist_items AS w ON w.show_id = s.id AND w.user_id = p.user_id;
