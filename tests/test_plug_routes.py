"""The API mounts plug routers from the instance; domains and teams come from instance.yaml."""
from __future__ import annotations

import importlib
import shutil
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from api import instance as inst_mod

FIXTURE = Path(__file__).parent / "fixtures" / "instance"


def _app(monkeypatch, tmp_path, instance_dir: Path):
    monkeypatch.setenv("ONS_INSTANCE_DIR", str(instance_dir))
    monkeypatch.setenv("ONS_DATA_DIR", str(tmp_path / "data"))
    inst_mod.load_instance.cache_clear()
    import api.main
    return importlib.reload(api.main).app


@pytest.fixture(autouse=True)
def _reset():
    yield
    inst_mod.load_instance.cache_clear()


def test_hello_route_is_mounted(monkeypatch, tmp_path):
    client = TestClient(_app(monkeypatch, tmp_path, FIXTURE))
    r = client.get("/api/hello/")
    assert r.status_code == 200
    assert r.json() == {"hello": "plug"}


def test_api_starts_with_a_broken_plug(monkeypatch, tmp_path):
    inst = tmp_path / "inst"
    shutil.copytree(FIXTURE, inst)
    (inst / "instance.yaml").write_text("plugs: [hello, broken]\n")
    (inst / "plugs" / "broken").mkdir()
    (inst / "plugs" / "broken" / "plug.yaml").write_text("name: broken\napi: {router: api/router.py, prefix: /api/broken}\n")
    client = TestClient(_app(monkeypatch, tmp_path, inst))
    assert client.get("/api/hello/").status_code == 200
    problems = client.get("/api/health").json()["plug_problems"]
    assert problems[0]["name"] == "broken"


def test_cors_origins_come_from_instance(monkeypatch, tmp_path):
    client = TestClient(_app(monkeypatch, tmp_path, FIXTURE))
    pre = {"Access-Control-Request-Method": "GET"}
    ok = client.options("/api/health", headers={**pre, "Origin": "https://example.test"})
    assert ok.headers.get("access-control-allow-origin") == "https://example.test"
    no = client.options("/api/health", headers={**pre, "Origin": "https://narcisystem.com"})
    assert no.headers.get("access-control-allow-origin") is None


def test_no_instance_api_starts(monkeypatch, tmp_path):
    client = TestClient(_app(monkeypatch, tmp_path, tmp_path / "missing"))
    r = client.get("/api/health")
    assert r.status_code == 200
    assert r.json()["plug_problems"] == []


def test_my_teams_come_from_instance(monkeypatch):
    monkeypatch.setenv("ONS_INSTANCE_DIR", str(FIXTURE))
    inst_mod.load_instance.cache_clear()
    from api.espn import my_teams
    assert my_teams()[0].league == "nba"
    assert my_teams()[0].name == "Orlando Magic"


def test_plug_router_imports_its_own_package(monkeypatch, tmp_path):
    client = TestClient(_app(monkeypatch, tmp_path, FIXTURE))
    assert client.get("/api/hello/greeting").json() == {"greeting": "hi"}
