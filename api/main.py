"""
ONS FastAPI — query layer over DuckDB/dbt marts.

Run:
  uv add fastapi uvicorn
  uvicorn api.main:app --reload --port 8000

All endpoints return JSON. The Next.js frontend consumes these.
DuckDB is opened read-only on startup and shared across requests.
"""

from __future__ import annotations

import logging
from contextlib import asynccontextmanager
from pathlib import Path

import duckdb
from dotenv import load_dotenv
from fastapi import Depends, FastAPI
from fastapi.middleware.cors import CORSMiddleware

from api.auth import require_owner
from api.instance import load_instance
from api.plug_routes import mount_plugs
from api.plugs import load_plugs
from api.store import warehouse_path
from api.routers import (
    cfb,
    checkin,
    display,
    film,
    fitness,
    goals,
    habits,
    home,
    inbox,
    kglw,
    progeny,
    music,
    nba_nhl,
    reading,
    secretary,
    shows,
    sports,
)

ROOT    = Path(__file__).resolve().parents[1]

# Load .env explicitly (ONS_WRITE_TOKEN, API keys) instead of relying on
# launchd or another module having done it. Existing env vars win.
load_dotenv(ROOT / ".env")

# ── Shared DuckDB connection ──────────────────────────────────────────────────
# Opened once on startup, injected into routers via app.state.db
# All queries are read-only. User input (habits, check-ins, captures) is
# appended to JSONL logs by api/store.py and loaded by the daily sync.

@asynccontextmanager
async def lifespan(app: FastAPI):
    app.state.db = duckdb.connect(str(warehouse_path()), read_only=True)
    yield
    app.state.db.close()


app = FastAPI(
    title="ONS API",
    description="Operating Narcisystem — query layer over DuckDB/dbt marts",
    version="1.0.0",
    lifespan=lifespan,
)

# Allow the Next.js servers and the instance's own domains (instance.yaml → site_domains).
INSTANCE = load_instance()
app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        "http://localhost:3000",   # Next.js production server
        "http://localhost:3001",   # Next.js dev server
        *INSTANCE.site_domains,
    ],
    allow_credentials=True,
    allow_methods=["GET", "POST"],
    allow_headers=["*"],
)

# ── Routers ───────────────────────────────────────────────────────────────────
app.include_router(home.router,    prefix="/api/home",    tags=["home"])
app.include_router(habits.router,  prefix="/api/habits",  tags=["habits"])
app.include_router(fitness.router, prefix="/api/fitness", tags=["fitness"])
app.include_router(reading.router, prefix="/api/reading", tags=["reading"])
app.include_router(goals.router,   prefix="/api/goals",   tags=["goals"])
app.include_router(music.router,   prefix="/api/music",   tags=["music"])
app.include_router(shows.router,   prefix="/api/shows",   tags=["shows"])
app.include_router(sports.router,  prefix="/api/sports",  tags=["sports"])
app.include_router(cfb.router,     prefix="/api/cfb",     tags=["cfb"])
app.include_router(nba_nhl.router, prefix="/api/nba-nhl", tags=["nba-nhl"])
app.include_router(kglw.router,    prefix="/api/kglw",    tags=["kglw"])
app.include_router(film.public,    prefix="/api/film",    tags=["film"])

# Write path — these append to JSONL logs (api/store.py), never to DuckDB.
# Personal: over the public tunnel they need the write key (api/auth.py).
owner_only = [Depends(require_owner)]
app.include_router(checkin.router, prefix="/api/checkin", tags=["checkin"], dependencies=owner_only)
app.include_router(inbox.router,   prefix="/api/inbox",   tags=["inbox"],   dependencies=owner_only)
app.include_router(film.router,    prefix="/api/film",    tags=["film"],    dependencies=owner_only)
app.include_router(display.router, prefix="/api/display", tags=["display"], dependencies=owner_only)
# Progeny is owner-only for reads too: kids' names, quotes and milestones stay off the public tunnel.
app.include_router(progeny.router, prefix="/api/progeny", tags=["progeny"], dependencies=owner_only)
# Secretary: birthdays and family names, so owner-only for reads too. Done/dismiss append to a JSONL log.
app.include_router(secretary.router, prefix="/api/secretary", tags=["secretary"], dependencies=owner_only)

# Plugs from the instance folder. A plug that can't load is reported by /api/health, not fatal.
PLUGS, PLUG_PROBLEMS = load_plugs(INSTANCE)
PLUG_PROBLEMS += mount_plugs(app, PLUGS, owner_only)
for _p in PLUG_PROBLEMS:
    logging.getLogger("ons.plugs").error("plug %s skipped: %s (%s)", _p.name, _p.reason, _p.file)

@app.get("/api/health")
async def health():
    return {
        "status": "ok",
        "db": str(warehouse_path()),
        "plug_problems": [{"name": p.name, "reason": p.reason} for p in PLUG_PROBLEMS],
    }
