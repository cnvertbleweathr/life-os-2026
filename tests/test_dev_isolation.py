"""A dev API must never open the production warehouse.

Even a read-only DuckDB connection takes a lock that stops the 4am sync from opening the warehouse for
writing. On 2026-12-03 an orphaned dev API (scripts/dev.sh, :8001) held that lock for three nights: no sync,
no morning paper. Dev servers read their own copy in .dev-data/ instead.
"""
from __future__ import annotations

from pathlib import Path

from api import store

PROD = store.ROOT / "data" / "warehouse" / "ons.duckdb"


def test_production_reads_the_real_warehouse(monkeypatch):
    monkeypatch.delenv("ONS_DEV", raising=False)
    monkeypatch.delenv("ONS_DUCKDB_PATH", raising=False)
    assert store.warehouse_path() == PROD


def test_dev_reads_its_own_copy_never_the_real_warehouse(monkeypatch):
    monkeypatch.setenv("ONS_DEV", "1")
    monkeypatch.delenv("ONS_DUCKDB_PATH", raising=False)
    assert store.warehouse_path() == store.DEV_DATA_DIR / "warehouse" / "ons.duckdb"
    assert store.warehouse_path() != PROD


def test_an_explicit_path_wins(monkeypatch, tmp_path):
    monkeypatch.setenv("ONS_DEV", "1")
    monkeypatch.setenv("ONS_DUCKDB_PATH", str(tmp_path / "x.duckdb"))
    assert store.warehouse_path() == Path(tmp_path / "x.duckdb")


def test_the_api_opens_the_path_warehouse_path_picks():
    src = (store.ROOT / "api" / "main.py").read_text()
    assert "warehouse_path()" in src
    assert '"data" / "warehouse" / "ons.duckdb"' not in src
