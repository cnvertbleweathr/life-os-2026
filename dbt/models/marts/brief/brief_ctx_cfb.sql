-- brief_ctx_cfb.sql
--
-- The morning brief's CFB context: published picks (last two weeks + season record) and the followed CFB
-- teams' games, records and draft class. Same columns as every brief_ctx_* model; brief_context_7d unions it
-- (macros/union_brief_ctx.sql). Moved verbatim from brief_context_7d (2026-12-07) so it can become part of the
-- CFB plug.

{% set cfb_teams = ['UCF', 'Penn State'] %}

with params as (
    select current_date as today, current_date - 6 as week_start
),

-- ── CFB picks (published picks only, as on the Live Tracker) ────────────────
picks as (
    select *
    from cfbd.live_picks
    where meets_publish_bar
      and season = (select max(season) from cfbd.live_picks)
),

recent_weeks as (
    select distinct week from picks order by week desc limit 2
),

cfb_picks as (
    select
        'cfb_picks' as domain,
        'pick:' || season || ':' || week || ':' || left(md5(matchup || bet), 8) as ref,
        cast(generated_at as date) as item_date,
        'pick' as kind,
        matchup as title,
        null as url,
        json_object(
            -- bet carries the line from the bettor's side; the raw line column is
            -- home-signed and contradicts it for away bets, so it's left out
            'week', week, 'bet', bet, 'outcome', outcome,
            'units', round(pnl, 2), 'home_score', home_score, 'away_score', away_score
        ) as facts
    from picks
    where week in (select week from recent_weeks)

    union all

    select
        'cfb_picks', 'picks:week:' || season || ':' || week,
        max(cast(generated_at as date)), 'week_record', 'Week ' || week || ' record', null,
        json_object(
            'week', week,
            'wins',    count(*) filter (where outcome = 'win'),
            'losses',  count(*) filter (where outcome = 'loss'),
            'pushes',  count(*) filter (where outcome = 'push'),
            'pending', count(*) filter (where coalesce(outcome, 'pending') = 'pending'),
            'units',   round(coalesce(sum(pnl) filter (where outcome in ('win', 'loss', 'push')), 0), 2)
        )
    from picks
    where week in (select week from recent_weeks)
    group by season, week

    union all

    select
        'cfb_picks', 'picks:season:' || season, null, 'season_record',
        season || ' season record', null,
        json_object(
            'graded_picks', graded_picks, 'wins', wins, 'losses', losses, 'pushes', pushes,
            'win_rate_pct', win_rate_pct, 'units', round(total_pnl, 2),
            'roi_pct', round(roi_pct, 1), 'pending', pending_picks
        )
    from {{ ref('mart_live_picks') }}
    where season = (select max(season) from {{ ref('mart_live_picks') }})
),

-- ── followed CFB teams ──────────────────────────────────────────────────────
cfb_team_games as (
    select
        g.game_id, g.season, g.week, cast(g.start_date as date) as game_date,
        t.team,
        case when g.home_team = t.team then g.away_team else g.home_team end as opponent,
        case when g.neutral_site then 'neutral'
             when g.home_team = t.team then 'home' else 'away' end as venue,
        case when g.home_team = t.team then g.home_points else g.away_points end as team_points,
        case when g.home_team = t.team then g.away_points else g.home_points end as opp_points
    from cfbd.games g
    join (select unnest({{ cfb_teams }}) as team) t
      on t.team in (g.home_team, g.away_team)
    where g.season = (select max(season) from cfbd.games where start_date <= now())
),

cfb_team_games_rec as (
    select
        *,
        case when team_points > opp_points then 'W'
             when team_points < opp_points then 'L' end as result,
        count(*) filter (where team_points > opp_points)
            over (partition by team order by game_date rows unbounded preceding) as wins_to_date,
        count(*) filter (where team_points < opp_points)
            over (partition by team order by game_date rows unbounded preceding) as losses_to_date
    from cfb_team_games
),

draft as (
    select college_team, year, count(*) as players,
           arg_min(name, overall) as top_pick, arg_min(position, overall) as top_pick_position,
           min(overall) as top_pick_overall, arg_min(round, overall) as top_pick_round,
           arg_min(nfl_team, overall) as top_pick_nfl_team
    from cfbd.draft_production
    where college_team in {{ "('" ~ cfb_teams | join("', '") ~ "')" }}
      and year = (select max(year) from cfbd.draft_production)
    group by 1, 2
),

cfb_games as (
    select
        'cfb_games' as domain,
        'cfb_game:' || game_id as ref,
        game_date as item_date,
        case when team_points is null then 'upcoming_game' else 'game' end as kind,
        team || (case venue when 'home' then ' vs ' when 'away' then ' at ' else ' vs ' end) || opponent as title,
        null as url,
        json_object(
            'team', team, 'opponent', opponent, 'venue', venue, 'week', week,
            'team_points', team_points, 'opp_points', opp_points, 'result', result,
            'record_after', case when result is not null then wins_to_date || '-' || losses_to_date end
        ) as facts
    from cfb_team_games_rec, params
    where game_date between week_start and today + 7

    union all

    select
        'cfb_games', 'cfb_record:' || team, null, 'season_record', team || ' season record', null,
        json_object('team', team, 'wins', max(wins_to_date), 'losses', max(losses_to_date))
    from cfb_team_games_rec
    where result is not null
    group by team

    union all

    select
        'cfb_games', 'draft:' || lower(replace(college_team, ' ', '-')) || ':' || year, null,
        'draft_class', college_team || ' in the ' || year || ' NFL Draft', null,
        json_object('school', college_team, 'year', year, 'players_drafted', players,
                    'top_pick', top_pick, 'top_pick_position', top_pick_position,
                    'top_pick_overall', top_pick_overall, 'top_pick_round', top_pick_round,
                    'top_pick_nfl_team', top_pick_nfl_team)
    from draft
)

select domain, ref, item_date, kind, title, url, facts, null::boolean as already_featured, null::date as featured_on from cfb_picks
union all
select domain, ref, item_date, kind, title, url, facts, null::boolean as already_featured, null::date as featured_on from cfb_games
