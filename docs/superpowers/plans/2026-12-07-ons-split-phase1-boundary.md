# ONS split, phase 1: the boundary — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** ONS can load an instance directory (config plus plugs) and every core path, domain and team comes from it, with no change in what the owner's site, sync or paper do.

**Architecture:** Two small core modules, `api/instance.py` (reads `instance.yaml`) and `api/plugs.py` (reads and validates `plug.yaml` manifests), are the only things that know where the instance lives. The API mounts plug routers, the sync merges plug steps by phase, and `scripts/link_instance.py` mirrors plug pages and dbt models into gitignored folders and writes one generated TypeScript file for the web. Nothing moves to a plug in this phase; a test fixture plug (`hello`) proves the boundary end to end.

**Tech Stack:** Python 3.12 (FastAPI, PyYAML, pytest), dbt-duckdb, Next.js 14 (TypeScript, `node --test`), launchd.

**Spec:** `docs/superpowers/specs/2026-12-07-ons-product-split-design.md` (phase 1 of "Migration").

## Global Constraints

- Branches and PRs only; the owner merges. Deploy only from `main` per docs/MACMINI_RUNBOOK.md → "Deploy and roll back".
- Never run `next dev`/`next build` with the default dist dir except when deploying; dev servers via `scripts/dev.sh`.
- Tests that write set `ONS_DATA_DIR` to a temp dir; tests that touch an instance set `ONS_INSTANCE_DIR` to a temp dir.
- No instance is a supported state: with `ONS_INSTANCE_DIR` unset or pointing at a missing folder, the API starts, the sync runs, dbt builds and `npm run build` succeeds.
- `ONS_INSTANCE_DIR` default: `~/ons-instance`.
- Generated or mirrored files live only in gitignored paths: `dbt/models/plugs/`, `dbt/seeds/plugs/`, `web/lib/instance.generated.ts`, and copied route folders listed in the managed block of `web/app/(app)/.gitignore` (Task 5).
- Behaviour unchanged for the owner: same nav order, same pages, same sync steps and order, same `brief_context_7d` rows.
- Every UI change checked in all eight style/theme pairs; no hard-coded hex.

## Review Focus

1. **Broken plug manifest** (bad YAML, missing `name`, unknown phase): the API and sync keep running without that plug and say which file is wrong; they never crash. → Task 2 test `test_broken_manifest_is_skipped_with_reason`, Task 3 test `test_api_starts_with_a_broken_plug`.
2. **A plug disabled after being enabled:** its mirrored page and dbt models are removed on the next link, so the site never serves a page whose API is gone. → Task 5 test `test_disabling_a_plug_removes_its_mirrors`.
3. **A plug route that collides with a core route** (a plug page named `habits`): refused with a message, core page untouched. → Task 5 test `test_plug_page_cannot_replace_a_core_route`.
4. **Plug nav entry with an icon or section the core doesn't know:** renders with the default icon, in a new section, instead of breaking the sidebar. → Task 6 test `unknown icon and new section`.
5. **Instance folder present but `instance.yaml` missing or empty:** treated as defaults, with a warning, same as no instance. → Task 1 test `test_empty_instance_yaml_means_defaults`.

---

### Task 1: Instance config

**Files:**
- Create: `api/instance.py`
- Create: `tests/fixtures/instance/instance.yaml`
- Test: `tests/test_instance.py`

**Interfaces:**
- Produces:
  - `instance_dir() -> Path | None`: `ONS_INSTANCE_DIR` if set, else `~/ons-instance`; `None` when the folder doesn't exist.
  - `@dataclass(frozen=True) class Team: league: str; name: str` (`name` must match ESPN's displayName, as today's `MyTeam` in `api/espn.py`; `api/instance.py` does not import `api/espn.py`).
  - `@dataclass(frozen=True) class Instance: site_name: str; site_domains: tuple[str, ...]; github_url: str; timezone: str; teams: tuple[Team, ...]; plugs: tuple[str, ...]; ai_provider: str | None; path: Path | None`
  - `DEFAULT = Instance(site_name="ONS", site_domains=(), github_url="https://github.com/cnvertbleweathr/ons", timezone="America/New_York", teams=(), plugs=(), ai_provider=None, path=None)`
  - `load_instance() -> Instance` (cached per process via `functools.cache`; tests call `load_instance.cache_clear()`).

