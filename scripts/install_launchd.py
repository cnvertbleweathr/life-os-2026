#!/usr/bin/env python3
"""Render launchd/*.plist.tmpl into ~/Library/LaunchAgents.

Placeholders: {{ROOT}} (this checkout), {{HOME}}, {{INSTANCE}} (ONS_INSTANCE_DIR, default ~/ons-instance).
Only plists that are already installed are rewritten, unless --only names one: launchd loads that folder at
login, so installing a job is a decision, not a side effect. Prints whether each changed. It never loads or
unloads a job; docs/MACMINI_RUNBOOK.md → "Deploy and roll back" says when to.
"""
from __future__ import annotations

import argparse
import os
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
AGENTS = Path.home() / "Library" / "LaunchAgents"


def render(template: str, root: Path, home: Path, instance: Path) -> str:
    return (template.replace("{{ROOT}}", str(root)).replace("{{HOME}}", str(home))
            .replace("{{INSTANCE}}", str(instance)))


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    ap.add_argument("--dry-run", action="store_true", help="say what would change; write nothing")
    ap.add_argument("--only", nargs="+", metavar="LABEL", help="these jobs only (installs them if missing)")
    args = ap.parse_args()

    instance = Path(os.getenv("ONS_INSTANCE_DIR") or Path.home() / "ons-instance").expanduser()
    for tmpl in sorted((ROOT / "launchd").glob("*.plist.tmpl")):
        label = tmpl.name.removesuffix(".plist.tmpl")
        target = AGENTS / f"{label}.plist"
        if args.only and label not in args.only:
            continue
        if not args.only and not target.exists():
            print(f"  skip       {label} (not installed; use --only {label} to install)")
            continue
        text = render(tmpl.read_text(), root=ROOT, home=Path.home(), instance=instance)
        current = target.read_text() if target.exists() else None
        state = "unchanged" if text == current else "new" if current is None else "changed"
        if state != "unchanged" and not args.dry_run:
            target.write_text(text)
        print(f"  {state:<10} {label}{' (dry run)' if args.dry_run and state != 'unchanged' else ''}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
