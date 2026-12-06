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
LEFT JOIN movies AS m ON m.id = w.movie_id
LEFT JOIN shows AS s ON s.id = w.show_id
WHERE w.user_id = sqlc.arg(user_id)
ORDER BY w.rank, w.id
LIMIT sqlc.arg(row_limit) OFFSET sqlc.arg(row_offset);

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