`instance.yaml` keys: `site_name`, `site_domains` (list), `github_url`, `timezone`, `teams` (list of `{league, name}`), `plugs` (ordered list of enabled plug names), `ai_provider` (`claude` | `openai` | null). Unknown keys are ignored with a warning.

- [ ] **Step 1: Write the failing tests** in `tests/test_instance.py`:
  - `test_no_instance_means_defaults`: `ONS_INSTANCE_DIR` → a missing path; `load_instance() == DEFAULT`, `instance_dir() is None`.
  - `test_fixture_instance_loads`: `ONS_INSTANCE_DIR` → `tests/fixtures/instance`; `site_name == "Test ONS"`, `site_domains == ("https://example.test",)`, `plugs == ("hello",)`, `teams[0].league == "nba"`.
  - `test_empty_instance_yaml_means_defaults`: temp dir with an empty `instance.yaml` → equals `DEFAULT` except `path`.
  - `test_unknown_key_warns`: `caplog` contains `"unknown key"` and the key name.
- [ ] **Step 2: Run** `uv run --no-sync --with pytest python -m pytest tests/test_instance.py -q`. Expected: FAIL, `ModuleNotFoundError: api.instance`.
- [ ] **Step 3: Implement** `api/instance.py` and the fixture `instance.yaml` with the values the tests assert.
- [ ] **Step 4: Run** the same command. Expected: 4 passed.
- [ ] **Step 5: Commit** `feat(instance): load instance.yaml from ONS_INSTANCE_DIR`.

### Task 2: Plug manifests

**Files:**
- Create: `api/plugs.py`
- Create: `tests/fixtures/instance/plugs/hello/plug.yaml`, `.../hello/api/router.py`, `.../hello/web/pages/hello/page.tsx`, `.../hello/dbt/models/brief_ctx_hello.sql`, `.../hello/pipelines/hello_step.py`
- Test: `tests/test_plugs.py`

**Interfaces:**
- Consumes: `Instance`, `load_instance()` (Task 1).
- Produces:
  - `PHASES = ("ingest", "after_dbt", "outputs")`
  - `@dataclass(frozen=True) class NavEntry: href: str; label: str; icon: str; area: str | None; section: str | None; section_before: str | None`
  - `@dataclass(frozen=True) class StepSpec: name: str; cmd: tuple[str, ...]; phase: str; tags: tuple[str, ...]; run_on_days: tuple[int, ...] | None; timeout_s: int; required: bool`
  - `@dataclass(frozen=True) class Plug: name: str; path: Path; router: Path | None; prefix: str | None; owner_only: bool; pages: tuple[str, ...]; nav: tuple[NavEntry, ...]; steps: tuple[StepSpec, ...]; dbt_models: Path | None; dbt_seeds: Path | None; brief_context_model: str | None; env: tuple[str, ...]`
  - `@dataclass(frozen=True) class PlugProblem: name: str; file: Path; reason: str`
  - `load_plugs(inst: Instance) -> tuple[list[Plug], list[PlugProblem]]`: for each name in `inst.plugs`, in order, reads `<inst.path>/plugs/<name>/plug.yaml`. Missing folder, bad YAML, `name` ≠ folder, unknown phase, `prefix` not starting with `/api/`, or a path outside the plug folder → a `PlugProblem`, never an exception.

Manifest format is the spec's "Plug manifest" block. Defaults: `owner_only: true`, `phase: ingest`, `timeout_s: 1200`, `required: false`.

The `hello` fixture: router `GET /` → `{"hello": "plug"}` at prefix `/api/hello`; page `hello`; nav `{href: /hello, label: Hello, icon: hello, section: Play}`; one step `{name: hello_step, cmd: [python3, pipelines/hello_step.py], phase: after_dbt}` that prints `hello step` and exits 0; dbt model `brief_ctx_hello` with the brief context columns and one row (`domain='hello'`).

- [ ] **Step 1: Write the failing tests** in `tests/test_plugs.py`:
  - `test_hello_plug_loads`: fixture instance → one `Plug`, `prefix == "/api/hello"`, `steps[0].phase == "after_dbt"`, `nav[0].section == "Play"`, no problems.
  - `test_no_instance_no_plugs`: missing instance → `([], [])`.
  - `test_broken_manifest_is_skipped_with_reason`: temp instance with plugs `[hello, broken]`, `broken/plug.yaml` = `"name: [unclosed"` → one plug, one `PlugProblem` with `name == "broken"` and `"plug.yaml"` in `str(file)`.
  - `test_enabled_but_missing_plug_is_a_problem`: `plugs: [ghost]` → problem reason contains `"not found"`.
  - `test_unknown_phase_is_a_problem` and `test_path_escape_is_a_problem` (`router: ../../evil.py`).
