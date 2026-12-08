# ONS split, phase 2 pilot: progeny becomes a private plug — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Progeny (kids' page, API, pipeline, dbt models, tests) lives in `~/ons-instance/plugs/progeny/` and loads as a plug; the engine keeps no trace of it, and the owner's Progeny page, data and nightly load are unchanged.

**Architecture:** Two engine extension points the pilot needs, then the move. (1) Plug Python packages are importable: the API puts each plug folder on `sys.path` before loading its router, and plug steps get the plug folder on `PYTHONPATH`. (2) Plugs can ship a pixel scene: `web/lib/pixelScenes.js` gains `registerScene(name, scene)` and exports the drawing helpers scenes use; `PixelScene`'s `scene` prop becomes `string`. Then progeny's files move into the plug in one engine PR plus one instance commit, deployed together.

**Tech Stack:** Python 3.12 (FastAPI, dlt, PyYAML, pytest), dbt-duckdb, Next.js 14, `node --test`.

**Spec:** `docs/superpowers/specs/2026-12-07-ons-product-split-design.md` (Migration → phase 2). Phase 1 plan: `docs/superpowers/plans/2026-12-07-ons-split-phase1-boundary.md`.

## Global Constraints

- Phase 1 constraints hold (branches/PRs, worktree builds, eight style/theme pairs, no hex, dev servers stopped after previews).
- Never import `scripts/daily_sync.py` in tests or scripts (it unloads the production API).
- Data stays where it is: `data/progeny/` (gitignored) in the engine's data dir; the plug reads it through `api.store.data_dir()`.
- Owner-only stays owner-only: the plug's router is `owner_only: true` (reads included).
- After the move, `git grep -i progeny` in the engine matches only docs and the `.gitignore` data rule.

## Review Focus

1. **Deploy order.** Engine without the plug enabled → Progeny vanishes; plug enabled while the old engine still has core progeny → the page is refused (core route) and the API route mounts twice. → Task 5 deploys both in one sequence and checks `/progeny` and `/api/progeny/overview` before and after.
2. **Plug package name clashes with an engine package** (`pipelines`, `api`): the plug's own code must import as `progeny.*`, never `pipelines.*`. → Task 3 test `test_plug_package_is_importable_and_engine_wins_for_api`.
3. **Pixel scene registered from a plug page loads after the scene mounts** (import order): the scene must still draw on first mount. → Task 2 test `scene registered before mount draws; unknown scene is a no-op`.
4. **Owner-only reads over the tunnel:** the plug router must still 403 without the write key from a `cf-connecting-ip` request. → Task 3 test `test_progeny_reads_stay_owner_only`.
5. **Identical output:** `mart_progeny_*` rows and `/api/progeny/overview` JSON before and after. → Task 4 Step 4.

---

### Task 1: Plug packages are importable

**Files:** Modify `api/plug_routes.py`, `scripts/plug_steps.py`. Test: `tests/test_plug_routes.py`, `tests/test_plug_steps.py`.

**Interfaces:** Produces: `mount_plugs` inserts `str(plug.path)` at `sys.path[1]` (after the engine root's position is irrelevant; the engine's packages are already imported) before `exec_module`; `_to_step` sets `env["PYTHONPATH"] = f"{plug.path}{os.pathsep}{ROOT}"`.

- [ ] **Step 1: Tests.** Add to the `hello` fixture a package `hellolib/__init__.py` with `GREETING = "hi"`, used by `api/router.py` (`from hellolib import GREETING`; `GET /greeting` → `{"greeting": GREETING}`). Tests: `test_plug_router_imports_its_own_package` (`GET /api/hello/greeting` → `{"greeting": "hi"}`); `test_plug_step_pythonpath_has_plug_then_engine` (`env["PYTHONPATH"].split(os.pathsep) == [str(plug.path), str(ROOT)]`).
- [ ] **Step 2: Run** them. Expected: FAIL (`ModuleNotFoundError: hellolib` → problem, 404; PYTHONPATH mismatch).
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** plug tests and the full suite. Expected: pass.
- [ ] **Step 5: Commit** `feat(plugs): a plug's own packages are importable`.

