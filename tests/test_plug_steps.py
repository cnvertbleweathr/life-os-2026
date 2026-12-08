"""Plug steps join the daily sync by phase. Never import scripts/daily_sync.py here: importing it unloads the
production API (launchctl). Step lives in scripts/step_runner.py, and the real step order is read from source."""
from __future__ import annotations

import ast
import os
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "scripts"))

from step_runner import Step  # noqa: E402
from plug_steps import merge_plug_steps  # noqa: E402

from api.instance import DEFAULT  # noqa: E402
from api.plugs import PlugProblem, load_plugs  # noqa: E402

import dataclasses  # noqa: E402

FIXTURE = Path(__file__).parent / "fixtures" / "instance"

CORE = [Step(name="a"), Step(name="link_instance"), Step(name="dbt_seed", tags=["dbt"]),
        Step(name="dbt", tags=["dbt"]), Step(name="brief")]


def _hello(phase: str):
    plugs, _ = load_plugs(dataclasses.replace(DEFAULT, path=FIXTURE, plugs=("hello",)))
    p = plugs[0]
    return [dataclasses.replace(p, steps=tuple(dataclasses.replace(s, phase=phase) for s in p.steps))]


def _names(steps):
    return [s.name for s in steps]


def test_ingest_goes_before_link_instance():
    assert _names(merge_plug_steps(CORE, _hello("ingest"), [])) == ["a", "hello_step", "link_instance", "dbt_seed", "dbt", "brief"]


def test_after_dbt_goes_right_after_dbt():
    assert _names(merge_plug_steps(CORE, _hello("after_dbt"), [])) == ["a", "link_instance", "dbt_seed", "dbt", "hello_step", "brief"]


def test_outputs_go_last():
    assert _names(merge_plug_steps(CORE, _hello("outputs"), [])) == ["a", "link_instance", "dbt_seed", "dbt", "brief", "hello_step"]


def test_plug_step_runs_in_plug_folder():
    step = [s for s in merge_plug_steps(CORE, _hello("after_dbt"), []) if s.name == "hello_step"][0]
    assert step.cwd == FIXTURE / "plugs" / "hello"
    assert step.env["PYTHONPATH"].split(os.pathsep) == [str(ROOT), str(FIXTURE / "plugs" / "hello")]
    assert step.env["ONS_ROOT"] == str(ROOT)
    assert "plug:hello" in step.tags and "plug" in step.tags


def test_problem_becomes_a_failing_step():
    problem = PlugProblem("broken", Path("/x/plug.yaml"), "bad thing")
    step = merge_plug_steps(CORE, [], [problem])[-1]
    assert step.name == "plug:broken" and not step.required
    proc = subprocess.run(step.cmd, capture_output=True, text=True)
    assert proc.returncode == 1 and "bad thing" in proc.stdout


def test_no_plugs_changes_nothing():
    assert merge_plug_steps(CORE, [], []) == CORE


TODAY = ['strava', 'hardcover', 'habits', 'checkin', 'capture_inbox', 'progeny', 'calendar_export', 'calendar_metrics',
         'aeg_events', 'ticketmaster', 'shows_metrics', 'spotify_ingest', 'spotify_metrics', 'spotify_daily10',
         'spotify_daily10_cover', 'fetch_wod', 'track_lines', 'track_news_signals', 'cfbd_pipeline',
         'cfbd_extended_pipeline', 'mart_cfb_live_strength', 'espn_odds_nba_nhl', 'nba_stats_pipeline',
         'nhl_stats_pipeline', 'nba_nhl_grade_picks', 'nba_nhl_generate_picks', 'nba_nhl_live_picks_pipeline',
         'notify_nba_nhl', 'grade_picks', 'live_picks_pipeline', 'mart_live_picks', 'generate_picks',
         'generate_picks_report', 'sync_playlist_artists', 'kglw', 'kglw_youtube', 'letterboxd', 'plex', 'news',
         'sync_goal_progress', 'slack_recaps', 'ingest_recap', 'secretary_config', 'dbt_seed', 'dbt',
         'secretary_headsups', 'film_suggest_scenes', 'film_gif_render', 'film_catalog', 'load_goals',
         'load_goal_progress', 'openclaw_generation', 'freshness_check', 'backup_duckdb', 'morning_brief',
         'checkin_packet']


def test_real_build_steps_keep_their_order():
    tree = ast.parse((ROOT / "scripts" / "daily_sync.py").read_text())
    fn = next(n for n in tree.body if isinstance(n, ast.FunctionDef) and n.name == "build_steps")
    calls = sorted((n for n in ast.walk(fn) if isinstance(n, ast.Call) and getattr(n.func, "id", None) == "Step"),
                   key=lambda n: n.lineno)
    names = [next(k.value.value for k in c.keywords if k.arg == "name") for c in calls]
    expected = list(TODAY)
    expected.insert(expected.index("dbt_seed"), "link_instance")
    assert names == expected
    src = (ROOT / "scripts" / "daily_sync.py").read_text()
    assert "merge_plug_steps(" in src and "load_plugs(" in src
