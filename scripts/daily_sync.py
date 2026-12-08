#!/usr/bin/env python3
"""
daily_sync.py — Operating Narcisystem daily orchestrator.

Runs all pipelines, syncs goal progress, runs dbt, generates Spotify playlist,
and writes a health summary.

Usage:
  python scripts/daily_sync.py
  python scripts/daily_sync.py --year 2026
  python scripts/daily_sync.py --skip spotify
  python scripts/daily_sync.py --only strava hardcover habits dbt

Exit codes:
  0 — all required steps succeeded
  1 — one or more required steps failed
"""
from __future__ import annotations

from dotenv import load_dotenv
load_dotenv()

import argparse
import json
import os
import subprocess
import sys
from dataclasses import dataclass, field
from datetime import datetime
from pathlib import Path
from typing import List, Optional, Callable
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]
# dbt reads ONS_ROOT for the warehouse and data paths (dbt/profiles); every step inherits it.
os.environ.setdefault("ONS_ROOT", str(ROOT))
import sys; sys.path.insert(0, str(ROOT))

# Unload FastAPI before any DuckDB-touching imports (openclaw validates on import).
# The API must come back however this script ends: atexit runs on normal exit, sys.exit and
# uncaught exceptions, including a crash during the imports below.
import atexit as _atexit
import subprocess as _sp
import time as _time
_API_PLIST = str(Path.home() / "Library/LaunchAgents/com.ons.fastapi.plist")
_DB_PATH = ROOT / "data" / "warehouse" / "ons.duckdb"
_api_reloaded = False


def _reload_api() -> None:
    global _api_reloaded
    if not _api_reloaded:
        _api_reloaded = True
        _sp.run(["launchctl", "load", _API_PLIST], check=False)


def _wait_for_db_lock(timeout_s: int = 120) -> None:
    """Wait until uvicorn has really exited and released the DuckDB lock.

    `launchctl unload` returns before the process is gone (it reports "Unload failed: 5" when
    the job is slow to stop), so a fixed sleep is a race. On 2026-11-07 the API still held the
    lock 3s later, the openclaw import crashed, and the API was never reloaded."""
    import duckdb as _ddb
    deadline = _time.monotonic() + timeout_s
    while True:
        try:
            _ddb.connect(str(_DB_PATH), read_only=False).close()
            return
        except _ddb.IOException:
            if _time.monotonic() > deadline:
                raise
            _time.sleep(2)


def _exit_on_signal(signum, _frame) -> None:
    """SIGTERM/SIGHUP skip atexit by default, which would leave the API unloaded.
    Stop the running step's process group (it may hold the warehouse), then exit
    normally so _reload_api runs. SIGKILL can't be caught: the next sync, or
    `launchctl load ~/Library/LaunchAgents/com.ons.fastapi.plist`, brings it back."""
    try:
        from step_runner import stop_active
        stop_active()
    finally:
        raise SystemExit(128 + signum)


import signal as _signal
for _sig in (_signal.SIGTERM, _signal.SIGHUP):
    _signal.signal(_sig, _exit_on_signal)

# unload, not kill: KeepAlive would respawn a killed uvicorn within seconds
_atexit.register(_reload_api)
_sp.run(["launchctl", "unload", _API_PLIST], check=False)
_wait_for_db_lock()

try:
    from openclaw.orchestrator import run_openclaw_tier1
except ImportError:
    run_openclaw_tier1 = None

YEAR = datetime.now().year  # single source — no hardcoded 2026 anywhere


# ---------------------------------------------------------------------------
# Step definition
# ---------------------------------------------------------------------------

from step_runner import CmdResult, Step, run_cmd, step_status   # scripts/ is on sys.path when this runs


class _StepTimedOut(Exception):
    def __init__(self, result: CmdResult):
        super().__init__("step timed out")
        self.result = result


# ---------------------------------------------------------------------------
# Runner
# ---------------------------------------------------------------------------

def _write_pipeline_run(name: str, result: dict) -> None:
    """
    Append one record to ops.pipeline_runs in DuckDB.
    Non-fatal — silently skipped if DuckDB unavailable.
    """
    try:
        import duckdb as _ddb
        db_path = ROOT / "data" / "warehouse" / "ons.duckdb"
        if not db_path.exists():
            return
        con = _ddb.connect(str(db_path))
        con.execute("CREATE SCHEMA IF NOT EXISTS ops")
        con.execute("""
            CREATE TABLE IF NOT EXISTS ops.pipeline_runs (
                run_id        VARCHAR,
                source_name   VARCHAR,
                started_at    VARCHAR,
                ended_at      VARCHAR,
                duration_s    DOUBLE,
                status        VARCHAR,
                error_message VARCHAR,
                log_path      VARCHAR,
                created_at    TIMESTAMP DEFAULT current_timestamp
            )
        """)
        con.execute("""
            INSERT INTO ops.pipeline_runs
                (run_id, source_name, started_at, ended_at,
                 duration_s, status, error_message, log_path)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        """, [
            f"{name}_{result.get('started_at', '')}",
            name,
            result.get("started_at"),
            result.get("ended_at"),
            result.get("duration_s"),
            result.get("status"),
            (result.get("stderr_tail") or [""])[-1]
                if result.get("status") == "failed" else None,
            result.get("log"),
        ])
        con.close()
    except Exception:
        pass  # never let tracking break the sync