### Task 2: Plugs can ship a pixel scene

**Files:** Modify `web/lib/pixelScenes.js` (export `registerScene(name, scene)` and the helpers the progeny scene uses: `drawSprite`, `text`, `flip`, palette/constants it reads — export exactly what Task 3's `scene.js` imports), `web/components/ui/PixelScene.tsx` (`scene: string`). Create: `web/lib/pixelScenes.test.ts`.

**Interfaces:** Produces: `registerScene(name: string, scene: { ms: number; stride?: number; still?: number; draw(ctx, W, n, P, data): void }): void` — adds to `SCENES`; registering an existing core name throws. `mountScene` on an unknown scene name returns a no-op cleanup (today it would throw on `scene.ms`).

- [ ] **Step 1: Tests** (`node --test web/lib/pixelScenes.test.ts`, no canvas needed): `register adds a scene` (`hasScene("x")` true after `registerScene("x", {...})`; add `export function hasScene(name)`); `core names can't be replaced` (throws for `"week"`); `scene registered before mount draws; unknown scene is a no-op` (`mountScene` with a stub element whose `dataset.scene = "nope"` returns a function and doesn't throw).
- [ ] **Step 2: Run.** Expected: FAIL (`registerScene` not exported).
- [ ] **Step 3: Implement.** Keep every existing scene where it is except progeny (moves in Task 3).
- [ ] **Step 4: Run** node tests + `npx tsc --noEmit`. Expected: pass, clean.
- [ ] **Step 5: Commit** `feat(web): plugs can register pixel scenes`.

### Task 3: Build the progeny plug in the instance

**Files (instance, `~/ons-instance/plugs/progeny/`):**
- `plug.yaml`: `api {router: api/router.py, prefix: /api/progeny, owner_only: true}`; `web.pages [progeny]`, nav `{href: /progeny, label: Progeny, icon: family, section: Track}`; step `{name: progeny, cmd: [python3, -m, progeny.pipeline], phase: ingest, tags: [pipelines]}`; `dbt {models: dbt/models}`; `env: []`.
- `api/router.py` ← `api/routers/progeny.py` (imports unchanged: `from progeny import store` resolves to the plug package).
- `progeny/` ← engine `progeny/` (store, `reference/`, `config/kids.example.yaml`); `store.REFERENCE_DIR` = `Path(__file__).parent / "reference"`.
- `progeny/pipeline.py` ← `pipelines/progeny_pipeline.py`, with a `if __name__ == "__main__": raise SystemExit(run(...))` entry matching how `run_pipelines.py --only progeny` calls it (same args, year from `--year` defaulting to the current year).
- `dbt/models/` ← the 9 `mart_progeny*` files + `mart_progeny.yml` + 9 `stg_progeny__*` (same file names; folders `staging/`, `marts/`).
- `web/pages/progeny/page.tsx` ← the page; `progenyApi.ts` ← the Progeny block of `web/lib/api.ts` (types + `progenyApi`, importing `ownerGet`/`post` from `@/lib/api`, which Task 3 exports if they aren't); `progeny.css` ← the `/* ── Progeny` block of `globals.css` (imported by the page); `scene.js` ← the progeny scene, calling `registerScene("progeny", progeny)`, imported by the page.
- `tests/` ← `test_progeny.py`, `test_progeny_api.py` (paths adjusted), `conftest.py` putting the plug folder and the engine (`ONS_ENGINE_DIR`, default `~/life-os-2026`) on `sys.path`.
- Run tests with: `cd ~/ons-instance && ONS_ENGINE_DIR=<engine> <engine>/.venv/bin/python -m pytest plugs/progeny/tests -q`.

**Engine (same branch as Tasks 1–2):** delete `progeny/`, `pipelines/progeny_pipeline.py`, `api/routers/progeny.py` (+ its import and `include_router` in `api/main.py`), the progeny `Step` in `scripts/daily_sync.py` and its entry in `run_pipelines.py`, the 19 dbt files, `tests/test_progeny*.py`, `web/app/(app)/progeny/`, the Progeny block of `web/lib/api.ts` and of `globals.css`, the progeny scene in `pixelScenes.js`, `"/progeny"` from `CORE_NAV` (and `navMerge.test.ts`, `test_plug_steps.py` `TODAY`). Rename the core icon `progeny` → `family` in `icons.tsx` (a generic product icon the plug uses).

- [ ] **Step 1: Tests first (engine).** `tests/test_no_progeny_in_engine.py::test_engine_has_no_progeny` (`git grep -il progeny -- ':!docs' ':!*.md' ':!.gitignore' ':!tests/test_no_progeny_in_engine.py'` is empty). Plus `test_progeny_reads_stay_owner_only` and `test_plug_package_is_importable_and_engine_wins_for_api` in the plug's tests (the plug router imports `api.deps` from the engine and `progeny.store` from the plug).
- [ ] **Step 2: Run.** Expected: engine test FAILS listing the files; plug tests error (plug not built yet).
- [ ] **Step 3: Move** (copy into the instance, delete from the engine, edits above).
- [ ] **Step 4: Run** engine suite, `node --test web/lib/*.test.ts`, `npx tsc --noEmit` with `ONS_INSTANCE_DIR=~/ons-instance` after enabling `progeny` in a **temporary copy** of the instance (the live `instance.yaml` stays `plugs: []` until Task 5); plug tests. Expected: all pass.
- [ ] **Step 5: Commit** engine `feat: progeny moves to a private plug` (branch) and instance `Progeny plug` (instance repo, local commit, `plugs: []` still).

### Task 4: Prove it's identical

- [ ] **Step 1: Baseline** on a copy of the warehouse with today's `main`: export every `main_marts.mart_progeny_*` table (sorted) to CSV; with a dev API on the copy (`scripts/dev.sh` from the main checkout's code is not allowed — use a throwaway worktree of `main`), save `GET /api/progeny/overview`, `/timeline`, `/paths`, `/milestones`, `/reading`, `/prep`, `/options` JSON.
- [ ] **Step 2: After** with the branch and a temp instance copy that enables `progeny`: run the plug's ingest step and `dbt run --select +mart_progeny_kids+ …` (all plug models) on a fresh copy, export the same tables and JSON.
- [ ] **Step 3: Compare.** `diff` every CSV and JSON pair. Expected: no differences (ignore `built_for`/timestamps if any column is `now()`-based; list them if so).
- [ ] **Step 4: Look.** Screenshot `/progeny` at 1440×900 and 390×844 in all eight style/theme pairs (scene draws, CSS applied, nav entry last in Track with the family icon). Stop dev servers; `lsof` shows only :8000 on the warehouse.
- [ ] **Step 5:** Ledger the results.

### Task 5: Deploy together

- [ ] **Step 1:** Open the engine PR. After the owner merges: on the Mac mini, `git pull`; in `~/ons-instance` set `plugs: [progeny]`, commit, push.
- [ ] **Step 2:** Deploy per the runbook (`npm run build` links the plug page; restart fastapi and nextjs).
- [ ] **Step 3: Verify.** `/api/health` → `plug_problems: []`; `GET /api/progeny/overview` (local, owner) → same JSON as Task 4's baseline modulo today's date; `/progeny` 200; public `https://narcisystem.com/api/progeny/overview` without the key → 403; nav shows Progeny last in Track.
- [ ] **Step 4: Next night.** `health.txt` shows `✓ progeny` (now just before `link_instance`) and the brief/paper as usual.
