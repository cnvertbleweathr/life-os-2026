"""Progeny is a private plug (~/ons-instance/plugs/progeny); the engine keeps no trace of it."""
from __future__ import annotations

import subprocess
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


def test_engine_has_no_progeny():
    out = subprocess.run(
        ["git", "grep", "-il", "progeny", "--", ".", ":!docs", ":!*.md", ":!.gitignore",
         ":!tests/test_no_progeny_in_engine.py"],
        cwd=ROOT, capture_output=True, text=True,
    ).stdout.split()
    assert out == [], out
