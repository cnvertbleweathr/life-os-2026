"""launchd plists are templates ({{ROOT}}, {{HOME}}, {{INSTANCE}}); rendered for this Mac they equal what's installed,
plus ONS_INSTANCE_DIR."""
from __future__ import annotations

import plistlib
import sys
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "scripts"))

from install_launchd import render  # noqa: E402

TEMPLATES = sorted((ROOT / "launchd").glob("*.plist.tmpl"))
AGENTS = Path.home() / "Library" / "LaunchAgents"
_API = AGENTS / "com.ons.fastapi.plist"
# The checkout launchd runs (may differ from this one, e.g. a worktree): read from the installed API job.
_LIVE_ROOT = Path(plistlib.loads(_API.read_bytes())["WorkingDirectory"]) if _API.exists() else ROOT
OWNER = dict(root=_LIVE_ROOT, home=Path.home(), instance=Path.home() / "ons-instance")


def test_there_are_templates():
    assert len(TEMPLATES) == 6
    assert not list((ROOT / "launchd").glob("*.plist"))


def test_render_replaces_every_placeholder(tmp_path):
    t = ROOT / "launchd" / "com.ons.fastapi.plist.tmpl"
    out = render(t.read_text(), root=tmp_path / "r", home=tmp_path / "h", instance=tmp_path / "i")
    assert "{{" not in out
    plist = plistlib.loads(out.encode())
    assert plist["ProgramArguments"][0] == str(tmp_path / "r" / ".venv/bin/uvicorn")
    assert plist["EnvironmentVariables"]["ONS_INSTANCE_DIR"] == str(tmp_path / "i")


@pytest.mark.parametrize("template", TEMPLATES, ids=lambda p: p.name)
def test_rendered_owner_plists_match_installed(template):
    installed = AGENTS / template.name.removesuffix(".tmpl")
    if not installed.exists():
        pytest.skip(f"{installed.name} is not installed here")
    rendered = plistlib.loads(render(template.read_text(), **OWNER).encode())
    assert rendered["EnvironmentVariables"]["ONS_INSTANCE_DIR"] == str(OWNER["instance"])
    # Since the phase 1 deploy (2026-12-07) the installed jobs are rendered from these templates.
    assert rendered == plistlib.loads(installed.read_bytes())


def test_no_owner_path_left_in_templates():
    for t in TEMPLATES:
        assert str(Path.home()) not in t.read_text(), t.name   # the owner home on this Mac