- [ ] **Step 2: Run** `uv run --no-sync --with pytest python -m pytest tests/test_plugs.py -q`. Expected: FAIL, `ModuleNotFoundError: api.plugs`.
- [ ] **Step 3: Implement** `api/plugs.py` and the `hello` fixture files.
- [ ] **Step 4: Run** the same command. Expected: 6 passed.
- [ ] **Step 5: Commit** `feat(plugs): read and validate plug manifests`.

### Task 3: API mounts plug routers; personal values out of the API

**Files:**
- Modify: `api/main.py:70-110` (CORS origins, router mounting), `api/routers/music.py:129` (User-Agent), `api/espn.py:47` (`MY_TEAMS`), `api/auth.py:4` and `api/routers/film.py:4` (comments: "the public site" instead of the domain)
- Create: `api/plug_routes.py`
- Test: `tests/test_plug_routes.py`

**Interfaces:**
- Consumes: `load_instance()`, `load_plugs()`, `Plug`, `PlugProblem`.
- Produces: `mount_plugs(app: FastAPI, plugs: list[Plug], owner_only: list) -> list[PlugProblem]`: imports each `plug.router` by file path with `importlib.util.spec_from_file_location` under the module name `ons_plug_<name>`, expects a module-level `router`, mounts it at `plug.prefix` with `dependencies=owner_only` when `plug.owner_only`. An import error becomes a `PlugProblem`; the app still starts. Problems from loading and mounting are logged at startup and returned by `GET /api/health` as `plug_problems: [{name, reason}]`.

Personal values: CORS allows `http://localhost:3000`, `http://localhost:3001`, plus `inst.site_domains`. The music User-Agent becomes `f"ONS/1.0 (+{inst.github_url})"`. `MY_TEAMS` becomes a function `my_teams() -> list[MyTeam]` built from `load_instance().teams`; its three call sites use it. The owner's current values go into `~/ons-instance/instance.yaml` in Task 9, so production keeps today's domains and teams.

- [ ] **Step 1: Write the failing tests** in `tests/test_plug_routes.py` (FastAPI `TestClient`, `ONS_INSTANCE_DIR` → fixture, `ONS_DATA_DIR` → `tmp_path`, reload `api.main` after clearing the instance cache):
  - `test_hello_route_is_mounted`: `GET /api/hello/` → 200, `{"hello": "plug"}`.
  - `test_api_starts_with_a_broken_plug`: temp instance with `hello` and `broken` → `GET /api/hello/` 200, and `/api/health` has `plug_problems[0].name == "broken"`.
  - `test_cors_origins_come_from_instance`: an `OPTIONS` preflight from `https://example.test` gets `access-control-allow-origin: https://example.test`; one from `https://narcisystem.com` does not.
  - `test_no_instance_api_starts`: missing instance → `/api/health` 200, `plug_problems == []`.
  - `test_my_teams_come_from_instance`: `my_teams()[0].league == "nba"` with the fixture.
- [ ] **Step 2: Run** `uv run --no-sync --with pytest python -m pytest tests/test_plug_routes.py tests/test_espn_sports.py -q`. Expected: the new tests FAIL; `test_espn_sports.py` passes or fails only on `MY_TEAMS` references, which Step 3 updates.
- [ ] **Step 3: Implement** `api/plug_routes.py`, wire it into `api/main.py` after the core routers, and apply the personal-value changes. Update `tests/test_espn_sports.py` to set teams through a temp instance instead of patching `MY_TEAMS`.
- [ ] **Step 4: Run** the full suite: `uv run --no-sync --with pytest python -m pytest -q`. Expected: all pass (count = previous 496 + new).
- [ ] **Step 5: Commit** `feat(api): mount plug routers; domains, teams and UA from instance.yaml`.

### Task 4: Sync merges plug steps by phase

**Files:**
- Modify: `scripts/daily_sync.py` (`Step` dataclass: add `cwd: Path | None = None`, `env: dict[str, str] | None = None`; the runner at line ~221 passes `cwd=step.cwd or ROOT` and merges `env` over `os.environ`; `main()` calls the merge)
- Create: `scripts/plug_steps.py`
- Test: `tests/test_plug_steps.py`