def run_step(step: Step, log_dir: Path) -> dict:
    """Execute one step. Returns a result dict."""
    started_dt = datetime.now()
    start      = started_dt.isoformat(timespec="seconds")

    # Day-of-week gate
    if step.run_on_days is not None:
        if started_dt.weekday() not in step.run_on_days:
            return {
                "name":     step.name,
                "status":   "skipped",
                "reason":   f"not scheduled today",
                "required": step.required,
            }

    # run_if_exists gate
    if step.run_if_exists is not None and not step.run_if_exists.exists():
        return {
            "name":     step.name,
            "status":   "skipped",
            "reason":   f"run_if_exists path not found",
            "required": step.required,
        }

    log_path = log_dir / f"{step.name}.log"

    try:
        # Handle callable functions (like OpenClaw)
        if step.run_fn is not None:
            from openclaw.orchestrator import run_openclaw_tier1
            import logging
            logger = logging.getLogger(__name__)
            logger.info(f"Running {step.name}...")
            step.run_fn()
            proc_returncode = 0
            stdout_text = f"OpenClaw {step.name} completed"
            stderr_text = ""
        else:
            # Own process group; on timeout the whole group is stopped (after a
            # stack dump), so no child survives holding the DuckDB lock.
            cmd_result = run_cmd(step.cmd, cwd=step.cwd or ROOT, timeout_s=step.timeout_s,
                                 env=({**os.environ, **step.env} if step.env else None))
            if cmd_result.timed_out:
                raise _StepTimedOut(cmd_result)
            proc_returncode = cmd_result.returncode
            stdout_text = cmd_result.stdout
            stderr_text = cmd_result.stderr
            if cmd_result.killed_leftovers:
                stderr_text += ("\n[daily_sync] the step exited but left processes running; "
                                f"they were stopped after {step.timeout_s}s\n")

        ended_dt = datetime.now()
        duration = round((ended_dt - started_dt).total_seconds(), 2)

        with open(log_path, "w", encoding="utf-8") as f:
            if step.cmd:
                f.write(f"$ {' '.join(step.cmd)}\n")
            else:
                f.write(f"# {step.name} (Python function)\n")
            f.write(f"# started {start}  exit {proc_returncode}  {duration}s\n\n")
            f.write(stdout_text)
            if stderr_text:
                f.write("\n--- STDERR ---\n")
                f.write(stderr_text)

        status, reason = step_status(proc_returncode, stdout_text)
        result = {
            "name":       step.name,
            "status":     status,
            "returncode": proc_returncode,
            "started_at": start,
            "ended_at":   ended_dt.isoformat(timespec="seconds"),
            "duration_s": duration,
            "required":   step.required,
            "log":        str(log_path),
        }
        if reason:
            result["reason"] = reason
        if status == "failed":
            stderr_tail = (stderr_text or "").strip().splitlines()[-10:]
            result["stderr_tail"] = stderr_tail
        _write_pipeline_run(step.name, result)
        return result

    except Exception as e:
        ended_dt = datetime.now()
        duration = round((ended_dt - started_dt).total_seconds(), 2)
        if isinstance(e, _StepTimedOut):
            message = f"timed out after {step.timeout_s}s; stopped with every process it started"
            partial = e.result.stdout
            if e.result.stderr:
                partial += "\n--- stderr (includes a stack dump for Python steps) ---\n" + e.result.stderr
        else:
            message, partial = repr(e), ""
        with open(log_path, "w", encoding="utf-8") as f:
            f.write(f"Exception: {message}\n")
            if partial:
                f.write("\n--- partial output ---\n" + partial)
        result = {
            "name":        step.name,
            "status":      "failed",
            "returncode":  None,
            "started_at":  start,
            "ended_at":    ended_dt.isoformat(timespec="seconds"),
            "duration_s":  duration,
            "required":    step.required,
            "error":       message,
            "stderr_tail": [message],
            "log":         str(log_path),
        }
        _write_pipeline_run(step.name, result)
        return result



# ---------------------------------------------------------------------------
# Step registry
# ---------------------------------------------------------------------------

def _checkin_days() -> Optional[List[int]]:
    """ONS_CHECKIN_CADENCE → run_on_days for the checkin_packet step. Never raises."""
    try:
        from checkin.cadence import run_on_days
        days, warning = run_on_days()
    except Exception as e:                      # a broken checkin module must not stop the sync
        days, warning = None, f"checkin cadence unavailable ({type(e).__name__}); posting daily"
    if warning:
        print(f"  ⚠ {warning}")
    return days


CHECKIN_DAYS = _checkin_days()


