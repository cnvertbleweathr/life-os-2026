-- brief_context_7d.sql
--
-- Everything the morning brief may say about the last 7 days (and the coming
-- week's games), as one long table. The brief agent groups it by domain.
--
-- Grain: one row per fact-bearing item. Columns:
--   domain            fitness | music | cfb_picks | cfb_games | team_games | news
--   ref               stable id; the brief's source_refs must use these
--   item_date         the day the item belongs to (null for season-level rows)
--   kind              what sort of row (activity, week_summary, pick, record, game, ...)
--   title             short label
--   url               link to the source, when one exists
--   facts             JSON of the exact numbers the brief may quote
--   already_featured / featured_on   news only; null elsewhere
--
-- Window: item_date in [today - 6, today] for things that happened; games run to
-- today + 7 so the brief can preview the next one. CFB picks and followed teams
-- come from brief_ctx_cfb and brief_ctx_team_games; plugs add their own
-- brief_ctx_* models (macros/union_brief_ctx.sql).
--
-- Music comes from the Spotify export files, which can lag weeks behind; the
-- week_summary row carries newest_play_date so the brief can tell.

{% set data_dir = var('data_dir') %}
{% set streams_csv = data_dir ~ '/spotify/processed/streams_clean.csv' %}
{% set daily10_json = data_dir ~ '/spotify/processed/daily10_latest.json' %}

with params as (
    select current_date as today, current_date - 6 as week_start
),

-- ── fitness ─────────────────────────────────────────────────────────────────
activities as (
    select
        strava_id,
        name,
        activity_type,
        is_run,
        cast(start_date as date)                    as activity_date,
        round(distance_miles, 2)                    as distance_miles,
        round(moving_time_s / 60.0)::int            as moving_minutes,
        round(total_elevation_gain_m * 3.28084)::int as elevation_ft,
        round(average_heartrate)::int               as avg_hr
    from strava.activities
),

run_days as (
    select distinct activity_date as d from activities where is_run
),

run_islands as (
    select d, d - (row_number() over (order by d))::int as island from run_days
),

run_streak as (
    -- consecutive run days ending today, or yesterday if today has no run yet
    select count(*) as days
    from run_islands
    where island = (
        select island from run_islands, params
        where d = (select max(d) from run_days, params where d >= today - 1 and d <= today)
    )
),

fitness as (
    select
        'fitness' as domain,
        'strava:' || strava_id as ref,
        activity_date as item_date,
        'activity' as kind,
        name as title,
        'https://www.strava.com/activities/' || strava_id as url,
        json_object(
            'activity_type', activity_type, 'distance_miles', distance_miles,
            'moving_minutes', moving_minutes, 'elevation_ft', elevation_ft, 'avg_hr', avg_hr
        ) as facts
    from activities, params
    where activity_date between week_start and today

    union all

    select
        'fitness', 'fitness:week', (select today from params), 'week_summary',
        'Training week', null,
        json_object(
            'activities',        count(*) filter (where a.activity_date >= p.week_start),
            'runs',              count(*) filter (where a.is_run and a.activity_date >= p.week_start),
            'run_miles',         round(coalesce(sum(a.distance_miles) filter (where a.is_run and a.activity_date >= p.week_start), 0), 1),
            'longest_run_miles', max(a.distance_miles) filter (where a.is_run and a.activity_date >= p.week_start),
            'active_minutes',    coalesce(sum(a.moving_minutes) filter (where a.activity_date >= p.week_start), 0),
            'prev_week_run_miles', round(coalesce(sum(a.distance_miles) filter (where a.is_run and a.activity_date < p.week_start), 0), 1),
            'run_streak_days',   (select days from run_streak),
            'newest_activity_date', max(a.activity_date),
            -- SugarWOD is a manual export (a few times a year), so these can lag
            'crossfit_days',     (select count(distinct w.date) from sugarwod.workouts w, params q
                                  where w.date between q.week_start and q.today),
            'crossfit_workouts', (select count(*) from sugarwod.workouts w, params q
                                  where w.date between q.week_start and q.today),
            'crossfit_prs',      (select count(*) from sugarwod.workouts w, params q
                                  where w.date between q.week_start and q.today and w.pr),
            'newest_crossfit_date', (select max(date) from sugarwod.workouts)
        )
    from activities a, params p
    where a.activity_date between p.week_start - 7 and p.today

    union all

    select
        'fitness', 'fitness:training_load', day, 'training_load', 'Training load', null,
        json_object('ctl', round(ctl, 1), 'atl', round(atl, 1), 'tsb', round(tsb, 1),
                    'readiness_signal', readiness_signal)
    from {{ ref('mart_training_load') }}, params
    where day = (select max(day) from {{ ref('mart_training_load') }} where day <= today)

    union all

    select
        'fitness', 'sugarwod:' || date || ':' || left(md5(title), 8), date, 'crossfit',
        title, null,
        json_object('result', best_result_display, 'score_type', score_type,
                    'rx_or_scaled', rx_or_scaled, 'pr', pr)
    from sugarwod.workouts, params
    where date between week_start and today
),

-- ── music ───────────────────────────────────────────────────────────────────
{% if file_exists(streams_csv) %}
streams as (
    select
        cast(played_at as timestamp)::date as play_date,
        artist_name,
        ms_played
    from read_csv('{{ streams_csv }}', header = true,
                  columns = {'played_at': 'VARCHAR', 'artist_name': 'VARCHAR',
                             'track_name': 'VARCHAR', 'ms_played': 'BIGINT',
                             'source_file': 'VARCHAR'})
),
{% else %}
streams as (
    select null::date as play_date, null::varchar as artist_name, null::bigint as ms_played
    where false
),
{% endif %}

week_streams as (
    select s.* from streams s, params p where s.play_date between p.week_start and p.today
),

top_artists as (
    select
        artist_name,
        count(*)                              as plays,
        round(sum(ms_played) / 60000.0)::int  as minutes,
        row_number() over (order by count(*) desc, artist_name) as rnk
    from week_streams
    group by 1
),

music as (
    select
        'music' as domain, 'music:week' as ref, (select today from params) as item_date,
        'week_summary' as kind, 'Listening week' as title, null as url,
        json_object(
            'plays',            (select count(*) from week_streams),
            'minutes',          (select coalesce(round(sum(ms_played) / 60000.0), 0)::int from week_streams),
            'artists',          (select count(distinct artist_name) from week_streams),
            'newest_play_date', (select max(play_date) from streams)
        ) as facts

    union all

    select
        'music', 'music:artist:' || lower(regexp_replace(artist_name, '[^A-Za-z0-9]+', '-', 'g')),
        (select today from params), 'top_artist', artist_name, null,
        json_object('plays', plays, 'minutes', minutes, 'rank', rnk)
    from top_artists
    where rnk <= 5

{% if file_exists(daily10_json) %}
    union all

    select
        'music', 'music:daily10:' || date, cast(date as date), 'playlist', 'Daily 10 playlist',
        'https://open.spotify.com/playlist/' || playlist_id,
        json_object('discovery_artists', tewnidge_artists)
    from read_json_auto('{{ daily10_json }}'), params
    where cast(date as date) between week_start and today
{% endif %}
),

-- ── news ────────────────────────────────────────────────────────────────────
news as (
    select
        'news' as domain,
        'news:' || article_id as ref,
        story_date as item_date,
        category as kind,
        title,
        url,
        json_object('source', source, 'summary', summary, 'times_featured', times_featured) as facts,
        already_featured,
        featured_on
    from {{ ref('news_for_brief') }}
),

unioned as (
    select *, null::boolean as already_featured, null::date as featured_on from fitness
    union all select *, null, null from music
    union all select * from news
    -- CFB, followed pro teams and every enabled plug's context (brief_ctx_* models)
    {{ union_brief_ctx() }}
)

select
    domain, ref, cast(item_date as date) as item_date, kind, title, url, facts::json as facts,
    already_featured, featured_on,
    current_date as built_for
from unioned