**Interfaces:**
- Consumes: `load_plugs()`, `StepSpec`, `Plug`; `Step` from `scripts/daily_sync.py`.
- Produces: `merge_plug_steps(core: list[Step], plugs: list[Plug], problems: list[PlugProblem]) -> list[Step]`.

Placement rules (the spec's phases, made exact):
- `ingest`: inserted immediately before the first core step tagged `dbt` (today `dbt_seed`), plugs in `instance.yaml` order.
- `after_dbt`: immediately after the core step named `dbt`.
- `outputs`: appended at the end, after every core step.
- Each plug step runs with `cwd = plug.path`, `env = {"ONS_ROOT": str(ROOT), "PYTHONPATH": str(ROOT)}`, and tags `["plug", "plug:<name>", *spec.tags]`, so `--only plug:hello` and `--skip plug` work.
- Each `PlugProblem` becomes a step named `plug:<name>` that prints the reason and exits 1 (a visible failure in `health.txt`, not a crash). It is not `required`.
- A new core step `link_instance` (cmd `python3 scripts/link_instance.py`), not required, goes immediately before `dbt_seed`, so dbt sees the current plug models. (The script is Task 5; the step is added here.)

- [ ] **Step 1: Write the failing tests** in `tests/test_plug_steps.py`, using three stand-in core steps `[a, dbt_seed(tags=["dbt"]), dbt(tags=["dbt"]), brief]`:
  - `test_ingest_goes_before_first_dbt_step`, `test_after_dbt_goes_right_after_dbt`, `test_outputs_go_last`: names in the expected order.
  - `test_plug_step_runs_in_plug_folder`: `cwd == plug.path`, `env["PYTHONPATH"] == str(ROOT)`, `"plug:hello" in tags`.
  - `test_problem_becomes_a_failing_step`: one problem → a step `plug:broken` whose command exits 1 and prints the reason.
  - `test_no_plugs_changes_nothing`: `merge_plug_steps(core, [], []) == core`.
  - `test_real_build_steps_keep_their_order`: with no instance, the names from `build_steps(2026)` after merging equal today's list plus `link_instance` before `dbt_seed` (assert the full name list).
- [ ] **Step 2: Run** `uv run --no-sync --with pytest python -m pytest tests/test_plug_steps.py -q`. Expected: FAIL, `ModuleNotFoundError: scripts.plug_steps`.
- [ ] **Step 3: Implement** `scripts/plug_steps.py`, the `Step.cwd`/`Step.env` fields, the runner change, the `link_instance` step, and the call in `main()` right after `build_steps()`.
- [ ] **Step 4: Run** the same tests, then `uv run --no-sync python scripts/daily_sync.py --only plug:hello` with `ONS_INSTANCE_DIR=tests/fixtures/instance ONS_DATA_DIR=$(mktemp -d)`. Expected: tests pass; the run prints `hello step` and `✓ hello_step`. **Do not run the full sync** (it stops the production API).
- [ ] **Step 5: Commit** `feat(sync): plug steps by phase; link_instance before dbt`.

### Task 5: `link_instance.py` mirrors plug pages and models

**Files:**
- Create: `scripts/link_instance.py`
- Modify: `.gitignore` (add `dbt/models/plugs/`, `dbt/seeds/plugs/`, `web/lib/instance.generated.ts`), create `web/app/(app)/.gitignore` (managed block), `web/package.json` (`"prebuild"` and `"predev"`: `python3 ../scripts/link_instance.py`), `scripts/dev.sh` (run it before starting), `.github/workflows/ci.yml` (run it before `npx tsc --noEmit` and `dbt parse`)
- Test: `tests/test_link_instance.py`

**Interfaces:**
- Consumes: `load_instance()`, `load_plugs()`.
- Produces: `link(root: Path, inst: Instance, plugs: list[Plug]) -> LinkReport`; `@dataclass class LinkReport: mirrored: list[str]; removed: list[str]; refused: list[str]`; CLI `python3 scripts/link_instance.py [--check]` (`--check` reports without writing, exits 1 if anything would change).

Behaviour:
- **Pages are copied, not symlinked** (Next.js resolves symlinks to their real path, and imports like `@/components/...` then fail outside `web/`). Each plug page folder is copied to `web/app/(app)/<page>/` with a marker file `.ons-plug` containing the plug name. dbt models and seeds are copied to `dbt/models/plugs/<plug>/` and `dbt/seeds/plugs/<plug>/` (copying also sidesteps whether dbt follows symlinks).
- A route folder is owned by the script only if it has `.ons-plug`. A plug page whose target exists without the marker is refused (`refused`), and the core folder is untouched.
- Mirrors whose plug is no longer enabled (marker names a plug not in `plugs`) are deleted, and so is anything under `dbt/*/plugs/<name>` for such plugs.
- Writes `web/lib/instance.generated.ts` every run, even with no instance:
  ```ts
  export const INSTANCE = { siteName: string, githubUrl: string } as const;
  export const PLUG_NAV: PlugNav[] = [...];   // from each plug's nav, in instance order
  ```
  with `PlugNav = { href; label; icon; area?; section; sectionBefore? }` declared in `web/lib/nav.ts` (Task 6) and imported as a type.
- `.gitignore` covers the generated file and `dbt/*/plugs/`. For copied route folders, the script also writes their paths into `web/app/(app)/.gitignore` (itself committed with a header comment and a managed block between `# ons-plug begin` / `# ons-plug end`).

- [ ] **Step 1: Write the failing tests** in `tests/test_link_instance.py` (each builds a temp `root` with `web/app/(app)/habits/page.tsx`, `web/lib/`, `dbt/models/`, `dbt/seeds/`):
  - `test_hello_page_and_model_are_mirrored`: `root/web/app/(app)/hello/page.tsx` exists with `.ons-plug` = `hello`; `root/dbt/models/plugs/hello/brief_ctx_hello.sql` exists.
  - `test_generated_ts_lists_plug_nav`: the file contains `"href": "/hello"` and `siteName: "Test ONS"`.
  - `test_no_instance_writes_empty_generated_ts`: contains `PLUG_NAV: PlugNav[] = []` and `siteName: "ONS"`.
  - `test_disabling_a_plug_removes_its_mirrors`: link with `hello`, then with no plugs → page folder and dbt folder gone, `removed == ["hello"]`.
  - `test_plug_page_cannot_replace_a_core_route`: a plug with page `habits` → `refused == ["habits"]`, core `page.tsx` unchanged.
  - `test_relink_is_idempotent`: second run → `mirrored` same, `--check` exits 0.
  - `test_gitignore_block_lists_mirrored_routes`.
- [ ] **Step 2: Run** `uv run --no-sync --with pytest python -m pytest tests/test_link_instance.py -q`. Expected: FAIL, module missing.
- [ ] **Step 3: Implement** the script and the `package.json`, `dev.sh`, CI and `.gitignore` changes.
- [ ] **Step 4: Run** the tests; then `ONS_INSTANCE_DIR=/nonexistent python3 scripts/link_instance.py && git status --short`. Expected: tests pass; `git status` shows no new tracked changes (the generated file is ignored).
- [ ] **Step 5: Commit** `feat: link_instance mirrors plug pages and dbt models`.

### Task 6: Web nav and Welcome read the generated file

**Files:**
- Create: `web/lib/nav.ts` (moves `NavItem`, `NAV` core list and `isActive` out of `Sidebar.tsx`), `web/lib/nav.test.ts`
- Modify: `web/components/nav/Sidebar.tsx`, `web/components/nav/MobileNav.tsx` (import `NAV` from `@/lib/nav`), `web/app/welcome/page.tsx:21` (`GITHUB` → `INSTANCE.githubUrl`), `web/components/ui/icons.tsx` (a default icon for unknown names, if `OnsIcon` doesn't already have one)

**Interfaces:**
- Consumes: `INSTANCE`, `PLUG_NAV` from `web/lib/instance.generated.ts` (Task 5).
- Produces: `export type PlugNav = { href: string; label: string; icon: string; area?: string; section: string; sectionBefore?: string }`; `export function mergeNav(core: NavItem[], plugs: PlugNav[]): NavItem[]`; `export const NAV: NavItem[] = mergeNav(CORE_NAV, PLUG_NAV)`.

`mergeNav` rules: an entry whose `section` exists in `core` is appended at the end of that section; otherwise a new section is created, placed before the section named `sectionBefore` if given and present, else at the end. New sections keep plug order. In this phase `CORE_NAV` is today's `NAV` unchanged, so the owner's nav is identical.

- [ ] **Step 1: Write the failing tests** in `web/lib/nav.test.ts`:
  - `empty plugs leave core unchanged`: `mergeNav(CORE_NAV, [])` deep-equals `CORE_NAV`.
  - `entry joins an existing section at its end`: a `Play` entry lands after `/sports`.
  - `new section before a named one`: `{section: "Degenerates Corner", sectionBefore: "Play"}` creates that section right before `Play`.
  - `unknown icon and new section`: `{icon: "zzz", section: "Extra"}` → a section `Extra` at the end with the entry; the icon string is passed through (rendering falls back, checked in Step 4).
- [ ] **Step 2: Run** `node --test web/lib/nav.test.ts`. Expected: FAIL, cannot find `./nav`.
- [ ] **Step 3: Implement** `web/lib/nav.ts`, update both nav components and the Welcome page, add the icon fallback.
- [ ] **Step 4: Verify.** `node --test web/lib/nav.test.ts web/lib/style.test.ts` passes; `cd web && npx tsc --noEmit` is clean. Then with `ONS_INSTANCE_DIR=tests/fixtures/instance` start `scripts/dev.sh` and screenshot `/week` and `/hello` at 1440×900 and 390×844 in all eight style/theme pairs: the Hello link sits at the end of Play with the fallback icon, nothing else in the nav moved. Stop the dev servers afterwards and confirm nothing but :8000 has the warehouse open (`lsof data/warehouse/ons.duckdb`).
- [ ] **Step 5: Commit** `feat(web): nav merges plug entries; Welcome link from instance`.

### Task 7: The brief reads plug context models

**Files:**
- Create: `dbt/macros/union_brief_ctx.sql`, `dbt/models/marts/brief/brief_ctx_cfb.sql`, `dbt/models/marts/brief/brief_ctx_team_games.sql`
- Modify: `dbt/models/marts/brief/brief_context_7d.sql` (the `cfb_picks`, `cfb_games`, `cfb_team_games*`, `draft`, `pro_*`, `team_games` CTEs move to the two new models; `unioned` keeps `fitness`, `music`, `news` and adds `{{ union_brief_ctx() }}`), `dbt/dbt_project.yml` (`model-paths` already covers `models/plugs/` as a subfolder; add `+schema` config only if needed)
- Test: `tests/test_brief_ctx_union.py`

**Interfaces:**
- Produces: macro `union_brief_ctx()` → `union all select * from <ref>` for every model in the graph whose name starts with `brief_ctx_`, sorted by name; empty string when there are none. Each `brief_ctx_*` model has exactly the columns `domain, ref, item_date, kind, title, url, facts, already_featured, featured_on` (the last two null outside news).
- Phase 2 moves `brief_ctx_cfb` and `brief_ctx_team_games` into the CFB and NBA/NHL plugs unchanged.

- [ ] **Step 1: Capture the baseline.** Copy the production warehouse to a temp file (`cp data/warehouse/ons.duckdb $TMP/base.duckdb`, during the day when no sync runs), build `brief_context_7d` there with `ONS_DUCKDB_PATH=$TMP/base.duckdb dbt run --select brief_context_7d+ --profiles-dir dbt/profiles --project-dir dbt`, and export `select * exclude (built_for) from main_marts.brief_context_7d order by domain, ref` to `$TMP/before.csv`.
- [ ] **Step 2: Write the failing test** `tests/test_brief_ctx_union.py::test_plug_context_rows_reach_the_brief`: on a temp warehouse with `ONS_INSTANCE_DIR` = fixture, run `link_instance.py` then `dbt run --select +brief_context_7d`, and assert a row with `domain = 'hello'` exists. Expected: FAIL (no union yet).
- [ ] **Step 3: Implement** the macro and the two models; rewrite `unioned`.
- [ ] **Step 4: Verify.** The test passes. Rebuild on the copy from Step 1 and export `$TMP/after.csv`; `diff $TMP/before.csv $TMP/after.csv` prints nothing. `dbt parse` passes with no instance.
- [ ] **Step 5: Commit** `refactor(brief): context from brief_ctx_* models, plug-ready`.

### Task 8: Paths and launchd from templates

**Files:**
- Modify: `dbt/profiles/profiles.yml`, `dbt/profiles.yml` (`path: "{{ env_var('ONS_DUCKDB_PATH', env_var('ONS_ROOT', '.') ~ '/data/warehouse/ons.duckdb') }}"`), `dbt/dbt_project.yml:14` (`data_dir` default `env_var('ONS_ROOT', '..') ~ '/data'`), `scripts/daily_sync.py` (sets `ONS_ROOT` in its own environment at start so dbt and children inherit it), `ops/macmini/offsite_backup.sh:8` and `tests/test_offsite_backup.py:113` (example host `user@backup-host`)
- Rename: `launchd/com.ons.*.plist` → `launchd/com.ons.*.plist.tmpl` with `{{ROOT}}`, `{{HOME}}`, `{{INSTANCE}}` in place of `/Users/kg/life-os-2026`, `/Users/kg`, and an added `ONS_INSTANCE_DIR` entry in each `EnvironmentVariables`
- Create: `scripts/install_launchd.py`
- Test: `tests/test_install_launchd.py`

**Interfaces:**
- Produces: `render(template: str, root: Path, home: Path, instance: Path) -> str`; CLI `python3 scripts/install_launchd.py [--dry-run] [--only com.ons.fastapi ...]` writes rendered plists to `~/Library/LaunchAgents/` and prints, for each, whether it changed. It never loads or unloads jobs; the runbook step does that.

- [ ] **Step 1: Write the failing tests:** `test_render_replaces_every_placeholder` (no `{{` left; `ProgramArguments[0]` = `<root>/.venv/bin/uvicorn` for fastapi); `test_rendered_owner_plists_match_installed` (render with `root=/Users/kg/life-os-2026`, `home=/Users/kg`, `instance=/Users/kg/ons-instance` and compare to the current committed plists with the new `ONS_INSTANCE_DIR` key removed: identical, so production is unchanged apart from that key); `test_no_owner_path_left_in_templates` (`/Users/kg` absent from every `.tmpl`).
- [ ] **Step 2: Run** `uv run --no-sync --with pytest python -m pytest tests/test_install_launchd.py -q`. Expected: FAIL, module missing.
- [ ] **Step 3: Implement** the templates, the script, and the path changes. Run `dbt parse --profiles-dir dbt/profiles --project-dir dbt` from the repo root and from `dbt/`.
- [ ] **Step 4: Run** the full Python suite and `git grep -n '/Users/kg' -- ':!*.md' ':!docs'`. Expected: all pass; the grep prints nothing.
- [ ] **Step 5: Commit** `chore: paths from ONS_ROOT; launchd plists as templates`.

### Task 9: The owner's instance and the deploy

**Files:**
- Create (outside the repo): `~/ons-instance/instance.yaml`, `~/ons-instance/leakcheck.txt`, `~/ons-instance/README.md`, `git init` there.
- Modify: `docs/MACMINI_RUNBOOK.md` (Deploy: run `python3 scripts/install_launchd.py` when templates change, `npm install` after lockfile changes, and the instance folder's role), `README.md` (a short "Instance" section).

`instance.yaml` values, copied from what the code holds today: `site_name: Narcisystem`; `site_domains: [https://narcisystem.com, https://www.narcisystem.com]`; `github_url: https://github.com/cnvertbleweathr/life-os-2026` (switches to `/ons` in phase 5); `timezone` from the Mac mini; `teams` = today's `MY_TEAMS` entries verbatim; `plugs: []`; `ai_provider: claude`. `leakcheck.txt`: the owner's names, domain, GitHub user, `/Users/kg`, `plex-server`, and kids' names from progeny config, one per line.

- [ ] **Step 1: Create the instance folder** and its first commit. Ask the owner before creating any GitHub repo for it (a private `cnvertbleweathr/ons-instance` is the proposal).
- [ ] **Step 2: Verify against production data, read-only.** With `ONS_INSTANCE_DIR=~/ons-instance`: `python3 scripts/link_instance.py --check` exits 0 after one real run; `python3 scripts/install_launchd.py --dry-run` reports only the added `ONS_INSTANCE_DIR` key per plist.
- [ ] **Step 3: Open the PR** with Tasks 1–8 and the docs. After the owner merges: deploy per the runbook, plus `install_launchd.py` and a `launchctl kickstart` of fastapi and nextjs. Check `/api/health` (`plug_problems: []`), the site's nav in all eight pairs, and CORS from narcisystem.com.
- [ ] **Step 4: Verify the next night.** `data/daily/<date>/health.txt` shows the same steps as the night before plus `✓ link_instance`, the brief is saved, and on a weekday the paper printed.
