"""The instance: one owner's config, kept outside the public repo.

ONS_INSTANCE_DIR points at it (default ~/ons-instance). Its instance.yaml names the site, its domains, the
followed teams, the enabled plugs and the AI provider. No instance is a supported state: everything falls back
to DEFAULT, so the engine builds, syncs and serves on its own.
"""
from __future__ import annotations

import dataclasses
import logging
import os
from dataclasses import dataclass
from functools import cache
from pathlib import Path

import yaml

log = logging.getLogger(__name__)


@dataclass(frozen=True)
class Team:
    league: str
    name: str  # must match ESPN's displayName (case-insensitive)


@dataclass(frozen=True)
class Instance:
    site_name: str
    site_domains: tuple[str, ...]
    github_url: str
    timezone: str
    teams: tuple[Team, ...]
    plugs: tuple[str, ...]
    ai_provider: str | None
    path: Path | None


DEFAULT = Instance(
    site_name="ONS",
    site_domains=(),
    github_url="https://github.com/cnvertbleweathr/ons",
    timezone="America/New_York",
    teams=(),
    plugs=(),
    ai_provider=None,
    path=None,
)

_KEYS = {"site_name", "site_domains", "github_url", "timezone", "teams", "plugs", "ai_provider"}


def instance_dir() -> Path | None:
    raw = os.getenv("ONS_INSTANCE_DIR")
    path = Path(raw).expanduser() if raw else Path.home() / "ons-instance"
    return path if path.is_dir() else None


@cache
def load_instance() -> Instance:
    path = instance_dir()
    if path is None:
        return DEFAULT
    cfg_file = path / "instance.yaml"
    raw = yaml.safe_load(cfg_file.read_text()) if cfg_file.exists() else None
    if not raw:
        log.warning("instance at %s has no instance.yaml settings; using defaults", path)
        return dataclasses.replace(DEFAULT, path=path)
    for key in sorted(set(raw) - _KEYS):
        log.warning("instance.yaml: unknown key %r ignored", key)
    return Instance(
        site_name=raw.get("site_name", DEFAULT.site_name),
        site_domains=tuple(raw.get("site_domains") or ()),
        github_url=raw.get("github_url", DEFAULT.github_url),
        timezone=raw.get("timezone", DEFAULT.timezone),
        teams=tuple(Team(league=t["league"], name=t["name"]) for t in raw.get("teams") or ()),
        plugs=tuple(raw.get("plugs") or ()),
        ai_provider=raw.get("ai_provider"),
        path=path,
    )
