-- brief_ctx_team_games.sql
--
-- The morning brief's followed pro teams (NBA / NHL in the warehouse): this week's games and each team's next
-- one, with season records. Same columns as every brief_ctx_* model; brief_context_7d unions it
-- (macros/union_brief_ctx.sql). Moved verbatim from brief_context_7d (2026-12-07) so it can become part of the
-- NBA/NHL plug.

with params as (
    select current_date as today, current_date - 6 as week_start
),

-- ── followed pro teams (NBA / NHL in the warehouse) ─────────────────────────
pro_games as (
    select 'nba' as league, game_id, season, game_date, home_team, away_team,
           home_score, away_score, completed, false as went_ot_loss_possible, went_ot
    from {{ ref('stg_nba__games') }}
    where 'ORL' in (home_team, away_team) or 'DEN' in (home_team, away_team)
    union all
    select 'nhl', game_id, season, game_date, home_team, away_team,
           home_score, away_score, completed, true, went_ot
    from {{ ref('stg_nhl__games') }}
    where 'FLA' in (home_team, away_team) or 'COL' in (home_team, away_team)
),

pro_team_games as (
    select
        p.league, p.game_id, p.season, p.game_date, t.team,
        case when p.home_team = t.team then p.away_team else p.home_team end as opponent,
        case when p.home_team = t.team then 'home' else 'away' end as venue,
        case when p.completed then case when p.home_team = t.team then p.home_score else p.away_score end end as team_score,
        case when p.completed then case when p.home_team = t.team then p.away_score else p.home_score end end as opp_score,
        t.team_name, p.went_ot, p.went_ot_loss_possible
    from pro_games p
    join (values ('nba', 'ORL', 'Orlando Magic'), ('nba', 'DEN', 'Denver Nuggets'),
                 ('nhl', 'FLA', 'Florida Panthers'), ('nhl', 'COL', 'Colorado Avalanche'))
         as t(league, team, team_name)
      on t.league = p.league and t.team in (p.home_team, p.away_team)
    where p.season = (select max(season) from pro_games where league = p.league)
),

pro_team_games_rec as (
    select
        *,
        case when team_score > opp_score then 'W'
             when team_score < opp_score and went_ot and went_ot_loss_possible then 'OTL'
             when team_score < opp_score then 'L' end as result
    from pro_team_games
),

pro_records as (
    select league, team,
           count(*) filter (where result = 'W')   as wins,
           count(*) filter (where result = 'L')   as losses,
           count(*) filter (where result = 'OTL') as ot_losses
    from pro_team_games_rec
    group by 1, 2
),

team_games as (
    select
        'team_games' as domain,
        g.league || ':' || g.game_id || ':' || g.team as ref,
        g.game_date as item_date,
        case when g.result is null then 'upcoming_game' else 'game' end as kind,
        g.team || (case g.venue when 'home' then ' vs ' else ' at ' end) || g.opponent as title,
        'https://www.espn.com/' || g.league || '/game/_/gameId/' || g.game_id as url,
        json_object(
            'league', g.league, 'team', g.team, 'team_name', g.team_name,
            'opponent', g.opponent, 'venue', g.venue,
            'team_score', g.team_score, 'opp_score', g.opp_score, 'result', g.result,
            'season_record', r.wins || '-' || r.losses
                             || case when g.league = 'nhl' then '-' || r.ot_losses else '' end
        ) as facts
    from pro_team_games_rec g
    join pro_records r using (league, team), params
    -- next 7 days of schedule would swamp the section; keep only the next game per team
    where g.game_date between week_start and today
       or g.game_date = (select min(x.game_date) from pro_team_games x
                         where x.team = g.team and x.game_date > today)
)

select domain, ref, item_date, kind, title, url, facts, null::boolean as already_featured, null::date as featured_on from team_games