def build_steps(year: int) -> List[Step]:
    dbt_cmd = [
        "dbt", "run",
        "--profiles-dir", "dbt/profiles",
        "--project-dir",  "dbt",
    ]

    return [
        # ------------------------------------------------------------------
        # DLT pipelines
        # ------------------------------------------------------------------
        Step(
            name="strava",
            cmd=["python3", "run_pipelines.py", "--only", "strava", "--year", str(year)],
            run_if_exists=ROOT / "pipelines/strava_pipeline.py",
            tags=["pipelines"],
        ),
        Step(
            name="hardcover",
            cmd=["python3", "run_pipelines.py", "--only", "hardcover", "--year", str(year)],
            run_if_exists=ROOT / "pipelines/hardcover_pipeline.py",
            tags=["pipelines"],
        ),
        Step(
            name="habits",
            cmd=["python3", "run_pipelines.py", "--only", "habits", "--year", str(year)],
            run_if_exists=ROOT / "pipelines/habits_pipeline.py",
            tags=["pipelines"],
        ),
        Step(
            name="checkin",
            cmd=["python3", "run_pipelines.py", "--only", "checkin", "--year", str(year)],
            run_if_exists=ROOT / "pipelines/checkin_pipeline.py",
            tags=["pipelines"],
        ),
        Step(
            name="capture_inbox",
            cmd=["python3", "run_pipelines.py", "--only", "inbox", "--year", str(year)],
            run_if_exists=ROOT / "pipelines/inbox_pipeline.py",
            tags=["pipelines"],
        ),
        Step(
            name="progeny",
            cmd=["python3", "run_pipelines.py", "--only", "progeny", "--year", str(year)],
            run_if_exists=ROOT / "pipelines/progeny_pipeline.py",
            tags=["pipelines"],
        ),

        # ------------------------------------------------------------------
        # Calendar
        # ------------------------------------------------------------------
        Step(
            name="calendar_export",
            cmd=["python3", "scripts/calendar_export.py", "--year", str(year)],
            run_if_exists=ROOT / "scripts/calendar_export.py",
            # daily: the secretary's heads-ups need today's calendar, and a daily
            # refresh shows a dead sign-in the same morning ("Calendar unavailable today")
            tags=["calendar"],
        ),
        Step(
            name="calendar_metrics",
            cmd=["python3", "scripts/calendar_metrics.py", "--year", str(year)],
            run_if_exists=ROOT / "scripts/calendar_metrics.py",
            tags=["calendar"],
        ),

        # ------------------------------------------------------------------
        # Shows (AEG + Ticketmaster)
        # ------------------------------------------------------------------
        Step(
            name="aeg_events",
            cmd=["python3", "scripts/aeg_events_fetch.py"],
            run_if_exists=ROOT / "scripts/aeg_events_fetch.py",
            tags=["shows"],
        ),
        Step(
            name="ticketmaster",
            cmd=["python3", "scripts/ticketmaster_fetch_denver.py"],
            run_if_exists=ROOT / "scripts/ticketmaster_fetch_denver.py",
            tags=["shows"],
        ),
        Step(
            name="shows_metrics",
            cmd=["python3", "scripts/shows_metrics.py", "--year", str(year)],
            run_if_exists=ROOT / "scripts/shows_metrics.py",
            tags=["shows"],
        ),

        # ------------------------------------------------------------------
        # Spotify
        # ------------------------------------------------------------------
        Step(
            name="spotify_ingest",
            cmd=["python3", "scripts/spotify_ingest_streaming.py"],
            run_if_exists=ROOT / "data/spotify/raw/streaming_history",
            tags=["spotify"],
        ),
        Step(
            name="spotify_metrics",
            cmd=["python3", "scripts/spotify_metrics.py", "--year", str(year)],
            run_if_exists=ROOT / "scripts/spotify_metrics.py",
            tags=["spotify"],
        ),
        Step(
            name="spotify_daily10",
            cmd=["python3", "scripts/spotify_daily10_playlist.py"],
            run_if_exists=ROOT / "scripts/spotify_daily10_playlist.py",
            tags=["spotify"],
        ),
        # Cover art for today's Daily 10. COVER_MODE (env / .env): vector (default,
        # VectorCraft template, headless; the app needn't be open) | ai (old gpt-image
        # decorate) | off. Fails soft: no VectorCraft or no upload still exits 0.
        Step(
            name="spotify_daily10_cover",
            cmd=["python3", "scripts/spotify_daily10_cover.py"],
            run_if_exists=ROOT / "scripts/spotify_daily10_cover.py",
            tags=["spotify"],
            timeout_s=300,
        ),

        # ------------------------------------------------------------------
        # WOD (Park Hill CrossFit — Playwright headless)
        # ------------------------------------------------------------------
        Step(
            name="fetch_wod",
            cmd=["python3", "scripts/fetch_wod.py"],
            run_if_exists=ROOT / "scripts/fetch_wod.py",
            tags=["fitness", "wod"],
        ),

        # ------------------------------------------------------------------
        # CFB — line tracking (daily during season)
        # ------------------------------------------------------------------
        Step(
            name="track_lines",
            cmd=["python3", "scripts/track_lines.py"],
            run_if_exists=ROOT / "scripts/track_lines.py",
            tags=["betting", "cfb", "lines"],
        ),

        # ------------------------------------------------------------------
        # CFB — news signals (Wed + Thu)
        # ------------------------------------------------------------------
        Step(
            name="track_news_signals",
            cmd=["python3", "scripts/track_news_signals.py"],
            run_if_exists=ROOT / "scripts/track_news_signals.py",
            tags=["betting", "cfb", "news"],
            run_on_days=[2, 3],  # Wednesday + Thursday
        ),

        # ------------------------------------------------------------------
        # CFB — ingest core CFBD data (games + final scores, lines, SP+).
        # Without this, cfbd.games keeps the schedule but never gets scores
        # for weeks played after the last manual run, which leaves points
        # null in /api/cfb/team-trends and the score/line marts stale.
        # Same days as the extended pipeline so Sat results land Sun/Mon.
        # --skip-advanced: advanced box scores make one CFBD call per game
        # on the whole schedule (~800, unplayed ones 400) -- too slow daily.
        # ------------------------------------------------------------------
        Step(
            name="cfbd_pipeline",
            cmd=["python3", "pipelines/cfbd_pipeline.py", "--year", "2026", "--skip-advanced"],
            run_if_exists=ROOT / "pipelines/cfbd_pipeline.py",
            tags=["betting", "cfb"],
            run_on_days=[0, 3, 4, 5, 6],  # Mon + Thu-Sun
        ),

        # ------------------------------------------------------------------
        # CFB — ingest extended CFBD data (per-game PPA, recruiting, etc.)
        # Runs Mon+Thu so live_strength mart stays current through the week
        # ------------------------------------------------------------------
        Step(
            name="cfbd_extended_pipeline",
            cmd=["python3", "pipelines/cfbd_extended_pipeline.py", "--year", "2026"],
            run_if_exists=ROOT / "pipelines/cfbd_extended_pipeline.py",
            tags=["betting", "cfb"],
            run_on_days=[0, 3, 4, 5, 6],  # Mon + Thu-Sun
        ),
        Step(
            name="mart_cfb_live_strength",
            cmd=["dbt", "run", "--profiles-dir", "dbt/profiles",
             "--project-dir", "dbt", "--select", "mart_cfb_live_strength"],
            run_if_exists=ROOT / "dbt/models/marts/mart_cfb_live_strength.sql",
            tags=["betting", "cfb"],
            run_on_days=[0, 3, 4, 5, 6],
        ),
        # ------------------------------------------------------------------
        # NBA / NHL — games + lines (ESPN) and team stats for the ATS models.
        # espn_odds --daily: last 3 days (finals + closing lines) and next
        # 2 days (current lines). Off-season runs are cheap no-ops.
        # MoneyPuck all_teams.csv is a big download, so NHL stats run Mon/Thu.
        # ------------------------------------------------------------------
        Step(
            name="espn_odds_nba_nhl",
            cmd=["python3", "pipelines/espn_odds_pipeline.py", "--daily"],
            run_if_exists=ROOT / "pipelines/espn_odds_pipeline.py",
            tags=["betting", "nba", "nhl"],
        ),
        Step(
            name="nba_stats_pipeline",
            cmd=["python3", "pipelines/nba_stats_pipeline.py"],
            run_if_exists=ROOT / "pipelines/nba_stats_pipeline.py",
            tags=["betting", "nba"],
        ),
        Step(
            name="nhl_stats_pipeline",
            cmd=["python3", "pipelines/nhl_stats_pipeline.py", "--goalies"],
            run_if_exists=ROOT / "pipelines/nhl_stats_pipeline.py",
            tags=["betting", "nhl"],
            run_on_days=[0, 3],  # Monday + Thursday
        ),
        # NBA / NHL picks, same flow as CFB: grade earlier days against the finals
        # and closing lines just loaded, write today's picks with the line captured
        # now (no validated rule yet: NO_BET plus the NBA paper totals test), load
        # into nba/nhl.live_picks, and push today's picks if there are any.
        # mart_nba_live_picks / mart_nhl_live_picks rebuild in the dbt step below.
        Step(
            name="nba_nhl_grade_picks",
            cmd=["python3", "scripts/nba_nhl_grade_picks.py"],
            run_if_exists=ROOT / "scripts/nba_nhl_grade_picks.py",
            tags=["betting", "nba", "nhl"],
        ),
        Step(
            name="nba_nhl_generate_picks",
            cmd=["python3", "scripts/nba_nhl_generate_picks.py"],
            run_if_exists=ROOT / "scripts/nba_nhl_generate_picks.py",
            tags=["betting", "nba", "nhl"],
        ),
        Step(
            name="nba_nhl_live_picks_pipeline",
            cmd=["python3", "pipelines/nba_nhl_live_picks_pipeline.py"],
            run_if_exists=ROOT / "pipelines/nba_nhl_live_picks_pipeline.py",
            tags=["betting", "nba", "nhl"],
        ),
        Step(
            name="notify_nba_nhl",
            cmd=["python3", "scripts/notify.py", "nba-nhl"],
            run_if_exists=ROOT / "scripts/notify.py",
            tags=["betting", "nba", "nhl", "notify"],
        ),
        # ------------------------------------------------------------------
        # CFB — grade picks (daily during season Thu-Mon when games played)
        # ------------------------------------------------------------------
        Step(
            name="grade_picks",
            cmd=["python3", "scripts/grade_picks.py"],
            run_if_exists=ROOT / "scripts/grade_picks.py",
            tags=["betting", "cfb"],
            run_on_days=[0, 3, 4, 5, 6],  # Mon + Thu-Sun
        ),
        # --------------------------------------------------------------
        # CFB — sync graded picks to DuckDB + refresh mart
        # ------------------------------------------------------------------
        Step(
            name="live_picks_pipeline",
            cmd=["python3", "pipelines/live_picks_pipeline.py"],
            run_if_exists=ROOT / "pipelines/live_picks_pipeline.py",
            tags=["betting", "cfb"],
            run_on_days=[0, 3, 4, 5, 6],  # Mon + Thu-Sun, after grade_picks
        ),
        Step(
            name="mart_live_picks",
            cmd=["dbt", "run", "--profiles-dir", "dbt/profiles",
                 "--project-dir", "dbt", "--select", "mart_live_picks"],
            run_if_exists=ROOT / "dbt/models/marts/mart_live_picks.sql",
            tags=["betting", "cfb"],
            run_on_days=[0, 3, 4, 5, 6],  # Mon + Thu-Sun, after live_picks_pipeline
        ),
        # --------------------------------------------------------------
        # CFB — picks (Mon-Wed to cover full weekly cycle)
        # ------------------------------------------------------------------
        Step(
            name="generate_picks",
            cmd=["python3", "scripts/generate_picks.py"],
            run_if_exists=ROOT / "scripts/generate_picks.py",
            tags=["betting", "cfb"],
            run_on_days=[0, 1, 2],  # Monday + Tuesday + Wednesday
        ),

        # ------------------------------------------------------------------
        # CFB — picks report (Thursday)
        # ------------------------------------------------------------------
        Step(
            name="generate_picks_report",
            cmd=["python3", "scripts/generate_picks_report.py"],
            run_if_exists=ROOT / "scripts/generate_picks_report.py",
            tags=["betting", "cfb"],
            run_on_days=[3],  # Thursday
        ),

        # ------------------------------------------------------------------
        # Shows — playlist artist cross-reference
        # ------------------------------------------------------------------
        Step(
            name="sync_playlist_artists",
            cmd=["python3", "scripts/sync_playlist_artists.py"],
            run_if_exists=ROOT / "scripts/sync_playlist_artists.py",
            tags=["shows", "spotify"],
        ),

        # ------------------------------------------------------------------
        # King Gizzard — kglw.net catalog + official YouTube channel.
        # Neither was scheduled before, so shows/recordings went stale.
        # --shows-only skips per-show links (kglw.net links endpoint is
        # broken server-side) and setlists (~150 rate-limited calls).
        # Must run before dbt so mart_kglw_youtube_matches and
        # mart_kglw_music_videos rebuild against fresh data.
        # ------------------------------------------------------------------
        Step(
            name="kglw",
            cmd=["python3", "pipelines/kglw_pipeline.py", "--shows-only"],
            run_if_exists=ROOT / "pipelines/kglw_pipeline.py",
            tags=["kglw", "music"],
        ),
        Step(
            name="kglw_youtube",
            cmd=["python3", "pipelines/kglw_youtube_pipeline.py"],
            run_if_exists=ROOT / "pipelines/kglw_youtube_pipeline.py",
            tags=["kglw", "music"],
        ),

        # ------------------------------------------------------------------
        # Film — Letterboxd diary (public RSS) + Plex watch history.
        # Must run before dbt so mart_film_watches rebuilds on fresh data.
        # Plex exits 0 with a notice until PLEX_URL / PLEX_TOKEN are set;
        # stg_plex__history is empty until then.
        # ------------------------------------------------------------------
        Step(
            name="letterboxd",
            cmd=["python3", "pipelines/letterboxd_pipeline.py"],
            run_if_exists=ROOT / "pipelines/letterboxd_pipeline.py",
            tags=["film", "pipelines"],
            timeout_s=300,
        ),
        Step(
            name="plex",
            cmd=["python3", "pipelines/plex_pipeline.py"],
            run_if_exists=ROOT / "pipelines/plex_pipeline.py",
            tags=["film", "pipelines"],
            timeout_s=600,
        ),

        # ------------------------------------------------------------------
        # News — Good News + Science headlines for the morning brief.
        # Must run before dbt so news_for_brief / brief_context_7d rebuild.
        # ------------------------------------------------------------------
        Step(
            name="news",
            cmd=["python3", "pipelines/news_pipeline.py"],
            run_if_exists=ROOT / "pipelines/news_pipeline.py",
            tags=["news", "brief", "pipelines"],
            timeout_s=300,
        ),

        # ------------------------------------------------------------------
        # Goals + dbt — always run, required
        # ------------------------------------------------------------------
        Step(
            name="sync_goal_progress",
            cmd=["python3", "scripts/sync_goal_progress.py"],
            run_if_exists=ROOT / "scripts/sync_goal_progress.py",
            required=True,
            tags=["dbt"],
        ),
        # Check-in RECAPs posted in Slack (the check-in channel and the packets' threads,
        # where voice-mode Claude posts them) → queued in recaps.jsonl like a website paste.
        # Needs SLACK_BOT_TOKEN + SLACK_CHECKIN_CHANNEL_ID; without them it says so and exits 0.
        Step(
            name="slack_recaps",
            cmd=["python3", "-m", "checkin.slack_recaps"],
            run_if_exists=ROOT / "checkin/slack_recaps.py",
            required=False,
            tags=["secretary", "checkin"],
            timeout_s=120,
        ),
        # Check-in RECAPs pasted on the website (data/checkin/recaps.jsonl): Done lines
        # → milestone_log.jsonl, New project / New critical person → *.proposed.yaml
        # (never active on their own). Files only; first, so secretary_config publishes them.
        Step(
            name="ingest_recap",
            cmd=["python3", "-m", "checkin.ingest_recap"],
            run_if_exists=ROOT / "checkin/ingest_recap.py",
            required=False,
            tags=["secretary", "checkin"],
        ),
        # Secretary: critical people, template dates and life projects (+ milestone
        # completions from milestone_log.jsonl) from data/secretary/
        # → secretary.* tables, read by dbt's int_events_tiered.
        Step(
            name="secretary_config",
            cmd=["python3", "-m", "secretary.config", "--publish"],
            run_if_exists=ROOT / "secretary/config.py",
            required=False,
            tags=["secretary"],
        ),
        # Seeds (NBA / NHL team crosswalks, odds provider priorities) are small
        # CSVs in dbt/seeds; reload them so a seed edit reaches the staging views.
        # Mirror the instance's plug pages and dbt models into place (scripts/link_instance.py), so dbt
        # builds the current plugs' models. Plug ingest steps run just before this one.
        Step(
            name="link_instance",
            cmd=["python3", "scripts/link_instance.py", "--strict"],
            tags=["dbt"],
        ),
        Step(
            name="dbt_seed",
            cmd=["dbt", "seed", "--profiles-dir", "dbt/profiles", "--project-dir", "dbt"],
            required=True,
            tags=["dbt"],
        ),
        Step(
            name="dbt",
            cmd=dbt_cmd,
            required=True,
            tags=["dbt"],
        ),
        # Secretary heads-ups: apply website done/dismiss clicks, add each event's
        # current milestone from int_events_tiered (just rebuilt), pick today's
        # (nag limit) → secretary.headsups. Before the brief and the packet, which
        # read today's picks. Idempotent, so a rerun doesn't double-count.
        Step(
            name="secretary_headsups",
            cmd=["python3", "-m", "secretary.headsups", "--refresh"],
            run_if_exists=ROOT / "secretary/headsups.py",
            required=False,
            tags=["secretary"],
        ),
        # Film scene catalog: suggest a scene for each newly watched film
        # (one Claude call per film, within the shared AI budget), render the
        # GIF of every approved film that has none, then mirror
        # data/film/scene_catalog.jsonl into film.scene_catalog. The load runs
        # every day so approvals made through the API reach the warehouse.
        Step(
            name="film_suggest_scenes",
            cmd=["python3", "scripts/film_suggest_scenes.py"],
            run_if_exists=ROOT / "scripts/film_suggest_scenes.py",
            tags=["film", "ai"],
            timeout_s=600,
        ),
        Step(
            name="film_gif_render",
            cmd=["python3", "scripts/film_gif_render.py"],
            run_if_exists=ROOT / "scripts/film_gif_render.py",
            tags=["film"],
            timeout_s=900,
        ),
        Step(
            name="film_catalog",
            cmd=["python3", "pipelines/film_catalog_pipeline.py"],
            run_if_exists=ROOT / "pipelines/film_catalog_pipeline.py",
            tags=["film"],
            timeout_s=300,
        ),
        Step(
            name="load_goals",
            cmd=["python3", "scripts/load_goals.py"],
            run_if_exists=ROOT / "scripts/load_goals.py",
            tags=["dbt"],
        ),
        Step(
            name="load_goal_progress",
            cmd=["python3", "scripts/load_goal_progress.py"],
            run_if_exists=ROOT / "scripts/load_goal_progress.py",
            tags=["dbt"],
        ),
        Step(
            name="openclaw_generation",
            cmd=None,
            run_fn=run_openclaw_tier1,
            required=False,
            tags=["ai"],
        ),
        Step(
            name="freshness_check",
            cmd=["python3", "scripts/freshness_check.py"],
            run_if_exists=ROOT / "scripts/freshness_check.py",
            required=False,
            tags=["infra"],
        ),
        Step(
            name="backup_duckdb",
            cmd=["python3", "scripts/backup_duckdb.py", "--retention", "7"],
            run_if_exists=ROOT / "scripts/backup_duckdb.py",
            required=False,
            tags=["infra"],
        ),

        # ------------------------------------------------------------------
        # Morning brief — deliberately the last step. Reads brief_context_7d
        # (rebuilt by dbt above), writes and evaluates the newspaper edition
        # (up to 2 revisions, shared $5/month AI budget), saves
        # data/brief/<date>.json + .md, records featured news in
        # brief.featured_news (the API is still stopped, so the write lock is
        # free). Printing is the 5:00am com.ons.print-brief job on weekdays;
        # --print here only prints if this sync ends after 5:00 (a late or
        # rerun sync), and never twice. Not required: exit 2
        # (needs_review) or any failure shows in health.txt and nothing else
        # is affected. Skips itself if today's edition is already published.
        # ------------------------------------------------------------------
        Step(
            name="morning_brief",
            # -u: unbuffered, so the step log keeps the progress lines even if
            # the step is stopped (on 2026-11-22 a stalled API call left it empty).
            cmd=["python3", "-u", "-m", "agents.morning_brief.run", "--print"],
            run_if_exists=ROOT / "agents/morning_brief/run.py",
            required=False,
            tags=["brief", "ai"],
            timeout_s=900,   # above run.py's 480s revision deadline + one slow attempt
            run_after_abort=True,   # a stale-data paper beats no paper; context.py warns when stale
        ),

        # ------------------------------------------------------------------
        # Check-in packet: rebuild data/checkin/<date>.md (priorities, last
        # 7 days, habits, today's brief, ONS build status, talking points;
        # no LLM call, warehouse read-only) and post it to the private Slack
        # channel. Last, so it sees the brief written just above. Cadence
        # from ONS_CHECKIN_CADENCE (daily / weekdays / weekly:<day>). Not
        # required: a failed post shows in health.txt and nothing else.
        # ------------------------------------------------------------------
        Step(
            name="checkin_packet",
            cmd=["python3", "-u", "-m", "checkin.post_slack", "--rebuild"],
            run_if_exists=ROOT / "checkin/post_slack.py",
            run_on_days=CHECKIN_DAYS,
            required=False,
            tags=["checkin"],
            timeout_s=120,
            run_after_abort=True,   # still posts; the failure itself is in health.txt
        ),
    ]


