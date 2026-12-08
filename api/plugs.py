"""Plugs: features that load from the instance folder (<instance>/plugs/<name>/plug.yaml).

load_plugs reads the enabled plugs in instance.yaml order. A plug that can't be used (missing folder, bad YAML,
unknown phase, a path that leaves its folder…) becomes a PlugProblem naming the file and the reason; it never
raises, so one bad plug can't take down the API or the sync.
"""
from __future__ import annotations

from dataclasses import dataclass
from pathlib import Path

import yaml

from api.instance import Instance

PHASES = ("ingest", "after_dbt", "outputs")


@dataclass(frozen=True)
class NavEntry:
    href: str
    label: str
    icon: str
    area: str | None
    section: str | None
    section_before: str | None


@dataclass(frozen=True)
class StepSpec:
    name: str
    cmd: tuple[str, ...]
    phase: str
    tags: tuple[str, ...]
    run_on_days: tuple[int, ...] | None
    timeout_s: int
    required: bool


@dataclass(frozen=True)
class Plug:
    name: str
    path: Path
    router: Path | None
    prefix: str | None
    owner_only: bool
    pages: tuple[str, ...]
    nav: tuple[NavEntry, ...]
    steps: tuple[StepSpec, ...]
    dbt_models: Path | None
    dbt_seeds: Path | None
    brief_context_model: str | None
    env: tuple[str, ...]


@dataclass(frozen=True)
class PlugProblem:
    name: str
    file: Path
    reason: str


class _Invalid(Exception):
    pass


def _inside(folder: Path, rel: str | None) -> Path | None:
    if rel is None:
        return None
    path = (folder / rel).resolve()
    if not path.is_relative_to(folder.resolve()):
        raise _Invalid(f"{rel!r} is outside the plug folder")
    return path


def _parse(name: str, folder: Path, raw: dict) -> Plug:
    if not isinstance(raw, dict):
        raise _Invalid("plug.yaml is not a mapping")
    if raw.get("name") != name:
        raise _Invalid(f"name {raw.get('name')!r} does not match its folder {name!r}")

    api = raw.get("api") or {}
    prefix = api.get("prefix")
    if api.get("router") and not (isinstance(prefix, str) and prefix.startswith("/api/")):
        raise _Invalid(f"api.prefix must start with /api/ (got {prefix!r})")

    web = raw.get("web") or {}
    pages = tuple(web.get("pages") or ())
    for page in pages:
        _inside(folder / "web" / "pages", page)
    nav = tuple(
        NavEntry(href=n["href"], label=n["label"], icon=n.get("icon", ""), area=n.get("area"),
                 section=n.get("section"), section_before=n.get("section_before"))
        for n in web.get("nav") or ()
    )

    steps = []
    for s in raw.get("steps") or ():
        phase = s.get("phase", "ingest")
        if phase not in PHASES:
            raise _Invalid(f"step {s.get('name')!r}: unknown phase {phase!r} (use one of {', '.join(PHASES)})")
        days = s.get("run_on_days")
        steps.append(StepSpec(name=s["name"], cmd=tuple(str(c) for c in s["cmd"]), phase=phase,
                              tags=tuple(s.get("tags") or ()), run_on_days=tuple(days) if days else None,
                              timeout_s=int(s.get("timeout_s", 1200)), required=bool(s.get("required", False))))

    dbt = raw.get("dbt") or {}
    brief = raw.get("brief") or {}
    return Plug(
        name=name, path=folder,
        router=_inside(folder, api.get("router")), prefix=prefix,
        owner_only=bool(api.get("owner_only", True)),
        pages=pages, nav=nav, steps=tuple(steps),
        dbt_models=_inside(folder, dbt.get("models")), dbt_seeds=_inside(folder, dbt.get("seeds")),
        brief_context_model=brief.get("context_model"),
        env=tuple(raw.get("env") or ()),
    )


def load_plugs(inst: Instance) -> tuple[list[Plug], list[PlugProblem]]:
    plugs: list[Plug] = []
    problems: list[PlugProblem] = []
    if inst.path is None:
        return plugs, problems
    for name in inst.plugs:
        folder = inst.path / "plugs" / name
        manifest = folder / "plug.yaml"
        if not manifest.is_file():
            problems.append(PlugProblem(name, manifest, f"plug {name!r} not found ({manifest} is missing)"))
            continue
        try:
            plugs.append(_parse(name, folder, yaml.safe_load(manifest.read_text())))
        except yaml.YAMLError as e:
            problems.append(PlugProblem(name, manifest, f"plug.yaml is not valid YAML: {e}"))
        except (_Invalid, KeyError, TypeError, ValueError) as e:
            reason = f"missing required field {e}" if isinstance(e, KeyError) else str(e)
            problems.append(PlugProblem(name, manifest, reason))
    return plugs, problems
