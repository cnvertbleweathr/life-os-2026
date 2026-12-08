"""instance.yaml: the owner's config, read from ONS_INSTANCE_DIR. No instance is a supported state."""
from __future__ import annotations

import dataclasses
import logging
from pathlib import Path

import pytest

from api import instance as inst_mod

FIXTURE = Path(__file__).parent / "fixtures" / "instance"


@pytest.fixture(autouse=True)
def _fresh_cache():
    inst_mod.load_instance.cache_clear()
    yield
    inst_mod.load_instance.cache_clear()


def test_no_instance_means_defaults(monkeypatch, tmp_path):
    monkeypatch.setenv("ONS_INSTANCE_DIR", str(tmp_path / "missing"))
    assert inst_mod.instance_dir() is None
    assert inst_mod.load_instance() == inst_mod.DEFAULT


def test_fixture_instance_loads(monkeypatch):
    monkeypatch.setenv("ONS_INSTANCE_DIR", str(FIXTURE))
    inst = inst_mod.load_instance()
    assert inst.site_name == "Test ONS"
    assert inst.site_domains == ("https://example.test",)
    assert inst.plugs == ("hello",)
    assert inst.teams[0].league == "nba"
    assert inst.path == FIXTURE


def test_empty_instance_yaml_means_defaults(monkeypatch, tmp_path):
    (tmp_path / "instance.yaml").write_text("")
    monkeypatch.setenv("ONS_INSTANCE_DIR", str(tmp_path))
    assert inst_mod.load_instance() == dataclasses.replace(inst_mod.DEFAULT, path=tmp_path)


def test_unknown_key_warns(monkeypatch, tmp_path, caplog):
    (tmp_path / "instance.yaml").write_text("site_name: X\nfavourite_colour: red\n")
    monkeypatch.setenv("ONS_INSTANCE_DIR", str(tmp_path))
    with caplog.at_level(logging.WARNING):
        assert inst_mod.load_instance().site_name == "X"
    assert "unknown key" in caplog.text and "favourite_colour" in caplog.text
