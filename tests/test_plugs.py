"""Plug manifests: read in instance.yaml order; a bad plug is a PlugProblem, never an exception."""
from __future__ import annotations

import dataclasses
import shutil
from pathlib import Path

from api.instance import DEFAULT, Instance
from api.plugs import PlugProblem, load_plugs

FIXTURE = Path(__file__).parent / "fixtures" / "instance"


def _instance(path: Path, plugs: tuple[str, ...]) -> Instance:
    return dataclasses.replace(DEFAULT, path=path, plugs=plugs)


def _with_hello(tmp_path: Path) -> Path:
    shutil.copytree(FIXTURE / "plugs" / "hello", tmp_path / "plugs" / "hello")
    return tmp_path


def _write_plug(root: Path, name: str, text: str) -> None:
    d = root / "plugs" / name
    d.mkdir(parents=True)
    (d / "plug.yaml").write_text(text)


def test_hello_plug_loads():
    plugs, problems = load_plugs(_instance(FIXTURE, ("hello",)))
    assert problems == []
    assert len(plugs) == 1
    p = plugs[0]
    assert p.prefix == "/api/hello"
    assert p.steps[0].phase == "after_dbt"
    assert p.nav[0].section == "Play"
    assert p.router == FIXTURE / "plugs" / "hello" / "api" / "router.py"


def test_no_instance_no_plugs():
    assert load_plugs(DEFAULT) == ([], [])


def test_broken_manifest_is_skipped_with_reason(tmp_path):
    root = _with_hello(tmp_path)
    _write_plug(root, "broken", "name: [unclosed")
    plugs, problems = load_plugs(_instance(root, ("hello", "broken")))
    assert [p.name for p in plugs] == ["hello"]
    assert len(problems) == 1
    assert isinstance(problems[0], PlugProblem)
    assert problems[0].name == "broken"
    assert "plug.yaml" in str(problems[0].file)


def test_enabled_but_missing_plug_is_a_problem(tmp_path):
    plugs, problems = load_plugs(_instance(tmp_path, ("ghost",)))
    assert plugs == []
    assert "not found" in problems[0].reason


def test_unknown_phase_is_a_problem(tmp_path):
    _write_plug(tmp_path, "odd", "name: odd\nsteps:\n  - {name: s, cmd: [true], phase: whenever}\n")
    plugs, problems = load_plugs(_instance(tmp_path, ("odd",)))
    assert plugs == []
    assert "whenever" in problems[0].reason


def test_path_escape_is_a_problem(tmp_path):
    _write_plug(tmp_path, "evil", "name: evil\napi: {router: ../../evil.py, prefix: /api/evil}\n")
    plugs, problems = load_plugs(_instance(tmp_path, ("evil",)))
    assert plugs == []
    assert "outside" in problems[0].reason
