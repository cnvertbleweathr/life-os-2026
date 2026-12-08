"""A plug's brief context model reaches main_marts.brief_context_7d.

Builds on a copy of a real warehouse (brief_context_7d reads strava.activities directly, so an empty one won't
do) and a copy of the dbt project, so nothing in the repo or the warehouse changes. Skips where no warehouse is
built (CI)."""
from __future__ import annotations

import dataclasses
import os
import shutil
import subprocess
import sys
from pathlib import Path

import duckdb
import pytest

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "scripts"))

from link_instance import link  # noqa: E402

from api.instance import DEFAULT  # noqa: E402
from api.plugs import load_plugs  # noqa: E402

FIXTURE = Path(__file__).parent / "fixtures" / "instance"
WAREHOUSE = Path(os.getenv("ONS_TEST_WAREHOUSE", ROOT / "data" / "warehouse" / "ons.duckdb"))
DBT = shutil.which("dbt") or str(Path(sys.executable).parent / "dbt")


@pytest.mark.skipif(not WAREHOUSE.exists() or not Path(DBT).exists(), reason="needs a built warehouse and dbt")
def test_plug_context_rows_reach_the_brief(tmp_path):
    root = tmp_path / "repo"
    shutil.copytree(ROOT / "dbt", root / "dbt", ignore=shutil.ignore_patterns("target", "logs", "plugs"))
    (root / "web/lib").mkdir(parents=True)
    db = tmp_path / "ons.duckdb"
    shutil.copy2(WAREHOUSE, db)
    (tmp_path / "profiles").mkdir()
    (tmp_path / "profiles/profiles.yml").write_text(
        f"ons:\n  target: dev\n  outputs:\n    dev:\n      type: duckdb\n      path: '{db}'\n      threads: 1\n")

    inst = dataclasses.replace(DEFAULT, path=FIXTURE, plugs=("hello",))
    link(root, inst, load_plugs(inst)[0])

    proc = subprocess.run([DBT, "run", "--select", "brief_ctx_hello", "brief_ctx_cfb", "brief_ctx_team_games",
                           "brief_context_7d", "--profiles-dir", str(tmp_path / "profiles"), "--project-dir", "."],
                          cwd=root / "dbt", capture_output=True, text=True,
                          env={"PATH": "/usr/bin:/bin", "ONS_DATA_DIR": str(WAREHOUSE.parents[1]), "HOME": str(tmp_path)})
    assert proc.returncode == 0, proc.stdout[-3000:]
    with duckdb.connect(str(db), read_only=True) as con:
        rows = con.execute("select ref from main_marts.brief_context_7d where domain = 'hello'").fetchall()
    assert rows == [("hello:1",)]


@pytest.mark.skipif(not Path(DBT).exists(), reason="needs dbt")
def test_dbt_parses_before_link_instance_has_run(tmp_path):
    """A fresh checkout (or a dbt step that runs before link_instance) has no dbt/macros/plugs/."""
    shutil.copytree(ROOT / "dbt", tmp_path / "dbt", ignore=shutil.ignore_patterns("target", "logs", "plugs"))
    assert not (tmp_path / "dbt/macros/plugs").exists()
    proc = subprocess.run([DBT, "parse", "--profiles-dir", "profiles", "--project-dir", "."], cwd=tmp_path / "dbt",
                          capture_output=True, text=True, env={"PATH": "/usr/bin:/bin", "HOME": str(tmp_path)})
    assert proc.returncode == 0, proc.stdout[-2000:]