# ---------------------------------------------------------------------------
# Health summary
# ---------------------------------------------------------------------------

def write_health_summary(
    results:    list[dict],
    today:      str,
    year:       int,
    log_dir:    Path,
    total_s:    float,
    aborted_at: str | None,
) -> Path:
    """
    Write two artefacts:
      data/daily/<date>/summary.json   — machine-readable full results
      data/daily/<date>/health.txt     — human-readable at-a-glance summary
    """
    ok      = [r for r in results if r["status"] == "ok"]
    skipped = [r for r in results if r["status"] == "skipped"]
    failed  = [r for r in results if r["status"] == "failed"]

    # ── JSON ─────────────────────────────────────────────────────────────────
    summary = {
        "date":        today,
        "year":        year,
        "total_s":     round(total_s, 2),
        "aborted_at":  aborted_at,
        "counts": {
            "ok":      len(ok),
            "skipped": len(skipped),
            "failed":  len(failed),
            "total":   len(results),
        },
        "steps": results,
    }
    summary_path = log_dir / "summary.json"
    summary_path.write_text(json.dumps(summary, indent=2))

    # ── Health text ───────────────────────────────────────────────────────────
    lines = [
        f"ONS Daily Sync — {today}",
        f"Duration: {total_s:.1f}s",
        f"",
        f"  ✓  {len(ok):2d} ok",
        f"  ⏭  {len(skipped):2d} skipped",
        f"  ✗  {len(failed):2d} failed",
    ]

    if aborted_at:
        lines += ["", f"  ⛔ ABORTED at required step: {aborted_at}"]

    if ok:
        lines += ["", "OK:"]
        for r in ok:
            dur = f"{r.get('duration_s', 0):.1f}s"
            lines.append(f"  ✓  {r['name']:<30} {dur:>7}")

    if skipped:
        lines += ["", "Skipped:"]
        for r in skipped:
            reason = r.get("reason", "")
            lines.append(f"  ⏭  {r['name']:<30} {reason}")

    if failed:
        lines += ["", "Failed:"]
        for r in failed:
            lines.append(f"  ✗  {r['name']}")
            tail = r.get("stderr_tail") or []
            for line in tail[-3:]:
                lines.append(f"       {line}")
            lines.append(f"     → {r.get('log', '')}")

    lines += ["", f"Logs: {log_dir}"]
    health_path = log_dir / "health.txt"
    health_path.write_text("\n".join(lines) + "\n")

    return health_path


