#!/usr/bin/env bash
# Run scripts/link_instance.py with a Python that has PyYAML: $ONS_PYTHON, else the repo's .venv, else python3.
# Called by web/package.json (prebuild, predev) and scripts/dev.sh.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
PY="${ONS_PYTHON:-}"
if [[ -z "$PY" && -x "$ROOT/.venv/bin/python" ]]; then PY="$ROOT/.venv/bin/python"; fi
exec "${PY:-python3}" "$ROOT/scripts/link_instance.py" "$@"
