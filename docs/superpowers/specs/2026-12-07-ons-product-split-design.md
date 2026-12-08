# ONS product split: public engine, private instance

Status: proposed 2026-12-07. First step of productizing ONS (see the productization list in the 2026-12-07 conversation:
clean repo → license → **split** → plugs → installer and empty states → auth, with a clean-install test throughout).

## Why

The owner wants ONS to be open source: anyone downloads it, adds credentials for the sources they use ("plugs"), and runs
it. Today ONS is one repo with the owner's life wired through it: family, work, betting models, paths, domain, goals. The
owner chose (2026-12-07) to **run their own ONS on the public product**, not to maintain a one-off spin-off, so every
improvement reaches everyone and the plug system is used for real every day.

## Goals

1. A public repo, `cnvertbleweathr/ons`, holding the engine. The product keeps its name, **ONS / Operating Narcisystem**
   (owner, 2026-12-07); narcisystem.com is the flagship instance. The repo holds the API, web, pipelines, dbt, sync, styles. It contains nothing
   about the owner: no names, paths, domain, goals, family, work projects, betting models, or data.
2. A private instance repo (working name `ons-karey`, checked out at `~/ons-instance`) holding everything that is the
   owner's: config, goals, and private plugs. The Mac mini runs the public engine plus this instance.
3. Private features keep working throughout, with the same pages, sync steps and morning paper. They move from core into
   private plugs that the engine loads.
4. OpenClaw is removed completely, not moved to the instance. One AI setting replaces it: the user picks **Claude or
   OpenAI** and supplies a key, and every AI feature uses it.

## Non-goals (later productization steps)

- Turning the product's own sources (Strava, Spotify, Hardcover…) into plugs. They stay in core for now; the plug format
  defined here is what they will move to later.
- An installer, Docker, or a non-macOS scheduler. Launchd plists become templates, nothing more.
- Real sign-in. The existing owner cookie and write key stay as they are.
- Empty-state design for a fresh install, beyond "pages don't crash".
- Choosing a license. It must be decided before the public repo is published (phase 5), not before the work starts.

## Anti-goals (failure even if it works)

- Anything private reaching the public repo or its history, even briefly.
- A night without a sync or a weekday without a paper because of the migration.
- A core that only runs when the owner's instance is present. The engine with no instance must build, sync, and serve.

## Constraints

- CLAUDE.md rules: branches and PRs only; deploy from `main` after the owner merges; dev servers never touch production;
  every UI change checked in all eight style/theme pairs; no hard-coded hex.
- Next.js builds pages at build time: private pages must be present in `web/app` when `npm run build` runs.
- dbt reads models from its project's `model-paths`.
- The DuckDB lock: anything that opens the production warehouse outside the sync blocks it (see the 12/3 outage).
- Betting work still goes through the `ats-edge-validator` agent; moving the code doesn't change that rule.

## Approaches considered

1. **Public repo + private instance folder (chosen).** The Mac mini runs a checkout of the public repo; the instance lives
   in a separate private repo and is linked in. Nothing private is ever in the public repo, so it can't leak by accident,
   and private plugs use the same plug format as public ones. Cost: the engine needs a loading boundary for routers,
   pages, sync steps and models.
2. Private monorepo with an export script to the public repo. Easiest on day one. Rejected: one mistake in the export filter
   publishes private data, and outside contributions must be ported back by hand.
3. Engine as a package the instance installs. Cleanest boundary. Rejected: packaging a Next.js app as a dependency is awkward
   and slows every change.

## Design

### Feature sort (owner-approved 2026-12-07)

| Destination | Features |
|---|---|
| Product (core) | This Week/home, habits, goals, check-ins, capture/inbox, reading, fitness, music, film, shows, calendar, sports (teams from config), morning brief (on when an AI key is set), the five styles, Welcome page, pixel scenes |
| Private plugs | progeny, KGLW, CFB, NBA/NHL betting (pipelines, ~20 marts, seeds, picks, notify), secretary + Slack recaps + check-in packet's Slack posting, SugarWOD (`fetch_wod`), Daily 10 cover, the printed paper |
| Removed | OpenClaw (`openclaw/`, its sync step, docs, budget constant) |

### The instance directory

`ONS_INSTANCE_DIR` (default `~/ons-instance`; unset or missing means "no instance", which is a supported state):

```
ons-instance/
  instance.yaml        # owner name, site domain, GitHub link, timezone, sports teams, enabled plugs, AI provider
  goals/2026.yaml      # moved from the repo
  welcome.yaml         # Welcome page copy that is personal (2 hard-coded strings today)
  plugs/<name>/
    plug.yaml          # manifest, below
    api/router.py      # optional FastAPI router
    web/pages/<route>/ # optional Next.js route folder(s)
    pipelines/         # optional dlt pipelines and scripts
    dbt/models/        # optional dbt models, seeds, macros
    tests/
```

### Plug manifest (`plug.yaml`)

```yaml
name: progeny
api: {router: api/router.py, prefix: /api/progeny, owner_only: true}
web:
  pages: [progeny]                       # folders under web/pages, linked into web/app/(app)/
  nav: [{href: /progeny, label: Progeny, icon: progeny, section: null}]
steps:                                   # merged into the daily sync
  - {name: progeny, cmd: [python3, pipelines/progeny_pipeline.py], phase: ingest, tags: [pipelines]}
dbt: {models: dbt/models, seeds: dbt/seeds}
brief: {context_model: brief_ctx_progeny}  # optional, see Morning brief
env: [PROGENY_SHEET_ID]                  # keys it reads, for docs and a startup check
```