# ---------------------------------------------------------------------------
# Dead-man's switch (healthchecks.io)
# ---------------------------------------------------------------------------

def _hc_ping(suffix: str = "", body: str = "") -> None:
    """
    Ping HEALTHCHECK_SYNC_URL (+ "/start" or "/fail"). If the 4am sync never
    runs — Mac asleep, launchd job broken — no ping arrives and healthchecks.io
    alerts. Never raises.
    """
    url = os.getenv("HEALTHCHECK_SYNC_URL", "").strip()
    if not url:
        return
    try:
        import urllib.request
        req = urllib.request.Request(url.rstrip("/") + suffix, data=body.encode()[:100_000],
                                     method="POST")
        urllib.request.urlopen(req, timeout=10).close()
    except Exception:
        pass


# ---------------------------------------------------------------------------
# Main
# ---------------------------------------------------------------------------

def main() -> int:
    p = argparse.ArgumentParser(description="Operating Narcisystem daily sync.")
    p.add_argument("--year", type=int, default=YEAR)
    p.add_argument("--skip", nargs="+", default=[], metavar="STEP",
                   help="Step names or tags to skip")
    p.add_argument("--only", nargs="+", default=[], metavar="STEP",
                   help="Run only these steps (by name or tag)")
    args = p.parse_args()

    today      = datetime.now().strftime("%Y-%m-%d")
    log_dir    = ROOT / "data" / "daily" / today
    log_dir.mkdir(parents=True, exist_ok=True)

    all_steps  = build_steps(args.year)
    # Plugs from the instance folder (instance.yaml → plugs) join by phase; see scripts/plug_steps.py.
    from api.instance import load_instance
    from api.plugs import load_plugs
    from plug_steps import merge_plug_steps
    all_steps  = merge_plug_steps(all_steps, *load_plugs(load_instance()))

    # Filter
    if args.only:
        only_set = set(args.only)
        steps = [s for s in all_steps
                 if s.name in only_set or bool(only_set & set(s.tags))]
    else:
        steps = all_steps

    if args.skip:
        skip_set = set(args.skip)
        steps = [s for s in steps
                 if s.name not in skip_set and not (skip_set & set(s.tags))]

    print(f"Operating Narcisystem — {today}")
    print(f"Running {len(steps)} steps  (year={args.year})\n")
    _hc_ping("/start")

    sync_start   = datetime.now()
    results      = []
    aborted_at   = None


    for step in steps:
        # If a required step already failed, skip all remaining steps
        if aborted_at and not step.run_after_abort:
            results.append({
                "name":     step.name,
                "status":   "skipped",
                "reason":   f"skipped — run aborted at required step '{aborted_at}'",
                "required": step.required,
            })
            continue

        print(f"  → {step.name:<28}", end=" ", flush=True)
        res = run_step(step, log_dir=log_dir)
        results.append(res)

        status = res["status"]
        dur    = f"({res.get('duration_s', 0):.1f}s)" if "duration_s" in res else ""

        if status == "ok":
            print(f"✓  {dur}")
        elif status == "skipped":
            print(f"⏭  {res.get('reason', '')}")
        else:
            print(f"✗  {dur}  →  {res.get('log', '')}")
            if res.get("stderr_tail"):
                for line in res["stderr_tail"][-2:]:
                    print(f"              {line}")
            # Required step failed — mark abort, remaining steps will be skipped
            if step.required:
                aborted_at = step.name
                print(f"\n  ⛔ Required step '{step.name}' failed — aborting.\n")

    _reload_api()

    total_s = (datetime.now() - sync_start).total_seconds()

    # Write health summary
    health_path = write_health_summary(
        results, today, args.year, log_dir, total_s, aborted_at
    )

    # Console summary
    ok      = [r for r in results if r["status"] == "ok"]
    skipped = [r for r in results if r["status"] == "skipped"]
    failed  = [r for r in results if r["status"] == "failed"]

    print(f"\n{'='*52}")
    print(f"  ✓ {len(ok):2d} ok   ⏭ {len(skipped):2d} skipped   ✗ {len(failed):2d} failed"
          f"   {total_s:.1f}s total")
    if failed:
        for r in failed:
            req = " [required]" if r.get("required") else ""
            print(f"    ✗ {r['name']}{req}")
    if aborted_at:
        print(f"    ⛔ Aborted at: {aborted_at}")
    print(f"\n  Health summary: {health_path}")
    print(f"{'='*52}\n")

    try:
        _health_text = health_path.read_text()
    except OSError:
        _health_text = ""
    # Red only if the sync aborted; individual step failures are reported
    # by freshness_check (2+ in a row) and the ntfy summary, not here.
    _hc_ping("/fail" if aborted_at else "", _health_text)

    # ── Push notification ────────────────────────────────────
    _notify_script = ROOT / "scripts" / "notify.py"
    if _notify_script.exists():
        import subprocess as _sp
        if aborted_at or failed:
            _step = aborted_at or (failed[0]["name"] if failed else "unknown")
            _sp.run(
                ["python3", "scripts/notify.py", "sync-fail",
                 "--step", _step],
                cwd=str(ROOT), capture_output=True
            )
        else:
            _sp.run(
                ["python3", "scripts/notify.py", "sync-ok"],
                cwd=str(ROOT), capture_output=True
            )

    return 1 if (aborted_at or failed) else 0


if __name__ == "__main__":
    raise SystemExit(main())
