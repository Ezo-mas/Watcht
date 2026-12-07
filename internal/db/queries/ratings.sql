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
--
-- The filters must match CountRatings. kinds and rating_values are JSON
-- arrays, where an empty array matches everything. pattern is a LIKE
-- pattern escaped with a backslash, or empty for no title filter. The
-- parameters sit in the one-row p because sqlc can't bind parameters in
-- ORDER BY or expand a list safely beside a reused parameter.
--
-- sort_by is rated, value, title, or release. The key is repeated for each
-- direction because SQLite can't take a direction as a parameter. Ties
-- break by rating ID in the same direction, so offset paging is
-- deterministic. Missing release dates sort last in both directions.
SELECT r.value, r.rated_at,
    CAST(CASE WHEN r.movie_id IS NOT NULL THEN 'movie'
        WHEN r.show_id IS NOT NULL THEN 'show' ELSE 'episode' END AS TEXT) AS kind,
    CAST(COALESCE(m.tmdb_id, s.tmdb_id, e.tmdb_id) AS INTEGER) AS tmdb_id,
    CAST(COALESCE(m.title, s.name, e.name) AS TEXT) AS title,
    CAST(COALESCE(m.poster_path, s.poster_path, es.poster_path) AS TEXT) AS poster_path,
    CAST(COALESCE(m.vote_average, s.vote_average, e.vote_average) AS REAL) AS tmdb_vote_average,
    CAST(COALESCE(m.release_date, s.first_air_date, e.air_date, '') AS TEXT) AS release_date,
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
CROSS JOIN (SELECT CAST(sqlc.arg(kinds) AS TEXT) AS kinds,
    CAST(sqlc.arg(rating_values) AS TEXT) AS rating_values,
    CAST(sqlc.arg(pattern) AS TEXT) AS pattern,
    CAST(sqlc.arg(sort_by) AS TEXT) AS sort_by,
    CAST(sqlc.arg(descending) AS INTEGER) AS descending) AS p
LEFT JOIN movies AS m ON m.id = r.movie_id
LEFT JOIN shows AS s ON s.id = r.show_id
LEFT JOIN episodes AS e ON e.id = r.episode_id
LEFT JOIN shows AS es ON es.id = e.show_id
WHERE r.user_id = sqlc.arg(user_id)
    AND (json_array_length(p.kinds) = 0
        OR CASE WHEN r.movie_id IS NOT NULL THEN 'movie'
            WHEN r.show_id IS NOT NULL THEN 'show' ELSE 'episode' END
            IN (SELECT value FROM json_each(p.kinds)))
    AND (json_array_length(p.rating_values) = 0
        OR r.value IN (SELECT value FROM json_each(p.rating_values)))
    -- sqlc's parser needs each LIKE ... ESCAPE in parentheses.
    AND (p.pattern = ''
        OR (COALESCE(m.title, s.name, e.name) LIKE p.pattern ESCAPE '\')
        OR (es.name LIKE p.pattern ESCAPE '\'))
ORDER BY
    CASE WHEN p.sort_by = 'release'
        THEN COALESCE(m.release_date, s.first_air_date, e.air_date) IS NULL ELSE 0 END,
    CASE WHEN NOT p.descending THEN
        CASE p.sort_by
            WHEN 'value' THEN r.value
            WHEN 'title' THEN lower(COALESCE(m.title, s.name, e.name))
            WHEN 'release' THEN COALESCE(m.release_date, s.first_air_date, e.air_date)
            ELSE r.rated_at END
    END ASC,
    CASE WHEN p.descending THEN
        CASE p.sort_by
            WHEN 'value' THEN r.value
            WHEN 'title' THEN lower(COALESCE(m.title, s.name, e.name))
            WHEN 'release' THEN COALESCE(m.release_date, s.first_air_date, e.air_date)
            ELSE r.rated_at END
    END DESC,
    CASE WHEN NOT p.descending THEN r.id END ASC,
    CASE WHEN p.descending THEN r.id END DESC
LIMIT sqlc.arg(row_limit) OFFSET sqlc.arg(row_offset);

-- name: CountRatings :one
-- The parameters and filters match ListRatings.
SELECT count(*)
FROM ratings AS r
CROSS JOIN (SELECT CAST(sqlc.arg(kinds) AS TEXT) AS kinds,
    CAST(sqlc.arg(rating_values) AS TEXT) AS rating_values,
    CAST(sqlc.arg(pattern) AS TEXT) AS pattern) AS p
LEFT JOIN movies AS m ON m.id = r.movie_id
LEFT JOIN shows AS s ON s.id = r.show_id
LEFT JOIN episodes AS e ON e.id = r.episode_id
LEFT JOIN shows AS es ON es.id = e.show_id
WHERE r.user_id = sqlc.arg(user_id)
    AND (json_array_length(p.kinds) = 0
        OR CASE WHEN r.movie_id IS NOT NULL THEN 'movie'
            WHEN r.show_id IS NOT NULL THEN 'show' ELSE 'episode' END
            IN (SELECT value FROM json_each(p.kinds)))
    AND (json_array_length(p.rating_values) = 0
        OR r.value IN (SELECT value FROM json_each(p.rating_values)))
    -- sqlc's parser needs each LIKE ... ESCAPE in parentheses.
    AND (p.pattern = ''
        OR (COALESCE(m.title, s.name, e.name) LIKE p.pattern ESCAPE '\')
        OR (es.name LIKE p.pattern ESCAPE '\'));

-- name: LookupRatings :many
-- JSON arrays avoid sqlc.slice's SQLite binding issue with reused parameters.
-- Read from the ID lists first, then probe the per-user rating indexes.
WITH p AS (SELECT CAST(sqlc.arg(movie_ids) AS TEXT) AS movie_ids,
    CAST(sqlc.arg(show_ids) AS TEXT) AS show_ids,
    CAST(sqlc.arg(episode_ids) AS TEXT) AS episode_ids,
    CAST(sqlc.arg(user_id) AS INTEGER) AS user_id)
SELECT CAST('movie' AS TEXT) AS kind, m.tmdb_id, r.value, r.rated_at
FROM p
CROSS JOIN movies AS m ON m.tmdb_id IN (SELECT value FROM json_each(p.movie_ids))
CROSS JOIN ratings AS r ON r.movie_id = m.id AND r.user_id = p.user_id
UNION ALL
SELECT 'show', s.tmdb_id, r.value, r.rated_at
FROM p
CROSS JOIN shows AS s ON s.tmdb_id IN (SELECT value FROM json_each(p.show_ids))
CROSS JOIN ratings AS r ON r.show_id = s.id AND r.user_id = p.user_id
UNION ALL
SELECT 'episode', e.tmdb_id, r.value, r.rated_at
FROM p
CROSS JOIN episodes AS e ON e.tmdb_id IN (SELECT value FROM json_each(p.episode_ids))
CROSS JOIN ratings AS r ON r.episode_id = e.id AND r.user_id = p.user_id;
