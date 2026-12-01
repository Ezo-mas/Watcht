-- name: GetRatingTarget :one
-- Exactly one TMDB ID is supplied. The other two are zero.
SELECT m.id AS catalog_id, r.id AS rating_id, r.value, r.rated_at
FROM movies AS m
LEFT JOIN ratings AS r ON r.movie_id = m.id AND r.user_id = sqlc.arg(user_id)
WHERE m.tmdb_id = sqlc.arg(movie_tmdb_id)
UNION ALL
SELECT s.id, r.id, r.value, r.rated_at
FROM shows AS s
LEFT JOIN ratings AS r ON r.show_id = s.id AND r.user_id = sqlc.arg(user_id)
WHERE s.tmdb_id = sqlc.arg(show_tmdb_id)
UNION ALL
SELECT e.id, r.id, r.value, r.rated_at
FROM episodes AS e
LEFT JOIN ratings AS r ON r.episode_id = e.id AND r.user_id = sqlc.arg(user_id)
WHERE e.tmdb_id = sqlc.arg(episode_tmdb_id);

-- name: InsertRating :exec
INSERT INTO ratings (user_id, movie_id, show_id, episode_id, value, rated_at)
VALUES (sqlc.arg(user_id), sqlc.narg(movie_id), sqlc.narg(show_id),
    sqlc.narg(episode_id), sqlc.arg(value), sqlc.arg(rated_at));

-- name: UpdateRating :exec
UPDATE ratings
SET value = sqlc.arg(value), rated_at = sqlc.arg(rated_at), payload = NULL
WHERE id = sqlc.arg(id) AND user_id = sqlc.arg(user_id);

-- name: DeleteRating :exec
DELETE FROM ratings WHERE id = sqlc.arg(id) AND user_id = sqlc.arg(user_id);

-- name: ListRatings :many
-- Episode links use the same visible season as GetVisibleSeason, and can
-- open only episodes that ListSeasonEpisodes can show.
SELECT r.value, r.rated_at,
    CAST(CASE WHEN r.movie_id IS NOT NULL THEN 'movie'
        WHEN r.show_id IS NOT NULL THEN 'show' ELSE 'episode' END AS TEXT) AS kind,
    CAST(COALESCE(m.tmdb_id, s.tmdb_id, e.tmdb_id) AS INTEGER) AS tmdb_id,
    CAST(COALESCE(m.title, s.name, e.name) AS TEXT) AS title,
    CAST(COALESCE(m.poster_path, s.poster_path, es.poster_path) AS TEXT) AS poster_path,
    e.season_number, e.episode_number, es.tmdb_id AS show_tmdb_id, es.name AS show_title,
    EXISTS (
        SELECT 1 FROM seasons AS vs
        WHERE vs.id = e.season_id AND e.missing_since IS NULL
            AND vs.episodes_updated_at IS NOT NULL
            AND vs.id = (
                SELECT id FROM seasons
                WHERE show_id = e.show_id AND season_number = e.season_number
                    AND missing_since IS NULL AND not_found_since IS NULL
                ORDER BY tmdb_id LIMIT 1
            )
    ) AS episode_linkable
FROM ratings AS r
LEFT JOIN movies AS m ON m.id = r.movie_id
LEFT JOIN shows AS s ON s.id = r.show_id
LEFT JOIN episodes AS e ON e.id = r.episode_id
LEFT JOIN shows AS es ON es.id = e.show_id
WHERE r.user_id = sqlc.arg(user_id)
ORDER BY r.rated_at DESC, r.id DESC
LIMIT sqlc.arg(row_limit) OFFSET sqlc.arg(row_offset);
