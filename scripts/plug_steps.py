"""Merge plug steps into the daily sync by phase (spec: Plug manifest → phases).

- ingest:    just before `link_instance` (which runs just before dbt_seed), so dbt sees what the plug loaded
- after_dbt: just after `dbt`
- outputs:   at the end, after the brief and the packet

Plugs keep instance.yaml order within a phase. A plug that failed to load becomes a step `plug:<name>` that
prints why and exits 1, so it shows as a failure in health.txt instead of vanishing.
"""
from __future__ import annotations

import os
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from api.plugs import Plug, PlugProblem  # noqa: E402
from step_runner import Step  # noqa: E402

_ANCHORS = {"ingest": ("before", "link_instance"), "after_dbt": ("after", "dbt")}


def _to_step(plug: Plug, spec) -> Step:
    return Step(
        name=spec.name,
        cmd=list(spec.cmd),
        required=spec.required,
        tags=["plug", f"plug:{plug.name}", *spec.tags],
        run_on_days=list(spec.run_on_days) if spec.run_on_days else None,
        timeout_s=spec.timeout_s,
        cwd=plug.path,
        # Engine packages first (api, pipelines…) so they win any name clash; then the plug's own packages.
        env={"ONS_ROOT": str(ROOT), "PYTHONPATH": os.pathsep.join([str(ROOT), str(plug.path)])},
    )


def _problem_step(problem: PlugProblem) -> Step:
    message = f"plug {problem.name} skipped: {problem.reason} ({problem.file})"
    return Step(name=f"plug:{problem.name}", cmd=[sys.executable, "-c", f"print({message!r}); raise SystemExit(1)"],
                tags=["plug", f"plug:{problem.name}"])


def merge_plug_steps(core: list[Step], plugs: list[Plug], problems: list[PlugProblem]) -> list[Step]:
    by_phase: dict[str, list[Step]] = {"ingest": [], "after_dbt": [], "outputs": []}
    for plug in plugs:
        for spec in plug.steps:
            by_phase[spec.phase].append(_to_step(plug, spec))
    if not any(by_phase.values()) and not problems:
        return core

    merged = list(core)
    names = [s.name for s in merged]
    for phase, (where, anchor) in _ANCHORS.items():
        if not by_phase[phase]:
            continue
        if anchor in names:
            i = names.index(anchor) + (1 if where == "after" else 0)
            merged[i:i] = by_phase[phase]
        else:  # no anchor (a trimmed run): keep the steps rather than drop them
            merged.extend(by_phase[phase])
        names = [s.name for s in merged]
    merged.extend(by_phase["outputs"])
    merged.extend(_problem_step(p) for p in problems)
    return merged
