"""Mount each plug's FastAPI router. An import error is a PlugProblem; the API still starts."""
from __future__ import annotations

import importlib.util
import logging
import sys

from fastapi import FastAPI

from api.plugs import Plug, PlugProblem

log = logging.getLogger(__name__)


def mount_plugs(app: FastAPI, plugs: list[Plug], owner_only: list) -> list[PlugProblem]:
    problems: list[PlugProblem] = []
    for plug in plugs:
        if plug.router is None:
            continue
        module_name = f"ons_plug_{plug.name}"
        # The plug's own packages (a folder beside plug.yaml) import from its folder. Appended, so engine packages
        # (api, pipelines…) always win a name clash.
        if str(plug.path) not in sys.path:
            sys.path.append(str(plug.path))
        try:
            spec = importlib.util.spec_from_file_location(module_name, plug.router)
            if spec is None or spec.loader is None:
                raise ImportError(f"cannot load {plug.router}")
            module = importlib.util.module_from_spec(spec)
            sys.modules[module_name] = module
            spec.loader.exec_module(module)
            router = module.router
        except Exception as e:  # any failure in plug code must not stop the API
            sys.modules.pop(module_name, None)
            problems.append(PlugProblem(plug.name, plug.router, f"router failed to load: {type(e).__name__}: {e}"))
            continue
        deps = owner_only if plug.owner_only else None
        app.include_router(router, prefix=plug.prefix, tags=[plug.name], dependencies=deps)
    return problems