Phases order steps relative to core: `ingest` (before dbt), `after_dbt`, `outputs` (with brief and packet). Within a
phase, core steps run first, then plugs in `instance.yaml` order.

### Linking (one mechanism for everything build-time)

`scripts/link_instance.py` runs before `npm run build`, before dbt in the sync, and in `scripts/dev.sh`. For each enabled
plug it creates symlinks in **gitignored** locations: `web/app/(app)/<route>`, `dbt/models/plugs/<name>`,
`dbt/seeds/plugs/<name>`, and writes `web/lib/plugNav.generated.ts` (nav entries, icons). It removes stale links for
disabled plugs. The API and the sync read manifests directly at start, with no links. Sidebar renders core entries, then
generated plug entries under their sections ("Degenerates Corner" becomes a section a plug declares).

### Morning brief

Today `brief_context_7d` refs `mart_live_picks` and the NBA/NHL staging models directly, so core depends on private code.
After the split, core context comes from core marts, and each plug can contribute a `brief_ctx_<plug>` model with the same
columns. `brief_context_7d` unions core context with every `brief_ctx_*` model that exists (a macro over the dbt graph,
like `select_or_empty`). No plug means no plug rows, not a failure.

### Personal values out of code

- `/Users/kg/...` in dbt profiles, `dbt_project.yml`, openclaw and tests → paths relative to the repo or from env.
- `launchd/*.plist` → templates with `{{ROOT}}`, `{{HOME}}`, `{{INSTANCE}}`, rendered into `~/Library/LaunchAgents` by
  `scripts/install_launchd.py`.
- Domain, owner name, GitHub user (`api/main.py`, `api/auth.py`, routers, Welcome page) → `instance.yaml`, with a neutral
  product default.
- Tracked personal data (`goals/2026.yaml`, `data/spotify/processed/*.csv`) → instance or the gitignored data dir. The
  public repo ships `goals/example.yaml`.
- `.env.example` documents every key core reads (15 are missing today); plug keys are listed in each manifest.
- Docs: README becomes a product README. The owner's runbook, CLAUDE.md specifics and ROADMAP entries that are personal
  move to the instance repo; the public repo keeps generic versions.

### AI: one provider setting

- New core module `ai/` (from `agents/morning_brief/llm.py`): `complete()` and tool-call helpers behind a provider
  interface with **Claude** and **OpenAI** adapters, a model choice per provider, the monthly budget cap, and the cost log
  (`data/ai/generations.jsonl`, the shape stays).
- All six AI callers go through it: morning brief, `generate_insights`, `weekly_reflection`, `film_suggest_scenes`,
  `show_radar`, `spotify_daily10_decorate` (the last becomes part of the Daily 10 plug).
- Key entry: a **Settings page** (owner-only) to choose the provider and paste a key, stored in a gitignored file under the
  data dir with 0600 permissions; never sent back to the browser (it shows only "key set, ends …1234"). `.env`
  (`ONS_AI_PROVIDER`, `ANTHROPIC_API_KEY`, `OPENAI_API_KEY`) works too and wins when both are set. With no key, AI features
  are skipped with a clear reason (exit 75 for sync steps), not failed.

### Leak guard

- The instance keeps a deny-list (`instance/leakcheck.txt`: names, domain, paths, account names, team names). A pre-push hook
  in the public checkout refuses a push containing any of them.
- Public CI runs a generic secret scan (gitleaks) and the **no-instance test**: with `ONS_INSTANCE_DIR` unset, run the
  test suite, `dbt build` on an empty warehouse, `npm run build`, and fetch every core page and API route expecting 200.

## Migration (each phase is PRs merged by the owner, deployed, and checked against a night's sync and the paper)

1. **Boundary.** In the current repo: manifest loader, `link_instance.py`, generated nav, sync phases, brief union,
   launchd templates, personal values to `instance.yaml`. `~/ons-instance` created as a private repo. Behaviour unchanged.
2. **Move private features** into plugs one at a time (progeny first as the pilot, then KGLW, SugarWOD, Daily 10, paper,
   secretary/Slack, CFB, NBA/NHL last as the largest). Each move: code leaves the repo in the same PR the instance gains it;
   the site, sync and paper are verified before the next.
3. **AI.** `ai/` module, the six callers, Settings page, OpenClaw deleted.
4. **Clean tree.** Run the deny-list over every tracked file, the no-instance test, and gitleaks; fix anything found.
5. **Publish.** Needs a license decision. Create `cnvertbleweathr/ons` from the clean tree as a single new commit (no history,
   which also leaves out the old credential commits and work-account commits). Point the Mac mini's checkout at it, re-render
   launchd, verify a night. Owner makes `life-os-2026` private; it is kept as an archive.

## Left to the builder

- Exact manifest schema and validation messages; how the API imports a router from outside the package (importlib by path).
- How `link_instance.py` handles a dev checkout (`.next-dev`, `.dev-data`) and Windows-less symlink assumptions (macOS only
  for now).
- The dbt macro that unions `brief_ctx_*` models.
- Which tests move to the instance repo and how the instance repo runs them (a `pytest` invocation pointing at the engine).
- Order of core steps after the split, as long as phases hold.
