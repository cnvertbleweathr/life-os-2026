"""No tracked code, config or test names the owner's home folder; paths come from the repo root, ONS_ROOT,
ONS_DATA_DIR or ONS_INSTANCE_DIR. Docs (*.md, docs/) may still mention the Mac mini's layout."""
from __future__ import annotations

import subprocess
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


OWNER_HOME = "/Users/" + "kg"   # split so this file doesn't match itself


def test_no_owner_home_paths_in_code():
    out = subprocess.run(["git", "grep", "-n", OWNER_HOME, "--", ":!*.md", ":!docs", ":!uv.lock"],
                         cwd=ROOT, capture_output=True, text=True).stdout
    assert out == "", out


def test_dbt_paths_come_from_env():
    for rel in ("dbt/profiles.yml", "dbt/profiles/profiles.yml"):
        text = (ROOT / rel).read_text()
        assert "env_var('ONS_DUCKDB_PATH'" in text and "env_var('ONS_ROOT'" in text, rel
    assert "env_var('ONS_ROOT'" in (ROOT / "dbt/dbt_project.yml").read_text()


def test_daily_sync_exports_ons_root():
    assert 'os.environ.setdefault("ONS_ROOT", str(ROOT))' in (ROOT / "scripts/daily_sync.py").read_text()
