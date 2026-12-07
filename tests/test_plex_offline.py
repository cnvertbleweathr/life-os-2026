"""The Plex server is switched off from time to time. When it can't be reached the pipeline exits 75
(daily_sync shows a skip with the reason) and writes nothing; plays load on the next run it is on,
because plex.history is incremental. A server that answers with an error (bad token) still fails."""
from __future__ import annotations

import socket

import pytest

from pipelines import plex_pipeline


def _closed_port() -> int:
    s = socket.socket(); s.bind(("127.0.0.1", 0)); port = s.getsockname()[1]; s.close()
    return port


@pytest.fixture
def env(monkeypatch, tmp_path):
    monkeypatch.setenv("ONS_DUCKDB_PATH", str(tmp_path / "ons.duckdb"))
    monkeypatch.setenv("DLT_DATA_DIR", str(tmp_path / "dlt"))
    monkeypatch.setenv("PLEX_TOKEN", "t")
    monkeypatch.setattr("sys.argv", ["plex_pipeline.py"])
    return tmp_path


def test_an_unreachable_server_is_a_skip_not_a_failure(env, monkeypatch, capsys):
    monkeypatch.setenv("PLEX_URL", f"http://127.0.0.1:{_closed_port()}")
    assert plex_pipeline.main() == 75
    assert capsys.readouterr().out.strip().splitlines()[-1].startswith("Plex server offline")
    assert not (env / "ons.duckdb").exists()
